/**
 * Phase 2: basic syntax. Builds simple clauses in the right word order with
 * the right case and agreement, and checks a sentence against the same
 * settings. This is what lets an AI choose words and structure while the
 * engine makes and checks every form.
 */
import { describeNoun, describeRequirement, fits, markKey, requirement, type MeaningRole } from './meanings';
import { effectiveLemma, inflect, lemmaContext, posCategories, primaryGloss, type LemmaContext } from './morphology';
import { glossLines, glossText, type FormEntry } from './gloss';
import { spell } from './orthography';
import { searchDictionary } from './search';
import type { Bundle, Category, ClauseRole, ID, LanguageDoc, PartOfSpeech, SentenceType, Syntax, Word } from './types';

// ------------------------------------------------------------------ settings

export type ResolvedSyntax = Syntax & {
  posMap: { noun: ID[]; verb?: ID; adjective?: ID; adverb?: ID; particle?: ID };
  nounAgreement: Bundle;
  connectorWordIds: ID[];
};

const findPos = (lang: LanguageDoc, re: RegExp) => lang.grammar.partsOfSpeech.filter((p) => re.test(p.name) || re.test(p.abbr));

function valueByAbbr(c: Category, ...abbrs: string[]) {
  return c.values.find((v) => abbrs.includes(v.abbr.toUpperCase()));
}

/** Sensible settings guessed from the grammar, used until the author sets their own. */
export function guessSyntax(lang: LanguageDoc): Syntax {
  const cats = lang.grammar.categories;
  const roleMarking: Syntax['roleMarking'] = {};
  const mark = (role: ClauseRole, ...abbrs: string[]) => {
    for (const c of cats) {
      const v = valueByAbbr(c, ...abbrs);
      if (v) {
        roleMarking[role] = { [c.id]: v.id };
        return;
      }
    }
  };
  mark('subject', 'NOM', 'ABS', 'ERG');
  mark('object', 'ACC', 'ABS', 'OBJ');
  mark('indirect', 'DAT');
  mark('possessor', 'GEN', 'POSS');
  mark('location', 'LOC');
  mark('instrument', 'INS', 'INST');
  const verb = findPos(lang, /^(verb|v)$/i)[0];
  const nouns = findPos(lang, /^(noun|n|pronoun|pron)$/i);
  const verbCats = new Set(verb?.categoryIds ?? []);
  const nounCats = new Set(nouns.flatMap((n) => n.categoryIds));
  const agree: ID[] = [];
  const nounAgreement: Bundle = {};
  for (const c of cats) {
    if (!verbCats.has(c.id)) continue;
    const third = valueByAbbr(c, '3');
    if (third) {
      agree.push(c.id);
      nounAgreement[c.id] = third.id;
    } else if (nounCats.has(c.id) && !Object.values(roleMarking).some((m) => m && c.id in m)) agree.push(c.id);
  }
  return {
    wordOrder: 'SOV',
    adjective: 'after',
    genitive: 'before',
    adposition: 'post',
    roleMarking,
    verbAgreesWith: agree,
    nounAgreement,
  };
}

export function resolveSyntax(lang: LanguageDoc): ResolvedSyntax {
  const s = lang.grammar.syntax ?? guessSyntax(lang);
  const pm = s.posMap ?? {};
  const connectors =
    s.connectorWordIds ?? lang.words.filter((w) => w.meanings.some((m) => /^(and|but|or|because|so|then)$/i.test(m.gloss.trim()))).map((w) => w.id);
  return {
    ...s,
    nounAgreement: s.nounAgreement ?? {},
    connectorWordIds: connectors,
    posMap: {
      noun: pm.noun?.length ? pm.noun : findPos(lang, /^(noun|n|pronoun|pron|proper noun)$/i).map((p) => p.id),
      verb: pm.verb ?? findPos(lang, /^(verb|v)$/i)[0]?.id,
      adjective: pm.adjective ?? findPos(lang, /^(adjective|adj|a)$/i)[0]?.id,
      adverb: pm.adverb ?? findPos(lang, /^(adverb|adv)$/i)[0]?.id,
      particle: pm.particle ?? findPos(lang, /^(particle|part|conjunction|conj)$/i)[0]?.id,
    },
  };
}

export type WordKind = 'noun' | 'verb' | 'adjective' | 'adverb' | 'particle' | 'other';

