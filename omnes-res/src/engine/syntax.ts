/**
 * Phase 2: basic syntax. Builds simple clauses in the right word order with
 * the right case and agreement, and checks a sentence against the same
 * settings. This is what lets an AI choose words and structure while the
 * engine makes and checks every form.
 */
import { describeNoun, describeRequirement, fits, markKey, requirement, type MeaningRole } from './meanings';
import { bundleLabel, reduceBundle, effectiveLemma, fixedCategoryIds, fixedValues, inflect, lemmaContext, posCategories, primaryGloss, type LemmaContext } from './morphology';
import { glossLines, glossText, type FormEntry } from './gloss';
import { spell } from './orthography';
import { searchDictionary } from './search';
import type { Bundle, Category, ClauseRole, ID, LanguageDoc, OrderStrength, PartOfSpeech, SentenceType, Syntax, Word } from './types';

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
  // Fixed categories (a noun's gender) come from the word itself, so adjectives and verbs can agree with them.
  // Categories the form's own values switch off (an infinitive's person) are dropped.
  return reduceBundle(pos, { ...out, ...fixedValues(lang, w) });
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
  /** Use this order instead of the language's usual one (the generator varies it in freer languages). */
  order?: 'SOV' | 'SVO' | 'VSO' | 'VOS' | 'OVS' | 'OSV';
  adjective?: 'before' | 'after';
  genitive?: 'before' | 'after';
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

function buildWord(lang: LanguageDoc, ctx: LemmaContext, w: Word, bundle: Bundle, role: BuiltWord['role'], errors?: string[]): BuiltWord {
  const b = completeBundle(lang, w, bundle);
  const f = inflect(lang, w, b, ctx);
  if (f.missing) errors?.push(`“${spell(w.lemma, lang.orthography)}” (${primaryGloss(w)}) has no ${bundleLabel(lang, b, 'name') || 'such'} form${f.gap ? `: ${f.gap}` : '.'}`);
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
    const head = buildWord(lang, ctx, w, bundle, role, errors);
    const mods = (p.modifiers ?? []).flatMap((m) => {
      const mw = get(m.wordId);
      return mw ? [buildWord(lang, ctx, mw, agreeWith(lang, mw, bundle, m.bundle), 'modifier', errors)] : [];
    });
    const poss = p.possessor ? phrase(p.possessor, 'possessor') : null;
    let words = (spec.adjective ?? syn.adjective) === 'before' ? [...mods, head] : [head, ...mods];
    if (poss) words = (spec.genitive ?? syn.genitive) === 'before' ? [...poss.words, ...words] : [...words, ...poss.words];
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
    verbWords = [buildWord(lang, ctx, vw, vb, 'verb', errors)];
    const neg = spec.negative && syn.negation?.particleWordId ? get(syn.negation.particleWordId) : undefined;
    if (neg) {
      const nw = buildWord(lang, ctx, neg, {}, 'particle', errors);
      verbWords = syn.negation?.position === 'after-verb' ? [...verbWords, nw] : [nw, ...verbWords];
    }
  }
  const advs = (spec.adverbs ?? []).flatMap((a) => {
    const w = get(a.wordId);
    return w ? [buildWord(lang, ctx, w, a.bundle ?? {}, 'adverb', errors)] : [];
  });

  const order = spec.order ?? (syn.wordOrder === 'free' ? 'SOV' : syn.wordOrder);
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
      const qw = buildWord(lang, ctx, q, {}, 'particle', errors);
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
  /** error: wrong; warning: probably wrong; note: allowed but unusual (a soft order preference) */
  severity: 'error' | 'warning' | 'note';
  /** index into tokens, or -1 for the whole sentence */
  token: number;
  message: string;
  /** a corrected spelling for that token, when there is one */
  suggestion?: string;
  /** what sort of problem: an unknown word (like a spelling mistake), word order, grammar or meaning */
  kind?: IssueKind;
  /** a meaning flag the author can accept or confirm; the choice sticks for this word pair */
  meaning?: { key: string; verbId: ID; nounId: ID; role: MeaningRole; marked?: 'wrong' };
}

export type TokenRole = ClauseRole | 'verb' | 'modifier';
export type IssueKind = 'unknown-word' | 'order' | 'grammar' | 'meaning';

