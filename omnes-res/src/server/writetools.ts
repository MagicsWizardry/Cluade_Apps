/**
 * Tools that change a language, for a model the author has allowed to (per key: "Allow changes").
 * Every change saves the language as it was into History first, labelled "(via connector)", so it can
 * be seen and restored. Every tool takes dry_run: then it only says what would change.
 */
import type { DatabaseSync } from 'node:sqlite';
import {
  applyGuess,
  convertInfixes,
  defaultClassId,
  diffSnapshots,
  formKeyLabel,
  guessFromList,
  infixPositionsUsed,
  kindOf,
  migrate,
  read,
  resolveSyntax,
  snapshotForms,
  spell,
  uid,
  type Grammar,
  type InfixPosition,
  type LanguageDoc,
  type Word,
} from '../engine';

export class WriteError extends Error {}

export interface WriteDeps {
  load: (ref?: string) => LanguageDoc;
  findWord: (lang: LanguageDoc, ref: string, posHint?: string) => Word;
}

export interface WriteCtx {
  /** who is making the change, for the History label */
  via: string;
}

const norm = (s: string) => s.trim().toLowerCase();

/** Save a changed language: the old one goes into History first, labelled with what changed. */
export function saveLanguage(db: DatabaseSync, doc: LanguageDoc, label: string): number {
  const r = db.prepare('SELECT version, doc, word_count, project_id FROM languages WHERE id = ?').get(doc.id) as
    | { version: number; doc: string; word_count: number; project_id: string }
    | undefined;
  if (!r) throw new WriteError('That language no longer exists.');
  const now = Date.now();
  db.prepare('INSERT INTO snapshots (language_id, version, word_count, doc, created, label) VALUES (?, ?, ?, ?, ?, ?)').run(doc.id, r.version, r.word_count, r.doc, now, label);
  const version = r.version + 1;
  db.prepare('UPDATE languages SET name = ?, parent_id = ?, word_count = ?, version = ?, doc = ?, updated = ? WHERE id = ?').run(
    doc.name,
    doc.parentId ?? null,
    doc.words.length,
    version,
    JSON.stringify(doc),
    now,
    doc.id,
  );
  db.prepare('UPDATE projects SET updated = ? WHERE id = ?').run(now, r.project_id);
  return version;
}

/** "classes[id=c1].slots[name=person].rules[2].op.affix" → steps. */
function parsePath(path: string): (string | { key: string; value: string } | number)[] {
  const out: (string | { key: string; value: string } | number)[] = [];
  const re = /([^.[\]]+)|\[(\d+)\]|\[([^=\]]+)=([^\]]*)\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(path))) {
    if (m[1] !== undefined) out.push(m[1]);
    else if (m[2] !== undefined) out.push(Number(m[2]));
    else out.push({ key: m[3].trim(), value: m[4].trim() });
  }
  if (!out.length) throw new WriteError(`Empty path.`);
  return out;
}

const describeStep = (s: string | number | { key: string; value: string }) => (typeof s === 'string' ? s : typeof s === 'number' ? `[${s}]` : `[${s.key}=${s.value}]`);

/** Follow a path to the container and the last step. */
function locate(root: any, path: string): { parent: any; last: string | number; where: string } {
  const steps = parsePath(path);
  let cur = root;
  let where = '';
  for (let i = 0; i < steps.length - 1; i++) {
    cur = step(cur, steps[i], where);
    where += (typeof steps[i] === 'string' && where ? '.' : '') + describeStep(steps[i]);
  }
  const last = steps[steps.length - 1];
  if (typeof last === 'object') {
    if (!Array.isArray(cur)) throw new WriteError(`${where || 'grammar'} isn’t a list.`);
    const i = cur.findIndex((x: any) => x && norm(String(x[last.key] ?? '')) === norm(last.value));
    if (i < 0) throw new WriteError(`Nothing in ${where || 'grammar'} has ${last.key} = ${last.value}.${listHint(cur, last.key)}`);
    return { parent: cur, last: i, where };
  }
  return { parent: cur, last, where };
}

function listHint(list: any[], key: string): string {
  const vals = list
    .map((x) => x?.[key] ?? x?.id)
    .filter(Boolean)
    .slice(0, 20);
  return vals.length ? ` It has: ${vals.join(', ')}.` : '';
}

