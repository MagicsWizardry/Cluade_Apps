/**
 * Phase 2: basic syntax. Builds simple clauses in the right word order with
 * the right case and agreement, and checks a sentence against the same
 * settings. This is what lets an AI choose words and structure while the
 * engine makes and checks every form.
 */
import { englishParticiple } from './english';
import { describeNoun, describeRequirement, fits, markKey, requirement, type MeaningRole } from './meanings';
import { bundleLabel, reduceBundle, effectiveLemma, fixedCategoryIds, fixedValues, inflect, lemmaContext, participleDef, posCategories, primaryGloss, type LemmaContext } from './morphology';
import { glossLines, glossText, type FormEntry } from './gloss';
import { spell } from './orthography';
import { searchDictionary } from './search';
import type { Bundle, Category, ClauseRole, ID, LanguageDoc, OrderStrength, PartOfSpeech, SentenceType, Syntax, Word } from './types';

// ------------------------------------------------------------------ settings

export type ResolvedSyntax = Syntax & {
  posMap: { noun: ID[]; verb?: ID; adjective?: ID; adverb?: ID; particle?: ID; adposition?: ID };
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
      adposition: pm.adposition ?? findPos(lang, /^(preposition|postposition|adposition|prep|postp|adp)$/i)[0]?.id,
    },
  };
}

/** Where participles go: their own setting, or where adjectives go. */
export const participleSide = (syn: Syntax): 'before' | 'after' => syn.participle ?? syn.adjective;

export type WordKind = 'noun' | 'verb' | 'adjective' | 'adverb' | 'particle' | 'adposition' | 'other';

export function kindOf(syn: ResolvedSyntax, posId: ID): WordKind {
  if (syn.posMap.noun.includes(posId)) return 'noun';
  if (posId === syn.posMap.verb) return 'verb';
  if (posId === syn.posMap.adjective) return 'adjective';
  if (posId === syn.posMap.adverb) return 'adverb';
  if (posId === syn.posMap.adposition) return 'adposition';
  if (posId === syn.posMap.particle) return 'particle';
  return 'other';
}

/** Like kindOf, but a word whose meanings take a case is a preposition whatever its part of speech. */
export function wordKind(syn: ResolvedSyntax, w: Word): WordKind {
  const k = kindOf(syn, w.posId);
  if ((k === 'other' || k === 'particle') && w.meanings.some((m) => m.governs && Object.keys(m.governs).length)) return 'adposition';
  return k;
}

/** The meanings of a preposition that take a case, with their index. */
export function governedCases(w: Word): { i: number; gloss: string; bundle: Record<ID, ID> }[] {
  return w.meanings.flatMap((m, i) => (m.governs && Object.keys(m.governs).length ? [{ i, gloss: m.gloss, bundle: m.governs }] : []));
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
  /** Prepositional phrases: the preposition, which of its meanings, and its noun. */
  adpositional?: { wordId: ID; meaning?: number; noun: PhraseSpec }[];
  negative?: boolean;
  mood?: 'statement' | 'question' | 'command';
  /** Use this order instead of the language's usual one (the generator varies it in freer languages). */
  order?: 'SOV' | 'SVO' | 'VSO' | 'VOS' | 'OVS' | 'OSV';
  adjective?: 'before' | 'after';
  participle?: 'before' | 'after';
  genitive?: 'before' | 'after';
}

