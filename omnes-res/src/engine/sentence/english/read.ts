/**
 * Plain English → the clause readings the old builder takes, by way of a parsed tree.
 *
 * The parser says how the words hang together; the dictionary says what each of them is. Whatever nothing was made of
 * comes back in `left`, so a bad reading can be noticed and another tried (see choose.ts).
 *
 * The shapes made here (what counts as `rel`, what goes into a verb's `text`) are the ones `englishToConlangPlain` in
 * omnes-res/src/engine/translate.ts expects.
 */
import { isNumber, isSeveral } from '../numbers';
import {
  absoluteCase, asksHow, fixedValues, genderOf, isTimeWord, LEFT_TIRED, englishBases, englishLexicon, featuresFromEnglish, isCopula, knowsWhat, linkingOf, notForTranslation,
  participleDef, participleWording, primaryGloss, posBundles, pronounPos, resolveSyntax, SAYS, SEES_DOING, sentenceContext, valueMeans, verbFeatures, wordKind,
  type EnglishClauseReading, type EnglishInfinitive, type EnglishNoun, type EnglishParticipial, type ID, type LanguageDoc, type Lex, type Word,
} from '../engine';
import type { English, Limits, ParsedWord } from './model';
import { mend, type Node } from './mend';
import { thanks } from './opening';
import { tokenize } from './tokenize';

export interface TreeReading {
  clauses: EnglishClauseReading[];
  /** words of the sentence that nothing was made of, though the dictionary has them */
  left: string[];
  /** other signs that the tree is wrong */
  odd: { word: number; why: 'object' | 'kind' | 'role' | 'main'; not?: number }[];
  words: ParsedWord[];
  /** the same, with the parser's slips put right */
  tree?: Node[];
  /** what the dictionary has each word as */
  kinds: Lex['kind'][][];
}

/** what a verb said as a participle or a noun has with it: "wanting to see the queen", "thinking that she ran", "being good" */
export interface Under { infinitive?: EnglishInfinitive; clauses?: EnglishClauseReading[]; predicate?: EnglishClauseReading['predicate'] }
/** Verbs that also say what somebody or something is, but only with a describing word: "looked good", "pushed the door open" (the owner's choice). */
const LOOKS = /^(to )?(look|go|sound|feel|taste)$/i;
const PUSHES = /^(to )?(think|want|paint|push|hold)$/i;
/** the word's own setting first, then the defaults of Omnes Res, then these */
const linkOf = (w: Word): 'subject' | 'object' | undefined => {
  const means = (re: RegExp) => w.meanings.some((m) => re.test(m.gloss.trim()));
  return linkingOf(w) ?? (w.linking ? undefined : means(LOOKS) ? 'subject' : means(PUSHES) ? 'object' : undefined);
};
/** all of it in words, for what can't be said */
export function saidIn(u: Under): string[] {
  const of = (c: { nouns: EnglishNoun[]; predicate?: EnglishClauseReading['predicate']; infinitive?: EnglishInfinitive }): string[] => [...c.nouns.map((n) => n.text), ...(c.predicate ? [c.predicate.text] : []), ...(c.infinitive ? [c.infinitive.text, ...of(c.infinitive)] : [])];
  return [...of({ nouns: [], predicate: u.predicate, infinitive: u.infinitive }), ...(u.clauses ?? []).flatMap((c) => [...(c.joiner && c.joiner !== 'that' ? [c.joiner] : []), ...of(c), ...(c.verb ? [c.verb.text] : []), ...c.unknown])];
}
/** the first place of "not for the king but for the girl" */
export type PlacePair = EnglishNoun & { notHere?: boolean };
export type WithUnder = { under?: Under };
/** "a horse, not a house": what isn't so, said with the verb of the clause before */
export type Contrast = EnglishClauseReading & { contrast?: boolean };
/** "both good and old" */
export type Paired = NonNullable<EnglishClauseReading['predicate']> & { pairOpen?: 'both' | 'either' | 'neither' };
const PRON: Record<string, { person: 1 | 2 | 3; plural: boolean }> = {
  i: { person: 1, plural: false }, me: { person: 1, plural: false }, we: { person: 1, plural: true }, us: { person: 1, plural: true },
  you: { person: 2, plural: false }, he: { person: 3, plural: false }, him: { person: 3, plural: false }, she: { person: 3, plural: false },
  her: { person: 3, plural: false }, it: { person: 3, plural: false }, they: { person: 3, plural: true }, them: { person: 3, plural: true },
};
const POSS: Record<string, { person: 1 | 2 | 3; plural: boolean }> = {
  my: { person: 1, plural: false }, your: { person: 2, plural: false }, his: { person: 3, plural: false }, her: { person: 3, plural: false },
  its: { person: 3, plural: false }, our: { person: 1, plural: true }, their: { person: 3, plural: true },
};
const MINE: Record<string, string> = { mine: 'my', yours: 'your', hers: 'her', ours: 'our', theirs: 'their' };
const REFL = /^(myself|yourself|himself|herself|itself|ourselves|yourselves|themselves|oneself)$/;
const BE = new Set(['am', 'is', 'are', 'was', 'were', 'be', 'been', 'being']);
const HAVE = new Set(['have', 'has', 'had']);
const WH = /^(who|whom|whose|which|what|whoever|whomever|whatever|whichever|that)$/;
/** another meaning to look for when the dictionary has no word of its own */
const ALSO: Record<string, string[]> = {
  every: ['every', 'each', 'all'], each: ['each', 'every'], all: ['all', 'every'], some: ['some'], any: ['any'],
  everyone: ['everyone', 'everybody'], everybody: ['everybody', 'everyone'], everything: ['everything'], nobody: ['nobody', 'no one'], 'no one': ['no one', 'nobody'], nothing: ['nothing'],
  inside: ['inside', 'within', 'in'], outside: ['outside', 'out'], first: ['first', 'firstly', 'at first'], last: ['last', 'lastly'], ahead: ['ahead', 'forward'], onward: ['onward', 'onwards', 'forward'], 'a bit': ['a bit', 'a little'], 'a little': ['a little', 'a bit'],
  also: ['also', 'too', 'as well'], too: ['too', 'also', 'as well'], 'as well': ['as well', 'also', 'too'], then: ['then'], so: ['so'],
};
const FORM: Record<string, Lex['form'][]> = { VBD: ['past'], VBN: ['pp', 'past'], VBG: ['ing'], VBZ: ['third'], VB: ['base'], VBP: ['base'] };

interface Phrase { lex: Lex; toks: string[] }
interface Dictionary {
  /** meanings by the first English word */
  by: Map<string, Phrase[]>;
  syn: ReturnType<typeof resolveSyntax>;
  ctx: ReturnType<typeof sentenceContext>;
  prons: Set<string>;
  be: ID[];
  relative?: Word;
  question?: Word;
  no?: Word;
  /** a word for "than" can open a clause */
  than: boolean;
  /** "might have" can be said as "could have", and not as it stands */
  couldHave: boolean;
  /** the verb for "can" */
  can?: Word;
  /** the language has forms for "biggest" */
  superlative: boolean;
  /** the language has a case for "the king having come, …" */
  absolute: boolean;
}
const dictionaries = new WeakMap<LanguageDoc, Dictionary>();
const clean = (g: string) => g.replace(/^=|=$/g, '').replace(/\./g, ' ').trim().toLowerCase();

/** the verbs that go before their subject once a place is named: "Before him stood a man" */
const STANDS = /^(to )?(stand|lie|sit|hang|come|go|run|walk|rise|appear|live|wait|fall|be)( \(.*\))?$/i;
/** … and what isn't "in" its clause but something had or known: "the way he knew", "the day she remembered" */
const HAS_IT = /^(to )?(know|find|see|show|lose|take|like|love|hate|choose|remember|forget|want|have|spend|name|call|make|mean|pass|need|learn|miss|leave|reach|spend)( \(.*\))?$/i;
/** what somebody has another do */
const ORDERS = /^(to )?(order|command|tell|ask|want|force|allow|persuade|urge|teach|advise|beg|forbid|compel|permit|invite|warn|encourage|cause|get)( \(.*\))?$/i;
export function dictionaryOf(lang: LanguageDoc): Dictionary {
  let d = dictionaries.get(lang);
  if (d) return d;
  const syn = resolveSyntax(lang);
  const by = new Map<string, Phrase[]>();
  for (const lex of englishLexicon(lang, syn)) {
    const toks = lex.words.length === 1 && /^[a-z]+$/.test(lex.words[0]) ? lex.words : tokenize(lex.words.join(' ')).map((t) => t.text);
    if (!toks.length) continue;
    const list = by.get(toks[0]);
    if (list) list.push({ lex, toks }); else by.set(toks[0], [{ lex, toks }]);
  }
  const can = lang.words.find((x) => !notForTranslation(lang, x) && wordKind(syn, x) === 'verb' && x.meanings.some((m) => /^(to )?(can|be able to)$/i.test(clean(m.gloss))));
  const prons = new Set(pronounPos(lang).map((p) => p.id));
  d = {
    by, syn, prons, ctx: sentenceContext(lang),
    be: lang.words.filter((w) => !notForTranslation(lang, w) && wordKind(syn, w) === 'verb' && isCopula(w)).map((w) => w.id),
    superlative: lang.grammar.categories.some((c) => c.values.some((v) => valueMeans(c, v.id) === 'superlative')),
    than: !!syn.comparison?.wordId && syn.comparison.marking === 'word',
    can,
    couldHave: !!can && posBundles(lang, lang.grammar.partsOfSpeech.find((p) => p.id === can.posId)).some((b) => { const f = verbFeatures(lang, b, can); return f.aspect === 'perfect' && (f.mood === 'conditional' || (f.mood === 'subjunctive' && f.tense === 'past')); }),
    absolute: Object.keys(absoluteCase(lang, syn) ?? {}).length > 0,
    relative: lang.words.find((x) => x.special === 'relative'),
    question: lang.words.find((x) => x.special === 'question'),
    no: lang.words.find((x) => x.meanings.some((m) => /^(no|none)$/i.test(m.gloss.trim())) && describes(lang, syn, x)),
  };
  dictionaries.set(lang, d);
  return d;
}
const describes = (lang: LanguageDoc, syn: ReturnType<typeof resolveSyntax>, x: Word) =>
  !['verb', 'adposition', 'adverb'].includes(wordKind(syn, x)) && !syn.connectorWordIds.includes(x.id) && !/particle|interj|conj|adverb/i.test(lang.grammar.partsOfSpeech.find((p) => p.id === x.posId)?.name ?? '');

/** a word of the sentence, or several that the dictionary has as one ("get up", "in front of") */
interface Tok extends ParsedWord {
  i: number;
  /** in full and in small letters: "n't" is "not" */
  low: string;
  /** set by mend.ts: the part of what isn't so */
  role?: string;
  kids: number[];
  /** from the word itself */
  own: Lex[];
  /** the phrase it belongs to: its words, and what the dictionary has for them all */
  unit?: { from: number; to: number; head: number; lex: Lex[]; text: string };
}