export function kindOf(syn: ResolvedSyntax, posId: ID): WordKind {
  if (syn.posMap.noun.includes(posId)) return 'noun';
  if (posId === syn.posMap.verb) return 'verb';
  if (posId === syn.posMap.adjective) return 'adjective';
  if (posId === syn.posMap.adverb) return 'adverb';
  if (posId === syn.posMap.particle) return 'particle';
  return 'other';
}

/** The first value of each category the part of speech inflects for (the unmarked form). */
export function baseBundle(lang: LanguageDoc, pos: PartOfSpeech | undefined): Bundle {
  return Object.fromEntries(posCategories(lang, pos).map((c) => [c.id, c.values[0].id]));
}

const posOf = (lang: LanguageDoc, w: Word) => lang.grammar.partsOfSpeech.find((p) => p.id === w.posId);

/** Keep only categories the word's part of speech has, filling the rest with defaults. */
export function completeBundle(lang: LanguageDoc, w: Word, b: Bundle): Bundle {
  const pos = posOf(lang, w);
  const out = baseBundle(lang, pos);
  for (const c of posCategories(lang, pos)) if (b[c.id] && c.values.some((v) => v.id === b[c.id])) out[c.id] = b[c.id];
  return out;
}

// ------------------------------------------------------------------- build

export interface PhraseSpec {
  wordId: ID;
  bundle?: Bundle;
  /** adjectives describing this noun */
  modifiers?: PhraseSpec[];
  /** a noun that owns this one ("the singer's house") */
  possessor?: PhraseSpec;
}

export interface ClauseSpec {
  verb: PhraseSpec;
  subject?: PhraseSpec;
  object?: PhraseSpec;
  indirect?: PhraseSpec;
  location?: PhraseSpec;
  instrument?: PhraseSpec;
  adverbs?: PhraseSpec[];
  negative?: boolean;
  mood?: 'statement' | 'question' | 'command';
}

export interface BuiltWord {
  wordId: ID;
  ipa: string;
  spelling: string;
  bundle: Bundle;
  role: ClauseRole | 'verb' | 'modifier' | 'adverb' | 'particle';
  morphs: string;
  gloss: string;
}

export interface BuiltClause {
  words: BuiltWord[];
  text: string;
  ipa: string;
  morphs: string;
  gloss: string;
  errors: string[];
}

function buildWord(lang: LanguageDoc, ctx: LemmaContext, w: Word, bundle: Bundle, role: BuiltWord['role']): BuiltWord {
  const b = completeBundle(lang, w, bundle);
  const f = inflect(lang, w, b, ctx);
  const tok = { text: spell(f.ipa, lang.orthography), trail: '', ipa: f.ipa, readings: [], unknownChars: [] };
  const entry: FormEntry = { wordId: w.id, ipa: f.ipa, bundle: b, key: '', morphemes: f.morphemes };
  const gl = glossLines(lang, tok, entry, w);
  return { wordId: w.id, ipa: f.ipa, spelling: tok.text, bundle: b, role, morphs: gl.morphs, gloss: gl.gloss };
}

/** Words that agree with a noun copy its values for the categories they share. */
function agreeWith(lang: LanguageDoc, w: Word, head: Bundle, own?: Bundle): Bundle {
  const out: Bundle = { ...(own ?? {}) };
  for (const c of posCategories(lang, posOf(lang, w))) if (head[c.id]) out[c.id] = head[c.id];
  return out;
}

