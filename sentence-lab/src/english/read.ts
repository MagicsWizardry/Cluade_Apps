/**
 * Plain English → the clause readings the old builder takes, by way of a parsed tree.
 *
 * The parser says how the words hang together; the dictionary says what each of them is. Whatever nothing was made of
 * comes back in `left`, so a bad reading can be noticed and another tried (see choose.ts).
 *
 * The shapes made here (what counts as `rel`, what goes into a verb's `text`) are the ones `englishToConlangPlain` in
 * omnes-res/src/engine/translate.ts expects.
 */
import {
  asksHow, englishBases, englishLexicon, featuresFromEnglish, isCopula, knowsWhat, linkingOf, notForTranslation,
  participleDef, participleWording, primaryGloss, pronounPos, resolveSyntax, SAYS, SEES_DOING, sentenceContext, wordKind,
  type EnglishClauseReading, type EnglishInfinitive, type EnglishNoun, type EnglishParticipial, type ID, type LanguageDoc, type Lex, type Word,
} from '../engine';
import type { English, Limits, ParsedWord } from './model';
import { tokenize } from './tokenize';

export interface TreeReading {
  clauses: EnglishClauseReading[];
  /** words of the sentence that nothing was made of, though the dictionary has them */
  left: string[];
  /** other signs that the tree is wrong */
  odd: { word: number; why: 'object' | 'kind' | 'role' }[];
  words: ParsedWord[];
  /** what the dictionary has each word as */
  kinds: Lex['kind'][][];
}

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
}
const dictionaries = new WeakMap<LanguageDoc, Dictionary>();
const clean = (g: string) => g.replace(/^=|=$/g, '').replace(/\./g, ' ').trim().toLowerCase();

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
  const prons = new Set(pronounPos(lang).map((p) => p.id));
  d = {
    by, syn, prons, ctx: sentenceContext(lang),
    be: lang.words.filter((w) => !notForTranslation(lang, w) && wordKind(syn, w) === 'verb' && isCopula(w)).map((w) => w.id),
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
  const source = typed.replace(/(\p{L})[’ʼ‘`´](?=\p{L})/gu, "$1'").replace(/([sS])’(?=\s)/gu, "$1'").replace(/[“”«»"‘’()[\]*_]/g, ' ').replace(/\s+/g, ' ').trim();
  const pieces = tokenize(source);
  if (!pieces.length) return { clauses: [], left: [], odd: [], words: [], kinds: [] };
  const words = english.parseWords(pieces.map((p) => p.text), pieces.map((p) => p.space), limits);
  const T: Tok[] = words.map((w, i) => ({ ...w, i, low: w.text.toLowerCase(), kids: [], own: [] }));
  for (const t of T) if (t.head !== t.i) T[t.head].kids.push(t.i);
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
    else if (t.low[0] === "'" && t.tag !== 'POS') {
      const v = BE.has(t.low) || t.dep === 'ROOT' ? t : h;
      t.low = ({ "'ll": 'will', "'re": 'are', "'m": 'am', "'ve": 'have', "'d": t.tag === 'MD' || /^VBP?$/.test(v.tag) ? 'would' : 'had', "'s": t.tag.startsWith('PRP') || T[t.i - 1]?.low === 'let' ? 'us' : t.dep === 'aux' && v.tag === 'VBN' ? 'has' : 'is' } as Record<string, string>)[t.low] ?? t.low;
    }
  }
  // "the man the king sent fled": a past form taken for a participle, with a subject and no helper
  for (const t of T) if (t.tag === 'VBN' && /^(ROOT|ccomp|conj|relcl|advcl)$/.test(t.dep) && t.kids.some((k) => /^nsubj/.test(T[k].dep) && k < t.i) && !t.kids.some((k) => /^aux/.test(T[k].dep)) && !(t.dep === 'conj' && T[t.head].tag === 'VBN')) t.tag = 'VBD';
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
  const lexOf = (t: Tok) => (t.unit ? t.unit.lex : t.own);
  const spelled = (t: Tok) => (t.unit ? t.unit.text : t.low);
  const take = (t: Tok) => { if (t.unit) for (let k = t.unit.from; k <= t.unit.to; k++) use(k); else use(t.i); };
  /** what hangs on it, or on another word of its phrase */
  const kids = (t: Tok): Tok[] => (t.unit
    ? T.filter((x) => (x.i < t.unit!.from || x.i > t.unit!.to) && x.head >= t.unit!.from && x.head <= t.unit!.to && x.head !== x.i)
    : t.kids.map((k) => T[k]).filter((k) => !k.unit || k.unit !== t.unit));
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
      if (x && to && !ownHaveTo && ((HAVE.has(v.low) && !kid(v, 'dobj', 'dative')) || (v.low === 'used' && x) || v.low === 'ought')) {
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
    relative?: boolean;
    asked?: boolean;
  }
  type Out = { main: EnglishClauseReading; before: EnglishClauseReading[]; after: EnglishClauseReading[]; aux: string[] };
  const flat = (o: Out) => [...o.before, o.main, ...o.after];
  const lost = (c: EnglishClauseReading, t: Tok) => { if (!c.unknown.includes(spelled(t))) c.unknown.push(spelled(t)); take(t); };
  const say = (c: EnglishClauseReading, ...ws: string[]) => { (c.said ??= []).push(...ws); };
  const leftmost = (t: Tok): number => { let m = t.i; for (const k of t.kids) if (!isPunct(T[k])) m = Math.min(m, leftmost(T[k])); return m; };
  const rightmost = (t: Tok): number => { let m = t.i; for (const k of t.kids) if (!isPunct(T[k])) m = Math.max(m, rightmost(T[k])); return m; };
  const commaBefore = (i: number) => /^[,;:–—-]+$/.test(T[i - 1]?.text ?? '');
  /** the word that joins this verb or noun to the one before: "and" hangs on the first of them */
  const ccFor = (first: Tok, second: Tok): Tok | undefined => {
    let best: Tok | undefined;
    for (const h of [second, first]) for (const k of kids(h)) if (k.dep === 'cc' && k.i < second.i && (h === second || k.i > first.i) && (!best || k.i > best.i)) best = k;
    if (best) return best;
    // "the boy, the girl and the king": before the last one
    const next = kids(second).find((k) => k.dep === 'conj' && k.dep === second.dep);
    return next ? ccFor(second, next) : undefined;
  };
  const isVerbTok = (t: Tok) => /^(V|MD)/.test(t.tag);
  const hasTo = (t: Tok) => kids(t).some((k) => k.low === 'to' && k.dep === 'aux');
  const subjectOf = (t: Tok) => kid(t, 'nsubj', 'nsubjpass', 'expl', 'csubj');

  const clause = (v0: Tok, io: In = {}): Out => {
    const c: EnglishClauseReading = { nouns: [], unknown: [], ...(io.joiner ? { joiner: io.joiner } : {}) };
    const parts: { at: number; clauses: EnglishClauseReading[] }[] = [];
    const add = (t: Tok, o: Out | EnglishClauseReading[]) => {
      const cs = Array.isArray(o) ? o : flat(o);
      const from = leftmost(t);
      if (cs[0] && from > 0 && commaBefore(from)) cs[0].afterComma = true;
      parts.push({ at: from, clauses: cs });
    };
    const { verb: v, hosts, aux, predicate } = collapse(v0);
    take(v);
    const all: Tok[] = [];
    let beMain = false;
    let ls: Lex[] = [];
    let w: Word | undefined;
    const bare = !isVerbTok(v) && !hosts.some(isVerbTok) && !aux.length && !subjectOf(v);
    if (bare) {
      // no verb at all: "An old house."
      if (some(v, 'adj') && !some(v, 'noun') && v.tag[0] === 'J') c.lone = { ids: idsOf(lexOf(v).filter((l) => l.kind === 'adj')).slice(0, 1), text: spelled(v) };
      else if (/^(N|PRP|CD|DT|W|J)/.test(v.tag)) noun(c, c.nouns, v, 'subject', io);
      else if (!adverb(c, v)) lost(c, v);
      for (const k of kids(v)) if (!used.has(k.i)) other(k);
      return finish();
    }

    // "… but the girl did not": a helper with no verb after it
    if (/^(do|does|did|have|has|had|can|could|will|would|shall|should|must|may|might)$/.test(v.low) && !kids(v).some((k) => /^(dobj|attr|acomp|ccomp|xcomp|prep|oprd|dative)$/.test(k.dep)) && !aux.some((a) => a !== 'not') && !io.relative && !io.asked && subjectOf(v)) {
      c.onlyHelper = { word: v.low, not: aux.includes('not') || kids(v).some((k) => k.low === 'not') };
      for (const k of kids(v).sort((a, b) => a.i - b.i)) if (!used.has(k.i)) other(k);
      return finish();
    }

    // the verb
    beMain = BE.has(v.low) || (!isVerbTok(v) && !verbLex(v).length) || !!predicate;
    let negative = aux.includes('not') || hosts.some((h) => kids(h).some((k) => k.low === 'not' && k.dep !== 'conj' && (use(k.i), true)));
    // "cannot run and sing": the helpers and the "not" said once
    if (!aux.length && io.helpers?.length && !subjectOf(v)) {
      const f = v.tag;
      const h = io.helpers;
      const goes = h.some((a) => HAVE.has(a) || BE.has(a)) && !h.includes('to') ? /^VB[NDG]$/.test(f) && !(BE.has(h.filter((a) => a !== 'not')[0]) && f === 'VBD') : /^VBP?$/.test(f) || lexOf(v).some((l) => l.form === 'base');
      if (goes) { aux.push(...h); negative = h.includes('not'); if (negative || h.some((a) => HAVE.has(a) || BE.has(a) || a === 'to')) c.carried = true; }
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
    const says = (re: RegExp) => ls.some((l) => word(l.wordId)?.meanings.some((m) => re.test(m.gloss.trim())));

    function infinitive(x: Tok, text?: string): EnglishInfinitive {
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
        nouns: m.nouns.map((n) => (n.rel === 'subject' ? { ...n, rel: 'object' } : n)),
        ...(m.predicate ? { predicate: m.predicate } : {}), ...(m.verb?.negative ? { negative: true } : {}), ...(passive ? { passive: true } : {}), ...(m.infinitive ? { infinitive: m.infinitive } : {}),
      };
    }
    function participial(x: Tok): EnglishParticipial {
      const having = kids(x).filter((k) => /^aux/.test(k.dep)).map((k) => k.low);
      const inner = clause(x, {}).main;
      const ids = idsOf(verbLex(x));
      const done = x.tag !== 'VBG' && !(having.includes('having') && !having.includes('been'));
      const p = participleFor(ids, done ? 'ed' : 'ing', having.includes('having') ? 'having' : 'plain');
      const and = kids(x).find((k) => k.dep === 'conj' && /^VB[GN]$/.test(k.tag));
      if (ids.length && !p) inner.unknown.push(spelled(x));
      return { wordId: p?.id, text: spelled(x), nouns: inner.nouns.filter((n) => n.rel !== 'subject'), adverbs: inner.adverbs, unknown: inner.unknown, ...(and ? { more: participial(and) } : {}) };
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
      switch (k.dep) {
        case 'punct': case 'aux': case 'auxpass': case 'mark': use(k.i); return;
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
            const n0 = c.nouns.length;
            noun(c, c.nouns, k, !c.there && called(k) ? 'vocative' : 'subject', io);
            const n = c.nouns[n0];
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
          else noun(c, c.nouns, k, 'object', io);
          return;
        case 'oprd':
          if (describesAlone(k)) { if (kid(v, 'dobj') || aux.some((a) => BE.has(a))) c.objectPredicate = adjective(c, k); else c.predicate = adjective(c, k); }
          else noun(c, c.nouns, k, 'object', io);
          return;
        case 'prep': case 'agent': place(c, c.nouns, k, io); return;
        case 'prt': case 'advmod':
          if (io.asked && !c.askAdv && /^(why|where|how|when)$/.test(k.low)) {
            const q = askWord(k.low);
            if (q) { c.askAdv = q.id; say(c, k.low); take(k); return; }
          }
          // "So she went": it joins, where the dictionary has it as a joining word
          if (/^(so|then|yet)$/.test(k.low) && !c.joiner && !io.relative && k.i === leftmost(v0) && lexOf(k).some((l) => l.kind === 'joiner')) { c.joiner = k.low; take(k); return; }
          if (/^(neither|either|both)$/.test(k.low)) { c.verbPair = k.low as 'both'; use(k.i); return; }
          if (!adverb(c, k)) lost(c, k);
          return;
        case 'preconj':
          if (/^(neither|either|both)$/.test(k.low)) { if (k.i < (subjectOf(v)?.i ?? -1)) c.clausePair = k.low as 'both'; else c.verbPair = k.low as 'both'; use(k.i); } else lost(c, k);
          return;
        case 'npadvmod': case 'tmod':
          if (called(k)) { noun(c, c.nouns, k, 'vocative', io); return; }
          if (REFL.test(k.low)) { const s = c.nouns.find((n) => n.rel === 'subject'); const own = emphatic(); if (own && s) s.pronMods = [...(s.pronMods ?? []), own.id]; else c.unknown.push(k.low); use(k.i); return; }
          if (!some(k, 'noun') && adverb(c, k)) return;
          {
            // (as the old reader has it: "every night" is when, "all night" how long, anything else as it stands)
            const m = kids(k).map((x) => x.low);
            const when = m.some((x) => /^(every|each|one)$/.test(x)) && Object.keys(syn.roleMarking.instrument ?? {}).length > 0;
            noun(c, c.nouns, k, when ? 'on' : m.includes('all') || m.includes('whole') ? 'for' : 'object', io);
          }
          return;
        case 'intj': case 'vocative': {
          if (some(k, 'noun') && called(k)) { noun(c, c.nouns, k, 'vocative', io); return; }
          if (!adverb(c, k)) lost(c, k);
          return;
        }
        case 'cc': {
          if (k.i > v.i && kids(v).some((x) => x.dep === 'conj' && x.i > k.i)) return;
          if (kids(v).some((x) => x.dep === 'conj' && x.i > k.i && k.i > v.i)) return;
          use(k.i);
          if (k.i < v.i && !c.joiner) c.joiner = k.low;
          else if (k.i < v.i) c.lead = k.low;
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
      if (some(k, 'noun')) { odd.push({ word: k.i, why: 'role' }); noun(c, c.nouns, k, 'object', io); return; }
      lost(c, k);
    }
    /** "Boy, run!", "I see you, king." */
    function called(k: Tok): boolean {
      if (!(/^N/.test(k.tag) || (some(k, 'noun') && /^(UH|JJ|VB|VBP)$/.test(k.tag))) || kids(k).some((x) => x.dep === 'det')) return false;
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
      const finite = /^(VBD|VBZ|VBP|MD)$/.test(k.tag) || kids(k).some((x) => /^aux/.test(x.dep) && x.low !== 'to') || BE.has(k.low);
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
      if (!s && to) { hang(infinitive(k)); return; }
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
      const mark = kids(k).find((x) => (x.dep === 'mark' || (x.dep === 'advmod' && x.tag === 'WRB') || (x.dep === 'advmod' && /^(once|while|as|so)$/.test(x.low))) && x.i < k.i);
      const s = subjectOf(k);
      if (hasTo(k) && !s) {
        const order = kids(k).filter((x) => x.i < k.i && x.low !== 'to' && /^(mark|advmod)$/.test(x.dep));
        for (const x of order) if (/^(so|as|order)$/.test(x.low)) { say(c, x.low); use(x.i); }
        if (beMain && c.nouns.length === 1 && c.nouns[0].text === 'it') { c.infSubject = infinitive(k); c.nouns = []; } else hang(infinitive(k));
        return;
      }
      const finite = /^(VBD|VBZ|VBP|VB|MD)$/.test(k.tag) || kids(k).some((x) => x.dep === 'aux' && !/^(having|being|to)$/.test(x.low)) || BE.has(k.low);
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
        // "as if old", "than before"
        if (mark && some(k, 'noun')) { take(mark); noun(c, c.nouns, k, spelled(mark), io); return; }
      }
      let j = mark ? spelled(mark) : undefined;
      // "Had he known, …": "if he had known"
      if (!mark && s && kids(k).some((x) => /^(had|were|should)$/.test(x.low) && /^aux/.test(x.dep) && x.i < s.i)) { j = 'if'; say(c, 'if'); }
      if (mark) take(mark);
      // "as if he were a king": "if", with "as if" listed; "even if"
      const asIf = mark?.low === 'if' && T[mark.i - 1]?.low === 'as' && !mark.unit;
      if (asIf) { use(mark!.i - 1); c.unknown.push('as if'); }
      const o = clause(k, { joiner: j });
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
        odd.push({ word: k.i, why: some(k, 'verb') && !some(k, 'noun') && !some(k, 'adj') ? 'kind' : 'role' });
        if (some(k, 'noun')) { const list: EnglishNoun[] = []; noun(c, list, k, 'object', io); if (list[0]) { list[0].joined = true; c.nouns.push(...list); } return; }
        if (describesAlone(k) && c.predicate) { (c.predicate.more ??= []).push({ join: (pre as 'and') ?? 'and', id: idsOf(lexOf(k).filter((l) => l.kind === 'adj'))[0] }); take(k); return; }
        if (!adverb(c, k)) lost(c, k);
        return;
      }
      if (c.verb === undefined && !isVerbTok(k)) return;
      // "who lives there and who sings"
      const own = io.relative && kids(k).find((x) => /^(who|which|that|whom)$/.test(x.low) && x.i < k.i);
      const skip = own ? new Set([...(io.skip ?? []), ...relativeRole(k).skip]) : io.skip;
      const o = clause(k, { joiner: pre, helpers: aux.length ? aux : io.helpers, skip, relative: io.relative, asked: false });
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
    for (const k of all) { if (used.has(k.i) && !(io.skip?.has(k.i))) { if (!/^(aux|auxpass|neg|prt|expl)$/.test(k.dep)) later.push(k); continue; } if (/^(advcl|xcomp|conj|ccomp)$/.test(k.dep)) later.push(k); else other(k); }
    for (const k of later) if (!used.has(k.i)) other(k);
    return finish();

    function finish(): Out {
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
      const before = parts.filter((p) => p.at < start).flatMap((p) => p.clauses);
      const after = parts.filter((p) => p.at >= start).flatMap((p) => p.clauses);
      if (before.length) {
        // "But when the girl came, the boy ran"
        const cc = kids(v0).find((k) => k.dep === 'cc' && k.i < start);
        if (cc && c.joiner === cc.low && !io.joiner) { c.joiner = undefined; if (before[0].joiner) before[0].lead = cc.low; else before[0].joiner = cc.low; }
        if (T.slice(0, start).some((t) => t.text === ',')) c.afterComma = true;
      }
      return { main: c, before, after, aux };
    }
  };
  const primary = (x?: Word) => (x ? primaryGloss(x).trim().toLowerCase() : '');
  const ING_AFTER = /^(to )?(stop|keep|keep on|go on|begin|start|continue|finish|cease|quit|like|love|enjoy|hate|prefer|avoid)( \(.*\))?$/i;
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
        if (deep && k.i < v.i + 1 && /^(nsubj|nsubjpass|dobj|prep|pobj|attr|acomp|advmod|poss|det|amod)$/.test(k.dep)) { const f = mine(k, deep - 1); if (f) return f; }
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
    return { skip, role: f?.role ?? (kids(r).some((k) => /^nsubj/.test(k.dep)) ? 'object' : 'subject') };
  };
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
    if (!p) { if (ids.length) c.unknown.push(spelled(x)); return [] as EnglishNoun[]; }
    n.adjIds = [...(n.adjIds ?? []), p.id];
    const list: EnglishNoun[] = [];
    for (const m of inner.main.nouns) {
      if (m.rel === 'subject') continue;
      if (m.rel === 'object' && !n.ptcpObject) { m.rel = 'ptcpObject'; n.ptcpObject = m; list.push(m); }
      else if (m.rel === 'by' && done && !n.ptcpAgent) { m.rel = 'ptcpAgent'; n.ptcpAgent = m; list.push(m); }
      else if (n.rel === 'object' && !['of', 'object'].includes(m.rel) && !m.joined) { (n.ptcpPlaces ??= []).push({ ...m }); list.push({ ...m, rel: 'ptcpObject' }); }
      else list.push(m);
    }
    return list;
  };
  const adverb = (c: EnglishClauseReading, k: Tok): boolean => {
    if (k.low === 'not') { if (c.verb) { c.verb.negative = true; use(k.i); } return !!c.verb; }
    for (const x of kids(k)) if (!used.has(x.i) && !isPunct(x)) {
      if (/^(advmod|neg|conj|npadvmod)$/.test(x.dep)) { if (x.low === 'not') { if (c.verb) c.verb.negative = true; use(x.i); } else if (!adverb(c, x)) lost(c, x); }
      else if (x.dep === 'cc') { use(x.i); if (/^(and|or)$/.test(x.low)) c.advJoin = x.low; }
      else if (x.dep === 'prep') place(c, c.nouns, x, {});
    }
    const l = lexOf(k).find((x) => x.kind === 'other' && !D.prons.has(word(x.wordId)?.posId ?? ''));
    const own = l?.wordId ?? (ALSO[spelled(k)] ? glossed(adverbial, ...ALSO[spelled(k)])?.id : undefined);
    if (!own) {
      // "in", "up", with no noun after it, where the dictionary has it before one only: nothing to build it with
      return false;
    }
    take(k);
    (c.adverbs ??= []).push(own);
    if (!l) say(c, ...spelled(k).split(' '));
    if (l && (l.comparative || l.superlative)) c.adverbDegree = { ...c.adverbDegree, [own]: l.comparative ? 'comparative' : 'superlative' };
    return true;
  };
  /** what's said with "is": "good and old", "bigger than the girl" */
  const adjective = (c: EnglishClauseReading, a: Tok): EnglishClauseReading['predicate'] => {
    const l = lexOf(a).find((x) => x.kind === 'adj');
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
        if (/^(advmod|npadvmod|neg)$/.test(k.dep)) { if (k.low === 'not') { if (c.verb) c.verb.negative = true; use(k.i); } else if (!adverb(c, k)) { if (some(k, 'noun')) noun(c, c.nouns, k, 'for', {}); else lost(c, k); } continue; }
        if (k.dep === 'prep') { const n = c.nouns.length; place(c, c.nouns, k, {}, as && k.low === 'as' ? 'like' : undefined); if (k.low === 'of' && c.nouns[n]) c.nouns[n].ofAdj = true; continue; }
        if (/^(xcomp|ccomp|advcl)$/.test(k.dep)) { pendingOnAdjective.push({ c, k, as }); continue; }
        if (k.dep === 'pobj') { noun(c, c.nouns, k, 'object', {}); continue; }
      }
    };
    walk(a);
    if (!l) {
      const p = participleFor(idsOf(lexOf(a).filter((x) => x.kind === 'verb' && /^(pp|past|ing)$/.test(x.form ?? ''))), a.tag === 'VBG' ? 'ing' : 'ed');
      if (!p) { if (!c.unknown.includes(spelled(a))) c.unknown.push(spelled(a)); return undefined; }
      return { wordIds: [p.id], text: spelled(a), kind: 'adj' };
    }
    return { wordIds: [l.wordId!], text: spelled(a), kind: 'adj', ...(l.comparative ? { comparative: true } : {}), ...(l.superlative ? { superlative: true } : {}), ...(more.length ? { more } : {}) };
  };
  const pendingOnAdjective: { c: EnglishClauseReading; k: Tok; as: boolean }[] = [];
  /** "by singing", "after seeing the girl" */
  const gerund = (c: EnglishClauseReading, list: EnglishNoun[], p: Tok, x: Tok, _io: In) => {
    take(p);
    const inner = clause(x, {}).main;
    const ids = idsOf(verbLex(x));
    const g = ctx.participles.find((q) => ids.includes(q.participleOf!.verbId) && participleDef(lang, q)?.kind === 'gerund');
    c.unknown.push(...inner.unknown);
    if (inner.said) say(c, ...inner.said);
    if (inner.adverbs) (c.adverbs ??= []).push(...inner.adverbs);
    if (!ids.length) return;
    const n: EnglishNoun = { wordIds: g ? [g.id] : [], text: `${spelled(p)} ${spelled(x)}`, plural: false, rel: spelled(p), gerund: true };
    list.push(n);
    for (const m of inner.nouns) {
      if (m.rel === 'subject') continue;
      if (m.rel === 'object' && !n.ptcpObject) { m.rel = 'ptcpObject'; n.ptcpObject = m; }
      list.push(m);
    }
  };
  /** "in the house", "to the house and to the river" */
  const place = (c: EnglishClauseReading, list: EnglishNoun[], p: Tok, io: In, as?: string, join?: string) => {
    if (io.skip?.has(p.i)) { take(p); for (const k of kids(p)) if (io.skip.has(k.i)) use(k.i); for (const k of kids(p)) if (!used.has(k.i) && /^(pobj|prep)$/.test(k.dep) && !io.skip.has(k.i)) noun(c, list, k, spelled(p), io); return; }
    const rel = as ?? spelled(p);
    const objects = kids(p).filter((k) => /^(pobj|pcomp|prep|dobj|amod|advmod|npadvmod)$/.test(k.dep));
    const main = objects.filter((k) => /^(pobj|dobj)$/.test(k.dep));
    if (!main.length && !objects.some((k) => /^(pcomp|prep)$/.test(k.dep))) {
      if (!adverb(c, p)) lost(c, p);
      for (const k of kids(p)) if (!used.has(k.i) && !isPunct(k) && k.dep !== 'cc' && k.dep !== 'conj') { if (!adverb(c, k)) lost(c, k); }
    } else take(p);
    for (const k of objects) {
      if (used.has(k.i)) continue;
      const n0 = list.length;
      if (/^(pobj|dobj)$/.test(k.dep)) {
        if (isVerbTok(k) && k.tag === 'VBG' && !some(k, 'noun')) gerund(c, list, p, k, io);
        else noun(c, list, k, rel, io);
      } else if (k.dep === 'pcomp') {
        if (k.tag === 'VBG' && !kid(k, 'nsubj')) gerund(c, list, p, k, io);
        else if (asksIn(k)) { const n = headless(c, k, asksIn(k)!, rel); if (n) list.push(n); }
        else pendingOnAdjective.push({ c, k, as: false });
      } else if (k.dep === 'prep') place(c, list, k, io);
      else if (!adverb(c, k)) lost(c, k);
      if (join && list[n0]) list[n0].placeJoin = join as 'and';
    }
    for (const k of kids(p)) if (k.dep === 'conj' && !used.has(k.i)) {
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
    const prep = ['subject', 'object', 'vocative', 'absolute', 'subjectComplement', 'ptcpObject'].includes(rel) ? undefined : rel;
    const n: EnglishNoun = { wordIds: [], text: t.low, plural: /^NNP?S$/.test(t.tag), rel };
    const K = kids(t).filter((k) => !isPunct(k));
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
    } else if (/^(someone|somebody|something|anyone|anybody|anything)$/.test(low) && !nouns.length) {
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
      indef(w, low, low !== 'each');
      if (w) say(c, low);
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
      if (!/^N/.test(t.tag) || nouns.every((l) => l.plural)) n.plural = nouns.every((l) => l.plural) || n.plural;
      n.text = low;
    } else if (adjs.length) {
      // "the good sing", "many ran", "sees the others"
      const v = T[t.head];
      n.wordIds = [adjs[0].wordId!];
      n.pronWord = { wordId: adjs[0].wordId!, kind: 'indefinite' };
      n.plural = /^(many|few|several|most|others|both|two|three|four|five|six|seven|eight|nine|ten)$/.test(low) || /^NNP?S$/.test(t.tag) || (K.some((k) => k.low === 'the') && low !== 'other' && !(rel === 'subject' && v?.tag === 'VBZ'));
      if (adjs[0].superlative) n.supIds = [adjs[0].wordId!];
      if (/^(many|few|others?|most|several)$/.test(low)) n.gen = 'm';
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
      const l = lexOf(k).find((x) => x.kind === 'adj');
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
      else if (k.dep === 'prep' || k.dep === 'agent') place(c, list, k, io);
      else if (k.dep === 'relcl' || (k.dep === 'acl' && isVerbTok(k) && !/^VB[GN]?$/.test(k.tag))) { if (known || n.pronoun) hangRelative(c, n, k); else pendingOnAdjective.push({ c, k, as: false }); }
      else if (k.dep === 'acl' && hasTo(k)) toDo.push({ c, n, k });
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
    const o = clause(r);
    if (out.length && commaBefore(leftmost(r))) (o.before[0] ?? o.main).afterComma = true;
    out.push(...flat(o));
  }
  // what hangs on a describing word or a noun and is a clause of its own: "sure (that) he saw", "bigger than I thought"
  for (let x = pendingOnAdjective.shift(); x; x = pendingOnAdjective.shift()) {
    const { c, k } = x;
    if (used.has(k.i)) continue;
    if (hasTo(k) || (isVerbTok(k) && !subjectOf(k) && k.dep !== 'conj')) {
      const m = clause(k, {});
      const inf: EnglishInfinitive = { wordIds: m.main.verb?.wordIds ?? [], text: `to ${m.main.verb?.features.voice === 'passive' ? 'be ' : ''}${spelled(k)}`, nouns: m.main.nouns.map((n) => (n.rel === 'subject' ? { ...n, rel: 'object' } : n)), ...(m.main.predicate ? { predicate: m.main.predicate } : {}), ...(m.main.verb?.negative ? { negative: true } : {}), ...(m.main.verb?.features.voice === 'passive' ? { passive: true } : {}), ...(m.main.infinitive ? { infinitive: m.main.infinitive } : {}) };
      c.unknown.push(...m.main.unknown);
      if (m.main.said) say(c, ...m.main.said);
      if (m.main.adverbs) (c.adverbs ??= []).push(...m.main.adverbs);
      if (!inf.wordIds.length) continue;
      if (c.nouns.length === 1 && c.nouns[0].text === 'it' && c.predicate) { c.infSubject = inf; c.nouns = []; } else if (!c.infinitive) c.infinitive = inf;
      out.splice(out.indexOf(c) + 1, 0, ...m.before, ...m.after);
      continue;
    }
    const mark = kid(k, 'mark');
    if (mark) take(mark);
    const wh = asksIn(k);
    const cc = k.dep === 'conj' ? ccFor(T[k.head], k) : undefined;
    const o = clause(k, { joiner: cc ? cc.low : wh ? undefined : mark ? (mark.low === 'as' && x.as ? 'than' : spelled(mark)) : 'that', asked: !!wh });
    if (wh) o.main.asked = true;
    if (cc) use(cc.i);
    const at = out.indexOf(c);
    out.splice(at < 0 ? out.length : at + 1, 0, ...flat(o));
  }
  for (const { c, n, k } of toDo) {
    if (used.has(k.i)) continue;
    const m = clause(k, {}).main;
    const ids = m.verb?.wordIds ?? [];
    c.unknown.push(...m.unknown);
    if (m.said) say(c, ...m.said);
    const gdv = !m.nouns.length && c.verb && !c.there ? ctx.participles.find((p) => ids.includes(p.participleOf!.verbId) && participleDef(lang, p)?.kind === 'gerundive') : undefined;
    if (gdv && n.rel === 'object') n.adjIds = [...(n.adjIds ?? []), gdv.id];
    else if (ids.length && !c.infinitive) c.infinitive = { wordIds: ids, text: `to ${spelled(k)}`, nouns: m.nouns.map((x) => (x.rel === 'subject' ? { ...x, rel: 'object' } : x)), ...(m.verb?.negative ? { negative: true } : {}) };
  }
  // whatever is still there: named, never dropped
  const first = out[0];
  const left: string[] = [];
  for (const t of T) {
    if (used.has(t.i) || isPunct(t) || t.tag === 'POS') continue;
    if (!lexOf(t).length && first) { if (!first.unknown.includes(t.low)) first.unknown.push(t.low); } else left.push(t.low);
  }
  for (const c of out) c.unknown = [...new Set(c.unknown)];
  return { clauses: out, left, odd, words, kinds: T.map((t) => [...new Set(lexOf(t).map((l) => l.kind))]) };
}