function step(cur: any, s: string | number | { key: string; value: string }, where: string): any {
  if (cur === null || typeof cur !== 'object') throw new WriteError(`${where || 'grammar'} has nothing inside it.`);
  if (typeof s === 'number') {
    if (!Array.isArray(cur) || s >= cur.length) throw new WriteError(`${where} has no item ${s}.`);
    return cur[s];
  }
  if (typeof s === 'object') {
    if (!Array.isArray(cur)) throw new WriteError(`${where} isn’t a list.`);
    const hit = cur.find((x: any) => x && norm(String(x[s.key] ?? '')) === norm(s.value));
    if (!hit) throw new WriteError(`Nothing in ${where} has ${s.key} = ${s.value}.${listHint(cur, s.key)}`);
    return hit;
  }
  if (!(s in cur)) throw new WriteError(`${where ? where + '.' : ''}${s} doesn’t exist.${Array.isArray(cur) ? '' : ` There is: ${Object.keys(cur).join(', ')}.`}`);
  return cur[s];
}

export interface GrammarChange {
  path: string;
  op?: 'set' | 'insert' | 'remove';
  value?: unknown;
  /** for insert into a list: where (default: the end) */
  index?: number;
}

/** Apply changes to a copy of the grammar. Throws with a plain message when a change doesn't fit. */
export function applyGrammarChanges(g: Grammar, changes: GrammarChange[]): Grammar {
  const out = structuredClone(g);
  for (const c of changes) {
    const op = c.op ?? 'set';
    const { parent, last, where } = locate(out, c.path);
    if (op === 'set') {
      if (c.value === undefined) throw new WriteError(`“set” needs a value (${c.path}).`);
      if (Array.isArray(parent) && typeof last === 'number' && last >= parent.length) throw new WriteError(`${where} has no item ${last}.`);
      parent[last] = structuredClone(c.value);
    } else if (op === 'insert') {
      const list = parent[last];
      if (!Array.isArray(list)) throw new WriteError(`${c.path} isn’t a list, so nothing can be inserted into it.`);
      const v = structuredClone(c.value) as any;
      if (v && typeof v === 'object' && !Array.isArray(v) && !('id' in v) && list.some((x: any) => x && typeof x === 'object' && 'id' in x)) v.id = uid('x_');
      list.splice(c.index ?? list.length, 0, v);
    } else if (op === 'remove') {
      if (Array.isArray(parent)) parent.splice(Number(last), 1);
      else delete parent[last];
    } else throw new WriteError(`Unknown op “${op}”: use set, insert or remove.`);
  }
  // the shape the app relies on
  for (const k of ['categories', 'partsOfSpeech', 'classes'] as const) if (!Array.isArray((out as any)[k])) throw new WriteError(`grammar.${k} must stay a list.`);
  for (const cl of out.classes) {
    if (!Array.isArray(cl.slots)) throw new WriteError(`Class “${cl.name}”: slots must be a list.`);
    for (const s of cl.slots) for (const r of s.rules ?? []) if (!r?.op?.type) throw new WriteError(`Class “${cl.name}”, slot “${s.name}”: every rule needs op.type (suffix, prefix, infix, …).`);
  }
  return out;
}

/** How a grammar change shows in the words: counts and a few examples. */
function formChanges(before: LanguageDoc, after: LanguageDoc, max = 8) {
  const changes = diffSnapshots(snapshotForms(before), snapshotForms(after));
  const ex = changes.slice(0, max).map((c) => {
    const w = after.words.find((x) => x.id === c.wordId)!;
    return {
      word: spell(w.lemma, after.orthography),
      form: c.key ? formKeyLabel(after, w, c.key) : 'dictionary form',
      before: c.before === '—' ? '—' : spell(c.before, after.orthography),
      after: c.after === '—' ? '—' : spell(c.after, after.orthography),
    };
  });
  return { formsChanged: changes.length, wordsChanged: new Set(changes.map((c) => c.wordId)).size, examples: ex };
}

/** "relative" / "question" / null (none) for a word's "Special word". */
function specialFrom(v: unknown): Word['special'] | null {
  if (v === null || v === '' || v === 'none') return null;
  const t = String(v).toLowerCase();
  if (/relative/.test(t)) return 'relative';
  if (/question/.test(t)) return 'question';
  throw new WriteError('"special" is "relative", "question" or null (none).');
}
/** "before" / "after" / null for "Written joined to" (the word before it, as -que; or the word after it). */
function joinedFrom(v: unknown): Word['clitic'] | null {
  if (v === null || v === '' || v === 'none') return null;
  const t = String(v).toLowerCase();
  if (/before|previous|preceding|enclitic/.test(t)) return 'before';
  if (/after|next|following|proclitic/.test(t)) return 'after';
  throw new WriteError('"joined_to" is "before" (written onto the word before it), "after" (onto the word after it) or null.');
}
/**
 * New meanings from a list of strings or { meaning, definition } objects. What a meaning already had
 * (its definition, the case it takes…) is kept: matched by its English, else by its place.
 */