export function buildClause(lang: LanguageDoc, spec: ClauseSpec): BuiltClause {
  const syn = resolveSyntax(lang);
  const ctx = lemmaContext(lang);
  const errors: string[] = [];
  const get = (id: ID) => {
    const w = ctx.byId.get(id);
    if (!w) errors.push(`No word with id ${id}`);
    return w;
  };

  const phrase = (p: PhraseSpec | undefined, role: ClauseRole): { words: BuiltWord[]; bundle: Bundle } | null => {
    if (!p) return null;
    const w = get(p.wordId);
    if (!w) return null;
    const bundle = completeBundle(lang, w, { ...(p.bundle ?? {}), ...(syn.roleMarking[role] ?? {}) });
    const head = buildWord(lang, ctx, w, bundle, role);
    const mods = (p.modifiers ?? []).flatMap((m) => {
      const mw = get(m.wordId);
      return mw ? [buildWord(lang, ctx, mw, agreeWith(lang, mw, bundle, m.bundle), 'modifier')] : [];
    });
    const poss = p.possessor ? phrase(p.possessor, 'possessor') : null;
    let words = syn.adjective === 'before' ? [...mods, head] : [head, ...mods];
    if (poss) words = syn.genitive === 'before' ? [...poss.words, ...words] : [...words, ...poss.words];
    return { words, bundle };
  };

  const mood = spec.mood ?? 'statement';
  const subj = mood === 'command' && syn.command?.dropSubject !== false ? null : phrase(spec.subject, 'subject');
  const obj = phrase(spec.object, 'object');
  const ind = phrase(spec.indirect, 'indirect');
  const loc = phrase(spec.location, 'location');
  const ins = phrase(spec.instrument, 'instrument');

  const vw = get(spec.verb.wordId);
  let verbWords: BuiltWord[] = [];
  if (vw) {
    let vb: Bundle = { ...(spec.verb.bundle ?? {}) };
    for (const cat of syn.verbAgreesWith) {
      const v = subj?.bundle[cat] ?? (subj ? syn.nounAgreement[cat] : undefined);
      if (v) vb[cat] = v;
    }
    if (mood === 'command') vb = { ...vb, ...(syn.command?.verbBundle ?? {}) };
    if (mood === 'question') vb = { ...vb, ...(syn.question?.verbBundle ?? {}) };
    if (spec.negative) vb = { ...vb, ...(syn.negation?.verbBundle ?? {}) };
    verbWords = [buildWord(lang, ctx, vw, vb, 'verb')];
    const neg = spec.negative && syn.negation?.particleWordId ? get(syn.negation.particleWordId) : undefined;
    if (neg) {
      const nw = buildWord(lang, ctx, neg, {}, 'particle');
      verbWords = syn.negation?.position === 'after-verb' ? [...verbWords, nw] : [nw, ...verbWords];
    }
  }
  const advs = (spec.adverbs ?? []).flatMap((a) => {
    const w = get(a.wordId);
    return w ? [buildWord(lang, ctx, w, a.bundle ?? {}, 'adverb')] : [];
  });

  const order = syn.wordOrder === 'free' ? 'SOV' : syn.wordOrder;
  const vFinal = order.endsWith('V');
  // Obliques and adverbs sit next to the verb: before it in verb-final languages, after it otherwise.
  const verbGroup = vFinal
    ? [...(loc?.words ?? []), ...(ins?.words ?? []), ...advs, ...verbWords]
    : [...verbWords, ...advs, ...(loc?.words ?? []), ...(ins?.words ?? [])];
  const objGroup = [...(ind?.words ?? []), ...(obj?.words ?? [])];
  const parts: Record<string, BuiltWord[]> = { S: subj?.words ?? [], O: objGroup, V: verbGroup };
  let words = order.split('').flatMap((k) => parts[k]);

  if (mood === 'question' && syn.question?.particleWordId) {
    const q = get(syn.question.particleWordId);
    if (q) {
      const qw = buildWord(lang, ctx, q, {}, 'particle');
      words = syn.question.position === 'start' ? [qw, ...words] : [...words, qw];
    }
  }

  const text = words.map((w) => w.spelling).join(' ');
  return {
    words,
    text: text ? text[0].toUpperCase() + text.slice(1) + (mood === 'question' ? '?' : mood === 'command' ? '!' : '.') : '',
    ipa: words.map((w) => w.ipa).join(' '),
    morphs: words.map((w) => w.morphs).join(' '),
    gloss: words.map((w) => w.gloss).join(' '),
    errors,
  };
}

// ------------------------------------------------------------------- check

export interface SentenceIssue {
  severity: 'error' | 'warning';
  /** index into tokens, or -1 for the whole sentence */
  token: number;
  message: string;
  /** a corrected spelling for that token, when there is one */
  suggestion?: string;
  /** a meaning flag the author can accept or confirm; the choice sticks for this word pair */
  meaning?: { key: string; verbId: ID; nounId: ID; role: MeaningRole; marked?: 'wrong' };
}

export interface CheckedToken {
  text: string;
  wordId?: ID;
  kind?: WordKind;
  role?: ClauseRole | 'verb' | 'modifier';
  morphs?: string;
  gloss?: string;
  /** readings the word could have; the chosen one is first */
  readings: number;
}

export interface CheckResult {
  ok: boolean;
  tokens: CheckedToken[];
  issues: SentenceIssue[];
  gloss: string;
}

type Choice = { tok: number; entry: FormEntry; word: Word; kind: WordKind; bundle: Bundle };

function roleOf(syn: ResolvedSyntax, b: Bundle): ClauseRole | undefined {
  const roles: ClauseRole[] = ['subject', 'object', 'indirect', 'possessor', 'location', 'instrument'];
  for (const r of roles) {
    const m = syn.roleMarking[r];
    if (m && Object.keys(m).length && Object.entries(m).every(([c, v]) => b[c] === v)) return r;
  }
  return undefined;
}