export function readTree(lang: LanguageDoc, typed: string, english: English, limits?: Limits): TreeReading {
  const D = dictionaryOf(lang);
  const { syn, ctx } = D;
  const word = (id?: ID) => (id ? ctx.byId.get(id) : undefined);
  const source = thanks(typed).replace(/(\p{L})[’ʼ‘`´](?=\p{L})/gu, "$1'").replace(/([sS])’(?=\s)/gu, "$1'").replace(/[“”«»"‘’()[\]*_]/g, ' ').replace(/\s+/g, ' ').trim();
  const pieces = tokenize(source);
  if (!pieces.length) return { clauses: [], left: [], odd: [], words: [], kinds: [] };
  const words = english.parseWords(pieces.map((p) => p.text), pieces.map((p) => p.space), limits);
  const T: Tok[] = words.map((w, i) => ({ ...w, i, low: w.text.toLowerCase(), kids: [], own: [] }));
  const isPunct = (t?: Tok) => !t || !/[\p{L}\p{N}]/u.test(t.text);
  const question = /\?\s*$/.test(source);
  const used = new Set<number>();
  const use = (...is: number[]) => { for (const i of is) used.add(i); };
  const odd: TreeReading['odd'] = [];

  // ---------------------------------------------------------------- the words
  for (const t of T) {
    const h = T[t.head];
    if (t.low === "n't") t.low = 'not';
    else if (t.low === 'ca' && T[t.i + 1]?.low === "n't") t.low = 'can';
    else if (t.low === 'wo' && T[t.i + 1]?.low === "n't") t.low = 'will';
    else if (t.low === 'sha' && T[t.i + 1]?.low === "n't") t.low = 'shall';
    else if (t.low[0] === "'" && (t.tag !== 'POS' || /^aux/.test(t.dep))) {
      const v = BE.has(t.low) || t.dep === 'ROOT' ? t : h;
      t.low = ({ "'ll": 'will', "'re": 'are', "'m": 'am', "'ve": 'have', "'d": t.tag === 'MD' || /^VBP?$/.test(v.tag) ? 'would' : 'had', "'s": t.tag.startsWith('PRP') || T[t.i - 1]?.low === 'let' ? 'us' : t.dep === 'aux' && v.tag === 'VBN' ? 'has' : 'is' } as Record<string, string>)[t.low] ?? t.low;
    }
  }
  for (const t of T) if (t.head !== t.i) T[t.head].kids.push(t.i);
  // "the man the king sent fled": a past form taken for a participle, with a subject and no helper
  for (const t of T) if (t.tag === 'VBN' && /^(ROOT|ccomp|conj|relcl|advcl)$/.test(t.dep) && t.kids.some((k) => /^nsubj/.test(T[k].dep) && k < t.i) && !t.kids.some((k) => /^aux/.test(T[k].dep)) && !(t.dep === 'conj' && T[t.head].tag === 'VBN')) t.tag = 'VBD';
  // "did not run and sang"; "ran to the river and sang"
  for (const t of T) if (t.tag === 'VBN' && t.dep === 'conj' && /^VB[PD]?$/.test(T[t.head].tag) && !t.kids.some((k) => /^aux/.test(T[k].dep))) t.tag = 'VBD';
  const matches = (i: number, p: Phrase) => p.toks.every((x, k) => T[i + k]?.low === x);
  for (const t of T) {
    if (isPunct(t)) continue;
    t.own = (D.by.get(t.low) ?? []).filter((p) => p.toks.length === 1).map((p) => p.lex);
    if (!t.own.length) {
      // "buildings" from "building", when the dictionary has only that
      const bases = englishBases(t.low).filter((b) => b !== t.low);
      t.own = bases.flatMap((b) => (D.by.get(b) ?? []).filter((p) => p.toks.length === 1).map((p) => ({ ...p.lex, plural: p.lex.kind === 'noun' ? true : p.lex.plural, form: FORM[t.tag]?.[0] ?? p.lex.form })));
    }
  }
  const hangAll = () => { for (const t of T) t.kids = []; for (const t of T) if (t.head !== t.i) T[t.head].kids.push(t.i); };
  mend(T, {
    is: (i, kind) => T[i].own.some((l) => l.kind === kind),
    alone: (i) => { const ws = T[i].own.filter((l) => l.kind === 'verb').map((l) => word(l.wordId)); return ws.length > 0 && ws.every((w) => w?.valency === 'intransitive'); },
    person: (i) => { const ks = T[i].own.filter((l) => l.kind === 'noun').flatMap((l) => word(l.wordId)?.kinds ?? []); return ks.length ? ks.includes('person') : undefined; },
    says: (i) => T[i].own.some((l) => l.kind === 'verb' && SAYS.test(primaryGloss(word(l.wordId)!).trim())),
    stands: (i) => T[i].own.some((l) => l.kind === 'verb' && STANDS.test(primaryGloss(word(l.wordId)!).trim())),
    takesTo: (i) => T[i].own.some((l) => l.kind === 'verb' && /^(to )?(need|want|have|try|begin|start|like|love|hope|wish|refuse|learn|decide|continue|seem)( \(.*\))?$/i.test(primaryGloss(word(l.wordId)!).trim())),
    past: (i) => T[i].own.some((l) => l.kind === 'verb' && (l.form === 'past' || /ed$/.test(T[i].low)) && word(l.wordId)?.valency !== 'transitive'),
    done: (i) => T[i].own.some((l) => l.kind === 'verb' && /^(pp|past)$/.test(l.form ?? '')),
    orders: (i) => T[i].own.some((l) => l.kind === 'verb' && ORDERS.test(primaryGloss(word(l.wordId)!).trim())),
  }, question);
  hangAll();
  const verbish = (l: Lex) => l.kind === 'verb';
  for (let i = 0; i < T.length; i++) {
    if (isPunct(T[i])) continue;
    const hits = (D.by.get(T[i].low) ?? []).filter((p) => p.toks.length > 1 && matches(i, p));
    if (!hits.length) continue;
    const len = Math.max(...hits.map((p) => p.toks.length));
    const lex = hits.filter((p) => p.toks.length === len).map((p) => p.lex);
    const to = i + len - 1;
    const inside = (k: number) => k >= i && k <= to;
    const tops = T.slice(i, to + 1).filter((t) => !inside(t.head) || t.head === t.i);
    // "walked in the forest" isn't "walked in" + "the forest", unless "walk in" is said of something
    const last = T[to];
    if (lex.every(verbish) && last.kids.some((k) => !inside(k) && /^(pobj|pcomp)$/.test(T[k].dep)) && T[i].own.some(verbish) && lex.every((l) => word(l.wordId)?.valency === 'intransitive')) continue;
    // ("had to": the helper)
    if (tops.length > 1 && !tops.every((t) => t.head === tops[0].head || t.dep === 'prep' || t.dep === 'prt' || inside(t.head))) {
      // words that stand together by chance ("…the king all day")
      if (!lex.some((l) => l.kind !== 'noun' && l.kind !== 'verb' && l.kind !== 'adj')) continue;
    }
    const head = lex.every(verbish) ? i : tops[0].i;
    const unit = { from: i, to, head, lex, text: T.slice(i, to + 1).map((t) => t.low).join(' ') };
    for (let k = i; k <= to; k++) T[k].unit = unit;
    i = to;
  }
  // "twenty-three" with no word of its own: listed, never said by half of it ("three houses")
  for (let i = 0; i + 2 < T.length; i++) {
    if (T[i].unit || !isNumber(T[i].low) || !/^[-‐‑]$/.test(T[i + 1].text) || !isNumber(T[i + 2].low)) continue;
    const top = T[i].head === i + 2 ? i + 2 : T[i + 2].head === i ? i : i + 2;
    const unit = { from: i, to: i + 2, head: top, lex: [], text: `${T[i].low}-${T[i + 2].low}` };
    for (let k = i; k <= i + 2; k++) T[k].unit = unit;
  }
  // "more than happy", "more than two swords": the word itself, with "more than" listed
  const listed: string[] = [];
  for (let i = 0; i + 2 < T.length; i++) if (T[i].low === 'more' && T[i + 1].low === 'than' && !T[i].unit && (T[i + 2].tag === 'CD' || (/^(many|few|half|all)$/.test(T[i + 2].low)) || (/^(J|VBN)/.test(T[i + 2].tag) && BE.has(T[i - 1]?.low ?? '')))) { use(i, i + 1); listed.push('more than'); }
  for (let i = 0; i + 1 < T.length; i++) if (T[i].low === 'of' && T[i + 1].low === 'course' && !T[i].unit) { use(i, i + 1); listed.push('of course'); }
  const lexOf = (t: Tok) => (t.unit ? t.unit.lex : t.own);
  const spelled = (t: Tok) => (t.unit ? t.unit.text : t.low);
  const take = (t: Tok) => { if (t.unit) for (let k = t.unit.from; k <= t.unit.to; k++) use(k); else use(t.i); };
  /** what hangs on it, or on another word of its phrase */
  const kids = (t: Tok): Tok[] => (t.unit
    ? T.filter((x) => (x.i < t.unit!.from || x.i > t.unit!.to) && x.head >= t.unit!.from && x.head <= t.unit!.to && x.head !== x.i)
    : t.kids.map((k) => T[k]).filter((k) => !k.unit || k.unit !== t.unit));
  const isTime = (t: Tok) => lexOf(t).some((l) => { const x = l.kind === 'noun' ? word(l.wordId) : undefined; return !!x && isTimeWord(x); });
  const kid = (t: Tok, ...deps: string[]) => kids(t).find((k) => deps.includes(k.dep));
  const glossed = (test: (w: Word) => boolean, ...gs: string[]) => {
    for (const g of gs) {
      const w = lang.words.find((x) => !notForTranslation(lang, x) && test(x) && x.meanings.some((m) => clean(m.gloss) === g));
      if (w) return w;
    }
    return undefined;
  };
  const describing = (x: Word) => describes(lang, syn, x);
  const adverbial = (x: Word) => !['verb', 'noun', 'adjective', 'adposition'].includes(wordKind(syn, x));
  const pronWord = (...gs: string[]) => { for (const g of gs) { const w = lang.words.find((x) => D.prons.has(x.posId) && !x.special && x.meanings.some((m) => clean(m.gloss) === g)); if (w) return w; } return undefined; };
  const some = (t: Tok, kind: Lex['kind']) => lexOf(t).some((l) => l.kind === kind);
  const idsOf = (ls: Lex[]) => [...new Set(ls.map((l) => l.wordId!).filter(Boolean))];
  const participleFor = (verbIds: ID[], kind: 'ing' | 'ed', wording: 'plain' | 'having' | 'aboutTo' = 'plain') => {
    const all = ctx.participles.filter((p) => { const d = participleDef(lang, p); return !!d && verbIds.includes(p.participleOf!.verbId) && (d.kind ?? 'participle') === 'participle' && d.english === kind; });
    return all.find((p) => participleWording(participleDef(lang, p)!) === wording) ?? all[0];
  };
  const wordsAt = (ts: Tok[]) => ts.map((t) => t.low);

  let mighty = false;
  /** the verb a clause is built on: past its helpers, and past "has to", "is able to", "used to" */
  const collapse = (v0: Tok): { verb: Tok; hosts: Tok[]; aux: string[]; predicate?: Tok } => {
    let v = v0;
    const hosts = [v];
    const aux: string[] = [];
    for (;;) {
      for (const k of kids(v)) if (/^(aux|auxpass)$/.test(k.dep) || (k.dep === 'neg' && k.low === 'not')) { aux.push(k.low); use(k.i); }
      const x = kid(v, 'xcomp');
      const to = x && kids(x).some((k) => k.low === 'to' && k.dep === 'aux');
      const ownHaveTo = v.unit && /\bto$/.test(v.unit.text);
      if (x && to && !ownHaveTo && ((HAVE.has(v.low) && !kid(v, 'dobj', 'dative')) || (v.low === 'used' && !kid(v, 'dobj', 'prep')) || v.low === 'ought')) {
        aux.push(v.low);
        use(v.i);
        hosts.push(x);
        v = x;
        continue;
      }
      const able = BE.has(v.low) ? kid(v, 'acomp') : undefined;
      const ax = able?.low === 'able' ? kid(able, 'xcomp') : undefined;
      if (able && ax && !some(able, 'adj')) {
        aux.push(v.low, 'able');
        use(v.i, able.i);
        hosts.push(ax);
        v = ax;
        continue;
      }
      break;
    }
    if (D.couldHave && aux.includes('might') && aux.includes('have')) { aux[aux.indexOf('might')] = 'could'; mighty = true; }
    // "was tired", with a word for "tired" and none for "tire"
    if (/^VB[NG]$/.test(v.tag) && aux.some((a) => BE.has(a)) && !some(v, 'verb') && some(v, 'adj')) return { verb: v, hosts, aux, predicate: v };
    return { verb: v, hosts, aux };
  };

  const verbLex = (t: Tok): Lex[] => {
    // "took the sword up": the particle further on
    if (!t.unit) for (const p of kids(t).filter((k) => /^(prt|advmod|prep)$/.test(k.dep) && k.i > t.i && !(k.dep === 'prep' && kids(k).length))) {
      const far = (D.by.get(t.low) ?? []).filter((x) => x.lex.kind === 'verb' && x.toks.length === 2 && x.toks[1] === p.low).map((x) => x.lex);
      if (far.length) { use(p.i); return far; }
    }
    const all = lexOf(t).filter((l) => l.kind === 'verb');
    const forms = FORM[t.tag] ?? [];
    const right = all.filter((l) => forms.includes(l.form));
    return right.length ? right : all;
  };
  const formOf = (t: Tok, ls: Lex[], aux: string[]): Lex['form'] => {
    const f = FORM[t.tag]?.[0];
    if (f && (!ls.length || ls.some((l) => l.form === f || (f === 'pp' && l.form === 'past')))) return f;
    if (aux.some((a) => BE.has(a) || HAVE.has(a)) && !aux.includes('to')) return ls.find((l) => l.form === 'pp')?.form ?? ls[0]?.form ?? f;
    return ls[0]?.form ?? f ?? 'base';
  };

  // ---------------------------------------------------------------- one clause
  interface In {
    joiner?: string;
    /** the relative or question word that belongs to the clause around it */
    skip?: Set<number>;
    /** the helpers of the verb it goes on from ("can run and sing") */
    helpers?: string[];
    /** … which is a command: "Do not run and sing!" */
    command?: boolean;
    relative?: boolean;
    asked?: boolean;
  }
  /** clauses with a helper and no verb: "she would", "he could not", "the girl would have" */
  const alone = new Map<EnglishClauseReading, { word: string; not: boolean; have: boolean }>();
  type Out = { main: EnglishClauseReading; before: EnglishClauseReading[]; after: EnglishClauseReading[]; aux: string[] };
  const flat = (o: Out) => [...o.before, o.main, ...o.after];
  const lost = (c: EnglishClauseReading, t: Tok) => { if (!c.unknown.includes(spelled(t))) c.unknown.push(spelled(t)); take(t); };
  const say = (c: EnglishClauseReading, ...ws: string[]) => { (c.said ??= []).push(...ws); };
  const leftmost = (t: Tok): number => { let m = t.i; for (const k of t.kids) if (!isPunct(T[k])) m = Math.min(m, leftmost(T[k])); return m; };
  const rightmost = (t: Tok): number => { let m = t.i; for (const k of t.kids) if (!isPunct(T[k])) m = Math.max(m, rightmost(T[k])); return m; };
  const commaBefore = (i: number) => /^[,;:–—-]+$/.test(T[i - 1]?.text ?? '');
  /** the word that joins this verb or noun to the one before: "and" hangs on the first of them */
  const ccFor = (first: Tok, second: Tok): Tok | undefined => {
    let best: Tok | undefined = T[leftmost(second) - 1]?.dep === 'cc' && !used.has(leftmost(second) - 1) && leftmost(second) - 1 > first.i ? T[leftmost(second) - 1] : undefined;
    if (best) return best;
    for (const h of [second, first]) for (const k of kids(h)) if (k.dep === 'cc' && k.i < second.i && (h === second || k.i > first.i) && (!best || k.i > best.i)) best = k;
    if (best || isVerbTok(second)) return best;
    // "the boy, the girl and the king": before the last one
    const next = kids(second).find((k) => k.dep === 'conj' && k.dep === second.dep);
    return next ? ccFor(second, next) : undefined;
  };
  /** nothing of it can be built */
  const listAll = (c: EnglishClauseReading, t: Tok) => { for (let k = leftmost(t); k <= rightmost(t); k++) if (!isPunct(T[k])) { use(k); if (!c.unknown.includes(T[k].low)) c.unknown.push(T[k].low); } };
  const isVerbTok = (t: Tok) => /^(V|MD)/.test(t.tag);
  const hasTo = (t: Tok) => kids(t).some((k) => k.low === 'to' && k.dep === 'aux');
  const subjectOf = (t: Tok) => kid(t, 'nsubj', 'nsubjpass', 'expl', 'csubj');

  const clause = (v0: Tok, io: In = {}): Out => {
    const c: EnglishClauseReading = { nouns: [], unknown: [], ...(io.joiner ? { joiner: io.joiner } : {}), ...(io.asked ? { asked: true } : {}) };
    const parts: { at: number; clauses: EnglishClauseReading[] }[] = [];
    const add = (t: Tok, o: Out | EnglishClauseReading[]) => {
      const cs = Array.isArray(o) ? o : flat(o);
      const from = leftmost(t);
      if (cs[0] && from > 0 && commaBefore(from)) cs[0].afterComma = true;
      parts.push({ at: from, clauses: cs });
    };
    mighty = false;
    const known = used.has(v0.i);
    const { verb: v, hosts, aux, predicate } = collapse(v0);
    if (mighty) say(c, 'might');
    take(v);
    const all: Tok[] = [];
    let beMain = false;
    let firstOf = false;
    let ls: Lex[] = [];
    let w: Word | undefined;
    const bare = !isVerbTok(v) && !hosts.some(isVerbTok) && !aux.length && !subjectOf(v);
    if (bare && known) { for (const k of kids(v)) if (!used.has(k.i)) other(k); return finish(); }
    // "Not for the king.", "Why not the king?"
    if (v.head === v.i && v0 === v && !io.joiner && kids(v).every((k) => /^(neg|pobj|det|amod|poss|advmod|punct|prep)$/.test(k.dep)) && (/^(IN|TO)$/.test(v.tag) ? !!kid(v, 'pobj') : /^N/.test(v.tag) && kids(v).some((k) => k.low === 'not' && k.i < v.i))) {
      const not = kids(v).find((k) => k.low === 'not');
      if (not) { use(not.i); not.dep = 'skipped'; c.onlyHelper = { word: '', not: true }; }
      const first = kids(v).filter((k) => k.dep === 'advmod' && k.i < (not?.i ?? v.i));
      for (const k of first) { if (!adverb(c, k)) lost(c, k); k.dep = 'skipped'; }
      if (/^(IN|TO)$/.test(v.tag)) place(c, c.nouns, v, io); else noun(c, c.nouns, v, 'subject', io);
      return finish();
    }
    if (bare) {
      // no verb at all: "An old house."
      if (some(v, 'adj') && !some(v, 'noun') && v.tag[0] === 'J') c.lone = { ids: idsOf(lexOf(v).filter((l) => l.kind === 'adj')).slice(0, 1), text: spelled(v) };
      else if (/^(N|PRP|CD|DT|W|J)/.test(v.tag)) {
        // "To the house."
        const p = T[leftmost(v)];
        const to = p !== v && /^(IN|TO)$/.test(p.tag) && p.head === v.i && !kids(p).length;
        if (to) take(p);
        noun(c, c.nouns, v, to ? spelled(p) : 'subject', io);
      }
      else if (!adverb(c, v)) lost(c, v);
      for (const k of kids(v)) if (!used.has(k.i)) other(k);
      return finish();
    }

    // "… but the girl did not": a helper with no verb after it
    if (v.low === 'have' && aux.some((a) => /^(would|could|may|might|must|should)$/.test(a)) && !io.relative && !io.asked && subjectOf(v) && kids(v).every((k) => /^(nsubj|aux|neg|punct|advcl|cc|conj|mark)$/.test(k.dep))) alone.set(c, { word: aux.find((a) => a !== 'not')!, not: aux.includes('not'), have: true });
    if (/^(do|does|did|have|has|had|can|could|will|would|shall|should|must|may|might)$/.test(v.low) && !kids(v).some((k) => /^(dobj|attr|acomp|ccomp|xcomp|prep|oprd|dative)$/.test(k.dep)) && !aux.some((a) => a !== 'not') && !io.relative && !io.asked && subjectOf(v)) {
      c.onlyHelper = { word: v.low, not: aux.includes('not') || kids(v).some((k) => k.low === 'not') };
      alone.set(c, { ...c.onlyHelper, not: !!c.onlyHelper.not, have: false });
      for (const k of kids(v).sort((a, b) => a.i - b.i)) if (!used.has(k.i)) other(k);
      return finish();
    }

    // the verb
    beMain = BE.has(v.low) || (!isVerbTok(v) && !verbLex(v).length) || !!predicate;
    let negative = aux.includes('not') || hosts.some((h) => kids(h).some((k) => k.low === 'not' && k.dep !== 'conj' && (use(k.i), true)));
    // "cannot run and sing": the helpers and the "not" said once
    const s0 = subjectOf(v);
    // ("The boy can run, the girl sing": his "can" is hers too)
    const bareForm = !!s0 && /^VBP?$/.test(v.tag) && !/S$/.test(s0.tag) && !kid(s0, 'conj') && !/^(i|you|we|they)$/.test(s0.low) && lexOf(v).some((l) => l.form === 'base') && !lexOf(v).some((l) => l.form === 'past');
    if (!aux.length && io.helpers?.length && (!s0 || bareForm) && !(io.helpers[0] === 'do' && io.command)) {
      const f = v.tag;
      const h = io.helpers;
      const goes = h.some((a) => HAVE.has(a) || BE.has(a)) && !h.includes('to') ? /^VB[NDG]$/.test(f) && !(BE.has(h.filter((a) => a !== 'not')[0]) && f === 'VBD') : /^VBP?$/.test(f) || lexOf(v).some((l) => l.form === 'base');
      if (goes) { if (s0) c.leftOut = 'modal'; aux.push(...h); negative = h.includes('not'); if (negative || h.some((a) => HAVE.has(a) || BE.has(a) || a === 'to')) c.carried = true; }
    }
    if (beMain) {
      const said = predicate ? aux : [...aux, ...(BE.has(v.low) ? [v.low] : [])];
      const plain = said.filter((a) => a !== 'not');
      const perfect = said.includes('been') && said.some((a) => HAVE.has(a));
      c.verb = { wordIds: D.be, text: plain.join(' '), features: perfect ? featuresFromEnglish(said.filter((a) => a !== 'been'), 'pp') : featuresFromEnglish(said, 'base'), negative };
      if (predicate) c.predicate = adjective(c, predicate);
    } else {
      ls = verbLex(v);
      if (ls.length) {
        const plain = aux.filter((a) => a !== 'not');
        c.verb = { wordIds: idsOf(ls), text: [...plain, spelled(v)].join(' '), features: featuresFromEnglish(aux, formOf(v, ls, aux)), negative };
      } else {
        lost(c, v);
        if (lexOf(v).length) odd.push({ word: v.i, why: 'kind' });
      }
    }
    w = word(ls[0]?.wordId);
    // "I cut the bread"
    if (c.verb && !aux.length && !io.helpers?.length && /^(VBP|VBD|VB)$/.test(v.tag)) {
      const s = subjectOf(v);
      const all = lexOf(v).filter((l) => l.kind === 'verb');
      if (s && !/^(he|she|it)$/.test(s.low) && (PRON[s.low] || /S$/.test(s.tag)) && all.some((l) => l.form === 'base') && all.some((l) => l.form === 'past')) {
        c.tenseNote = `“${v.low}” could be present or past; read as present.`;
        c.verb.features = { ...featuresFromEnglish([], 'base') };
      }
    }
    // (hoisted: a clause with no verb of its own gets to what hangs on it before this line)
    function says(re: RegExp): boolean { return ls.some((l) => word(l.wordId)?.meanings.some((m) => re.test(m.gloss.trim()))); }

    function infinitive(x: Tok, text?: string): EnglishInfinitive {
      // "wants to be able to climb": "can", as in "is able to climb"
      const able = x.low === 'be' && D.can ? kid(x, 'acomp') : undefined;
      const climb = able?.low === 'able' ? kids(able).find((y) => hasTo(y)) : undefined;
      if (climb && kids(x).every((y) => y === able || /^(aux|punct)$/.test(y.dep))) { take(x); use(...kids(x).filter((y) => y !== able).map((y) => y.i), able!.i); return infinitive(climb, `to be able to ${spelled(climb)}`); }
      const inner = clause(x, { skip: io.skip });
      const m = inner.main;
      const ids = m.verb?.wordIds ?? [];
      const passive = m.verb?.features.voice === 'passive';
      c.unknown.push(...m.unknown);
      if (m.said) say(c, ...m.said);
      if (m.adverbs) (c.adverbs ??= []).push(...m.adverbs);
      for (const extra of [...inner.before, ...inner.after]) parts.push({ at: x.i, clauses: [extra] });
      const surface = x.tag === 'VBG' ? (D.by.get(x.low)?.length ? [...D.by.values()].flat().find((p) => p.lex.form === 'base' && p.lex.kind === 'verb' && p.lex.wordId === ids[0])?.lex.words.join(' ') : undefined) ?? spelled(x) : spelled(x);
      return {
        wordIds: ids, text: text ?? `to ${passive ? 'be ' : ''}${surface}`,
        nouns: forTo(x) ? m.nouns : m.nouns.map((n) => (n.rel === 'subject' ? { ...n, rel: 'object' } : n)),
        ...(m.predicate ? { predicate: m.predicate } : {}), ...(m.verb?.negative ? { negative: true } : {}), ...(passive ? { passive: true } : {}), ...(m.infinitive ? { infinitive: m.infinitive } : {}),
      };
    }
    function participial(x: Tok): EnglishParticipial { return asides(c, x); }
    function described(k: Tok): EnglishParticipial {
      const h: EnglishClauseReading = { nouns: [], unknown: [] };
      const and = kids(k).find((x) => x.dep === 'conj' && x.tag[0] === 'J' && some(x, 'adj'));
      if (and) { const cc = ccFor(k, and); if (cc) use(cc.i); and.dep = 'skipped'; }
      const p = adjective(h, k);
      if (h.said) say(c, ...h.said);
      return { wordId: p?.wordIds[0], text: spelled(k), nouns: h.nouns, adverbs: h.adverbs, unknown: h.unknown, ...(and ? { more: described(and) } : {}) };
    }
    function predicateNoun(k: Tok): void {
      const list: EnglishNoun[] = [];
      noun(c, list, k, 'subjectComplement', io);
      const [n] = list;
      if (!n) return;
      if (list.length === 1 && !n.owner && !n.relative && !n.pronWord && !n.pronoun && !n.ofNoun && !n.beside) c.predicate = { wordIds: n.wordIds, text: n.text, kind: 'noun', plural: n.plural, ...(n.adjIds?.length ? { adjIds: n.adjIds } : {}), ...(n.pronMods?.length ? { pronMods: n.pronMods } : {}) };
      else c.nouns.push(...list);
    }

    function hang(inf: EnglishInfinitive): void {
      // (no word for the verb: what it was done to stays, to be built or listed)
      if (!inf.wordIds.length) { c.nouns.push(...inf.nouns); return; }
      if (!c.infinitive) c.infinitive = inf;
      else { let at = c.infinitive; while (at.infinitive) at = at.infinitive; at.infinitive = inf; }
    }
    /** one thing that hangs on the verb */
    function other(k: Tok): void {
      if (io.skip?.has(k.i) && !kids(k).length) { use(k.i); return; }
      if (/^(npadvmod|dep|vocative|ccomp|advcl|appos|nsubj|dobj)$/.test(k.dep) && besideIt(k)) return;
      switch (k.dep) {
        case 'mark':
          // "For the boy ran": it joins the sentence to the one before
          if (v0.head === v0.i && !c.joiner && !io.joiner && k.i < v.i && !/^(to|that)$/.test(k.low)) c.joiner = spelled(k);
          take(k);
          return;
        case 'punct': case 'aux': case 'auxpass': use(k.i); return;
        case 'echo': say(c, k.low); use(k.i); return;
        case 'neg':
          if (k.low === 'not') { use(k.i); return; }
          if (!adverb(c, k)) lost(c, k);
          return;
        case 'expl':
          if (k.low === 'there') { c.there = true; use(k.i); return; }
          noun(c, c.nouns, k, 'subject', io);
          return;
        case 'nsubj': case 'nsubjpass':
          if (v.low === 'let' && /^(us|'s)$/.test(k.low)) { use(k.i); return; }
          {
            // "Not the boy but the girl ran"
            const first = all.find((x) => x !== k && x.i < k.i && x.dep === k.dep && kids(x).some((y) => y.dep === 'cc') && !kids(x).some((y) => y.dep === 'conj'));
            const cc = first && kid(first, 'cc');
            const first0 = all.find((x) => x !== k && x.i < k.i && x.dep === k.dep && !called(x));
            const n0 = c.nouns.length;
            noun(c, c.nouns, k, !c.there && called(k) ? 'vocative' : 'subject', io);
            const n = c.nouns[n0];
            // (two that can't both be it: "ran the house", read as "the boy, the house ran")
            if (!cc && first0 && n?.rel === 'subject' && !WH.test(k.low) && !WH.test(first0.low)) odd.push({ word: k.i, why: 'role' });
            if (cc && n && n0) { use(cc.i); n.joined = true; if (cc.low !== 'and') n.joinedBy = cc.low as 'but'; }
          }
          return;
        case 'dobj': case 'obj': case 'dative': case 'iobj':
          if (/^(IN|TO)$/.test(k.tag)) { place(c, c.nouns, k, io); return; }
          noun(c, c.nouns, k, 'object', io);
          return;
        case 'attr': case 'acomp':
          if (c.there) { noun(c, c.nouns, k, 'subject', io); return; }
          if (isVerbTok(k) && !some(k, 'adj') && !some(k, 'noun') && kids(k).length) { other({ ...k, dep: 'xcomp' }); return; }
          if (describesAlone(k)) c.predicate = adjective(c, k);
          else if (beMain && !c.predicate) predicateNoun(k);
          else noun(c, c.nouns, k, k.dep === 'attr' && w && linkingOf(w) === 'subject' ? 'subjectComplement' : 'object', io);
          return;
        case 'oprd':
          if (describesAlone(k)) { if (kid(v, 'dobj') || aux.some((a) => BE.has(a))) c.objectPredicate = adjective(c, k); else c.predicate = adjective(c, k); }
          else noun(c, c.nouns, k, 'object', io);
          return;
        case 'prep': case 'agent': {
          const n0 = c.nouns.length;
          place(c, c.nouns, k, io);
          // "through the river, through the forest and to the house"
          const b = c.nouns[n0 - 1];
          if (c.nouns[n0] && b && commaBefore(k.i) && kid(k, 'conj') && !['subject', 'object', 'vocative', 'subjectComplement', 'of'].includes(b.rel) && !b.pronWord) c.nouns[n0].comma = true;
          return;
        }
        case 'prt': case 'advmod':
          if (io.asked && !c.askAdv && /^(why|where|how|when)$/.test(k.low)) {
            const q = askWord(k.low);
            if (q) { c.askAdv = q.id; say(c, k.low); take(k); return; }
          }
          // "So she went": it joins, where the dictionary has it as a joining word
          if (/^(so|then|yet)$/.test(k.low) && !c.joiner && !io.relative && k.i === leftmost(v0) && lexOf(k).some((l) => l.kind === 'joiner')) { c.joiner = k.low; take(k); return; }
          // "If he came, then she sang"
          if (k.low === 'then' && v0.head === v0.i && k.i <= leftmost(v0) + rightmost(v0) && kids(v0).some((x) => x.dep === 'advcl' && x.i < v0.i && kids(x).some((y) => y.low === 'if')) && !lexOf(k).length) { use(k.i); return; }
          if (/^(neither|either|both)$/.test(k.low)) { c.verbPair = k.low as 'both'; use(k.i); return; }
          // "was but a gift": "only"
          if (k.low === 'but') { const only = beMain && !negative ? glossed(adverbial, 'only', 'just') : undefined; use(k.i); if (only) { (c.adverbs ??= []).push(only.id); say(c, 'but'); } else c.unknown.push('but'); return; }
          if (k.low === 'more' && !lexOf(k).some((l) => l.kind === 'other') && some(k, 'adj')) { noun(c, c.nouns, k, k.i < v.i && !subjectOf(v) ? 'subject' : 'object', io); return; }
          // "ran home", where "home" is only a thing
          if (k.low === 'home' && !lexOf(k).some((l) => l.kind === 'other') && some(k, 'noun')) { noun(c, c.nouns, k, beMain ? 'at' : 'to', io); return; }
          // "sounded sad", with "sad" taken for an adverb
          if (k.tag === 'JJ' && k.i > v.i && w && !beMain && !c.predicate && !c.objectPredicate && some(k, 'adj') && !lexOf(k).some((l) => l.kind === 'other')) {
            if (linkOf(w) === 'subject') { c.predicate = adjective(c, k); return; }
            if (linkOf(w) === 'object' && c.verb?.features.voice === 'passive') { c.objectPredicate = adjective(c, k); return; }
          }
          if (adverb(c, k)) return;
          // "The girl came first": she is the first
          if (/^(first|second|third|last|alone)$/.test(k.low) && some(k, 'adj') && k.i > v.i && !kids(k).length && !beMain && subjectOf(v) && c.verb?.features.voice !== 'passive' && !c.predicate && !kid(v, 'dobj', 'acomp', 'attr', 'oprd')) { c.predicate = adjective(c, k); firstOf = true; return; }
          lost(c, k);
          return;

        case 'contrast': contrast(k); return;
        case 'listed': listAll(c, k); return;
        case 'preconj':
          if (/^(neither|either|both)$/.test(k.low)) { if (k.i < (subjectOf(v)?.i ?? -1)) c.clausePair = k.low as 'both'; else c.verbPair = k.low as 'both'; use(k.i); } else lost(c, k);
          return;
        case 'npadvmod': case 'tmod':
          // "Thank you two"
          if (k.tag === 'CD' && !kids(k).length && T[k.i - 1]?.low === 'you') { const y = c.nouns.find((n) => n.pronoun?.person === 2); if (y) { y.pronoun = { ...y.pronoun!, plural: true }; y.plural = true; const two = lexOf(k).find((l) => l.kind === 'adj'); if (two) { y.pronMods = [...(y.pronMods ?? []), two.wordId!]; take(k); return; } } lost(c, k); return; }
          // "The ships left, one after another"
          if (k.tag === 'CD' && kids(k).some((x) => x.dep === 'prep' && /^(after|by)$/.test(x.low) && /^(another|one|two|three)$/.test(kid(x, 'pobj')?.low ?? ''))) { listAll(c, k); return; }
          if (called(k)) { noun(c, c.nouns, k, 'vocative', io); return; }
          if (REFL.test(k.low)) { const s = c.nouns.find((n) => n.rel === 'subject'); const own = emphatic(); if (own && s) s.pronMods = [...(s.pronMods ?? []), own.id]; else c.unknown.push(k.low); use(k.i); return; }
          if (!some(k, 'noun') && adverb(c, k)) return;
          {
            // (as the old reader has it: "every night" is when, "all night" how long, anything else as it stands)
            const m = kids(k).map((x) => x.low);
            const when = m.some((x) => /^(every|each|one)$/.test(x)) && isTime(k) && Object.keys(syn.roleMarking.instrument ?? {}).length > 0;
            // ("saw her many times", "ran three days": how often and how long, also with no word for "for")
            const long = Object.keys(syn.roleMarking.object ?? {}).length > 0 && /S$/.test(k.tag) && kids(k).some((x) => x.tag === 'CD' || /^(many|several|few|some)$/.test(x.low)) && (isTime(k) || k.low === 'times');
            noun(c, c.nouns, k, when ? 'on' : long || m.includes('all') || m.includes('whole') ? 'for' : 'object', io);
          }
          return;
        case 'intj': case 'vocative': {
          if (some(k, 'noun') && called(k)) { noun(c, c.nouns, k, 'vocative', io); return; }
          // "Understand, I have no reason"
          if (lexOf(k).length && lexOf(k).every((l) => l.kind === 'verb' && l.form === 'base') && commaBefore(rightmost(k) + 2)) { k.tag = 'VB'; add(k, clause(k)); return; }
          if (!adverb(c, k)) lost(c, k);
          return;
        }
        case 'cc': {
          if (k.i > v.i && kids(v).some((x) => x.dep === 'conj' && x.i > k.i)) return;
          if (kids(v).some((x) => x.dep === 'conj' && x.i > k.i && k.i > v.i)) return;
          if (k.i > v.i) return;
          use(k.i);
          if (k.i < v.i && !c.joiner) c.joiner = k.low;
          else if (k.i < v.i) c.lead = k.low;
          return;
        }
        case 'float': {
          // "The boys both ran"
          if (k.low === 'both' && kids(v).some((x) => x.dep === 'conj' && x.i > k.i)) { c.verbPair = 'both'; use(k.i); return; }
          const s = c.nouns.filter((n) => n.rel === 'subject');
          if (k.low === 'both' && s.length > 1) { c.verbPair = 'both'; use(k.i); return; }
          const x = glossed(describing, ...(ALSO[k.low] ?? [k.low]));
          use(k.i);
          if (!x || !s.length) { c.unknown.push(k.low); return; }
          if (k.low === 'all') say(c, 'all');
          if (s[0].pronoun && k.low === 'both') c.nouns.splice(c.nouns.indexOf(s[0]), 1, { wordIds: [x.id], text: 'both', plural: true, rel: 'subject', pronWord: { wordId: x.id, kind: 'indefinite' }, gen: 'm' });
          else s[0].pronMods = [...(s[0].pronMods ?? []), x.id];
          return;
        }
        case 'half': {
          const cc = kid(k, 'cc');
          if (cc) use(cc.i);
          if (isVerbTok(k)) { add(k, clause(k, { joiner: cc?.low })); return; }
          // "…, the king the mountain"
          const its = kid(k, 'its')!;
          its.dep = 'skipped';
          const h: EnglishClauseReading = { nouns: [], unknown: [], ...(cc ? { joiner: cc.low } : {}) };
          noun(h, h.nouns, k, 'subject', {});
          if (/^(IN|TO)$/.test(its.tag)) place(h, h.nouns, its, {}); else noun(h, h.nouns, its, 'subject', {});
          add(k, [h]);
          return;
        }
        case 'more': {
          // "… and the girl a book": the verb is said again, or left out where the language can
          const cc = kid(k, 'cc');
          if (cc) use(cc.i);
          const its = kid(k, 'its')!;
          its.dep = 'skipped';
          const h: EnglishClauseReading = { nouns: [], unknown: [], joiner: cc?.low ?? 'and', ...(c.verb ? { verb: { ...c.verb, features: { ...c.verb.features } }, verbCopied: true, leftOut: 'verb' as const } : {}) };
          noun(h, h.nouns, k, 'object', {});
          noun(h, h.nouns, its, 'object', {});
          add(k, [h]);
          return;
        }
        case 'xcomp': complement(k); return;
        case 'ccomp': case 'csubj': case 'csubjpass': content(k); return;
        case 'advcl': aside(k); return;
        case 'conj': another(k); return;
        case 'parataxis': add(k, clause(k)); return;
        case 'relcl': {
          // "The boy came, which was good": "… and that was good"
          const which = [k, ...kids(k)].flatMap(kids).concat(kids(k)).find((x) => x.low === 'which');
          if (which) { which.low = 'that'; which.tag = 'DT'; }
          add(k, clause(k, { joiner: 'and' }));
          return;
        }
        case 'acl': if (isVerbTok(k)) { complement(k); return; } break;
      }
      if (isPunct(k)) return;
      if (isVerbTok(k) && kids(k).length) { add(k, clause(k)); return; }
      if (some(k, 'noun') && called(k)) { noun(c, c.nouns, k, 'vocative', io); return; }
      if (adverb(c, k)) return;
      if (some(k, 'noun')) { odd.push({ word: k.i, why: isVerbTok(k) ? 'kind' : 'role' }); noun(c, c.nouns, k, 'object', io); return; }
      if (lexOf(k).length) odd.push({ word: k.i, why: 'kind' });
      lost(c, k);
    }
    /** "a horse, not a house", "of the king, not of the queen" */
    function contrast(k: Tok): void {
      const from = leftmost(k), not = T[from].low === 'not' ? T[from] : T[from - 1];
      const as = k.role ?? 'object';
      not.dep = 'skipped';
      use(not.i);
      if (as === 'pair') {
        const n0 = c.nouns.length;
        place(c, c.nouns, k, io);
        const [n, second] = c.nouns.slice(n0).filter((x) => x === c.nouns[n0] || x.placeJoin || x.joined);
        if (k.low === 'of' && beMain && c.predicate?.kind === 'adj') for (const x of c.nouns.slice(n0)) if (x === n || x.placeJoin) x.ofAdj = true;
        if (!n || !second) c.unknown.push('not'); else if (second.joined) n.pairOpen = 'not'; else (n as PlacePair).notHere = true;
        return;
      }
      if (!c.verb || as === 'none') { c.unknown.push('not'); listAll(c, k); return; }
      const h: Contrast = { nouns: [], unknown: [], contrast: true, verb: { ...c.verb, features: { ...c.verb.features }, negative: true } };
      if (as === 'prep') place(h, h.nouns, k, io);
      else if (beMain && as === 'object') {
        if (describesAlone(k)) h.predicate = adjective(h, k);
        else noun(h, h.nouns, k, 'subjectComplement', io);
      } else noun(h, h.nouns, k, as, io);
      if (!h.nouns.length && !h.predicate) { c.unknown.push('not', ...h.unknown); return; }
      add(k, [h]);
    }
    /** "He stood by the window, his hand on the sword", "…, his face white with fear": a clause of its own, with nothing for "is" */
    function besideIt(k: Tok): boolean {
      const from = leftmost(k);
      if (k.i < v.i || !commaBefore(from) || kids(k).some((x) => /^(aux|cop|mark|cc|conj)/.test(x.dep))) return false;
      const own = (n: Tok) => kids(n).some((x) => x.dep === 'poss' && /^(my|your|his|her|its|our|their)$/.test(x.low));
      const s = k.tag[0] === 'J' && some(k, 'adj') ? kid(k, 'nsubj', 'npadvmod') : k;
      if (!s || !/^N/.test(s.tag) || !own(s) || !some(s, 'noun')) return false;
      if (s === k && !kids(k).some((x) => x.dep === 'prep' && x.i === k.i + 1 && !/^of$/.test(x.low) && kid(x, 'pobj'))) return false;
      const h: EnglishClauseReading = { nouns: [], unknown: [], afterComma: true };
      if (s !== k) {
        s.dep = 'skipped';
        noun(h, h.nouns, s, 'subject', {});
        h.predicate = adjective(h, k);
        if (h.predicate) h.lone = { ids: h.predicate.wordIds, text: h.predicate.text };
      } else noun(h, h.nouns, k, 'subject', {});
      add(k, [h]);
      return true;
    }
    /** "Boy, run!", "I see you, king." */
    function called(k: Tok): boolean {
      if (!(/^N/.test(k.tag) || (some(k, 'noun') && /^(UH|JJ|VB|VBP)$/.test(k.tag))) || kids(k).some((x) => x.dep === 'det' || (x.dep === 'poss' && !/^(my|our)$/.test(x.low)))) return false;
      const a = leftmost(k), b = rightmost(k);
      const after = T[b + 1], before = T[a - 1];
      if (!(a === 0 || (before && isPunct(before))) || !(after && isPunct(after))) return false;
      if (a === 0 && after.text !== ',' && after.text !== '!') return false;
      return k.dep !== 'nsubj' || kids(v).some((x) => x !== k && x.dep === 'nsubj') || /^VBP?$/.test(v.tag);
    }
    /** "wants to see", "is ready to run", "stopped singing", "came running" */
    function complement(k: Tok): void {
      const to = hasTo(k);
      if (!isVerbTok(k) && !to) {
        // "made the boy good", "seems good"
        if (describesAlone(k)) { if (kid(k, 'nsubj')) { noun(c, c.nouns, kid(k, 'nsubj')!, 'object', io); c.objectPredicate = adjective(c, k); } else if (kid(v, 'dobj')) c.objectPredicate = adjective(c, k); else c.predicate = adjective(c, k); }
        else { const s = kid(k, 'nsubj'); if (s) noun(c, c.nouns, s, 'object', io); noun(c, c.nouns, k, 'object', io); }
        return;
      }
      if (/^VB[GN]$/.test(k.tag) && !to && (k.tag === 'VBG' || kid(k, 'nsubj', 'nsubjpass'))) {
        const o = kid(k, 'nsubj', 'nsubjpass') ?? (kid(v, 'dobj') && says(SEES_DOING) ? kid(v, 'dobj') : undefined);
        if (o && o.head === k.i) {
          // "saw the boy running"
          noun(c, c.nouns, o, 'object', { ...io });
          const n = c.nouns.filter((x) => x.rel === 'object').pop();
          o.dep = 'skipped';
          if (n) c.nouns.push(...doing(c, n, k));
          return;
        }
        if (!beMain && ING_AFTER.test(primary(w)) || (w && w.complement?.type === 'infinitive')) { hang(infinitive(k)); return; }
        if (!c.participial) { c.participial = participial(k); return; }
      }
      if (k.tag === 'VBN' && !to && !c.participial) { c.participial = participial(k); return; }
      hang(infinitive(k));
    }
    /** "said that the girl ran", "asked who came", "helped the girl find it", "To sing is good" */
    function content(k: Tok): void {
      const s = kid(k, 'nsubj', 'nsubjpass');
      const to = hasTo(k);
      const early = k.i < v.i;
      const wh = asksIn(k);
      if (/^csubj/.test(k.dep) && (to || (k.tag === 'VBG' && !s)) && !wh) { c.infSubject = infinitive(k, to ? undefined : `to ${spelled(k)}`); return; }
      if (v.low === 'let' && s && /^(us|'s)$/.test(s.low)) return;
      if (!to && !isVerbTok(k) && !kids(k).some((x) => /^(aux|cop|mark)/.test(x.dep)) && s) { complement(k); return; }
      const finite = /^(VBD|VBZ|VBP|MD)$/.test(k.tag) || kids(k).some((x) => /^aux/.test(x.dep) && x.low !== 'to') || (BE.has(k.low) && (!!s || !/^VB[GN]$/.test(k.tag)));
      // "ordered the soldiers to leave", "helped the girl find the sword"
      if (s && !wh && (to || (/^VBP?$/.test(k.tag) && !kids(k).some((x) => /^(aux|mark|neg)/.test(x.dep)) && w && !says(SEES_DOING) && !says(SAYS) && !commaBefore(leftmost(k)) && (objectForm(s) || /^(to )?(help|let|make|have|bid)$/.test(primary(w)))))) {
        noun(c, c.nouns, s, 'object', io);
        s.dep = 'skipped';
        hang(infinitive(k));
        return;
      }
      // "The girl having been praised, …"
      if (s && /^VB[GN]$/.test(k.tag) && commaBefore(rightmost(k) + 2) && !kids(k).some((x) => /^aux/.test(x.dep) && !/^(having|being|been)$/.test(x.low)) && early) { aside(k); return; }
      if (s && /^VB[GN]$/.test(k.tag) && !finite && says(SEES_DOING)) { complement(k); return; }
      if (!s && !finite && k.tag === 'VBG') { complement(k); return; }
      if (!s && (to || (v.low === 'let' && /^VBP?$/.test(k.tag)))) { hang(infinitive(k)); return; }
      if (wh && (/^(what|who|whom|whoever|whatever|whichever)$/.test(wh.low)) && !question && !(w && (knowsWhat(w) || says(SAYS) || says(/^(to )?(see|ask|understand|learn|remember|forget)$/i)) && !early)) {
        // "praises what the girl has", "Who comes is good"
        const n = headless(c, k, wh, early || /^csubj/.test(k.dep) ? 'subject' : 'object');
        if (n) { c.nouns.push(n); return; }
      }
      const mark = kid(k, 'mark');
      if (mark) take(mark);
      const speech = !mark && !wh && (early || (commaBefore(leftmost(k)) && !!T[leftmost(k) - 1]));
      const o = clause(k, { asked: !!wh, joiner: wh || speech ? undefined : mark ? spelled(mark) : 'that' });
      if (wh) o.main.asked = true;
      if (early && !speech) { if (/^csubj/.test(k.dep) && !c.nouns.some((n) => n.rel === 'subject')) c.nouns.unshift({ wordIds: [], text: 'it', plural: false, rel: 'subject', pronoun: PRON.it }); parts.push({ at: v.i + 1, clauses: flat(o) }); return; }
      add(k, o);
    }
    /** "When the king came, …", "… to see the king", "Seeing the girl, …" */
    function aside(k: Tok): void {
      const both = kids(k).filter((x) => x.dep === 'mark' && x.i < k.i);
      const mark = both.length > 1 && both[0].low === 'as' && /^(if|though)$/.test(both[1].low) ? both[1] : kids(k).find((x) => (x.dep === 'mark' || (x.dep === 'advmod' && x.tag === 'WRB') || (x.dep === 'advmod' && /^(once|while|as|so)$/.test(x.low))) && x.i < k.i);
      const s = subjectOf(k);
      if (forTo(k)) { use(kid(k, 'mark')!.i); if (beMain && c.nouns.length === 1 && c.nouns[0].text === 'it') { c.infSubject = infinitive(k); c.nouns = []; } else hang(infinitive(k)); return; }
      if (hasTo(k) && !s) {
        const order = kids(k).filter((x) => x.i < k.i && x.low !== 'to' && /^(mark|advmod)$/.test(x.dep));
        for (const x of order) if (/^(so|as|order)$/.test(x.low)) { say(c, x.low); use(x.i); }
        if (beMain && c.nouns.length === 1 && c.nouns[0].text === 'it') { c.infSubject = infinitive(k); c.nouns = []; } else hang(infinitive(k));
        return;
      }
      const finite = /^(VBD|VBZ|VBP|VB|MD)$/.test(k.tag) || kids(k).some((x) => x.dep === 'aux' && !/^(having|being|to)$/.test(x.low)) || (BE.has(k.low) && (!!s || !/^VB[GN]$/.test(k.tag)));
      if (/^VB[GN]$/.test(k.tag) && !finite && !s && !mark && !c.participial) { c.participial = participial(k); return; }
      if (/^VB[GN]$/.test(k.tag) && !finite && s && !mark) {
        // "The girl having been praised, the boy sang"
        const list: EnglishNoun[] = [];
        noun(c, list, s, 'absolute', io);
        s.dep = 'skipped';
        const n = list[0];
        if (n) { n.absolute = true; doing(c, n, k); c.nouns.unshift(...list); return; }
      }
      if (k.tag === 'VBG' && !finite && !s && mark) {
        gerund(c, c.nouns, mark, k, io);
        return;
      }
      if (!isVerbTok(k) && !s) {
        // "Tired and cold, the boy went home"
        if (!mark && !c.participial && k.tag[0] === 'J' && some(k, 'adj')) { c.participial = described(k); return; }
        // "as if old", "than before"
        if (mark && some(k, 'noun')) { take(mark); noun(c, c.nouns, k, spelled(mark), io); return; }
      }
      let j = mark ? spelled(mark) : undefined;
      if (j && /^as (soon|long|far) as$/.test(j) && !joinsAs(j)) {
        // the nearest joining word, with the English one listed
        const near = { soon: 'when', long: 'while', far: undefined }[j.split(' ')[1]];
        c.unknown.push(j);
        j = near && joinsAs(near) ? near : undefined;
      }
      if (j && /^(every|each) time$/.test(j)) {
        // "whenever", or "when" with the English listed
        const own = [j, 'whenever'].find(joinsAs);
        if (own) say(c, ...j.split(' ')); else c.unknown.push(j);
        j = own ?? 'when';
      }
      if (j && /^no matter /.test(j)) {
        // "no matter how": the language's own word, or it is listed
        const ever = `${j.slice(10)}ever`;
        const own = [j, ever].find(joinsAs);
        if (own) say(c, ...j.split(' ')); else c.unknown.push(j);
        j = own;
      }
      // "Had he known, …": "if he had known"
      if (!mark && s && kids(k).some((x) => /^(had|were|should)$/.test(x.low) && /^aux/.test(x.dep) && x.i < s.i)) { j = 'if'; say(c, 'if'); }
      // "ran like the god runs", "as the god runs": either word says it; with neither, "like the god", and "runs" is listed
      if (s && mark && (j === 'like' || (j === 'as' && k.i > v.i && !commaBefore(mark.i))) && !joinsAs(j)) {
        const own = [j, 'like', 'as'].find(joinsAs);
        if (own) { say(c, j); j = own; } else if (some(mark, 'prep')) { take(mark); noun(c, c.nouns, s, j, io); s.dep = 'skipped'; for (const x of T.slice(leftmost(k), rightmost(k) + 1)) if (!used.has(x.i) && !isPunct(x) && !/^(the|a|an)$/.test(x.low)) lost(c, x); return; }
      }
      if (mark) take(mark);
      // "as if he were a king": "if", with "as if" listed; "even if"
      const asIf = /^(if|though)$/.test(mark?.low ?? '') && T[mark!.i - 1]?.low === 'as' && !mark!.unit;
      if (asIf) {
        const own = ['as if', 'as though'].find(joinsAs);
        use(mark!.i - 1);
        if (own) say(c, 'as', mark!.low); else c.unknown.push(`as ${mark!.low}`);
        j = own ?? 'if';
      }
      if (j === 'than' && !D.than) { listAll(c, k); return; }
      const o = clause(k, { joiner: j });
      const cc = T[leftmost(k) - 1];
      if (cc?.dep === 'cc' && !used.has(cc.i) && k.i < v.i) { (o.before[0] ?? o.main).lead = cc.low; use(cc.i); }
      if (asIf) o.main.asIf = true;
      add(k, o);
    }
    /** "ran and sang", "… and the girl sang" */
    function another(k: Tok): void {
      const cc = ccFor(v, k);
      if (cc) use(cc.i);
      const pre = cc?.low;
      if (!isVerbTok(k) && !kids(k).some((x) => /^(cop|aux|nsubj)/.test(x.dep))) {
        // the parser hung a noun or a describing word on the verb
        // "was strong and a good soldier"
        if (beMain && !c.there && kid(v, 'acomp') && c.predicate?.kind !== 'noun' && c.verb && some(k, 'noun') && /^N/.test(k.tag)) {
          const h: EnglishClauseReading = { nouns: [], unknown: [], joiner: /^(and|or|but)$/.test(pre ?? '') ? pre : 'and', verb: { ...c.verb, features: { ...c.verb.features } } };
          noun(h, h.nouns, k, 'subjectComplement', io);
          add(k, [h]);
          return;
        }
        odd.push({ word: k.i, why: some(k, 'verb') && !some(k, 'noun') && !some(k, 'adj') ? 'kind' : 'role' });
        if (some(k, 'noun')) { const list: EnglishNoun[] = []; noun(c, list, k, 'object', io); if (list[0]) { list[0].joined = true; c.nouns.push(...list); } return; }
        if (describesAlone(k) && c.predicate) { (c.predicate.more ??= []).push({ join: (pre as 'and') ?? 'and', id: idsOf(lexOf(k).filter((l) => l.kind === 'adj'))[0] }); take(k); return; }
        if (!adverb(c, k)) lost(c, k);
        return;
      }
      if (c.verb === undefined && !isVerbTok(k)) return;
      // "… and the girl great"
      if (beMain && k.tag[0] === 'J' && some(k, 'adj') && subjectOf(k) && kids(k).every((x) => x === subjectOf(k) || isPunct(x))) {
        const h: EnglishClauseReading = { nouns: [], unknown: [], ...(pre ? { joiner: pre } : {}), lone: { ids: idsOf(lexOf(k).filter((l) => l.kind === 'adj')).slice(0, 1), text: spelled(k) } };
        noun(h, h.nouns, subjectOf(k)!, 'subject', {});
        take(k);
        add(k, [h]);
        return;
      }
      // "who lives there and who sings"
      const own = io.relative && kids(k).find((x) => /^(who|which|that|whom)$/.test(x.low) && x.i < k.i);
      const skip = own ? new Set([...(io.skip ?? []), ...relativeRole(k).skip]) : io.skip;
      const o = clause(k, { joiner: pre, helpers: aux.length ? aux : io.helpers, command: !subjectOf(v) && !io.relative, skip, relative: io.relative, asked: false });
      add(k, o);
    }

    // everything that hangs on the verb and its helpers, as it was said
    if (v0.low === 'let' || v.low === 'let') {
      const inner = kid(v, 'ccomp', 'xcomp');
      const us = inner && kids(inner).find((x) => x.dep === 'nsubj' && x.low === 'us');
      if (inner && us && v.tag === 'VB') {
        use(v.i, us.i);
        us.dep = 'skipped';
        const o = clause(inner, io);
        o.main.letUs = true;
        if (kids(v).some((x) => x.low === 'not')) { if (o.main.verb) o.main.verb.negative = true; }
        return o;
      }
    }
    all.push(...hosts.flatMap((h) => kids(h)).filter((k) => !hosts.includes(k) && k.dep !== 'skipped' && !(predicate && k === predicate)).sort((a, b) => a.i - b.i));
    // ("there" first, so that what follows is known to be the subject)
    for (const k of all) if (k.dep === 'expl' && k.low === 'there') { c.there = true; use(k.i); }
    const later: Tok[] = [];
    for (const k of all) { if (used.has(k.i) && !(io.skip?.has(k.i))) { if (!/^(aux|auxpass|neg|prt|expl)$/.test(k.dep)) later.push(k); continue; } if (/^(advcl|xcomp|conj|ccomp|half|more|float)$/.test(k.dep)) later.push(k); else other(k); }
    for (const k of later) if (!used.has(k.i)) other(k);
    return finish();

    function finish(): Out {
      // "looked good", "painted it red", where the verb isn't one that says what somebody or something is, or is left ("stood silent"): built, it would
      // come out as "the good boy looked"
      if (!beMain && c.verb && w && !isCopula(w)) {
        const passive = c.verb.features.voice === 'passive';
        const link = linkOf(w);
        // ("kept silent": with nobody it was done to)
        const ofSubject = link === 'subject' || (link === 'object' && !passive && !c.nouns.some((n) => n.rel === 'object'));
        if (c.predicate?.kind === 'adj' && !ofSubject && !firstOf && !says(LEFT_TIRED) && !(passive && link === 'object')) { c.unknown.push(c.predicate.text); c.predicate = undefined; }
        if (c.objectPredicate?.kind === 'adj' && link !== 'object' && !says(SEES_DOING)) { c.unknown.push(c.objectPredicate.text); c.objectPredicate = undefined; }
      }
      // "Who is that?": what's asked about is the subject
      if (beMain) {
        const q = c.nouns.find((n) => n.pronWord?.kind === 'question' && n.rel === 'subject');
        const s = c.nouns.find((n) => n !== q && n.rel === 'subjectComplement');
        if (q && s && s.wordIds.length + (s.pronoun ? 1 : 0)) { q.rel = 'subjectComplement'; s.rel = 'subject'; }
      }
      // "It is good to sing"
      if (beMain && c.infinitive && c.predicate && c.nouns.length === 1 && c.nouns[0].text === 'it' && c.nouns[0].rel === 'subject') { c.infSubject = c.infinitive; c.infinitive = undefined; c.nouns = []; }
      // a verb the dictionary has without an object, with one
      if (w && c.nouns.some((n) => n.rel === 'object') && c.verb?.features.voice !== 'passive') {
        const all = ls.map((l) => word(l.wordId)!).filter(Boolean);
        const fits = all.filter((x) => x.valency !== 'intransitive' || linkingOf(x));
        if (fits.length && fits.length < all.length) c.verb!.wordIds = fits.map((x) => x.id);
        else if (!fits.length) odd.push({ word: v.i, why: 'object' });
      }
      parts.sort((a, b) => a.at - b.at);
      const start = Math.min(v.i, ...hosts.map((h) => h.i), ...kids(v0).filter((k) => /^(nsubj|nsubjpass|expl|csubj)$/.test(k.dep)).map(leftmost));
      // ("I, if you had come, would have run" too)
      const early = (p: { at: number; clauses: EnglishClauseReading[] }) => p.at < start || (p.at < v.i && p.clauses[0]?.joiner === 'if');
      const before = parts.filter(early).flatMap((p) => p.clauses);
      const after = parts.filter((p) => !early(p)).flatMap((p) => p.clauses);
      if (before.length) {
        // "But when the girl came, the boy ran"
        const cc = kids(v0).find((k) => k.dep === 'cc' && k.i < start);
        if (cc && c.joiner === cc.low && !io.joiner) { c.joiner = undefined; if (before[0].joiner) before[0].lead = cc.low; else before[0].joiner = cc.low; }
        if (T.slice(0, start).some((t) => t.text === ',')) c.afterComma = true;
      }
      // "He runs in the house and in the forest the boy sings"
      if (before.length && !c.joiner && !io.joiner) { const at = Math.min(start, ...kids(v0).filter((k) => !before.length || (!/^(ccomp|advcl|csubj|punct|cc|parataxis|dep)$/.test(k.dep))).map(leftmost)); const cc = T[at - 1]; if (cc?.dep === 'cc' && !used.has(cc.i)) { c.joiner = cc.low; use(cc.i); } }
      return { main: c, before, after, aux };
    }
  };
  const primary = (x?: Word) => (x ? primaryGloss(x).trim().toLowerCase() : '');
  const ING_AFTER = /^(to )?(stop|keep|keep on|go on|begin|start|continue|finish|cease|quit|like|love|enjoy|hate|prefer|avoid)( \(.*\))?$/i;
  /** "for the king to see it" */
  const forTo = (k: Tok) => hasTo(k) && !!subjectOf(k) && kid(k, 'mark')?.low === 'for';
  const objectForm = (t: Tok) => !/^(i|he|she|we|they)$/.test(t.low);
  const askWord = (g: string) => lang.words.find((x) => asksHow(syn, x) && !notForTranslation(lang, x) && x.meanings.some((m) => clean(m.gloss) === g));
  const emphatic = () => lang.words.find((x) => wordKind(syn, x) !== 'verb' && x.meanings.some((m) => /^(himself|herself|itself|themselves)$/.test(clean(m.gloss))));
  /** an adjective said of something, and not a noun */
  const describesAlone = (t: Tok) => {
    if (/^(J|RB|VB[NG])/.test(t.tag)) return some(t, 'adj') || (!some(t, 'noun') && !lexOf(t).some((l) => l.kind === 'other'));
    return some(t, 'adj') && !some(t, 'noun') && !kids(t).some((k) => k.dep === 'det' || k.dep === 'poss');
  };
  /** the question word of a clause ("who came", "how old he is"), when it has one */
  const asksIn = (v: Tok): Tok | undefined => {
    const mine = (t: Tok, deep: number): Tok | undefined => {
      for (const k of kids(t)) {
        if (/^(who|whom|whose|which|what|whoever|whomever|whatever|whichever|why|where|how|when)$/.test(k.low) && k.i < v.i + 1 && k.dep !== 'mark') return k;
        if (deep && (k.i < v.i + 1 || k.dep === 'prep') && /^(nsubj|nsubjpass|dobj|prep|pobj|attr|acomp|advmod|poss|det|amod)$/.test(k.dep)) { const f = mine(k, deep - 1); if (f) return f; }
      }
      return undefined;
    };
    return mine(v, 2);
  };

  // ---------------------------------------------------------------- nouns and what goes with them
  /** the relative word of a clause, and the part it plays in it */
  const relativeRole = (r: Tok): { skip: Set<number>; role: string } => {
    const skip = new Set<number>();
    const look = (t: Tok, deep: number): { tok: Tok; role: string } | undefined => {
      for (const k of kids(t)) {
        if (WH.test(k.low) && /^(W|DT|IN)/.test(k.tag)) {
          if (k.dep === 'poss' || k.low === 'whose') return { tok: k, role: 'possessor' };
          // ("that the boy saw", with two subjects: the nearer one is the subject)
          if (/^nsubj/.test(k.dep)) return { tok: k, role: kids(t).some((x) => x !== k && /^nsubj/.test(x.dep)) ? 'object' : 'subject' };
          else if (k.dep === 'pobj') return { tok: k, role: spelled(t) };
          else if (/^(dobj|dative|attr|mark|obj)$/.test(k.dep) && !(k.dep === 'mark' && kids(t).some((x) => /^(dobj|pobj)$/.test(x.dep)) && kids(t).some((x) => /^nsubj/.test(x.dep)) && !stranded(t))) return { tok: k, role: 'object' };
        }
      }
      if (deep) for (const k of kids(t)) if (/^(prep|agent|nsubj|nsubjpass|dobj|pobj|xcomp|ccomp|dative)$/.test(k.dep)) { const f = look(k, deep - 1); if (f) return f; }
      return undefined;
    };
    const stranded = (t: Tok): Tok | undefined => { for (const k of kids(t)) { if (k.dep === 'prep' && !k.unit && !kids(k).some((x) => /^(pobj|pcomp|prep)$/.test(x.dep))) return k; if (/^(xcomp|ccomp)$/.test(k.dep)) { const f = stranded(k); if (f) return f; } } return undefined; };
    const f = look(r, 3);
    const where = kids(r).find((k) => /^(where|when)$/.test(k.low) && k.dep === 'advmod');
    const s = stranded(r);
    if (f) { skip.add(f.tok.i); use(f.tok.i); }
    if (where && !f) { skip.add(where.i); use(where.i); return { skip, role: 'in' }; }
    if (f && f.role !== 'object' && f.role !== 'subject' && f.role !== 'possessor') { const p = T[f.tok.head]; skip.add(p.i); take(p); return { skip, role: f.role }; }
    if (s && (!f || f.role === 'object')) { skip.add(s.i); take(s); return { skip, role: spelled(s) }; }
    if (!f && kids(r).some((k) => /^nsubj/.test(k.dep)) && inIt(T[r.head], r)) return { skip, role: 'in' };
    return { skip, role: f?.role ?? (kids(r).some((k) => /^nsubj/.test(k.dep)) ? 'object' : 'subject') };
  };
  /** "the day (on which) the king died", "the way she looked at him" */
  const inIt = (n: Tok, r: Tok) => (isTime(n) || /^(way|moment|time)$/.test(n.low)) && (!!kid(r, 'dobj', 'xcomp', 'acomp', 'ccomp') || !lexOf(r).some((l) => l.kind === 'verb' && HAS_IT.test(primaryGloss(word(l.wordId)!).trim())));
  const hangRelative = (c: EnglishClauseReading, n: EnglishNoun, r: Tok) => {
    const { skip, role } = relativeRole(r);
    if (kids(r).some((k) => k.low === 'where' && skip.has(k.i))) say(c, 'where');
    const o = clause(r, { skip, relative: true });
    const [reading, ...more] = [o.main, ...o.before, ...o.after];
    reading.joiner = undefined;
    n.relative = { reading, role, ...(more.length ? { more } : {}) };
  };
  /** "praises what the girl has": a noun that is only its clause */
  const headless = (c: EnglishClauseReading, r: Tok, wh: Tok, rel: string): EnglishNoun | undefined => {
    if (!D.relative) return undefined;
    const n: EnglishNoun = { wordIds: [], text: wh.low, plural: false, rel, headless: true };
    if (/ever$/.test(wh.low)) say(c, wh.low);
    hangRelative(c, n, r);
    return n;
  };
  const underOf = (m: EnglishClauseReading, clauses: EnglishClauseReading[]): WithUnder => (m.infinitive || m.predicate || clauses.length ? { under: { ...(m.infinitive ? { infinitive: m.infinitive } : {}), ...(m.predicate ? { predicate: m.predicate } : {}), ...(clauses.length ? { clauses } : {}) } } : {});
  /** "saw a man singing when the girl ran": said after the whole, as in English, when nothing of it comes later. Gives back what has to stand with its word. */
  const beside = (c: EnglishClauseReading, x: Tok, clauses: EnglishClauseReading[]): EnglishClauseReading[] => {
    if (!clauses.length || !clauses.every((h, i) => i > 0 || (h.joiner && h.joiner !== 'that' && !h.asked)) || !T.slice(rightmost(x) + 1).every(isPunct)) return clauses;
    late.push({ c, clauses });
    return [];
  };
  /** "Seeing the girl, …", "…, holding his sword and singing" */
  const asides = (_c: EnglishClauseReading, x: Tok): EnglishParticipial => {
    const having = kids(x).filter((k) => /^aux/.test(k.dep)).map((k) => k.low);
    const and = kids(x).find((k) => k.dep === 'conj' && /^VB[GN]$/.test(k.tag));
    if (and) { const cc = ccFor(x, and); if (cc) use(cc.i); and.dep = 'skipped'; }
    const o = clause(x, {});
    const inner = o.main;
    const ids = idsOf(verbLex(x));
    const done = x.tag !== 'VBG' && !(having.includes('having') && !having.includes('been'));
    const p = participleFor(ids, done ? 'ed' : 'ing', having.includes('having') ? 'having' : 'plain');
    if (ids.length && !p) inner.unknown.push(spelled(x));
    const clauses = [...o.before, ...o.after];
    return { wordId: p?.id, text: spelled(x), nouns: inner.nouns.filter((n) => n.rel !== 'subject'), adverbs: inner.adverbs, unknown: inner.unknown, ...underOf(inner, clauses), ...(and ? { more: asides(_c, and) } : {}) } as EnglishParticipial;
  };
  /** "the boy running to the house", "the girl praised by the king" */
  const doing = (c: EnglishClauseReading, n: EnglishNoun, x: Tok, wording?: 'aboutTo') => {
    const helpers = kids(x).filter((k) => /^aux/.test(k.dep)).map((k) => k.low);
    const inner = clause(x, {});
    const ids = idsOf(verbLex(x));
    const having = helpers.includes('having');
    const done = wording ? inner.main.verb?.features.voice === 'passive' : x.tag !== 'VBG' && !(having && !helpers.includes('been'));
    const p = participleFor(ids, done ? 'ed' : 'ing', wording ?? (having ? 'having' : 'plain'));
    c.unknown.push(...inner.main.unknown);
    if (inner.main.said) say(c, ...inner.main.said);
    if (inner.main.adverbs) (c.adverbs ??= []).push(...inner.main.adverbs);
    const has = underOf(inner.main, beside(c, x, [...inner.before, ...inner.after]));
    // (one participle to a noun can have something under it)
    if (has.under && p && !(n as WithUnder).under) Object.assign(n, has); else if (has.under) hanging.push({ c, under: has.under });
    if (!p) { if (ids.length) c.unknown.push(spelled(x)); return [] as EnglishNoun[]; }
    n.adjIds = [...(n.adjIds ?? []), p.id];
    const list: EnglishNoun[] = [];
    for (const m of inner.main.nouns) {
      if (m.rel === 'subject') continue;
      if (m.rel === 'object' && !n.ptcpObject) { m.rel = 'ptcpObject'; n.ptcpObject = m; list.push(m); }
      else if (m.rel === 'by' && done && !n.ptcpAgent) { m.rel = 'ptcpAgent'; n.ptcpAgent = m; list.push(m); }
      else if (!['of', 'object'].includes(m.rel) && !m.joined) { (n.ptcpPlaces ??= []).push({ ...m }); list.push({ ...m, rel: 'ptcpObject' }); }
      else list.push(m);
    }
    return list;
  };
  /** "no" that goes with no noun: "are no different", "said no more" */
  const joinsAs = (g: string) => (D.by.get(g.split(' ')[0]) ?? []).some((p) => p.lex.kind === 'joiner' && p.lex.words.join(' ') === g);
  const moreWord = () => glossed(adverbial, 'more') ?? glossed((x) => describing(x) && wordKind(syn, x) !== 'noun', 'more');
  const none = (c: EnglishClauseReading, ...ks: Tok[]): boolean => {
    for (const k of ks) {
      const w = k.low === 'no' ? (ks.length > 1 && !moreWord() ? undefined : D.no) : glossed(adverbial, k.low) ?? glossed((x) => describing(x) && wordKind(syn, x) !== 'noun', k.low);
      take(k);
      if (w) { (c.adverbs ??= []).push(w.id); (c.noMore ??= []).push(w.id); say(c, k.low); } else if (k.low === 'no' && c.verb && ks.length === 1) c.verb.negative = true; else c.unknown.push(k.low);
    }
    return true;
  };
  const adverb = (c: EnglishClauseReading, k: Tok): boolean => {
    if (k.low === 'not') { if (c.verb) { c.verb.negative = true; use(k.i); } return !!c.verb; }
    const joined = (x: Tok) => x.dep === 'conj' || x.dep === 'cc';
    const under = (xs: Tok[]) => { for (const x of xs) if (!used.has(x.i) && !isPunct(x)) {
      if ((x.dep === 'conj' || /^(advcl|ccomp|xcomp|relcl)$/.test(x.dep)) && isVerbTok(x) && (some(x, 'verb') || (!!subjectOf(x) && /^(can|could|will|would|did|do|does|had|has|have)$/.test(x.low)))) pendingOnAdjective.push({ c, k: x, as: false });
      // "as quickly as the girl"
      else if (x.low === 'as' && x.i < k.i && kids(k).some((y) => y.i > k.i && (y.low === 'as' || kid(y, 'mark')?.low === 'as'))) use(x.i);
      else if (/^(advmod|neg|conj|npadvmod)$/.test(x.dep)) { if (x.low === 'not') { if (c.verb) c.verb.negative = true; use(x.i); } else if (!adverb(c, x)) lost(c, x); }
      else if (x.dep === 'cc') { use(x.i); if (/^(and|or)$/.test(x.low)) c.advJoin = x.low; }
      else if (x.dep === 'prep') place(c, c.nouns, x, {});
    } };
    under(kids(k).filter((x) => !joined(x)));
    // "how old she is", "how many came"
    if (c.asked && !c.askAdv && /^(why|where|how|when)$/.test(k.low)) { const q = askWord(k.low); if (q) { c.askAdv = q.id; say(c, k.low); take(k); return true; } }
    // "are no different"
    if (k.low === 'no') return none(c, k);
    if (k.low === 'than') return false;
    const l = lexOf(k).find((x) => x.kind === 'other' && !D.prons.has(word(x.wordId)?.posId ?? ''));
    const own = l?.wordId ?? (ALSO[spelled(k)] ? glossed(adverbial, ...ALSO[spelled(k)])?.id : undefined);
    // "ran deeper", "worked hard": the adverb the language makes of the adjective
    const from = own ? undefined : lexOf(k).find((x) => x.kind === 'adj');
    const made = from && ctx.adverbs.find((x) => x.adverbOf!.adjectiveId === from.wordId && x.adverbOf!.degree === (from.comparative ? 'comparative' : from.superlative ? 'superlative' : undefined));
    if (made && /^(RB|JJ)/.test(k.tag)) { take(k); (c.adverbs ??= []).push(made.id); say(c, k.low); under(kids(k).filter(joined)); return true; }
    if (!own) {
      // "in", "up", with no noun after it, where the dictionary has it before one only: nothing to build it with
      under(kids(k).filter(joined));
      return false;
    }
    take(k);
    (c.adverbs ??= []).push(own);
    under(kids(k).filter(joined));
    if (!l) say(c, ...spelled(k).split(' '));
    if (l && (l.comparative || l.superlative)) c.adverbDegree = { ...c.adverbDegree, [own]: l.comparative ? 'comparative' : 'superlative' };
    return true;
  };
  /** what's said with "is": "good and old", "bigger than the girl" */
  const adjective = (c: EnglishClauseReading, a: Tok): EnglishClauseReading['predicate'] => {
    const l = lexOf(a).find((x) => x.kind === 'adj');
    let the = '';
    let pair: string | undefined;
    take(a);
    const more: NonNullable<NonNullable<EnglishClauseReading['predicate']>['more']> = [];
    const walk = (t: Tok) => {
      const as = kids(t).some((k) => k.low === 'as' && k.i < t.i);
      for (const k of kids(t)) {
        if (used.has(k.i) || isPunct(k)) continue;
        if (k.low === 'as' && k.i < t.i) { use(k.i); continue; }
        if (k.dep === 'conj' && !isVerbTok(k)) {
          const cc = ccFor(t, k);
          if (cc) use(cc.i);
          const x = lexOf(k).find((y) => y.kind === 'adj');
          if (x) { take(k); more.push({ join: (/^(and|or|but)$/.test(cc?.low ?? '') ? cc!.low : 'and') as 'and', id: x.wordId!, ...(x.comparative ? { comparative: true } : {}) }); walk(k); }
          else lost(c, k);
          continue;
        }
        if (k.dep === 'conj') continue;
        if (k.dep === 'cc') continue;
        if (/^(both|either|neither)$/.test(k.low) && k.i < t.i && t === a && kids(t).some((x) => x.dep === 'conj')) { use(k.i); pair = k.low; continue; }
        if (/^(advmod|npadvmod|neg)$/.test(k.dep)) { if (k.low === 'not') { if (c.verb) c.verb.negative = true; use(k.i); } else if (!adverb(c, k)) { if (some(k, 'noun')) noun(c, c.nouns, k, 'for', {}); else lost(c, k); } continue; }
        if (k.dep === 'prep') { const n = c.nouns.length; place(c, c.nouns, k, {}, as && k.low === 'as' ? 'like' : undefined); if (k.low === 'of' && c.nouns[n]) c.nouns[n].ofAdj = true; continue; }
        if (/^(xcomp|ccomp|advcl)$/.test(k.dep)) { pendingOnAdjective.push({ c, k, as }); continue; }
        if (k.dep === 'pobj') { noun(c, c.nouns, k, 'object', {}); continue; }
        if (k.dep === 'det' && /^(the|a|an)$/.test(k.low)) { use(k.i); the = `${k.low} `; continue; }
        if (/^(relcl|acl)$/.test(k.dep) && hasTo(k)) { pendingOnAdjective.push({ c, k, as: false }); continue; }
      }
    };
    walk(a);
    if (!l) {
      const p = participleFor(idsOf(lexOf(a).filter((x) => x.kind === 'verb' && /^(pp|past|ing)$/.test(x.form ?? ''))), a.tag === 'VBG' ? 'ing' : 'ed');
      if (!p) { if (!c.unknown.includes(spelled(a))) c.unknown.push(spelled(a)); return undefined; }
      return { wordIds: [p.id], text: spelled(a), kind: 'adj' };
    }
    return { wordIds: [l.wordId!], text: the + spelled(a), kind: 'adj', ...(l.comparative ? { comparative: true } : {}), ...(l.superlative ? { superlative: true } : {}), ...(more.length ? { more } : {}), ...(pair ? { pairOpen: pair } : {}) } as Paired;
  };
  /** what is under a participle there is no place for */
  const late: { c: EnglishClauseReading; clauses: EnglishClauseReading[] }[] = [];
  const hanging: { c: EnglishClauseReading; under: Under }[] = [];
  const pendingOnAdjective: { c: EnglishClauseReading; k: Tok; as: boolean }[] = [];
  /** "by singing", "after seeing the girl" */
  const gerund = (c: EnglishClauseReading, list: EnglishNoun[], p: Tok, x: Tok, _io: In) => {
    take(p);
    // "after" that only joins clauses: "after he helped the girl"
    if (/^(after|before)$/.test(p.low) && !some(p, 'prep') && some(p, 'joiner')) { withSubject.push({ c, p, x }); return; }
    // "after eating and drinking"
    const and = kids(x).find((k) => k.dep === 'conj' && k.tag === 'VBG'), cc = and && ccFor(x, and);
    if (and && cc && /^(and|or)$/.test(cc.low)) { use(cc.i); and.dep = 'skipped'; }
    const o = clause(x, {});
    const inner = o.main;
    const ids = idsOf(verbLex(x));
    const g = ctx.participles.find((q) => ids.includes(q.participleOf!.verbId) && participleDef(lang, q)?.kind === 'gerund');
    c.unknown.push(...inner.unknown);
    if (inner.said) say(c, ...inner.said);
    if (inner.adverbs) (c.adverbs ??= []).push(...inner.adverbs);
    if (!ids.length) return;
    const n: EnglishNoun = { wordIds: g ? [g.id] : [], text: `${spelled(p)} ${spelled(x)}`, plural: false, rel: spelled(p), gerund: true, ...underOf(inner, beside(c, x, [...o.before, ...o.after])) } as EnglishNoun;
    list.push(n);
    for (const m of inner.nouns) {
      if (m.rel === 'subject') continue;
      if (m.rel === 'object' && !n.ptcpObject) { m.rel = 'ptcpObject'; n.ptcpObject = m; }
      list.push(m);
    }
    if (and?.dep === 'skipped') { const at = list.length; gerund(c, list, p, and, _io); if (list[at]) list[at].placeJoin = cc!.low as 'and'; }
  };
  const withSubject: { c: EnglishClauseReading; p: Tok; x: Tok }[] = [];
  /** "in the house", "to the house and to the river" */
  const place = (c: EnglishClauseReading, list: EnglishNoun[], p: Tok, io: In, as?: string, join?: string) => {
    if (io.skip?.has(p.i)) { take(p); for (const k of kids(p)) if (io.skip.has(k.i)) use(k.i); for (const k of kids(p)) if (!used.has(k.i) && /^(pobj|prep)$/.test(k.dep) && !io.skip.has(k.i)) noun(c, list, k, spelled(p), io); return; }
    // "sweep up the hearth", with a word for "up" that stands before no noun
    const swept = !as && /^(up|down|off|out|away|back|over)$/.test(p.low) && !p.unit && !some(p, 'prep') && some(p, 'other') ? kid(p, 'pobj') : undefined;
    if (swept && adverb(c, p)) { noun(c, list, swept, 'object', io); return; }
    const rel = as ?? spelled(p);
    const objects = kids(p).filter((k) => /^(pobj|pcomp|prep|dobj|amod|advmod|npadvmod)$/.test(k.dep));
    const main = objects.filter((k) => /^(pobj|dobj)$/.test(k.dep));
    if (!main.length && !objects.some((k) => /^(pcomp|prep)$/.test(k.dep))) {
      if (!adverb(c, p)) lost(c, p);
      for (const k of kids(p)) if (!used.has(k.i) && !isPunct(k) && k.dep !== 'cc' && k.dep !== 'conj') { if (!adverb(c, k)) lost(c, k); }
    } else take(p);
    // "from under the house": only the second of them can be said
    if (!main.length && objects.length === 1 && objects[0].dep === 'prep' && !p.unit && kid(objects[0], 'pobj')) c.unknown.push(p.low);
    for (const k of objects) {
      if (used.has(k.i)) continue;
      const n0 = list.length;
      if (/^(pobj|dobj)$/.test(k.dep)) {
        if (isVerbTok(k) && k.tag === 'VBG' && !some(k, 'noun')) gerund(c, list, p, k, io);
        else noun(c, list, k, rel, io);
      } else if (k.dep === 'pcomp') {
        if (k.tag === 'VBG' && !kid(k, 'nsubj')) gerund(c, list, p, k, io);
        else if (asksIn(k)) { const n = headless(c, k, asksIn(k)!, rel); if (n) list.push(n); }
        // "until then", "at first": only the second of them can be said
        else if (!isVerbTok(k) && !subjectOf(k) && !kids(k).some((x) => /^(aux|cop)/.test(x.dep))) { if (!c.unknown.includes(rel)) c.unknown.push(rel); if (!adverb(c, k)) lost(c, k); }
        else pendingOnAdjective.push({ c, k, as: false });
      } else if (k.dep === 'prep') place(c, list, k, io);
      else if (!adverb(c, k)) lost(c, k);
      if (join && list[n0]) list[n0].placeJoin = join as 'and';
    }
    for (const k of kids(p)) if (k.dep === 'conj' && !used.has(k.i)) {
      if (isVerbTok(k) && some(k, 'verb')) { pendingOnAdjective.push({ c, k, as: false }); continue; }
      const cc = ccFor(p, k);
      if (cc) use(cc.i);
      if (/^(IN|TO)$/.test(k.tag)) place(c, list, k, io, undefined, cc?.low ?? 'and'); else if (some(k, 'noun')) { const n0 = list.length; noun(c, list, k, rel, io); if (list[n0]) list[n0].joined = true; }
    }
  };

  const noun = (c: EnglishClauseReading, list: EnglishNoun[], t: Tok, rel: string, io: In, join?: { by: string; head: EnglishNoun }): void => {
    if (io.skip?.has(t.i)) { use(t.i); return; }
    // the parser took a clause for a thing
    if (isVerbTok(t) && !some(t, 'noun') && !some(t, 'adj') && some(t, 'verb')) {
      if (t.tag === 'VBG' && rel !== 'subject' && rel !== 'object') { gerund(c, list, { ...T[t.head] }, t, io); return; }
      odd.push({ word: t.i, why: 'kind' });
    }
    // "Singing is good", "loves singing"
    if (/ing$/.test(t.low) && !some(t, 'noun') && !some(t, 'adj') && lexOf(t).some((l) => l.form === 'ing')) {
      if (rel === 'subject' || rel === 'object') {
        const inner = clause({ ...t, tag: 'VBG' }, {}).main;
        c.unknown.push(...inner.unknown);
        const inf = { wordIds: inner.verb?.wordIds ?? [], text: `to ${spelled(t)}`, nouns: inner.nouns.map((x) => (x.rel === 'of' && x === inner.nouns[0] ? { ...x, rel: 'object' } : x)) };
        if (rel === 'subject') c.infSubject = inf; else if (!c.infinitive) c.infinitive = inf;
        return;
      }
      if (rel !== 'vocative') { gerund(c, list, T[t.head], t, io); return; }
    }
    if (t.low === 'more' && rel === 'object' && !some(t, 'noun') && kids(t).every((k) => k.low === 'no') && kids(t).length) { none(c, kids(t)[0], t); return; }
    const prep = ['subject', 'object', 'vocative', 'absolute', 'subjectComplement', 'ptcpObject'].includes(rel) ? undefined : rel;
    const n: EnglishNoun = { wordIds: [], text: t.low, plural: /^NNP?S$/.test(t.tag), rel };
    const K = kids(t).filter((k) => !isPunct(k) && k.dep !== 'skipped');
    const front: string[] = [];
    const after: Tok[] = [];
    let det = '';
    let known = true;
    let one = false;
    const low = spelled(t);
    take(t);
    const nouns = lexOf(t).filter((l) => l.kind === 'noun');
    const fitting = nouns.filter((l) => !!l.plural === n.plural);
    const adjs = lexOf(t).filter((l) => l.kind === 'adj');
    const no = K.find((k) => k.low === 'no' && k.dep === 'det');
    const indef = (w: Word | undefined, text: string, plural: boolean) => { if (!w) { c.unknown.push(text); known = false; return; } n.wordIds = [w.id]; n.text = text; n.plural = plural; n.pronWord = { wordId: w.id, kind: 'indefinite' }; };
    // ---- the word itself
    if (PRON[low] && !nouns.some((l) => l.words.length > 1)) {
      n.pronoun = PRON[low];
      n.plural = PRON[low].plural;
    } else if (/^(each other|one another)$/.test(low) || (/^(other|another)$/.test(low) && K.some((k) => /^(each|one)$/.test(k.low)))) {
      const itself = glossed((x) => describing(x) || D.prons.has(x.posId), 'each other', 'one another');
      const own = itself ?? pronWord('self');
      for (const k of K) if (/^(each|one)$/.test(k.low)) use(k.i);
      if (own) { n.wordIds = [own.id]; n.plural = true; n.pronWord = { wordId: own.id, kind: 'reflexive' }; if (itself) say(c, 'each', 'one', 'other', 'another'); else c.unknown.push('each other'); } else { known = false; c.unknown.push('each other'); }
      n.text = 'each other';
    } else if (REFL.test(low)) {
      const w = pronWord('self');
      if (w) { n.wordIds = [w.id]; n.plural = /selves$/.test(low); n.pronWord = { wordId: w.id, kind: 'reflexive' }; } else { c.unknown.push(low); known = false; }
    } else if (/^(who|whom|what|which)$/.test(low) && (question || io.asked || t.i === 0)) {
      if (D.question) { n.wordIds = [D.question.id]; n.pronWord = { wordId: D.question.id, kind: 'question' }; } else { c.unknown.push(low); known = false; }
    } else if (/^(this|that|these|those)$/.test(low)) {
      const w = pronWord(/^th(is|ese)$/.test(low) ? 'this' : 'that') ?? (/^that|those$/.test(low) && D.relative && !notForTranslation(lang, D.relative) ? D.relative : undefined);
      if (w) { n.wordIds = [w.id]; n.plural = /ese|ose/.test(low); n.pronWord = { wordId: w.id, kind: 'demonstrative' }; } else { c.unknown.push(low); known = false; }
    } else if (/^(someone|somebody|something|anyone|anybody|anything)$/.test(low) && !nouns.some((l) => !D.prons.has(word(l.wordId)?.posId ?? ''))) {
      const g = low.replace('any', 'some').replace('body', 'one');
      const w = pronWord(low, g);
      indef(w, low, false);
      if (w && g !== low) say(c, low);
    } else if (/^(everyone|everybody|everything|nobody|nothing|no one)$/.test(low) || (low === 'one' && no)) {
      const said = no ? 'no one' : low;
      if (no) use(no.i);
      const own = glossed((x) => describing(x) || ['noun', 'other', 'particle'].includes(wordKind(syn, x)), ...ALSO[said]);
      const w = own ?? glossed((x) => describing(x) && wordKind(syn, x) !== 'noun', ...(/^every/.test(said) ? ['all', 'every'] : ['no', 'none']));
      indef(w, said, !own && /^every/.test(said));
      if (w) say(c, ...said.split(' '));
    } else if (/^(all|some|each|any|every)$/.test(low)) {
      const w = glossed(describing, ...ALSO[low]);
      // "all who come", "all that I see"
      const r = low === 'all' ? K.find((k) => k.dep === 'relcl') : undefined;
      const every = r ? (kids(r).some((x) => /^whom?$/.test(x.low)) ? 'everyone' : 'everything') : low;
      indef(w, every, low !== 'each');
      if (w) say(c, ...(r ? [every] : []), low);
    } else if (/^ones?$/.test(low) && !kid(t, 'prep')) {
      // "the good one", "this one"
      const a = K.find((k) => k.dep === 'amod' && some(k, 'adj'));
      const d = K.find((k) => /^(this|that|these|those)$/.test(k.low));
      const w = a ? word(lexOf(a).find((l) => l.kind === 'adj')?.wordId) : d ? pronWord(/^th(is|ese)$/.test(d.low) ? 'this' : 'that') : glossed(describing, 'one');
      const said = a ?? d;
      if (said && w) { take(said); one = true; say(c, low); n.gen = 'm'; indef(w, spelled(said), low === 'ones'); } else indef(w, low, false);
    } else if (MINE[low]) {
      const w = nouns[0]?.wordId ?? adjs[0]?.wordId ?? (D.by.get(MINE[low]) ?? []).find((p) => p.lex.kind === 'adj')?.lex.wordId;
      if (w) { n.wordIds = [w]; n.pronWord = { wordId: w, kind: 'indefinite' }; say(c, low); } else { c.unknown.push(low); known = false; }
    } else if (nouns.length) {
      n.wordIds = idsOf(fitting.length ? fitting : nouns);
      // the dictionary has this form as one of them, and nothing here says otherwise: "Athens", "her hedgehog"
      if (!fitting.length && n.plural && nouns.some((l) => l.words.join(' ') === low) && !K.some((k) => /^(these|those|many|few|several)$/.test(k.low) || isSeveral(spelled(k))) && !kids(T[t.head]).concat(T[t.head]).some((k) => /^(are|were)$/.test(k.low))) n.plural = false;
      if (!/^N/.test(t.tag) || nouns.every((l) => l.plural)) n.plural = nouns.every((l) => l.plural) || n.plural;
      n.text = low;
    } else if (adjs.length && /^(more|most)$/.test(low) && !adjs.some((l) => !l.comparative && !l.superlative) && !(low === 'most' && D.superlative)) {
      // only "many" with an ending, which the language has no form for
      known = false;
      c.unknown.push(low);
      const of = low === 'most' ? K.find((k) => k.low === 'of' && kid(k, 'pobj')) : undefined;
      if (of) { use(of.i); noun(c, list, kid(of, 'pobj')!, rel, io); return; }
    } else if (adjs.length) {
      // "the good sing", "many ran", "sees the others"
      const v = T[t.head];
      if (/^(more|most)$/.test(low)) adjs.sort((a, b) => Number(!!(a.comparative || a.superlative)) - Number(!!(b.comparative || b.superlative)));
      n.wordIds = [adjs[0].wordId!];
      n.pronWord = { wordId: adjs[0].wordId!, kind: 'indefinite' };
      n.plural = /^(many|few|several|most|more|others|both)$/.test(low) || isSeveral(spelled(t)) || /^NNP?S$/.test(t.tag) || (K.some((k) => k.low === 'the') && low !== 'other' && !(rel === 'subject' && v?.tag === 'VBZ'));
      if (adjs[0].superlative) n.supIds = [adjs[0].wordId!];
      if (/^(many|few|others?|most|more|both|several)$/.test(low) || isSeveral(spelled(t))) n.gen = 'm';
      // ("the houses of the good": people)
      else if (n.plural && !adjs[0].superlative && !adjs[0].comparative) n.gen = 'm';
      if (adjs[0].words[0] !== low) say(c, low);
    } else if (lexOf(t).some((l) => l.kind === 'other' && l.wordId) && !/^N/.test(t.tag)) {
      const l = lexOf(t).find((x) => x.kind === 'other')!;
      if (D.prons.has(word(l.wordId)?.posId ?? '')) indef(word(l.wordId), low, false);
      else { (c.adverbs ??= []).push(l.wordId!); known = false; }
    } else {
      known = false;
      if (lexOf(t).length) odd.push({ word: t.i, why: 'kind' });
      if (!c.unknown.includes(low)) c.unknown.push(low);
    }
    if (low === 'those' && rel !== 'subject' && K.some((k) => k.dep === 'relcl' && kids(k).some((x) => /^whom?$/.test(x.low)))) { n.wordIds = []; n.pronWord = undefined; n.pronoun = PRON.they; n.plural = true; n.text = 'them'; known = true; c.unknown = c.unknown.filter((x) => x !== low); say(c, low); }
    if (n.pronoun && /^(he|she|they|him|her|them)$/.test(low) || /^(those|one|ones)$/.test(low)) {
      // "he who runs", "those who run": nobody but the one who does
      const r = K.find((k) => k.dep === 'relcl' && kids(k).some((x) => /^(who|whom)$/.test(x.low)));
      if (r && rel === 'subject' && D.relative) {
        const h: EnglishNoun = { wordIds: [], text: 'who', plural: /^(they|them|those|ones)$/.test(low), rel, headless: true, gen: /^(she|her)$/.test(low) ? 'f' : 'm' };
        if (/^(those|ones?)$/.test(low)) { say(c, low); for (const k of K) if (k.low === 'the') use(k.i); c.unknown = c.unknown.filter((x) => x !== low); }
        hangRelative(c, h, r);
        list.push(h);
        return;
      }
    }

    // ---- what stands before it
    const adjIds: ID[] = [];
    const describe = (k: Tok, joiner?: 'and' | 'or' | 'but') => {
      const l = lexOf(k).find((x) => x.kind === 'adj' && !(k.low === 'most' && x.superlative)) ?? (k.low === 'most' && !D.superlative ? undefined : lexOf(k).find((x) => x.kind === 'adj'));
      if (k.low === 'most' && !l) { take(k); c.unknown.push('most'); return; }
      if (k.low === 'whole' && !l && isTime(t)) { const all = glossed(describing, ...ALSO.all); if (all) { take(k); mods.push(all.id); say(c, 'all', 'whole'); return; } }
      let id = l?.wordId;
      if (!id) {
        const vs = lexOf(k).filter((x) => x.kind === 'verb' && /^(pp|past|ing)$/.test(x.form ?? ''));
        id = vs.length ? participleFor(idsOf(vs), k.tag === 'VBG' || /ing$/.test(k.low) ? 'ing' : 'ed')?.id : undefined;
      }
      // "the enemy city", with the parser taking the noun for a describing word
      if (!id && some(k, 'noun') && !n.ofNoun) { take(k); n.ofNoun = { wordIds: idsOf(lexOf(k).filter((x) => x.kind === 'noun')), text: spelled(k), plural: false, rel: 'of' }; return; }
      if (!id && lexOf(k).some((x) => x.kind === 'other') && adverb(c, k)) return;
      take(k);
      if (!id) { if (lexOf(k).length) odd.push({ word: k.i, why: 'kind' }); c.unknown.push(spelled(k)); }
      else {
        if (!adjIds.includes(id)) adjIds.push(id);
        front.push(spelled(k));
        if (joiner && adjIds.length > 1) (n.adjJoins ??= {})[id] = joiner;
        if (l?.comparative) (n.cmpIds ??= []).push(id);
        if (l?.superlative) (n.supIds ??= []).push(id);
      }
      for (const x of kids(k)) {
        if (used.has(x.i) || isPunct(x)) continue;
        if (x.dep === 'conj' || x.dep === 'amod') { const cc = ccFor(k, x); if (cc) use(cc.i); if (x.low !== 'more') describe(x, (/^(and|or|but)$/.test(cc?.low ?? '') ? cc!.low : 'and') as 'and'); }
        else if (x.low === 'no' && D.no) { mods.push(D.no.id); use(x.i); }
        else if (x.low === 'as' && x.i < k.i && kids(t).concat(kids(k)).some((y) => y.low === 'as' && y.i > k.i)) use(x.i);
        else if (/^(advmod|npadvmod|neg)$/.test(x.dep)) { if (!adverb(c, x)) lost(c, x); }
        else if (x.dep === 'prep') after.push(x);
      }
    };
    const mods: ID[] = [];
    const reads = new Set<Tok>();
    for (const k of K) {
      if (used.has(k.i)) continue;
      if (k.i > t.i && !/^(advmod|nummod|det)$/.test(k.dep)) { after.push(k); continue; }
      reads.add(k);
      if (k.dep === 'det' || k.dep === 'predet' || (k.dep === 'amod' && /^(this|that|these|those|such|some|any|every|each|all|both|own|which|what)$/.test(k.low))) {
        if (/^(the|a|an)$/.test(k.low)) { det = k.low; use(k.i); }
        else if (/^(this|that|these|those)$/.test(k.low)) { const w = pronWord(/^th(is|ese)$/.test(k.low) ? 'this' : 'that'); use(k.i); if (w) mods.push(w.id); else c.unknown.push(k.low); }
        else if (k.low === 'no') { use(k.i); if (D.no) mods.push(D.no.id); else if (c.verb) c.verb.negative = true; else { c.verb = undefined; c.unknown.push('no'); } }
        else if (/^(which|what|whatever|whichever)$/.test(k.low)) {
          use(k.i);
          const own = lang.words.find((x) => x.special !== 'relative' && !notForTranslation(lang, x) && ['noun', 'adjective'].includes(wordKind(syn, x)) && x.meanings.some((m) => clean(m.gloss) === 'which'));
          const w = own ?? D.question;
          if (w) { mods.push(w.id); say(c, k.low); } else c.unknown.push(k.low);
        } else if (/^(every|each|all|some|any)$/.test(k.low)) {
          const w = glossed(describing, ...ALSO[k.low]);
          use(k.i);
          if (w) { mods.push(w.id); say(c, k.low); if (!det) det = k.low; } else if (k.low === 'some' || k.low === 'any') det = k.low; else c.unknown.push(k.low);
        } else if (/^(neither|either|both)$/.test(k.low) && K.some((x) => x.dep === 'conj')) { n.pairOpen = k.low as 'both'; use(k.i); }
        else if (some(k, 'adj')) describe(k);
        else { const w = glossed((x) => !syn.connectorWordIds.includes(x.id), k.low); use(k.i); if (w) mods.push(w.id); else c.unknown.push(k.low); }
      } else if (k.dep === 'poss') {
        if (POSS[k.low] && /^PRP/.test(k.tag)) { det = k.low; n.owner = { text: k.low, pronoun: POSS[k.low] }; use(k.i); }
        else if (k.low === 'whose') { use(k.i); if (!io.skip?.has(k.i)) n.ownerQuestion = true; }
        else after.unshift(k);
      } else if (k.dep === 'preconj' || (k.low === 'not' && K.some((x) => x.dep === 'conj' || x.low === 'but'))) {
        use(k.i);
        if (/^(neither|either|both|not)$/.test(k.low)) n.pairOpen = k.low as 'both'; else c.unknown.push(k.low);
      } else if (/^(amod|nummod|quantmod)$/.test(k.dep)) describe(k);
      else if (/^(compound|nmod|nn)$/.test(k.dep)) {
        const ns = lexOf(k).filter((l) => l.kind === 'noun');
        const name = (ls: Lex[]) => ls.some((l) => /^[A-Z]/.test(primaryGloss(word(l.wordId)!)));
        if (some(k, 'adj') && !ns.length) describe(k);
        else if (!ns.length) { if (some(k, 'verb')) describe(k); else lost(c, k); }
        else if (known && (name(ns) || name(nouns))) { take(k); n.beside = { wordIds: n.wordIds, text: low, plural: false, rel: 'of', bare: true }; n.wordIds = idsOf(ns); }
        else { take(k); n.ofNoun = { wordIds: idsOf(ns), text: spelled(k), plural: false, rel: 'of' }; }
        for (const x of kids(k)) if (!used.has(x.i) && !isPunct(x)) { if (/^(amod|compound|nummod)$/.test(x.dep) && some(x, 'adj')) describe(x); else if (x.dep === 'det') { det = x.low; use(x.i); } else lost(c, x); }
      } else if (/^(advmod|neg|npadvmod|intj)$/.test(k.dep)) { if (REFL.test(k.low)) after.push(k); else if (k.low === 'not') { use(k.i); if (c.verb) c.verb.negative = true; } else if (!adverb(c, k)) lost(c, k); }
      else if (k.dep === 'aux' || k.dep === 'mark') use(k.i);
      else after.push(k);
    }
    if (adjIds.length) n.adjIds = [...(n.adjIds ?? []), ...adjIds];
    if (mods.length) n.pronMods = mods;
    if (!n.pronoun && !(n.pronWord && !one && !det && !adjIds.length && !prep)) n.text = [prep, det, ...front, n.text].filter(Boolean).join(' ');
    else if (prep && n.pronWord && !n.pronoun && n.pronWord.kind !== 'question' && n.pronWord.kind !== 'reflexive' && n.pronWord.kind !== 'demonstrative') n.text = `${prep} ${n.text}`;
    if (known || n.pronoun) {
      list.push(n);
      if (join) { n.joined = true; if (join.by !== 'and') n.joinedBy = join.by as 'or'; if (list[list.length - 2] !== join.head && !list[list.length - 2]?.joined) n.joinHead = join.head; }
    }

    // ---- what follows it
    after.sort((a, b) => (a.dep === 'poss' ? -1 : b.dep === 'poss' ? 1 : a.i - b.i));
    for (const k of after) {
      if (used.has(k.i) && k.dep !== 'relcl') continue;
      if (k.dep === 'poss') { for (const x of kids(k)) if (x.dep === 'case') use(x.i); if (!/^(the|a|an)$/.test(det) && known) n.text = [prep, 'the', ...front, low].filter(Boolean).join(' '); noun(c, list, k, 'of', io); }
      else if (k.low === 'about' && kid(k, 'xcomp') && hasTo(kid(k, 'xcomp')!)) {
        // "Caesar, about to set out, …"
        use(k.i);
        list.push(...doing(c, n, kid(k, 'xcomp')!, 'aboutTo'));
      }
      else if (k.low === 'of' && !n.owner && known && /^(mine|yours|his|hers|ours|theirs)$/.test(kid(k, 'pobj')?.low ?? '') && !kids(kid(k, 'pobj')!).length) {
        // "a friend of yours": your friend
        const o = kid(k, 'pobj')!;
        const my = MINE[o.low] ?? o.low;
        n.owner = { text: my, pronoun: POSS[my] };
        use(k.i, o.i);
        say(c, 'of', o.low);
      }
      else if (k.dep === 'prep' || k.dep === 'agent') place(c, list, k, io);
      else if (/^(relcl|acl)$/.test(k.dep) && forTo(k)) { use(kid(k, 'mark')!.i); toDo.push({ c, n, k }); }
      else if (k.dep === 'relcl' && hasTo(k) && !subjectOf(k) && !asksIn(k) && !kids(k).some((x) => x.dep === 'prep' && !kids(x).length)) toDo.push({ c, n, k });
      else if (k.dep === 'relcl' && kids(k).some((x) => x.low === 'where' && x.dep === 'advmod' && ((some(x, 'joiner') && !(rel === 'subject' && D.relative)) || (rel === 'object' && askWord('where'))))) pendingOnAdjective.push({ c, k, as: false });
      else if (k.dep === 'relcl' || (k.dep === 'acl' && isVerbTok(k) && !/^VB[GN]?$/.test(k.tag))) { if (known || n.pronoun) hangRelative(c, n, k); else pendingOnAdjective.push({ c, k, as: false }); }
      else if (k.dep === 'acl' && hasTo(k)) toDo.push({ c, n, k });
      // "The boy, praised by the girl, ran"
      else if (k.dep === 'acl' && /^VB[GN]$/.test(k.tag) && rel === 'subject' && list === c.nouns && !c.participial && commaBefore(leftmost(k)) && commaBefore(rightmost(k) + 2) && !kids(k).some((x) => /^aux/.test(x.dep))) c.participial = asides(c, k);
      else if (k.dep === 'acl' && /^VB[GN]$/.test(k.tag)) list.push(...doing(c, n, k));
      else if (k.dep === 'acl') pendingOnAdjective.push({ c, k, as: false });
      else if (k.dep === 'appos' && REFL.test(k.low)) { use(k.i); const w = emphatic(); if (w) n.pronMods = [...(n.pronMods ?? []), w.id]; else c.unknown.push(k.low); }
      else if (k.dep === 'appos') { const side: EnglishNoun[] = []; noun(c, side, k, rel, io); if (side[0] && known && !n.beside) { n.beside = { ...side[0], ...(commaBefore(leftmost(k)) ? {} : { bare: true }) }; list.push(...side.slice(1)); } else list.push(...side); }
      else if (k.dep === 'conj') {
        const cc = ccFor(t, k);
        if (cc) use(cc.i);
        if (isVerbTok(k) && !some(k, 'noun') && (some(k, 'verb') || kids(k).some((x) => /^nsubj/.test(x.dep)))) { pendingOnAdjective.push({ c, k, as: false }); continue; }
        if (known) noun(c, list, k, rel, io, { by: /^(or|nor|but)$/.test(cc?.low ?? '') ? cc!.low : 'and', head: n }); else noun(c, list, k, rel, io);
      } else if (k.dep === 'cc') { if (!K.some((x) => x.dep === 'conj')) use(k.i); }
      else if (/^(advmod|npadvmod|neg)$/.test(k.dep)) { if (REFL.test(k.low)) { use(k.i); const w = emphatic(); if (w) n.pronMods = [...(n.pronMods ?? []), w.id]; else c.unknown.push(k.low); } else if (!adverb(c, k)) lost(c, k); }
      else if (k.dep === 'amod') { const had = adjIds.length; describe(k); if (adjIds.length > had) n.adjIds = [...new Set([...(n.adjIds ?? []), ...adjIds])]; }
      else if (k.dep === 'punct' || k.dep === 'case') use(k.i);
      else if (some(k, 'noun')) noun(c, list, k, 'object', io);
      else pendingOnAdjective.push({ c, k, as: false });
    }
  };
  /** "a sword to give", "no time to sing" */
  const toDo: { c: EnglishClauseReading; n: EnglishNoun; k: Tok }[] = [];

  // ---------------------------------------------------------------- the sentence
  const out: EnglishClauseReading[] = [];
  const roots = T.filter((t) => t.head === t.i && !isPunct(t));
  for (const r of roots) {
    // "The boy who saw the girl ran", read as "the boy who saw that the girl ran": nothing is left for him to have done
    const about = !isVerbTok(r) && !subjectOf(r) ? kid(r, 'relcl', 'acl') ?? (kid(r, 'pobj') && kid(kid(r, 'pobj')!, 'relcl')) : undefined;
    const taken = about && kid(about, 'ccomp');
    if (taken && subjectOf(taken) && !kid(taken, 'mark') && !commaBefore(leftmost(taken))) odd.push({ word: taken.i, why: 'main', not: subjectOf(taken)!.i });
    const o = clause(r);
    if (out.length && commaBefore(leftmost(r))) (o.before[0] ?? o.main).afterComma = true;
    out.push(...flat(o));
  }
  for (const { c, p, x } of withSubject) {
    const s = c.nouns.find((n) => n.rel === 'subject');
    const o = clause(x, { joiner: p.low });
    const w = word(s?.wordIds[0]);
    const g = w ? Object.entries(fixedValues(lang, w, ctx)).map(([k, val]) => { const cat = lang.grammar.categories.find((y) => y.id === k); return cat ? genderOf(cat, val) : undefined; }).find(Boolean) : undefined;
    const text = s?.plural ? 'they' : w?.kinds?.length && !w.kinds.includes('person') ? 'it' : g === 'f' ? 'she' : g === 'n' ? 'it' : 'he';
    if (s) o.main.nouns.unshift(s.pronoun ? { ...s } : { wordIds: [], text, plural: s.plural, rel: 'subject', pronoun: PRON[text] });
    if (o.main.verb) o.main.verb.features = { ...o.main.verb.features, tense: c.verb?.features.tense === 'past' ? 'past' : 'present', aspect: undefined };
    const first = p.i < (T.find((t) => t.head === t.i && !isPunct(t))?.i ?? 0);
    if (first) c.afterComma = true;
    out.splice(out.indexOf(c) + (first ? 0 : 1), 0, ...flat(o));
  }
  // what hangs on a describing word or a noun and is a clause of its own: "sure (that) he saw", "bigger than I thought"
  for (let x = pendingOnAdjective.shift(); x; x = pendingOnAdjective.shift()) {
    const { c, k } = x;
    if (used.has(k.i)) continue;
    if (hasTo(k) || (isVerbTok(k) && !subjectOf(k) && k.dep !== 'conj')) {
      if (forTo(k)) use(kid(k, 'mark')!.i);
      const m = clause(k, {});
      const inf: EnglishInfinitive = { wordIds: m.main.verb?.wordIds ?? [], text: `to ${m.main.verb?.features.voice === 'passive' ? 'be ' : ''}${spelled(k)}`, nouns: forTo(k) ? m.main.nouns : m.main.nouns.map((n) => (n.rel === 'subject' ? { ...n, rel: 'object' } : n)), ...(m.main.predicate ? { predicate: m.main.predicate } : {}), ...(m.main.verb?.negative ? { negative: true } : {}), ...(m.main.verb?.features.voice === 'passive' ? { passive: true } : {}), ...(m.main.infinitive ? { infinitive: m.main.infinitive } : {}) };
      c.unknown.push(...m.main.unknown);
      if (m.main.said) say(c, ...m.main.said);
      if (m.main.adverbs) (c.adverbs ??= []).push(...m.main.adverbs);
      if (!inf.wordIds.length) continue;
      if (c.nouns.length === 1 && c.nouns[0].text === 'it' && c.predicate) { c.infSubject = inf; c.nouns = []; } else if (!c.infinitive) c.infinitive = inf;
      out.splice(out.indexOf(c) + 1, 0, ...m.before, ...m.after);
      continue;
    }
    const mark = kid(k, 'mark');
    if (mark?.low === 'than' && !D.than) { listAll(c, k); continue; }
    if (mark) take(mark);
    const wh = asksIn(k);
    const cc = k.dep === 'conj' ? ccFor(T[k.head], k) : undefined;
    const o = clause(k, { joiner: cc ? cc.low : wh ? undefined : mark ? spelled(mark) : 'that', asked: !!wh });
    if (wh) o.main.asked = true;
    if (cc) use(cc.i);
    const at = out.indexOf(c);
    out.splice(at < 0 ? out.length : at + 1, 0, ...flat(o));
  }
  for (const { c, clauses } of late) { const at = out.indexOf(c); if (at >= 0) out.splice(at + 1, 0, ...clauses); else hanging.push({ c, under: { clauses } }); }
  for (const { c, under } of hanging) c.unknown.push(...saidIn(under));
  for (const { c, n, k } of toDo) {
    if (used.has(k.i)) continue;
    const o = clause(k, {});
    const m = o.main;
    const ids = m.verb?.wordIds ?? [];
    c.unknown.push(...m.unknown);
    if (m.adverbs) (c.adverbs ??= []).push(...m.adverbs);
    // ("no reason to defend him, or keep faith": the builder has no "to" to carry on from here)
    for (const x of o.after) if (x.carried && x.verb) { x.carried = undefined; x.verb.features = { tense: 'present' }; x.verb.text = x.verb.text.replace(/^to /, ''); }
    if (o.before.length || o.after.length) out.splice(out.indexOf(c) + 1, 0, ...o.before, ...o.after);
    if (m.said) say(c, ...m.said);
    const gdv = !m.nouns.length && c.verb && !c.there ? ctx.participles.find((p) => ids.includes(p.participleOf!.verbId) && participleDef(lang, p)?.kind === 'gerundive') : undefined;
    if (gdv && n.rel === 'object') n.adjIds = [...(n.adjIds ?? []), gdv.id];
    else if (ids.length && !c.infinitive) c.infinitive = { wordIds: ids, text: `to ${spelled(k)}`, nouns: forTo(k) ? m.nouns : m.nouns.map((x) => (x.rel === 'subject' ? { ...x, rel: 'object' } : x)), ...(m.predicate ? { predicate: m.predicate } : {}), ...(m.infinitive ? { infinitive: m.infinitive } : {}), ...(m.verb?.features.voice === 'passive' ? { passive: true } : {}), ...(m.verb?.negative ? { negative: true } : {}) };
    // ("the best way to win was to wait": room for one of them only)
    else if (ids.length) c.unknown.push(`to ${spelled(k)}`, ...m.nouns.map((x) => x.text));
  }
  // "If she could run, she would": the verb is said again; "The boy can": with none before it, the helper is the verb
  for (const [c, h] of alone) {
    const before = out.slice(0, out.indexOf(c)).reverse().find((x) => x.verb?.wordIds.length && !BE.has(x.verb.text.split(' ').pop()!));
    const not = h.not ? ['not'] : [];
    const be = (wordIds: ID[], aux: string[], form: Lex['form'], said: string) => { c.onlyHelper = undefined; c.verb = { wordIds, text: [...aux.filter((a) => a !== 'not'), said].join(' '), features: featuresFromEnglish(aux, form), negative: h.not }; };
    if (/^(do|does|did)$/.test(h.word)) {
      const act = glossed((x) => wordKind(syn, x) === 'verb', 'do', 'to do');
      if (h.word !== 'did' || !h.not || before) continue;
      if (act) be([act.id], ['did', 'not'], 'base', 'act'); else c.unknown.push('did');
    } else if (/^(have|has|had)$/.test(h.word)) continue;
    else if (before) {
      if (h.not && /^(and|but|or)$/.test(c.joiner ?? '')) continue;
      const form = h.have ? 'pp' : 'base';
      const again = [...D.by.values()].flat().find((p) => p.lex.kind === 'verb' && p.lex.wordId === before.verb!.wordIds[0] && p.lex.form === form);
      if (again) be(before.verb!.wordIds, [h.word, ...not, ...(h.have ? ['have'] : [])], form, again.lex.words.join(' '));
    } else if (D.can && !h.have && /^(can|could)$/.test(h.word)) {
      const s = c.nouns.find((n) => n.rel === 'subject');
      const third = !!s && !s.plural && (!s.pronoun || s.pronoun.person === 3);
      if (h.not) be([D.can.id], [h.word === 'could' ? 'did' : third ? 'does' : 'do', 'not'], 'base', 'able');
      else be([D.can.id], [], h.word === 'could' ? 'past' : third ? 'third' : 'base', 'able');
    }
  }
  // whatever is still there: named, never dropped
  const first = out[0];
  if (first) first.unknown.push(...listed);
  const left: string[] = [];
  for (const t of T) {
    if (used.has(t.i) || isPunct(t) || t.tag === 'POS') continue;
    if (!lexOf(t).length && first) { if (!first.unknown.includes(t.low)) first.unknown.push(t.low); } else left.push(t.low);
  }
  // a joining word the language has nothing for: the builder leaves it out without a word
  const joins = (g: string) => lang.words.some((x) => syn.connectorWordIds.includes(x.id) && x.meanings.some((m) => clean(m.gloss) === g));
  for (const c of out) if (c.joiner && c.verb?.wordIds.length && !/^(that|than|after|before|as if)$/.test(c.joiner) && !joins(c.joiner) && !(c.joiner === 'whether' && joins('if')) && !(D.absolute && /^(with|once|while|when|as)$/.test(c.joiner))) c.unknown.push(c.joiner);
  const place1 = (u: string) => { const f = u.split(' ')[0]; const k = T.findIndex((t) => t.low === f); return k < 0 ? T.length : k; };
  for (const c of out) c.unknown = [...new Set(c.unknown)].sort((a, b) => place1(a) - place1(b));
  return { clauses: out, left, odd, words, tree: T, kinds: T.map((t) => [...new Set(lexOf(t).map((l) => l.kind))]) };
}