export interface BuiltWord {
  wordId: ID;
  ipa: string;
  spelling: string;
  bundle: Bundle;
  role: ClauseRole | 'verb' | 'modifier' | 'adverb' | 'particle' | 'adposition' | 'complement';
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

function buildWord(lang: LanguageDoc, ctx: LemmaContext, w: Word, bundle: Bundle, role: BuiltWord['role'], errors?: string[], meaning?: number): BuiltWord {
  const b = completeBundle(lang, w, bundle);
  const f = inflect(lang, w, b, ctx);
  if (f.missing) errors?.push(`“${spell(w.lemma, lang.orthography)}” (${primaryGloss(w)}) has no ${bundleLabel(lang, b, 'name') || 'such'} form${f.gap ? `: ${f.gap}` : '.'}`);
  const tok = { text: spell(f.ipa, lang.orthography), trail: '', ipa: f.ipa, readings: [], unknownChars: [] };
  const entry: FormEntry = { wordId: w.id, ipa: f.ipa, bundle: b, key: '', morphemes: f.morphemes };
  const gl = glossLines(lang, tok, entry, w, meaning !== undefined ? w.meanings[meaning]?.gloss : undefined);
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

  const phrase = (p: PhraseSpec | undefined, role: ClauseRole | 'complement', marking?: Record<ID, ID>): { words: BuiltWord[]; bundle: Bundle } | null => {
    if (!p) return null;
    const w = get(p.wordId);
    if (!w) return null;
    const bundle = completeBundle(lang, w, { ...(p.bundle ?? {}), ...(marking ?? (role === 'complement' ? {} : syn.roleMarking[role]) ?? {}) });
    const head = buildWord(lang, ctx, w, bundle, role, errors);
    const mods = (ptcp: boolean) =>
      (p.modifiers ?? []).flatMap((m) => {
        const mw = get(m.wordId);
        return mw && !!mw.participleOf === ptcp ? [buildWord(lang, ctx, mw, agreeWith(lang, mw, bundle, m.bundle), 'modifier', errors)] : [];
      });
    const poss = p.possessor ? phrase(p.possessor, 'possessor') : null;
    const adjSide = spec.adjective ?? syn.adjective;
    const ptcpSide = spec.participle ?? syn.participle ?? adjSide;
    let words = adjSide === 'before' ? [...mods(false), head] : [head, ...mods(false)];
    words = ptcpSide === 'before' ? [...mods(true), ...words] : [...words, ...mods(true)];
    if (poss) words = (spec.genitive ?? syn.genitive) === 'before' ? [...poss.words, ...words] : [...words, ...poss.words];
    return { words, bundle };
  };

  const mood = spec.mood ?? 'statement';
  const subj = mood === 'command' && syn.command?.dropSubject !== false ? null : phrase(spec.subject, 'subject');
  const obj = phrase(spec.object, 'object');
  const ind = phrase(spec.indirect, 'indirect');
  const loc = phrase(spec.location, 'location');
  const ins = phrase(spec.instrument, 'instrument');
  // Prepositional phrases: the noun takes the case of the chosen meaning.
  const pps = (spec.adpositional ?? []).flatMap((pp) => {
    const aw = get(pp.wordId);
    if (!aw) return [];
    const cases = governedCases(aw);
    const m = cases.find((c) => c.i === pp.meaning) ?? cases[0];
    const np = phrase(pp.noun, 'complement', m?.bundle ?? {});
    const a = buildWord(lang, ctx, aw, {}, 'adposition', errors, m?.i ?? pp.meaning);
    if (!np) return [a];
    return syn.adposition === 'post' ? [...np.words, a] : [a, ...np.words];
  });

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
    ? [...(loc?.words ?? []), ...(ins?.words ?? []), ...pps, ...advs, ...verbWords]
    : [...verbWords, ...advs, ...(loc?.words ?? []), ...(ins?.words ?? []), ...pps];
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

export type TokenRole = ClauseRole | 'verb' | 'modifier' | 'adposition' | 'complement' | 'joiner' | 'standard';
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
  type: ClauseRole | 'modifier' | 'adposition' | 'clause' | 'comparison';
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
type Parse = { ch: Choice[]; issues: SentenceIssue[]; roles: Map<number, TokenRole>; links: ParseLink[]; score: number; hard: number; meanings: Map<number, number> };
/** The joining word that introduces a clause (its token and word), for clause rules. */
type Joiner = { tok: number; word: Word; text: string };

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
function evaluate(lang: LanguageDoc, syn: ResolvedSyntax, ctx: LemmaContext, ch: Choice[], joiner?: Joiner): Parse {
  const issues: SentenceIssue[] = [];
  const roles = new Map<number, TokenRole>();
  const links: ParseLink[] = [];
  const meanings = new Map<number, number>();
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

  // 0b. Prepositions take the nearest fitting noun on their side; that noun is theirs, not the verb's.
  const taken = new Set<number>();
  const ppSide = syn.adposition === 'post' ? -1 : 1;
  const sideNouns = (t: number, dir: number) => {
    const out: Choice[] = [];
    const ordered = [...ch].sort((a, b) => (a.tok - b.tok) * dir).filter((c) => (c.tok - t) * dir > 0);
    for (const c of ordered) {
      if (c.kind === 'verb' || c.kind === 'adposition') break;
      if (c.kind === 'noun' && !taken.has(c.tok)) out.push(c);
    }
    return out;
  };
  for (const a of ch.filter((c) => c.kind === 'adposition')) {
    roles.set(a.tok, 'adposition');
    const cases = governedCases(a.word);
    const cands = sideNouns(a.tok, ppSide);
    const fitting = cands.find((n) => cases.some((m) => matches(n.bundle, m.bundle)));
    const n = fitting ?? cands.find((x) => !matches(x.bundle, syn.roleMarking.possessor)) ?? cands[0];
    const aText = spell(a.entry.ipa, lang.orthography);
    if (!n) {
      issues.push({ severity: 'warning', token: a.tok, message: `“${aText}” has no noun ${ppSide > 0 ? 'after' : 'before'} it.` });
      continue;
    }
    taken.add(n.tok);
    roles.set(n.tok, 'complement');
    links.push({ from: n.tok, to: a.tok, type: 'adposition' });
    if (!cases.length) continue; // no cases set for this word yet: anything goes
    const m = cases.find((c) => matches(n.bundle, c.bundle));
    if (m) {
      meanings.set(a.tok, m.i);
      continue;
    }
    const names = [...new Set(cases.map((c) => caseName(lang, c.bundle)))];
    const fixed = inflect(lang, n.word, { ...n.bundle, ...cases[0].bundle }, ctx);
    issues.push({
      severity: 'error',
      token: n.tok,
      message: `“${aText}” takes the ${names.join(' or the ')}${cases.length > 1 ? ` (${cases.map((c) => `${c.gloss}: ${caseName(lang, c.bundle)}`).join('; ')})` : ''}.`,
      suggestion: spell(fixed.ipa, lang.orthography),
    });
  }
  // The standard of comparison ("than X"): with a word, like a preposition; with a case, when something is in the comparative.
  const cmp = syn.comparison;
  const comparatives = cmp?.degree && Object.keys(cmp.degree).length ? ch.filter((c) => (c.kind === 'adjective' || c.kind === 'adverb') && matches(c.bundle, cmp.degree)) : [];
  const standards: { n: Choice; than?: Choice }[] = [];
  if (cmp?.marking === 'word' && cmp.wordId) {
    for (const t of ch.filter((c) => c.word.id === cmp.wordId)) {
      roles.set(t.tok, 'joiner');
      const n = sideNouns(t.tok, ppSide)[0];
      if (!n) {
        issues.push({ severity: 'warning', token: t.tok, message: `“${spell(t.entry.ipa, lang.orthography)}” (than) has nothing to compare with ${ppSide > 0 ? 'after' : 'before'} it.` });
        continue;
      }
      taken.add(n.tok);
      standards.push({ n, than: t });
    }
  } else if (cmp?.marking === 'case' && cmp.case && comparatives.length) {
    const n = nouns.find((x) => !taken.has(x.tok) && matches(x.bundle, cmp.case));
    if (n) {
      taken.add(n.tok);
      standards.push({ n });
    }
  }
  for (const { n } of standards) roles.set(n.tok, 'standard');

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
  const possessors = nouns.filter((n) => !frameTaken.has(n.tok) && !taken.has(n.tok) && matches(n.bundle, syn.roleMarking.possessor));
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
    if (taken.has(n.tok)) continue;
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
    const side = a.word.participleOf ? participleSide(syn) : syn.adjective;
    const sideOk = (n: Choice) => (side === 'after' ? n.tok < a.tok : n.tok > a.tok);
    const dist = (n: Choice) => Math.abs(n.tok - a.tok);
    // Best noun: agrees, then on the usual side, then nearest.
    const pool = comparatives.includes(a) ? nouns.filter((n) => !standards.some((s) => s.n === n)) : nouns;
    const ranked = [...pool].sort((x, y) => mismatches(x).length - mismatches(y).length || Number(sideOk(y)) - Number(sideOk(x)) || dist(x) - dist(y));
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
        message: `The ${a.word.participleOf ? 'participle' : 'adjective'} should agree with its noun in ${mm.map((c) => c.name.toLowerCase()).join(' and ')}.`,
        suggestion: spell(fixed.ipa, lang.orthography),
      });
    }
    const sev = orderSeverity(adjRule.strength);
    if (!sideOk(head) && sev)
      issues.push({
        severity: sev,
        kind: 'order',
        token: a.tok,
        message: `In ${name}, ${a.word.participleOf ? 'participles' : 'adjectives'} ${adjRule.strength === 'always' ? 'come' : 'usually come'} ${a.word.participleOf ? participleSide(syn) : syn.adjective} the noun they describe.`,
      });
    // A participle's noun must make sense with its verb: "praising" needs someone who can praise,
    // "praised" something that can be praised.
    const pv = a.word.participleOf && ctx.byId.get(a.word.participleOf.verbId);
    const pd = pv && participleDef(lang, a.word);
    if (pv && pd) {
      const role: MeaningRole = pd.english === 'ing' ? 'subject' : 'object';
      const f = fits(lang, pv, role, head.word);
      if (f === 'mismatch' || f === 'wrong') {
        const req = describeRequirement(lang, requirement(pv, role));
        const ag = words(a);
        const ng = words(head);
        issues.push({
          severity: f === 'wrong' ? 'error' : 'warning',
          kind: 'meaning',
          token: a.tok,
          message:
            f === 'wrong'
              ? `You marked “${ng}” with “${ag}” as a mistake.`
              : `“${ag}” goes with something that can ${role === 'subject' ? primaryGloss(pv).replace(/^to\s+/i, '') : 'be ' + englishParticiple(primaryGloss(pv), 'ed')} (${req}); “${ng}” is ${describeNoun(lang, head.word)}.`,
          meaning: { key: markKey(pv.id, role, head.word.id), verbId: pv.id, nounId: head.word.id, role, marked: f === 'wrong' ? 'wrong' : undefined },
        });
      }
    }
  }

  // 7. Comparison: the standard links to the comparative; its case is checked.
  for (const { n, than } of standards) {
    const c = comparatives[0];
    links.push({ from: n.tok, to: (c ?? than)!.tok, type: 'comparison' });
    if (cmp?.marking !== 'word') continue;
    if (cmp.case && Object.keys(cmp.case).length) {
      if (!matches(n.bundle, cmp.case)) {
        const fixed = inflect(lang, n.word, { ...n.bundle, ...cmp.case }, ctx);
        issues.push({ severity: 'error', token: n.tok, message: `After “${spell(than!.entry.ipa, lang.orthography)}” (than), the noun is in the ${caseName(lang, cmp.case)}.`, suggestion: spell(fixed.ipa, lang.orthography) });
      }
      continue;
    }
    // Same case as the thing compared: the noun the comparative describes.
    const head = c && links.find((l) => l.from === c.tok && l.type === 'modifier');
    const compared = head && ch.find((x) => x.tok === head.to);
    if (!compared) continue;
    const caseCats = [...new Set(Object.values(syn.roleMarking).flatMap((m) => Object.keys(m ?? {})))];
    const diff = caseCats.filter((k) => compared.bundle[k] && n.bundle[k] && compared.bundle[k] !== n.bundle[k]);
    if (diff.length) {
      const want = Object.fromEntries(diff.map((k) => [k, compared.bundle[k]]));
      const fixed = inflect(lang, n.word, { ...n.bundle, ...want }, ctx);
      issues.push({
        severity: 'error',
        token: n.tok,
        message: `After “${spell(than!.entry.ipa, lang.orthography)}” (than), the noun takes the same case as “${spell(compared.entry.ipa, lang.orthography)}”: the ${caseName(lang, want)}.`,
        suggestion: spell(fixed.ipa, lang.orthography),
      });
    }
  }

  // 8. Clause rules: the joining word that introduces this clause may need a mood (cum + subjunctive).
  if (joiner) {
    roles.set(joiner.tok, 'joiner');
    const vb = verbs[0];
    if (vb) {
      links.push({ from: vb.tok, to: joiner.tok, type: 'clause' });
      const ms = joiner.word.meanings.map((m, i) => ({ i, m }));
      const fits = (needs: Record<ID, ID[]> | undefined) => Object.entries(needs ?? {}).every(([c, vs]) => !vs?.length || vb.bundle[c] === undefined || vs.includes(vb.bundle[c]));
      const ruled = ms.filter(({ m }) => m.clauseNeeds && Object.values(m.clauseNeeds).some((vs) => vs?.length));
      const ok = ruled.find(({ m }) => fits(m.clauseNeeds)) ?? ms.find(({ m }) => !ruled.some((r) => r.m === m));
      if (ok) {
        if (ruled.length) meanings.set(joiner.tok, ok.i);
      } else if (ruled.length) {
        const allowed = [...new Set(ruled.flatMap(({ m }) => Object.entries(m.clauseNeeds!).flatMap(([c, vs]) => vs.map((v) => caseName(lang, { [c]: v })))))];
        const first = Object.fromEntries(Object.entries(ruled[0].m.clauseNeeds!).filter(([, vs]) => vs?.length).map(([c, vs]) => [c, vs[0]]));
        const fixed = inflect(lang, vb.word, { ...vb.bundle, ...first }, ctx);
        issues.push({
          severity: 'error',
          token: vb.tok,
          kind: 'grammar',
          message: `“${joiner.text}” takes the ${allowed.join(' or the ')}${ruled.length > 1 ? ` (${ruled.map(({ m }) => `${m.gloss}: ${Object.entries(m.clauseNeeds!).flatMap(([c, vs]) => vs.map((v) => caseName(lang, { [c]: v }))).join(' or ')}`).join('; ')})` : ''}.`,
          suggestion: spell(fixed.ipa, lang.orthography),
        });
      }
    }
  }

  const hard = issues.reduce((t, x) => t + (x.severity === 'note' ? 0 : WEIGHT[x.severity]), 0) + penalty;
  const score = hard + issues.filter((x) => x.severity === 'note').length * WEIGHT.note;
  return { ch, issues, roles, links, score, hard, meanings };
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

  // Split into clauses at sentence punctuation, commas and connecting words. A joining word
  // introduces the clause after it (or, when joining words come last, the one before it).
  const all: { toks: number[]; joiner?: Joiner }[] = [{ toks: [] }];
  const cur = () => all[all.length - 1];
  toks.forEach((t, i) => {
    if (t.text && t.readings.length) {
      const conn = t.readings.find((r) => syn.connectorWordIds.includes(r.wordId));
      const cw = conn && ctx.byId.get(conn.wordId);
      if (cw) {
        const j: Joiner = { tok: i, word: cw, text: t.text };
        if (syn.joinerPosition === 'end') {
          if (cur().toks.length) cur().joiner ??= j;
          all.push({ toks: [] });
        } else all.push({ toks: [], joiner: j });
      } else cur().toks.push(i);
    }
    if (/[.!?;,:]/.test(t.trail)) all.push({ toks: [] });
  });
  const clauseList = all.filter((c) => c.toks.length);
  const clauses = clauseList.map((c) => c.toks);
  const meaningOf = new Map<number, number>();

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
          return [{ tok: i, entry: e, word, kind: wordKind(syn, word), bundle }];
        }),
      );
      // Try combinations of readings (bounded); keep every best-scoring distinct reading.
      let best: Parse[] = [];
      let tried = 0;
      const walk = (k: number, acc: Choice[]) => {
        if (tried > 800) return;
        if (k === options.length) {
          tried++;
          const r = evaluate(lang, syn, ctx, acc, clauseList[ci].joiner);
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
      for (const [t, m] of b.meanings) meaningOf.set(t, m);
      const j = clauseList[ci].joiner;
      if (j) tokens[j.tok].role = 'joiner';
    });

  const glossParts: string[] = [];
  toks.forEach((t, i) => {
    if (!t.text) return;
    const c = chosen.get(i) ?? (t.readings[0] ? { entry: t.readings[0], word: ctx.byId.get(t.readings[0].wordId)! } : undefined);
    const m = meaningOf.get(i);
    const gl = glossLines(lang, t, c?.entry, c?.word, m !== undefined ? c?.word?.meanings[m]?.gloss : undefined);
    const bundle = c && 'bundle' in c ? (c as Choice).bundle : c?.entry.bundle;
    Object.assign(tokens[i], { wordId: c?.word?.id, kind: c?.word ? wordKind(syn, c.word) : undefined, morphs: gl.morphs, gloss: gl.gloss, bundle });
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
    for (const d of p.participles ?? []) {
      const cls = g.classes.find((c) => c.id === d.declineAs);
      const op = d.op.type === 'infix' ? `infix “${d.op.affix}”` : `${d.op.type} “${d.op.affix ?? ''}”`;
      lines.push(
        `  - ${d.name[0].toUpperCase() + d.name.slice(1)} (${d.abbr}, English “-${d.english}”): the ${p.name.toLowerCase()} with ${op}${/\{X\}/.test(d.op.affix ?? '') ? ' ({X} = the conjugation’s vowel)' : ''}, declined like ${cls?.name ?? 'an adjective'}; it agrees with its noun like an adjective and comes ${participleSide(syn)} it.`,
      );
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
  const sp = (w: Word) => spell(effectiveLemma(w, ctx), lang.orthography);
  const preps = lang.words.filter((w) => wordKind(syn, w) === 'adposition');
  if (preps.length)
    lines.push(
      `- ${syn.adposition === 'post' ? 'Postpositions come after' : 'Prepositions come before'} their noun, which takes the case of the meaning: ${preps
        .slice(0, 60)
        .map((w) => {
          const cs = governedCases(w);
          return `${sp(w)} (${cs.length ? cs.map((c) => `${c.gloss} + ${caseName(lang, c.bundle)}`).join('; ') : primaryGloss(w)})`;
        })
        .join(', ')}.`,
    );
  const ruled = lang.words.filter((w) => syn.connectorWordIds.includes(w.id) && w.meanings.some((m) => m.clauseNeeds && Object.values(m.clauseNeeds).some((vs) => vs?.length)));
  if (ruled.length)
    lines.push(
      `- Joining words ${syn.joinerPosition === 'end' ? 'end' : 'start'} the clause they introduce. Its verb must be: ${ruled
        .map((w) => `${sp(w)} (${w.meanings.map((m) => `${m.gloss}: ${Object.entries(m.clauseNeeds ?? {}).flatMap(([c, vs]) => vs.map((v) => caseName(lang, { [c]: v }))).join(' or ') || 'any'}`).join('; ')})`)
        .join(', ')}.`,
    );
  const cmp = syn.comparison;
  if (cmp?.degree && Object.keys(cmp.degree).length) {
    const thanWord = cmp.wordId ? lang.words.find((w) => w.id === cmp.wordId) : undefined;
    lines.push(
      cmp.marking === 'word' && thanWord
        ? `- Comparison: ${caseName(lang, cmp.degree)} + “${sp(thanWord)}” (than) + a noun in ${cmp.case && Object.keys(cmp.case).length ? `the ${caseName(lang, cmp.case)}` : 'the same case as the thing compared'}.`
        : `- Comparison: ${caseName(lang, cmp.degree)}, and what it is compared with is in the ${cmp.case ? caseName(lang, cmp.case) : '…'}.`,
    );
  }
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