export interface CheckedToken {
  text: string;
  wordId?: ID;
  kind?: WordKind;
  role?: TokenRole;
  morphs?: string;
  gloss?: string;
  /** the grammatical features of the chosen reading */
  bundle?: Bundle;
  /** readings the word could have; the chosen one is first */
  readings: number;
}

/** "this word depends on that one": an adjective on its noun, a genitive on its owner, an argument on its verb. */
export interface ParseLink {
  from: number;
  to: number;
  type: ClauseRole | 'modifier';
}

/** A clause that can be read in more than one way, with the reading in use. */
export interface Ambiguity {
  clause: number;
  options: { summary: string }[];
  chosen: number;
}

export interface CheckResult {
  ok: boolean;
  tokens: CheckedToken[];
  issues: SentenceIssue[];
  gloss: string;
  links: ParseLink[];
  ambiguities: Ambiguity[];
}

type Choice = { tok: number; entry: FormEntry; word: Word; kind: WordKind; bundle: Bundle };
/** score: all problems; hard: without notes, so readings that differ only in style count as real alternatives */
type Parse = { ch: Choice[]; issues: SentenceIssue[]; roles: Map<number, TokenRole>; links: ParseLink[]; score: number; hard: number };

const matches = (b: Bundle, m: Record<ID, ID> | undefined) => !!m && Object.keys(m).length > 0 && Object.entries(m).every(([c, v]) => b[c] === v);

/** How strict an order rule is, with defaults. */
export function orderRule(syn: Syntax, which: 'clause' | 'adjective' | 'genitive'): { strength: OrderStrength; share: number } {
  const o = syn.orderStrength?.[which];
  const strength = o?.strength ?? (which === 'clause' ? (syn.wordOrder === 'free' ? 'free' : 'always') : 'usually');
  return { strength, share: o?.share ?? 0.8 };
}
const orderSeverity = (s: OrderStrength): SentenceIssue['severity'] | null => (s === 'always' ? 'warning' : s === 'usually' ? 'note' : null);

/** The marking a verb wants for each argument: its own case frame, else the language's usual one. */
export function frameOf(syn: ResolvedSyntax, verb: Word | undefined): Partial<Record<ClauseRole, Record<ID, ID>>> {
  return { ...syn.roleMarking, ...(verb?.caseFrame ?? {}) };
}

const WEIGHT = { error: 3, warning: 1, note: 0.25 } as const;