/** Score one choice of readings for a clause. */
function evaluate(lang: LanguageDoc, syn: ResolvedSyntax, ctx: LemmaContext, ch: Choice[]): { issues: SentenceIssue[]; roles: Map<number, CheckedToken['role']> } {
  const issues: SentenceIssue[] = [];
  const roles = new Map<number, CheckedToken['role']>();
  const verbs = ch.filter((c) => c.kind === 'verb');
  const nouns = ch.filter((c) => c.kind === 'noun');
  const subj: Choice[] = [];
  const obj: Choice[] = [];
  for (const n of nouns) {
    const r = roleOf(syn, n.bundle);
    roles.set(n.tok, r);
    if (r === 'subject') subj.push(n);
    if (r === 'object') obj.push(n);
  }
  for (const v of verbs) roles.set(v.tok, 'verb');
  const name = lang.name;
  if (subj.length > 1) issues.push({ severity: 'warning', token: subj[1].tok, message: `Two subjects in one clause. Join them with a word for “and”, or put one in another case.` });
  if (obj.length > 1) issues.push({ severity: 'warning', token: obj[1].tok, message: `Two objects in one clause.` });
  if (verbs.length > 1) issues.push({ severity: 'warning', token: verbs[1].tok, message: `Two verbs in one clause. Split the sentence or join the clauses with a connecting word.` });

  // Word order.
  const v = verbs[0];
  if (v && syn.wordOrder !== 'free') {
    const pos: Record<string, number | undefined> = { S: subj[0]?.tok, O: obj[0]?.tok, V: v.tok };
    const present = syn.wordOrder.split('').filter((k) => pos[k] !== undefined);
    const actual = [...present].sort((a, b) => pos[a]! - pos[b]!);
    if (present.join('') !== actual.join('')) {
      const names: Record<string, string> = { S: 'subject', O: 'object', V: 'verb' };
      issues.push({
        severity: 'warning',
        token: -1,
        message: `${name} puts the ${present.map((k) => names[k]).join(', then the ')} in that order (${syn.wordOrder}); here it is ${actual.map((k) => names[k]).join(', ')}.`,
      });
    }
  }

  // Agreement between the verb and its subject.
  if (v) {
    const s = subj[0];
    for (const cat of syn.verbAgreesWith) {
      if (!(cat in v.bundle)) continue;
      const want = s ? s.bundle[cat] ?? syn.nounAgreement[cat] : undefined;
      if (want && v.bundle[cat] !== want) {
        const c = lang.grammar.categories.find((x) => x.id === cat);
        const fixed = inflect(lang, v.word, { ...v.bundle, [cat]: want }, ctx);
        issues.push({
          severity: 'error',
          token: v.tok,
          message: `The verb should agree with its subject in ${c?.name.toLowerCase() ?? cat} (${c?.values.find((x) => x.id === want)?.name ?? want}).`,
          suggestion: spell(fixed.ipa, lang.orthography),
        });
      }
    }
  }

  // Meanings: does the subject / object suit the verb?
  if (v) {
    const pairs: [MeaningRole, Choice | undefined][] = [
      ['subject', subj[0]],
      ['object', obj[0]],
    ];
    for (const [role, n] of pairs) {
      if (!n) continue;
      const f = fits(lang, v.word, role, n.word);
      if (f !== 'mismatch' && f !== 'wrong') continue;
      const vg = primaryGloss(v.word) || spell(v.word.lemma, lang.orthography);
      const ng = primaryGloss(n.word) || spell(n.word.lemma, lang.orthography);
      const req = describeRequirement(lang, requirement(v.word, role));
      const doer = role === 'subject' ? `“${vg}” is done by ${req}` : `“${vg}” is done to ${req}`;
      issues.push({
        severity: f === 'wrong' ? 'error' : 'warning',
        token: n.tok,
        message:
          f === 'wrong'
            ? `You marked “${ng}” as the ${role} of “${vg}” as a mistake.`
            : `${doer}; “${ng}” is ${describeNoun(lang, n.word)}.`,
        meaning: { key: markKey(v.word.id, role, n.word.id), verbId: v.word.id, nounId: n.word.id, role, marked: f === 'wrong' ? 'wrong' : undefined },
      });
    }
  }

  // Adjectives: next to a noun, on the right side, agreeing in shared categories.
  for (const a of ch.filter((c) => c.kind === 'adjective')) {
    roles.set(a.tok, 'modifier');
    const idx = ch.indexOf(a);
    const expected = syn.adjective === 'after' ? ch[idx - 1] : ch[idx + 1];
    const other = syn.adjective === 'after' ? ch[idx + 1] : ch[idx - 1];
    // skip over other adjectives stacked on the same noun
    let head = expected;
    for (let k = idx; head && head.kind === 'adjective'; ) {
      k = syn.adjective === 'after' ? k - 1 : k + 1;
      head = ch[k];
    }
    if (!head || head.kind !== 'noun') {
      if (other?.kind === 'noun')
        issues.push({ severity: 'warning', token: a.tok, message: `In ${name}, adjectives come ${syn.adjective} the noun they describe.` });
      continue;
    }
    const mismatch = posCategories(lang, posOf(lang, a.word)).filter((c) => head.bundle[c.id] && a.bundle[c.id] !== head.bundle[c.id]);
    if (mismatch.length) {
      const fixed = inflect(lang, a.word, { ...a.bundle, ...Object.fromEntries(mismatch.map((c) => [c.id, head.bundle[c.id]])) }, ctx);
      issues.push({
        severity: 'error',
        token: a.tok,
        message: `The adjective should agree with its noun in ${mismatch.map((c) => c.name.toLowerCase()).join(' and ')}.`,
        suggestion: spell(fixed.ipa, lang.orthography),
      });
    }
  }
  return { issues, roles };
}