function meaningsFrom(list: unknown[], old: Word['meanings']): Word['meanings'] {
  const glossOf = (m: unknown) => String(typeof m === 'object' && m ? ((m as any).meaning ?? (m as any).gloss ?? '') : m).trim();
  const wanted = new Set(list.map((m) => glossOf(m).toLowerCase()));
  return list.map((m, i) => {
    const o = typeof m === 'object' && m ? (m as Record<string, unknown>) : {};
    const gloss = glossOf(m);
    const byGloss = old.find((x) => x.gloss.trim().toLowerCase() === gloss.toLowerCase());
    const byPlace = old[i] && !wanted.has(old[i].gloss.trim().toLowerCase()) ? old[i] : undefined;
    const out = { ...(byGloss ?? byPlace ?? {}), gloss };
    if (o.definition !== undefined) {
      if (o.definition === null || o.definition === '') delete out.definition;
      else out.definition = String(o.definition);
    }
    return out;
  });
}

const dryProp = { dry_run: { type: 'boolean', description: 'Only say what would change; save nothing.' } };
const langProp = { language: { type: 'string', description: 'Language name or id. Optional when there is only one language.' } };

export function makeWriteTools(db: DatabaseSync, d: WriteDeps) {
  // History labels (also added by the sync tables; either may come first)
  const cols = db.prepare('PRAGMA table_info(snapshots)').all() as { name: string }[];
  if (!cols.some((c) => c.name === 'label')) db.exec('ALTER TABLE snapshots ADD COLUMN label TEXT');
  const posOf = (lang: LanguageDoc, ref: string) => {
    const p = lang.grammar.partsOfSpeech.find((x) => x.id === ref || norm(x.name) === norm(ref) || norm(x.abbr) === norm(ref));
    if (!p) throw new WriteError(`“${ref}” isn’t a part of speech. There are: ${lang.grammar.partsOfSpeech.map((x) => x.name).join(', ')}.`);
    return p;
  };
  const classOf = (lang: LanguageDoc, posId: string, ref?: string) => {
    if (!ref) return defaultClassId(lang, posId);
    const c = lang.grammar.classes.find((x) => x.posId === posId && (x.id === ref || norm(x.name) === norm(ref)));
    if (!c) throw new WriteError(`“${ref}” isn’t a class of that part of speech. Classes: ${lang.grammar.classes.filter((x) => x.posId === posId).map((x) => x.name).join(', ') || 'none'}.`);
    return c.id;
  };
  const kindsFrom = (v: unknown) => (Array.isArray(v) ? v.map(String) : undefined);
  const ipaOf = (lang: LanguageDoc, a: { word?: string; ipa?: string }) => {
    if (a.ipa) return String(a.ipa).normalize('NFC');
    const r = read(String(a.word ?? ''), lang.orthography);
    if (r.unknown.length) throw new WriteError(`“${a.word}” has letters with no spelling rule: ${[...new Set(r.unknown)].join(' ')}. Give "ipa" instead, or add the spelling under Sounds & spelling.`);
    return r.ipa.normalize('NFC');
  };
  const done = (lang: LanguageDoc, label: string, ctx: WriteCtx, dry: boolean, result: Record<string, unknown>) => {
    if (dry) return { dryRun: true, wouldDo: label, ...result };
    const version = saveLanguage(db, lang, `Before: ${label} (via ${ctx.via})`);
    return { saved: true, did: label, version, undo: 'History (Overview → History) has the language as it was before this change.', ...result };
  };

  return [
    {
      name: 'get_grammar',
      write: false,
      description:
        'The grammar exactly as stored, for editing with update_grammar: categories (with values and their ids), parts of speech (with participles), inflection classes (slots → rules: "when" = category id → value ids, "op" = {type: suffix|prefix|infix|circumfix|reduplicate|change|replaceVowel|none, affix (IPA), position}), boundary rules and syntax.',
      inputSchema: { type: 'object', properties: { ...langProp, part: { type: 'string', enum: ['all', 'categories', 'partsOfSpeech', 'classes', 'sandhi', 'syntax'] } } },
      run: (a: any) => {
        const lang = d.load(a.language);
        const g = lang.grammar as any;
        return !a.part || a.part === 'all' ? g : { [a.part]: g[a.part] };
      },
    },
    {
      name: 'update_grammar',
      write: true,
      description:
        'Change the grammar. "changes" is a list of {path, op, value}. A path walks the grammar from get_grammar, picking list items by position or by a field: "classes[id=c1].slots[name=person].rules[id=p3].op.affix". op: "set" (default) puts value there, "insert" adds value to the list at path (at "index", else the end), "remove" deletes it. Affixes are IPA. Returns how many word forms change, with examples. Use dry_run first for big changes.',
      inputSchema: {
        type: 'object',
        properties: {
          ...langProp,
          changes: {
            type: 'array',
            items: {
              type: 'object',
              properties: { path: { type: 'string' }, op: { type: 'string', enum: ['set', 'insert', 'remove'] }, value: {}, index: { type: 'number' } },
              required: ['path'],
            },
          },
          summary: { type: 'string', description: 'A few words saying what this does, for History, e.g. "3rd person ending -t → -d".' },
          ...dryProp,
        },
        required: ['changes'],
      },
      run: (a: any, ctx: WriteCtx) => {
        const lang = d.load(a.language);
        if (!Array.isArray(a.changes) || !a.changes.length) throw new WriteError('Give at least one change.');
        const grammar = applyGrammarChanges(lang.grammar, a.changes);
        const next = migrate({ ...structuredClone(lang), grammar });
        const fc = formChanges(lang, next);
        return done(next, `update_grammar: ${a.summary || `${a.changes.length} change${a.changes.length === 1 ? '' : 's'}`}`, ctx, !!a.dry_run, fc);
      },
    },
    {
      name: 'add_word',
      write: true,
      description:
        'Add a word to the dictionary. Give "word" in the language’s spelling (or "ipa"), "meaning" (English), and "part_of_speech". Optional: "definition" (the meaning’s "Definition / notes"), "meanings" (more than one: a list of strings or { meaning, definition }), "class" (inflection class name), "kinds" (noun kinds), "done_by"/"done_to" (verb requirements), "takes_object", "special" ("relative" or "question"), "joined_to" ("before": written onto the word before it, like -que; "after": onto the word after it). Categories not given are filled in from the meaning where the built-in word list knows it.',
      inputSchema: {
        type: 'object',
        properties: {
          ...langProp,
          word: { type: 'string' },
          ipa: { type: 'string' },
          meaning: { type: 'string' },
          definition: { type: 'string' },
          meanings: { type: 'array' },
          part_of_speech: { type: 'string' },
          class: { type: 'string' },
          special: { type: ['string', 'null'] },
          joined_to: { type: ['string', 'null'] },
          kinds: { type: 'array', items: { type: 'string' } },
          done_by: { type: 'array', items: { type: 'string' } },
          done_to: { type: 'array', items: { type: 'string' } },
          takes_object: { type: 'boolean' },
          ...dryProp,
        },
        required: ['part_of_speech'],
      },
      run: (a: any, ctx: WriteCtx) => {
        const lang = structuredClone(d.load(a.language));
        const pos = posOf(lang, a.part_of_speech);
        const ipa = ipaOf(lang, a);
        if (!ipa) throw new WriteError('Give the word ("word" in spelling, or "ipa").');
        const now = Date.now();
        const w: Word = {
          id: uid('w_'),
          lemma: ipa,
          posId: pos.id,
          classId: classOf(lang, pos.id, a.class),
          meanings: Array.isArray(a.meanings) && a.meanings.length ? meaningsFrom(a.meanings, []) : [{ gloss: String(a.meaning ?? '').trim(), ...(a.definition ? { definition: String(a.definition) } : {}) }],
          tags: [],
          overrides: {},
          stems: {},
          origin: { type: 'root' },
          created: now,
          updated: now,
        };
        if (kindsFrom(a.kinds)) w.kinds = kindsFrom(a.kinds);
        if (kindsFrom(a.done_by)) w.subjectKinds = kindsFrom(a.done_by);
        if (kindsFrom(a.done_to)) w.objectKinds = kindsFrom(a.done_to);
        if (typeof a.takes_object === 'boolean') w.valency = a.takes_object ? 'transitive' : 'intransitive';
        if (!w.meanings[0]?.gloss) throw new WriteError('Give the word’s "meaning" (English).');
        if (a.special !== undefined && specialFrom(a.special)) w.special = specialFrom(a.special)!;
        if (a.joined_to !== undefined && joinedFrom(a.joined_to)) w.clitic = joinedFrom(a.joined_to)!;
        const k = kindOf(resolveSyntax(lang), w.posId);
        const g = (k === 'noun' || k === 'verb') && guessFromList(w, k);
        if (g) applyGuess(w, g);
        lang.words.push(w);
        const spelled = spell(ipa, lang.orthography);
        return done(lang, `add_word “${spelled}” (${w.meanings[0].gloss})`, ctx, !!a.dry_run, { id: w.id, word: spelled, ipa, partOfSpeech: pos.name, class: lang.grammar.classes.find((c) => c.id === w.classId)?.name });
      },
    },
    {
      name: 'edit_word',
      write: true,
      description:
        'Change a word. "word" finds it (spelling, English meaning or id). "set" holds what changes: "word"/"ipa" (new form), "meaning" (the first meaning’s English), "definition" (the first meaning’s "Definition / notes"; null removes it), "meanings" (all of them: a list of strings or { meaning, definition }; definitions already there are kept unless given), "part_of_speech", "class", "kinds", "done_by", "done_to", "takes_object", "special" ("relative", "question" or null), "joined_to" ("before", "after" or null: written onto the word before or after it), "forms" (hand-typed forms: form key → IPA, or null to remove one).',
      inputSchema: { type: 'object', properties: { ...langProp, word: { type: 'string' }, set: { type: 'object' }, ...dryProp }, required: ['word', 'set'] },
      run: (a: any, ctx: WriteCtx) => {
        const lang = structuredClone(d.load(a.language));
        const w = d.findWord(lang, String(a.word));
        const s = (a.set ?? {}) as Record<string, any>;
        const before = spell(w.lemma, lang.orthography);
        if (s.word !== undefined || s.ipa !== undefined) w.lemma = ipaOf(lang, { word: s.word, ipa: s.ipa });
        if (Array.isArray(s.meanings)) w.meanings = meaningsFrom(s.meanings, w.meanings);
        if (s.meaning !== undefined) w.meanings[0] = { ...(w.meanings[0] ?? {}), gloss: String(s.meaning) };
        if (s.definition !== undefined) {
          const m0 = { ...(w.meanings[0] ?? { gloss: '' }) };
          if (s.definition === null || s.definition === '') delete m0.definition;
          else m0.definition = String(s.definition);
          w.meanings[0] = m0;
        }
        if (s.special !== undefined) {
          const v = specialFrom(s.special);
          if (v) w.special = v;
          else delete w.special;
        }
        if (s.joined_to !== undefined) {
          const v = joinedFrom(s.joined_to);
          if (v) w.clitic = v;
          else delete w.clitic;
        }
        if (s.part_of_speech !== undefined) {
          w.posId = posOf(lang, s.part_of_speech).id;
          w.classId = classOf(lang, w.posId, s.class);
        } else if (s.class !== undefined) w.classId = classOf(lang, w.posId, s.class);
        const hand = (f: 'kinds' | 'subjectKinds' | 'objectKinds' | 'valency') => (w.auto = w.auto?.filter((x) => x !== f));
        if (s.kinds !== undefined) ((w.kinds = kindsFrom(s.kinds)), hand('kinds'));
        if (s.done_by !== undefined) ((w.subjectKinds = kindsFrom(s.done_by)), hand('subjectKinds'));
        if (s.done_to !== undefined) ((w.objectKinds = kindsFrom(s.done_to)), hand('objectKinds'));
        if (typeof s.takes_object === 'boolean') ((w.valency = s.takes_object ? 'transitive' : 'intransitive'), hand('valency'));
        if (s.forms && typeof s.forms === 'object')
          for (const [k, v] of Object.entries(s.forms)) {
            if (v === null) delete w.overrides[k];
            else w.overrides[k] = String(v);
          }
        if (w.auto && !w.auto.length) delete w.auto;
        w.updated = Date.now();
        const known = new Set(['word', 'ipa', 'meaning', 'definition', 'meanings', 'part_of_speech', 'class', 'kinds', 'done_by', 'done_to', 'takes_object', 'special', 'joined_to', 'forms']);
        const unknown = Object.keys(s).filter((k) => !known.has(k));
        if (unknown.length) throw new WriteError(`Can’t set ${unknown.join(', ')}. These can be set: ${[...known].join(', ')}.`);
        return done(lang, `edit_word “${before}”: ${Object.keys(s).join(', ')}`, ctx, !!a.dry_run, { id: w.id, word: spell(w.lemma, lang.orthography), meanings: w.meanings.map((m) => (m.definition ? { meaning: m.gloss, definition: m.definition } : m.gloss)), ...(w.special ? { special: w.special } : {}), ...(w.clitic ? { joined_to: w.clitic } : {}) });
      },
    },
    {
      name: 'delete_word',
      write: true,
      description: 'Delete a word from the dictionary. "word" finds it (spelling, English meaning or id).',
      inputSchema: { type: 'object', properties: { ...langProp, word: { type: 'string' }, ...dryProp }, required: ['word'] },
      run: (a: any, ctx: WriteCtx) => {
        const lang = structuredClone(d.load(a.language));
        const w = d.findWord(lang, String(a.word));
        const usedBy = lang.words.filter((x) => x.origin && JSON.stringify(x.origin).includes(`"${w.id}"`)).map((x) => spell(x.lemma, lang.orthography));
        lang.words = lang.words.filter((x) => x.id !== w.id);
        const spelled = spell(w.lemma, lang.orthography);
        return done(lang, `delete_word “${spelled}” (${w.meanings[0]?.gloss ?? ''})`, ctx, !!a.dry_run, usedBy.length ? { note: `Words made from it: ${usedBy.join(', ')}. They keep their current form.` } : {});
      },
    },
    {
      name: 'convert_infixes',
      write: true,
      description:
        'Make infixes into suffixes: the same endings at the end of the word instead of inside it. "into": "copy" (default) makes a new language with all words copied and leaves this one as it is; "this" changes this language. Optional "part_of_speech" and "positions" (afterFirstC, beforeFirstV, afterFirstV, beforeLastV). Use dry_run to see the forms first.',
      inputSchema: {
        type: 'object',
        properties: {
          ...langProp,
          part_of_speech: { type: 'string' },
          positions: { type: 'array', items: { type: 'string', enum: ['afterFirstC', 'beforeFirstV', 'afterFirstV', 'beforeLastV'] } },
          into: { type: 'string', enum: ['copy', 'this'] },
          name: { type: 'string', description: 'Name of the copy' },
          ...dryProp,
        },
      },
      run: (a: any, ctx: WriteCtx) => {
        const lang = d.load(a.language);
        const posId = a.part_of_speech ? posOf(lang, a.part_of_speech).id : undefined;
        const used = infixPositionsUsed(lang, posId);
        if (!Object.keys(used).length) throw new WriteError('There are no infixes there to convert.');
        const c = convertInfixes(lang, { posId, positions: a.positions as InfixPosition[] | undefined });
        const next = { ...structuredClone(lang), grammar: c.grammar };
        const fc = formChanges(lang, next);
        const result = { rulesConverted: c.rules.length, ...fc, handTypedFormsNotChanged: c.handForms.map((h) => spell(lang.words.find((w) => w.id === h.wordId)!.lemma, lang.orthography)) };
        if (a.into === 'this') return done(next, `convert_infixes: ${c.rules.length} infixes → suffixes`, ctx, !!a.dry_run, result);
        const name = String(a.name || `${lang.name} (suffixes)`);
        if (a.dry_run) return { dryRun: true, wouldDo: `make a copy “${name}” with ${c.rules.length} infixes as suffixes`, ...result };
        const copy: LanguageDoc = { ...next, id: 'lang_' + uid().slice(0, 12), name };
        delete copy.branch;
        const project = db.prepare('SELECT project_id FROM languages WHERE id = ?').get(lang.id) as { project_id: string };
        const now = Date.now();
        const json = JSON.stringify(copy);
        db.prepare('INSERT INTO languages (id, project_id, name, parent_id, word_count, version, doc, updated) VALUES (?, ?, ?, ?, ?, 1, ?, ?)').run(
          copy.id,
          project.project_id,
          copy.name,
          copy.parentId ?? null,
          copy.words.length,
          json,
          now,
        );
        db.prepare('INSERT INTO snapshots (language_id, version, word_count, doc, created, label) VALUES (?, 1, ?, ?, ?, ?)').run(copy.id, copy.words.length, json, now, `Made from ${lang.name}: infixes → suffixes (via ${ctx.via})`);
        db.prepare('UPDATE projects SET updated = ? WHERE id = ?').run(now, project.project_id);
        return { saved: true, did: `made “${name}”`, languageId: copy.id, ...result };
      },
    },
  ];
}