/** Read one clause for one choice of word readings: link words and list what's wrong. */
function evaluate(lang: LanguageDoc, syn: ResolvedSyntax, ctx: LemmaContext, ch: Choice[]): Parse {
  const issues: SentenceIssue[] = [];
  const roles = new Map<number, TokenRole>();
  const links: ParseLink[] = [];
  const name = lang.name;
  const verbs = ch.filter((c) => c.kind === 'verb');
  const nouns = ch.filter((c) => c.kind === 'noun');
  const v = verbs[0];
  const frame = frameOf(syn, v?.word);
  const caseLanguage = !!(syn.roleMarking.subject && Object.keys(syn.roleMarking.subject).length) || !!(syn.roleMarking.object && Object.keys(syn.roleMarking.object).length);
  const words = (c: Choice) => primaryGloss(c.word) || spell(c.word.lemma, lang.orthography);
  let penalty = 0;

  // 0. Forms that don't exist in the language (a part-of-speech gap), read anyway.
  for (const c of ch) if (c.entry.gap) issues.push({ severity: 'error', token: c.tok, message: `“${spell(c.entry.ipa, lang.orthography)}”: ${c.entry.gap}` });

  // 1. Genitives (possessors) belong to another noun, found by position preference, not adjacency.
  const genRule = orderRule(syn, 'genitive');
  // A verb whose own case frame uses the possessor case (e.g. "remember" + genitive) takes the first such noun as its argument.
  const frameTaken = new Set<number>();
  for (const m of Object.values(v?.word.caseFrame ?? {})) {
    // ...unless it has a noun on its usual possessor side, which it more likely belongs to.
    const hasOwner = (x: Choice) => nouns.some((h) => h !== x && !matches(h.bundle, syn.roleMarking.possessor) && (syn.genitive === 'before' ? h.tok > x.tok : h.tok < x.tok));
    const n = nouns.find((x) => !frameTaken.has(x.tok) && matches(x.bundle, m) && matches(x.bundle, syn.roleMarking.possessor) && !hasOwner(x));
    if (n) frameTaken.add(n.tok);
  }
  const possessors = nouns.filter((n) => !frameTaken.has(n.tok) && matches(n.bundle, syn.roleMarking.possessor));
  const heads = nouns.filter((n) => !possessors.includes(n));
  for (const g of possessors) {
    roles.set(g.tok, 'possessor');
    const preferred = heads.filter((h) => (syn.genitive === 'before' ? h.tok > g.tok : h.tok < g.tok));
    const pool = preferred.length ? preferred : heads;
    const head = pool.sort((a, b) => Math.abs(a.tok - g.tok) - Math.abs(b.tok - g.tok))[0];
    if (!head) {
      issues.push({ severity: 'warning', token: g.tok, message: `“${words(g)}” is a possessor, but there's no noun here for it to belong to.` });
      continue;
    }
    links.push({ from: g.tok, to: head.tok, type: 'possessor' });
    const sev = orderSeverity(genRule.strength);
    if (!preferred.length && sev) issues.push({ severity: sev, kind: 'order', token: g.tok, message: `In ${name}, possessors ${genRule.strength === 'always' ? 'come' : 'usually come'} ${syn.genitive} the noun they belong to.` });
  }

  // 2. Arguments of the verb, by case (or, without case marking, by position).
  const byRole = new Map<ClauseRole, Choice[]>();
  const unplaced: Choice[] = [];
  for (const n of heads) {
    const r = (['subject', 'object', 'indirect', 'location', 'instrument'] as ClauseRole[]).find((role) => matches(n.bundle, frame[role]));
    if (r) {
      byRole.set(r, [...(byRole.get(r) ?? []), n]);
    } else unplaced.push(n);
  }
  if (!caseLanguage && v) {
    // No case: read subject and object from the clause order.
    const order = (syn.wordOrder === 'free' ? 'SVO' : syn.wordOrder).replace('V', '');
    const before = unplaced.filter((n) => n.tok < v.tok);
    const after = unplaced.filter((n) => n.tok > v.tok);
    const vPos = (syn.wordOrder === 'free' ? 'SVO' : syn.wordOrder).indexOf('V');
    const seq = vPos === 0 ? after : vPos === 2 ? before : [...before, ...after];
    seq.slice(0, 2).forEach((n, i) => {
      const role: ClauseRole = order[i] === 'S' ? 'subject' : 'object';
      byRole.set(role, [...(byRole.get(role) ?? []), n]);
    });
    unplaced.splice(0, unplaced.length, ...unplaced.filter((n) => !seq.slice(0, 2).includes(n)));
  }
  for (const [role, ns] of byRole) for (const n of ns) roles.set(n.tok, role);
  if (v) {
    roles.set(v.tok, 'verb');
    for (const [role, ns] of byRole) for (const n of ns) links.push({ from: n.tok, to: v.tok, type: role });
  }
  const subj = byRole.get('subject') ?? [];
  const obj = byRole.get('object') ?? [];
  if (subj.length > 1) issues.push({ severity: 'warning', token: subj[1].tok, message: `Two subjects in one clause. Join them with a word for “and”, or put one in another case.` });
  if (obj.length > 1) issues.push({ severity: 'warning', token: obj[1].tok, message: `Two objects in one clause.` });
  if (verbs.length > 1) issues.push({ severity: 'warning', token: verbs[1].tok, message: `Two verbs in one clause. Split the sentence or join the clauses with a connecting word.` });

  // Nouns in a case the verb doesn't take.
  for (const n of unplaced) {
    penalty += 0.5;
    if (!v) continue;
    const vg = words(v);
    const wantObj = v.word.caseFrame?.object;
    if (wantObj && !obj.some((o) => matches(o.bundle, wantObj) && o.tok !== n.tok) && v.word.valency !== 'intransitive') {
      const fixed = inflect(lang, n.word, { ...n.bundle, ...wantObj }, ctx);
      issues.push({
        severity: 'error',
        token: n.tok,
        message: `“${vg}” takes its object in the ${caseName(lang, wantObj)}.`,
        suggestion: spell(fixed.ipa, lang.orthography),
      });
    } else issues.push({ severity: 'warning', token: n.tok, message: `“${words(n)}” isn't linked to anything: “${vg}” doesn't take a noun in this form.` });
  }
  if (v && obj.length && v.word.valency === 'intransitive') issues.push({ severity: 'note', token: obj[0].tok, message: `“${words(v)}” is marked as taking no object.` });
  if (v && !obj.length && v.word.valency === 'transitive' && caseLanguage && !unplaced.length) issues.push({ severity: 'note', token: v.tok, message: `“${words(v)}” usually takes an object.` });

  // 3. Clause order: a soft or hard preference.
  const clauseRule = orderRule(syn, 'clause');
  const clauseSev = orderSeverity(clauseRule.strength);
  if (v && clauseSev && syn.wordOrder !== 'free' && caseLanguage) {
    const pos: Record<string, number | undefined> = { S: subj[0]?.tok, O: obj[0]?.tok, V: v.tok };
    const present = syn.wordOrder.split('').filter((k) => pos[k] !== undefined);
    const actual = [...present].sort((a, b) => pos[a]! - pos[b]!);
    if (present.join('') !== actual.join('')) {
      const names: Record<string, string> = { S: 'subject', O: 'object', V: 'verb' };
      issues.push({
        severity: clauseSev,
        kind: 'order',
        token: -1,
        message:
          clauseRule.strength === 'always'
            ? `${name} puts the ${present.map((k) => names[k]).join(', then the ')} in that order (${syn.wordOrder}); here it is ${actual.map((k) => names[k]).join(', ')}.`
            : `Unusual order (${actual.join('')}); ${name} usually has ${syn.wordOrder}. Fine if it's for emphasis or style.`,
      });
    }
  }

  // 4. Subject–verb agreement, wherever they stand.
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

  // 5. Meanings: does the subject / object suit the verb?
  if (v) {
    for (const [role, n] of [['subject', subj[0]], ['object', obj[0]]] as [MeaningRole, Choice | undefined][]) {
      if (!n) continue;
      const f = fits(lang, v.word, role, n.word);
      if (f !== 'mismatch' && f !== 'wrong') continue;
      const vg = words(v);
      const ng = words(n);
      const req = describeRequirement(lang, requirement(v.word, role));
      const doer = role === 'subject' ? `“${vg}” is done by ${req}` : `“${vg}” is done to ${req}`;
      issues.push({
        severity: f === 'wrong' ? 'error' : 'warning',
        kind: 'meaning',
        token: n.tok,
        message: f === 'wrong' ? `You marked “${ng}” as the ${role} of “${vg}” as a mistake.` : `${doer}; “${ng}” is ${describeNoun(lang, n.word)}.`,
        meaning: { key: markKey(v.word.id, role, n.word.id), verbId: v.word.id, nounId: n.word.id, role, marked: f === 'wrong' ? 'wrong' : undefined },
      });
    }
  }

  // 6. Adjectives: linked to the noun they agree with, anywhere in the clause.
  const adjRule = orderRule(syn, 'adjective');
  for (const a of ch.filter((c) => c.kind === 'adjective')) {
    roles.set(a.tok, 'modifier');
    const cats = posCategories(lang, posOf(lang, a.word)).filter((c) => !syn.adjectiveAgreesWith || syn.adjectiveAgreesWith.includes(c.id));
    const mismatches = (n: Choice) => cats.filter((c) => n.bundle[c.id] && a.bundle[c.id] !== n.bundle[c.id]);
    const sideOk = (n: Choice) => (syn.adjective === 'after' ? n.tok < a.tok : n.tok > a.tok);
    const dist = (n: Choice) => Math.abs(n.tok - a.tok);
    // Best noun: agrees, then on the usual side, then nearest.
    const ranked = [...nouns].sort((x, y) => mismatches(x).length - mismatches(y).length || Number(sideOk(y)) - Number(sideOk(x)) || dist(x) - dist(y));
    const head = ranked[0];
    if (!head) {
      issues.push({ severity: 'warning', token: a.tok, message: `“${words(a)}” describes something, but there's no noun here for it to go with.` });
      continue;
    }
    links.push({ from: a.tok, to: head.tok, type: 'modifier' });
    const mm = mismatches(head);
    if (mm.length) {
      const fixed = inflect(lang, a.word, { ...a.bundle, ...Object.fromEntries(mm.map((c) => [c.id, head.bundle[c.id]])) }, ctx);
      issues.push({
        severity: 'error',
        token: a.tok,
        message: `The adjective should agree with its noun in ${mm.map((c) => c.name.toLowerCase()).join(' and ')}.`,
        suggestion: spell(fixed.ipa, lang.orthography),
      });
    }
    const sev = orderSeverity(adjRule.strength);
    if (!sideOk(head) && sev)
      issues.push({ severity: sev, kind: 'order', token: a.tok, message: `In ${name}, adjectives ${adjRule.strength === 'always' ? 'come' : 'usually come'} ${syn.adjective} the noun they describe.` });
  }

  const hard = issues.reduce((t, x) => t + (x.severity === 'note' ? 0 : WEIGHT[x.severity]), 0) + penalty;
  const score = hard + issues.filter((x) => x.severity === 'note').length * WEIGHT.note;
  return { ch, issues, roles, links, score, hard };
}