/** Check a sentence (or several) against the dictionary, the grammar and the syntax settings. */
export function checkSentence(lang: LanguageDoc, text: string): CheckResult {
  const syn = resolveSyntax(lang);
  const ctx = lemmaContext(lang);
  const toks = glossText(lang, text);
  const issues: SentenceIssue[] = [];
  const tokens: CheckedToken[] = toks.map((t) => ({ text: t.text, readings: t.readings.length }));

  toks.forEach((t, i) => {
    if (!t.text) return;
    if (t.readings.length === 0) {
      const near = searchDictionary(lang, { query: t.text, direction: 'conlang', includeForms: false }).slice(0, 3);
      issues.push({
        severity: 'error',
        token: i,
        message: `“${t.text}” isn’t in the dictionary${t.unknownChars.length ? ` (unknown letters: ${t.unknownChars.join(' ')})` : ''}.${near.length ? ` Similar: ${near.map((h) => h.entry.spelling).join(', ')}.` : ''}`,
      });
    }
  });

  // Split into clauses at sentence punctuation, commas and connecting words.
  const clauses: number[][] = [[]];
  toks.forEach((t, i) => {
    if (t.text && t.readings.length) {
      const isConnector = t.readings.some((r) => syn.connectorWordIds.includes(r.wordId));
      if (isConnector) clauses.push([]);
      else clauses[clauses.length - 1].push(i);
    }
    if (/[.!?;,:]/.test(t.trail)) clauses.push([]);
  });

  const chosen = new Map<number, Choice>();
  for (const cl of clauses.filter((c) => c.length)) {
    const options: Choice[][] = cl.map((i) =>
      toks[i].readings.flatMap((e) => {
        const word = ctx.byId.get(e.wordId);
        if (!word) return [];
        const bundle = e.bundle ?? baseBundle(lang, posOf(lang, word));
        return [{ tok: i, entry: e, word, kind: kindOf(syn, word.posId), bundle }];
      }),
    );
    // Try combinations of readings (bounded) and keep the one with the fewest problems.
    let best: { ch: Choice[]; issues: SentenceIssue[]; roles: Map<number, CheckedToken['role']> } | null = null;
    let tried = 0;
    const walk = (k: number, acc: Choice[]) => {
      if (tried > 400 || (best && best.issues.length === 0)) return;
      if (k === options.length) {
        tried++;
        const r = evaluate(lang, syn, ctx, acc);
        const score = r.issues.reduce((s, x) => s + (x.severity === 'error' ? 3 : 1), 0);
        const bestScore = best ? best.issues.reduce((s, x) => s + (x.severity === 'error' ? 3 : 1), 0) : Infinity;
        if (score < bestScore) best = { ch: [...acc], ...r };
        return;
      }
      const opts = options[k].length ? options[k] : [];
      if (!opts.length) return walk(k + 1, acc);
      for (const o of opts) walk(k + 1, [...acc, o]);
    };
    walk(0, []);
    if (best) {
      const b = best as { ch: Choice[]; issues: SentenceIssue[]; roles: Map<number, CheckedToken['role']> };
      issues.push(...b.issues);
      for (const c of b.ch) {
        chosen.set(c.tok, c);
        tokens[c.tok].role = b.roles.get(c.tok);
      }
    }
  }

  const glossParts: string[] = [];
  toks.forEach((t, i) => {
    if (!t.text) return;
    const c = chosen.get(i) ?? (t.readings[0] ? { entry: t.readings[0], word: ctx.byId.get(t.readings[0].wordId)! } : undefined);
    const gl = glossLines(lang, t, c?.entry, c?.word);
    Object.assign(tokens[i], { wordId: c?.word?.id, kind: c?.word ? kindOf(syn, c.word.posId) : undefined, morphs: gl.morphs, gloss: gl.gloss });
    glossParts.push(gl.gloss);
  });
  return { ok: !issues.some((x) => x.severity === 'error'), tokens, issues, gloss: glossParts.join(' ') };
}