function caseName(lang: LanguageDoc, m: Record<ID, ID>): string {
  return Object.entries(m)
    .map(([c, v]) => lang.grammar.categories.find((x) => x.id === c)?.values.find((x) => x.id === v)?.name.toLowerCase() ?? v)
    .join(' ');
}

/** A short description of how a clause was read, to tell readings apart. */
function describeParse(lang: LanguageDoc, toks: { text: string }[], p: Parse): string {
  const names: Partial<Record<TokenRole, string>> = { subject: 'subject', object: 'object', indirect: 'recipient', location: 'place', instrument: 'instrument', possessor: 'owner' };
  const parts: string[] = [];
  for (const c of p.ch) {
    const r = p.roles.get(c.tok);
    const link = p.links.find((l) => l.from === c.tok);
    if (r === 'modifier' && link) parts.push(`${toks[c.tok].text} → ${toks[link.to].text}`);
    else if (r === 'possessor' && link) parts.push(`${toks[c.tok].text} owns ${toks[link.to].text}`);
    else if (r && names[r]) parts.push(`${toks[c.tok].text} = ${names[r]}`);
  }
  const gl = p.ch.map((c) => glossLines(lang, toks[c.tok] as never, c.entry, c.word).gloss).join(' ');
  return (parts.join(', ') || 'no links') + ` (${gl})`;
}

const signature = (p: Parse) =>
  [...p.roles].map(([t, r]) => `${t}:${r}`).sort().join(',') + '|' + p.links.map((l) => `${l.from}>${l.to}:${l.type}`).sort().join(',') + '|' + p.ch.map((c) => c.entry.key + c.word.id).join(',');

/**
 * Check a sentence (or several) against the dictionary, the grammar and the syntax settings.
 * Words are linked by their forms (case, agreement), so free word order is understood.
 * `choices` picks a reading for a clause that can be read more than one way (clause index → option).
 */
export function checkSentence(lang: LanguageDoc, text: string, choices: Record<number, number> = {}): CheckResult {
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
        kind: 'unknown-word',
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
  const links: ParseLink[] = [];
  const ambiguities: Ambiguity[] = [];
  clauses
    .filter((c) => c.length)
    .forEach((cl, ci) => {
      const options: Choice[][] = cl.map((i) =>
        toks[i].readings.flatMap((e) => {
          const word = ctx.byId.get(e.wordId);
          if (!word) return [];
          const bundle = e.bundle ?? baseBundle(lang, posOf(lang, word));
          return [{ tok: i, entry: e, word, kind: kindOf(syn, word.posId), bundle }];
        }),
      );
      // Try combinations of readings (bounded); keep every best-scoring distinct reading.
      let best: Parse[] = [];
      let tried = 0;
      const walk = (k: number, acc: Choice[]) => {
        if (tried > 800) return;
        if (k === options.length) {
          tried++;
          const r = evaluate(lang, syn, ctx, acc);
          if (!best.length || r.hard < best[0].hard - 1e-9) best = [r];
          else if (Math.abs(r.hard - best[0].hard) < 1e-9 && !best.some((b) => signature(b) === signature(r))) best.push(r);
          return;
        }
        if (!options[k].length) return walk(k + 1, acc);
        for (const o of options[k]) walk(k + 1, [...acc, o]);
      };
      walk(0, []);
      if (!best.length) return;
      // Readings that differ only in a word's gloss (not in structure) count as one here; the
      // scratchpad lets the author pick a word's reading separately.
      best.sort((x, y) => x.score - y.score);
      const distinct: Parse[] = [];
      for (const b of best) {
        const sig = signature(b).split('|').slice(0, 2).join('|');
        if (!distinct.some((d) => signature(d).split('|').slice(0, 2).join('|') === sig)) distinct.push(b);
      }
      const pick = Math.min(Math.max(0, choices[ci] ?? 0), distinct.length - 1);
      const b = distinct[pick];
      if (distinct.length > 1) ambiguities.push({ clause: ci, options: distinct.slice(0, 6).map((d) => ({ summary: describeParse(lang, toks, d) })), chosen: pick });
      issues.push(...b.issues);
      links.push(...b.links);
      for (const c of b.ch) {
        chosen.set(c.tok, c);
        tokens[c.tok].role = b.roles.get(c.tok);
      }
    });

  const glossParts: string[] = [];
  toks.forEach((t, i) => {
    if (!t.text) return;
    const c = chosen.get(i) ?? (t.readings[0] ? { entry: t.readings[0], word: ctx.byId.get(t.readings[0].wordId)! } : undefined);
    const gl = glossLines(lang, t, c?.entry, c?.word);
    const bundle = c && 'bundle' in c ? (c as Choice).bundle : c?.entry.bundle;
    Object.assign(tokens[i], { wordId: c?.word?.id, kind: c?.word ? kindOf(syn, c.word.posId) : undefined, morphs: gl.morphs, gloss: gl.gloss, bundle });
    glossParts.push(gl.gloss);
  });
  return { ok: !issues.some((x) => x.severity === 'error'), tokens, issues, gloss: glossParts.join(' '), links, ambiguities };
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
    for (const so of p.switchOffs ?? []) {
      const when = Object.entries(so.when).filter(([, vs]) => vs?.length);
      const off = so.off.map((id) => g.categories.find((x) => x.id === id)?.name).filter(Boolean);
      if (!when.length || !off.length) continue;
      const what = when.map(([c, vs]) => vs.map((v) => g.categories.find((x) => x.id === c)?.values.find((x) => x.id === v)?.name ?? v).join(' or ')).join(', ');
      lines.push(`  - The ${what} form has no ${off.join(' or ').toLowerCase()}: one form, glossed without them.`);
    }
    for (const id of fixedCategoryIds(p)) {
      const c = g.categories.find((x) => x.id === id);
      if (c) lines.push(`  - Each ${p.name.toLowerCase()} has a fixed ${c.name.toLowerCase()} [${c.values.map((v) => `${v.name}=${v.abbr}`).join(', ')}]; it does not change, and words that agree with it copy it.`);
    }
  }
  const roleName = (r: ClauseRole) => {
    const m = syn.roleMarking[r];
    if (!m) return null;
    const parts = Object.entries(m).map(([c, v]) => g.categories.find((x) => x.id === c)?.values.find((x) => x.id === v)?.name ?? v);
    return `${r}: ${parts.join(', ')}`;
  };
  lines.push('', '## Syntax');
  const how = (w: 'clause' | 'adjective' | 'genitive') => ({ always: 'always', usually: 'usually', free: 'freely, any order' })[orderRule(syn, w).strength];
  lines.push(`- Word order: ${syn.wordOrder} (${how('clause')}). Adjectives come ${syn.adjective} the noun (${how('adjective')}). Possessors come ${syn.genitive} the noun (${how('genitive')}).`);
  if (syn.roleMarking.subject || syn.roleMarking.object) lines.push('- Roles come from case and agreement, not position: words that agree may stand apart.');
  const frames = lang.words.filter((w) => w.caseFrame && Object.keys(w.caseFrame).length);
  if (frames.length)
    lines.push(
      `- Verbs with their own cases: ${frames
        .slice(0, 40)
        .map((w) => `${spell(effectiveLemma(w, ctx), lang.orthography)} (${Object.entries(w.caseFrame!).map(([r, m]) => `${r} ${caseName(lang, m!)}`).join(', ')})`)
        .join('; ')}.`,
    );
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