// --------------------------------------------------------------- summaries

/** A compact description of the language for a model's context window. */
export function grammarSummary(lang: LanguageDoc, opts: { maxWords?: number } = {}): string {
  const syn = resolveSyntax(lang);
  const ctx = lemmaContext(lang);
  const g = lang.grammar;
  const lines: string[] = [];
  lines.push(`# ${lang.name}${lang.autonym ? ` (${lang.autonym})` : ''}`);
  if (lang.description) lines.push(lang.description);
  lines.push('', '## Spelling', 'Letters → sounds (IPA): ' + lang.orthography.entries.map((e) => `${e.spelling}=${e.ipa}`).join(', '));
  lines.push('', '## Parts of speech and their categories');
  for (const p of g.partsOfSpeech) {
    const cats = posCategories(lang, p);
    lines.push(`- ${p.name} (${p.abbr})${cats.length ? ': ' + cats.map((c) => `${c.name} [${c.values.map((v) => `${v.name}=${v.abbr}`).join(', ')}]`).join('; ') : ': does not inflect'}`);
  }
  const roleName = (r: ClauseRole) => {
    const m = syn.roleMarking[r];
    if (!m) return null;
    const parts = Object.entries(m).map(([c, v]) => g.categories.find((x) => x.id === c)?.values.find((x) => x.id === v)?.name ?? v);
    return `${r}: ${parts.join(', ')}`;
  };
  lines.push('', '## Syntax');
  lines.push(`- Word order: ${syn.wordOrder}. Adjectives come ${syn.adjective} the noun. Possessors come ${syn.genitive} the noun.`);
  const marks = (['subject', 'object', 'indirect', 'possessor', 'location', 'instrument'] as ClauseRole[]).map(roleName).filter(Boolean);
  if (marks.length) lines.push(`- Case by role: ${marks.join('; ')}.`);
  if (syn.verbAgreesWith.length) lines.push(`- The verb agrees with its subject in: ${syn.verbAgreesWith.map((c) => g.categories.find((x) => x.id === c)?.name ?? c).join(', ')}.`);
  if (syn.question?.particleWordId) lines.push(`- Questions use the particle “${spell(ctx.byId.get(syn.question.particleWordId)?.lemma ?? '', lang.orthography)}” at the ${syn.question.position ?? 'end'}.`);
  if (syn.negation?.particleWordId) lines.push(`- Negation uses “${spell(ctx.byId.get(syn.negation.particleWordId)?.lemma ?? '', lang.orthography)}” ${syn.negation.position === 'after-verb' ? 'after' : 'before'} the verb.`);
  if (lang.ai?.styleNotes) lines.push('', '## Style', lang.ai.styleNotes);
  const max = opts.maxWords ?? 400;
  lines.push('', `## Vocabulary${lang.words.length > max ? ` (first ${max} of ${lang.words.length}; use the lookup tool for more)` : ''}`);
  for (const w of lang.words.slice(0, max)) {
    const p = posOf(lang, w);
    lines.push(`- ${spell(effectiveLemma(w, ctx), lang.orthography)} (${p?.abbr ?? '?'}): ${w.meanings.map((m) => m.gloss).join('; ')}`);
  }
  const ex = (lang.texts ?? []).filter((t) => t.status === 'approved').slice(0, 5);
  if (ex.length) {
    lines.push('', '## Example texts');
    for (const t of ex) lines.push(`${t.body.trim()}\n→ ${t.translation.trim()}`);
  }
  return lines.join('\n');
}

export type { SentenceType };
