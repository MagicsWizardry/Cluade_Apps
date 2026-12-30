/**
 * What the helper on the Translation page knows by itself, with no model: what each English word is and does in its
 * sentence, and which constructions of the language's own grammar fit it. Each construction comes with an example that
 * was built and read back; one the grammar has no way for yet says which setting makes it.
 */
import { automaticEnglish } from '../translate';
import { glossText } from '../gloss';
import { sentenceContext, participleDef, primaryGloss, effectiveLemma, paradigm, participleWord, posCategories } from '../morphology';
import { absoluteCase, hortativeForm, infinitiveBundle, isCopula, resolveSyntax, unrealForms, wordKind } from '../syntax';
import { valueMeans } from '../casemeaning';
import { buildPassage, checkPassage, sentenceSpans } from '../checktext';
import { spell } from '../orthography';
import { notForTranslation } from '../tags';
import type { ID, LanguageDoc, VerbalKind, Word } from '../types';
import type { Lex } from '../translate';
import type { English } from './english/model';
import type { Node } from './english/mend';
import { kindOfTag, readBest, readWithKinds } from './english/best';
import { dictionaryOf } from './english/read';

/** One English word: "strong: adjective used as a noun, owns “souls”". */
export interface WordType {
  word: string;
  sentence: number;
  type: string;
  does?: string;
  /** what the dictionary has for it */
  entry?: string;
  wordId?: ID;
  /** the dictionary doesn't have it, or only as something else */
  note?: string;
}

export interface Construction {
  id: string;
  name: string;
  /** what it is, in a few words */
  what: string;
  /** the English it fits */
  from: string;
  /** built by the app and read back the same */
  example?: { text: string; english: string };
  /** a form of it, when no example could be built */
  form?: { text: string; english: string };
  /** no way in the grammar yet: what it needs, and where that is set */
  setting?: { needs: string; where: string };
}

const letters = (t?: Node) => !!t && /[\p{L}\p{N}]/u.test(t.text);
const q = (s: string) => `“${s}”`;
const isVerb = (t: Node) => /^V/.test(t.tag);
const isNoun = (t: Node) => /^NN/.test(t.tag);
const isName = (t: Node) => /^NNPS?$/.test(t.tag);
const BE = /^(is|are|was|were|am|be|been|being|'s|'re|'m)$/;
const NOUN_PLACE = /^(nsubj|nsubjpass|dobj|iobj|dative|pobj|poss|appos)$/;

class Tree {
  kids: Node[][];
  constructor(public T: Node[], public lex: (t: Node) => Lex[]) {
    this.kids = T.map(() => []);
    for (const t of T) if (t.head !== t.i) this.kids[t.head]?.push(t);
  }
  kid(t: Node, ...deps: string[]): Node | undefined { return this.kids[t.i].find((k) => deps.includes(k.dep)); }
  head(t: Node): Node | undefined { return t.head === t.i ? undefined : this.T[t.head]; }
  /** the first of a list: "the boy and the girl" have one part in the sentence */
  first(t: Node): Node { let x = t; for (let n = 0; x.dep === 'conj' && x.head !== x.i && n < 9; n++) x = this.T[x.head]; return x; }
  under(t: Node): Node[] { return [t, ...this.kids[t.i].flatMap((k) => this.under(k))]; }
  /** the words from the first to the last of those that hang on it */
  said(t: Node, without: Node[] = []): string {
    const out = new Set(without.flatMap((w) => this.under(w)).map((x) => x.i));
    const all = this.under(t).filter((x) => !out.has(x.i)).sort((a, b) => a.i - b.i);
    while (all.length && !letters(all[0])) all.shift();
    while (all.length && !letters(all[all.length - 1])) all.pop();
    const s = all.map((x) => x.text).join(' ').replace(/ ([,.;:!?])/g, '$1').replace(/ ('s|n't|'re|'m|'ll|'ve|'d)\b/g, '$1');
    return s.length > 60 ? `${s.slice(0, 57).trimEnd()}…` : s;
  }
  subject(v: Node): Node | undefined { return this.kid(this.first(v), 'nsubj', 'nsubjpass') ?? this.kid(v, 'nsubj', 'nsubjpass'); }
  passive(v: Node): boolean { return !!this.kid(v, 'auxpass', 'nsubjpass'); }
  /** an adjective standing where a noun does: "the souls of the strong" */
  asNoun(t: Node): boolean {
    const f = this.first(t);
    const kinds = new Set(this.lex(t).map((l) => l.kind));
    const adjective = /^JJ/.test(t.tag) || (isNoun(t) && !isName(t) && kinds.has('adj') && !kinds.has('noun'));
    if (!adjective || kinds.has('noun') && !/^JJ/.test(t.tag)) return false;
    // "the strong soul": it describes the noun after it
    const next = this.T[t.i + 1];
    if (next && isNoun(next) && t.head === next.i) return false;
    return NOUN_PLACE.test(f.dep);
  }
}

function treeOf(lang: LanguageDoc, sentence: string, e: English): Tree {
  const D = dictionaryOf(lang);
  const lex = (t: Node): Lex[] => (D.by.get(t.low) ?? []).filter((p) => p.toks.length === 1).map((p) => p.lex);
  let T = readBest(lang, sentence, e).tree ?? [];
  // the dictionary has the last word on what a word is: "the king owns …" where "owns" was taken for a noun
  const wrong = (T: Node[]) => new Map(T.flatMap((t) => {
    const k = kindOfTag(t.tag), has = new Set(lex(t).map((l) => l.kind));
    const other = [...has].find((x) => x === 'verb' || x === 'noun' || x === 'adj');
    return k && other && !has.has(k) && !isName(t) ? [[t.i, other] as const] : [];
  }));
  const kinds = wrong(T);
  if (kinds.size) { const again = readWithKinds(lang, sentence, e, kinds).tree; if (again && again.length === T.length && wrong(again).size < kinds.size) T = again; }
  return new Tree(T, lex);
}

const KIND: Record<Lex['kind'], string> = { noun: 'noun', verb: 'verb', adj: 'adjective', prep: 'preposition', joiner: 'joining word', other: 'small word' };

/** What a word is, and what it does. Nothing for "the", "a" and punctuation. */
function typeOf(X: Tree, t: Node): { type: string; does?: string; wants?: Lex['kind'][] } | undefined {
  if (!letters(t) || t.tag === 'POS' || (/^(a|an|the)$/.test(t.low) && t.dep === 'det')) return undefined;
  const h = X.head(t), f = X.first(t), fh = X.head(f);
  const of = (x?: Node) => (x ? q(x.text) : '');
  const place = (): string | undefined => {
    if (!fh) return undefined;
    switch (f.dep) {
      case 'nsubj': return X.passive(fh) ? `what ${of(fh)} is done to` : BE.test(fh.low) ? `subject of ${of(fh)}` : `does ${of(fh)}`;
      case 'nsubjpass': return `what ${of(fh)} is done to`;
      case 'dobj': return `object of ${of(fh)}`;
      case 'iobj': case 'dative': return `who gets it (${of(fh)})`;
      case 'poss': return `owns ${of(fh)}`;
      case 'attr': { const s = X.subject(fh); return s ? `what ${of(s)} is` : undefined; }
      case 'appos': return `says who or what ${of(fh)} is`;
      case 'compound': return `goes with the noun ${of(fh)}`;
      case 'npadvmod': return `says when, or how much (${of(fh)})`;
      case 'pobj': {
        const on = X.head(fh);
        if (fh.low === 'of' && on && isNoun(on)) return `owns ${of(on)} (“of”)`;
        if (fh.low === 'by' && on && isVerb(on) && (X.passive(on) || on.tag === 'VBN')) return `does ${of(on)} (after “by”)`;
        return `after ${of(fh)}`;
      }
      default: return undefined;
    }
  };
  if (X.asNoun(t)) return { type: 'adjective used as a noun', does: place(), wants: ['adj'] };
  if (isName(t)) return { type: 'name', does: place(), wants: ['noun'] };
  if (isNoun(t)) return { type: /S$/.test(t.tag) ? 'noun, plural' : 'noun', does: place(), wants: ['noun'] };
  if (/^JJ/.test(t.tag)) {
    const s = /^(acomp|oprd)$/.test(f.dep) && fh ? X.subject(fh) : undefined;
    return { type: t.tag === 'JJR' ? 'adjective, comparative' : t.tag === 'JJS' ? 'adjective, superlative' : 'adjective', does: s ? `says what ${of(s)} is` : f.dep === 'amod' ? `describes ${of(fh)}` : undefined, wants: ['adj'] };
  }
  if (t.tag === 'MD' || /^aux/.test(t.dep) || t.dep === 'neg') {
    if (t.low === 'to') return { type: 'marks the infinitive', does: h ? of(h) : undefined, wants: [] };
    return { type: t.dep === 'neg' ? '“not”' : 'helping verb', does: h ? `goes with ${of(h)}` : undefined };
  }
  if (isVerb(t)) {
    const aux = X.kids[t.i].filter((k) => /^aux/.test(k.dep)).map((k) => k.low);
    const wants: Lex['kind'][] = ['verb'];
    const d = f.dep;
    if (aux.includes('to')) {
      if (/^(xcomp|ccomp)$/.test(d)) return { type: 'infinitive', does: `goes with ${of(fh)}`, wants };
      if (d === 'advcl') return { type: 'infinitive', does: `says what for (${of(fh)})`, wants };
      if (/^(relcl|acl)$/.test(d)) return { type: 'infinitive', does: `goes with the noun ${of(fh)}`, wants };
      return { type: 'infinitive', does: /^c?subj|^nsubj|^csubj/.test(d) ? `subject of ${of(fh)}` : undefined, wants };
    }
    const helped = aux.some((a) => /^(be|am|is|are|was|were|been|being|'s|'re|'m|have|has|had|'ve|get|got)$/.test(a));
    if (t.tag === 'VBG' && !helped) {
      if (d === 'amod' || d === 'acl') return { type: 'participle (-ing)', does: `describes ${of(fh)}`, wants };
      if (d === 'advcl') { const s = fh && X.subject(fh); return { type: 'participle (-ing)', does: s ? `says what else ${of(s)} does` : `goes with ${of(fh)}`, wants }; }
      if (/^(pcomp|pobj)$/.test(d)) return { type: 'verb used as a noun (gerund)', does: `after ${of(fh)}`, wants };
      if (/^(csubj|nsubj|dobj|xcomp|attr)$/.test(d)) return { type: 'verb used as a noun (gerund)', does: /subj/.test(d) ? `subject of ${of(fh)}` : `goes with ${of(fh)}`, wants };
    }
    if (t.tag === 'VBN' && !helped) {
      if (/^(amod|acl|advcl)$/.test(d)) return { type: 'participle (done to it)', does: `describes ${of(d === 'advcl' && fh ? X.subject(fh) ?? fh : fh)}`, wants };
    }
    const clause = d === 'relcl' ? `in the clause about ${of(fh)}` : d === 'ccomp' ? `in the clause under ${of(fh)}` : d === 'advcl' ? (X.kid(f, 'mark') ?? X.kid(f, 'advmod')) ? `in the clause with ${of(X.kid(f, 'mark') ?? X.kid(f, 'advmod'))}` : undefined : undefined;
    return { type: X.passive(t) ? 'verb, passive' : 'verb', does: clause, wants };
  }
  if (/^(WP|WDT|WP\$|WRB)$/.test(t.tag)) {
    let c: Node | undefined = h;
    while (c && !isVerb(c) && X.head(c)) c = X.head(c);
    if (c?.dep === 'relcl') return { type: 'relative word', does: `stands for ${of(X.head(c))}` };
    if (t.tag === 'WRB' && c?.dep === 'advcl') return { type: 'joining word', does: `starts the clause of ${of(c)}`, wants: ['joiner'] };
    return { type: 'question word' };
  }
  if (t.tag === 'PRP$') return { type: 'pronoun, owner', does: h ? `owns ${of(h)}` : undefined };
  if (t.tag === 'PRP') return { type: /sel(f|ves)$/.test(t.low) ? 'pronoun, reflexive' : 'pronoun', does: place() };
  if (t.dep === 'mark' || t.dep === 'cc' || t.dep === 'preconj') {
    if (t.dep === 'cc') { const b = h && X.kid(h, 'conj'); return { type: 'joining word', does: h && b ? `joins ${of(h)} and ${of(b)}` : undefined, wants: ['joiner'] }; }
    return { type: 'joining word', does: h ? `starts the clause of ${of(h)}` : undefined, wants: ['joiner'] };
  }
  if (t.dep === 'prt') return { type: 'part of the verb', does: h ? `${q(`${h.text} ${t.text}`)}` : undefined };
  if (t.low === 'than') return { type: 'word of comparison', does: h ? `goes with ${of(h)}` : undefined };
  if (t.tag === 'IN' || t.tag === 'TO') { const n = X.kid(t, 'pobj', 'pcomp'); return { type: 'preposition', does: n && h ? `ties ${of(n)} to ${of(h)}` : undefined, wants: ['prep'] }; }
  if (t.tag === 'EX') return { type: '“there” of “there is”', wants: [] };
  if (/^RB/.test(t.tag)) return { type: t.tag === 'RBR' ? 'adverb, comparative' : t.tag === 'RBS' ? 'adverb, superlative' : 'adverb', does: h ? `goes with ${of(h)}` : undefined };
  if (t.tag === 'CD') return { type: 'number', does: t.dep === 'nummod' && h ? `counts ${of(h)}` : place() };
  if (/^(DT|PDT)$/.test(t.tag)) return { type: t.dep === 'det' || t.dep === 'predet' ? 'pointing or counting word' : 'pronoun', does: t.dep === 'det' && h ? `goes with ${of(h)}` : place() };
  return { type: t.tag === 'UH' ? 'exclamation' : 'other' };
}

/** What each word of the English is, from the parser, with what the dictionary has for it. */
export function wordTypes(lang: LanguageDoc, english: string, e: English): WordType[] {
  const ctx = sentenceContext(lang);
  const D = dictionaryOf(lang);
  return sentenceSpans(english).flatMap((s, sentence) => {
    const X = treeOf(lang, s.text, e);
    const out: WordType[] = [];
    for (const t of X.T) {
      const w = typeOf(X, t);
      if (!w) continue;
      // (several words that are one entry: "get up")
      const units = (D.by.get(t.low) ?? []).filter((p) => p.toks.length > 1 && p.toks.every((x, k) => X.T[t.i + k]?.low === x));
      const all = [...units.map((u) => u.lex), ...X.lex(t)].filter((l) => l.wordId);
      const hit = (w.wants && all.find((l) => w.wants!.includes(l.kind))) ?? all[0];
      const be = isVerb(t) && BE.test(t.low);
      const word = hit && w.wants?.length !== 0 ? ctx.byId.get(hit.wordId!) : undefined;
      const fits = !w.wants || !hit || w.wants.includes(hit.kind);
      // (small words may be said by a form or left unsaid, so only words with a meaning of their own get a note)
      const own = !be && w.wants?.some((k) => k === 'noun' || k === 'verb' || k === 'adj') || /^(RB|CD)/.test(t.tag) || (w.wants?.includes('joiner') && t.low !== 'that');
      out.push({
        word: t.text, sentence, type: w.type, ...(w.does ? { does: w.does } : {}),
        ...(word && fits ? { entry: spell(effectiveLemma(word, ctx), lang.orthography), wordId: word.id } : {}),
        ...(!hit && own && !isName(t) ? { note: 'not in the dictionary' } : word && !fits && own ? { note: `in the dictionary only as a ${KIND[hit!.kind]}: ${spell(effectiveLemma(word, ctx), lang.orthography)}` } : {}),
      });
    }
    return out;
  });
}

// ------------------------------------------------------------------ constructions

interface Say { base: string; past: string; pp: string; ing: string; third: string }
interface Words { nouns: string[]; verbs: Say[]; plain: Say[]; adjs: string[] }

const SHORT = /^(to )?[a-z]+$/i;
/** Words for the examples: those of the sentence first, then others of the dictionary. */
function wordsFor(lang: LanguageDoc, trees: Tree[]): Words {
  const D = dictionaryOf(lang);
  const own = { noun: new Set<ID>(), verb: new Set<ID>(), adj: new Set<ID>() };
  for (const X of trees) for (const t of X.T) for (const l of X.lex(t)) {
    if (!l.wordId || (l.kind !== 'noun' && l.kind !== 'verb' && l.kind !== 'adj')) continue;
    if (l.kind === 'noun' ? isNoun(t) : l.kind === 'verb' ? isVerb(t) : /^JJ/.test(t.tag)) own[l.kind].add(l.wordId);
  }
  const usable = lang.words.filter((w) => !notForTranslation(lang, w) && SHORT.test(primaryGloss(w).trim()) && !w.special && !w.deponent && !w.impersonal);
  const gloss = (w: Word) => primaryGloss(w).trim().toLowerCase().replace(/^to /, '');
  const order = (re: RegExp[], w: Word) => { const k = re.findIndex((r) => r.test(gloss(w))); return k < 0 ? re.length : k; };
  const pick = (kind: 'noun' | 'verb' | 'adjective', set: Set<ID>, common: RegExp[], ok: (w: Word) => boolean = () => true) =>
    usable.filter((w) => wordKind(D.syn, w) === kind && ok(w)).map((w) => ({ w, o: set.has(w.id) ? -1 : order(common, w) })).filter((x) => x.o < common.length).sort((a, b) => a.o - b.o).slice(0, 4).map((x) => x.w);
  const say = (w: Word): Say => {
    const a = { ...automaticEnglish(gloss(w)), ...Object.fromEntries(Object.entries(w.english ?? {}).filter(([, v]) => v)) } as ReturnType<typeof automaticEnglish>;
    const g = gloss(w);
    return { base: g, past: a.past, pp: a.pastParticiple, ing: a.ing, third: a.plural && !w.english?.plural ? a.plural : `${g}s` };
  };
  const body = (w: Word) => !isCopula(w) && !w.complement && !w.linking && !/^(have|do|make|let|can|must|may|will|want|need)$/.test(gloss(w));
  const people = [/^(man|woman|boy|girl|king|queen)$/, /^(mother|father|child|person|god|friend|son|daughter)$/, /^(house|city|dog|horse|river|tree)$/];
  const doing = [/^(see|praise|love|help|find)$/, /^(kill|know|hear|build|take|hold|protect|fight)$/];
  const going = [/^(run|come|sing|walk)$/, /^(go|sleep|fall|speak|fight|live)$/];
  const like = [/^(good|big|strong|old)$/, /^(small|beautiful|new|bad|great|tall|wise|free)$/];
  // (a noun of the sentence that isn't somebody makes odd examples: people first)
  const nouns = pick('noun', own.noun, people);
  const known = nouns.map(gloss).sort((a, b) => +!people[0].test(a) - +!people[0].test(b));
  return {
    nouns: known,
    verbs: pick('verb', own.verb, doing, (w) => body(w) && (w.valency ? w.valency !== 'intransitive' : doing.some((r) => r.test(gloss(w))))).map(say),
    plain: pick('verb', own.verb, going, (w) => body(w) && w.valency !== 'transitive' && w.valency !== 'ditransitive').map(say),
    adjs: pick('adjective', own.adj, like).map(gloss),
  };
}

interface Spec {
  id: string; name: string; what: string;
  /** the piece of the English it fits */
  fits(X: Tree): string | undefined;
  /** "what it needs: where that is set", when the grammar has no way for it */
  missing(lang: LanguageDoc): string | undefined;
  /** English to build an example from */
  say(w: { a: string; b: string; v: Say; r: Say; adj: string; done: boolean }, lang: LanguageDoc): string[];
  /** the example really has it */
  has?(lang: LanguageDoc, words: Word[], bundles: Record<ID, ID>[]): boolean;
  /** which verbal form to show when no example can be built */
  form?: VerbalKind;
}

const VERBAL = 'Grammar → Parts of speech → the verb → Participles';
const CLAUSES = 'AI & corpus → Sentence structure → Verbs that take a clause';
const defs = (lang: LanguageDoc, kind: VerbalKind) => lang.grammar.partsOfSpeech.flatMap((p) => p.participles ?? []).filter((d) => (d.kind ?? 'participle') === kind && !!d.declineAs);
const means = (lang: LanguageDoc, m: string) => lang.grammar.categories.some((c) => c.values.some((v) => valueMeans(c, v.id) === m));
const verbSaying = (lang: LanguageDoc, type: string, first: string[]) =>
  lang.words.filter((w) => w.complement?.type === type && !notForTranslation(lang, w)).map((w) => primaryGloss(w).trim().toLowerCase().replace(/^to /, '')).sort((a, b) => at(first, a) - at(first, b))[0];
const at = (list: string[], g: string) => { const k = list.indexOf(g); return k < 0 ? list.length : k; };
const s3 = (g: string) => (/(s|x|ch|sh|o)$/.test(g) ? `${g}es` : /[^aeiou]y$/.test(g) ? `${g.slice(0, -1)}ies` : `${g}s`);
const verbalUsed = (kind: VerbalKind) => (lang: LanguageDoc, words: Word[]) => words.some((w) => { const d = participleDef(lang, w); return !!d && (d.kind ?? 'participle') === kind; });
const infUsed = (lang: LanguageDoc, _w: Word[], bundles: Record<ID, ID>[]) => { const inf = Object.entries(infinitiveBundle(lang, resolveSyntax(lang)) ?? {}); return inf.length > 0 && bundles.some((b) => inf.every(([c, v]) => b[c] === v)); };
const find = (X: Tree, f: (t: Node) => boolean): Node | undefined => X.T.find(f);
const MOVES = /^(go|come|run|walk|ride|sail|travel|return|leave|send|hurry|rush|went|came|ran|rode|sent|goes|comes|runs|gone)$/;
const inf = (X: Tree, t: Node) => isVerb(t) && X.kids[t.i].some((k) => k.low === 'to' && /^aux/.test(k.dep));
const purpose = (X: Tree, t: Node) => inf(X, t) && (t.dep === 'advcl' || (t.dep === 'xcomp' && MOVES.test(X.head(t)!.low)));

const SPECS: Spec[] = [
  {
    id: 'relative', name: 'Relative clause', what: 'a clause about a noun (“the boy who runs”)',
    fits: (X) => { const r = find(X, (t) => t.dep === 'relcl' && !inf(X, t)) ?? find(X, (t) => t.dep === 'acl' && /^VB[GN]$/.test(t.tag)); return r && X.said(X.head(r)!); },
    missing: (l) => (l.words.some((w) => w.special === 'relative') ? undefined : 'a relative word (“who”): in its dictionary entry, “Special word” → relative'),
    say: ({ a, b, v, adj, r }) => [`The ${a} who ${v.past} the ${b} is ${adj}.`, `The ${a} who ${r.past} is ${adj}.`],
    has: (_l, ws) => ws.some((w) => w.special === 'relative'),
  },
  {
    id: 'participle', name: 'Participle', what: 'a verb describing a noun (“the boy seeing the king”), often shorter than a clause with “who”, “when” or “while”',
    fits: (X) => {
      const r = find(X, (t) => /^(relcl|acl|amod)$/.test(t.dep) && isVerb(t) && !inf(X, t) && (t.dep !== 'relcl' || !!X.kids[t.i].find((k) => /^nsubj/.test(k.dep) && /^(who|which|that)$/.test(k.low))));
      if (r) return X.said(X.head(r)!);
      const w = find(X, (t) => t.dep === 'advcl' && isVerb(t) && !inf(X, t) && (t.tag === 'VBG' || t.tag === 'VBN' || (X.kids[t.i].some((k) => /^(when|while|after|as|once)$/.test(k.low) && /^(mark|advmod)$/.test(k.dep)) && sameWho(X, t))));
      return w && X.said(w);
    },
    missing: (l) => (defs(l, 'participle').length ? undefined : `a participle: ${VERBAL} (Kind: participle)`),
    say: ({ a, b, v, r, done }, l) => [
      ...(done ? [`The ${a} ${v.pp} by the ${b} ${r.past}.`] : []),
      ...(defs(l, 'participle').some((d) => d.english === 'ing') ? [`The ${a} ${v.ing} the ${b} ${r.past}.`, `The ${r.ing} ${a} ${v.past} the ${b}.`] : []),
      `The ${a} ${v.pp} by the ${b} ${r.past}.`,
    ],
    has: verbalUsed('participle'), form: 'participle',
  },
  {
    id: 'absolute', name: 'Absolute phrase', what: 'a noun and a participle standing apart from the clause (“the city having been taken, …”), for “after” or “when” somebody else did something',
    fits: (X) => {
      const w = find(X, (t) => t.dep === 'advcl' && isVerb(t) && !inf(X, t) && !!X.kid(t, 'nsubj', 'nsubjpass') && !X.kids[t.i].some((k) => /^(if|because|unless|although|though|than|so)$/.test(k.low)) && !sameWho(X, t));
      return w && X.said(w);
    },
    missing: (l) => (!defs(l, 'participle').length ? `a participle: ${VERBAL} (Kind: participle)` : Object.keys(absoluteCase(l, resolveSyntax(l)) ?? {}).length ? undefined : 'a case for them: AI & corpus → Sentence structure → Absolute phrases'),
    say: ({ a, b, v, r }) => [`The ${b} having been ${v.pp}, the ${a} ${r.past}.`, `The ${b} ${r.ing}, the ${a} ${v.past} the ${b}.`],
    has: verbalUsed('participle'),
  },
  {
    id: 'gerund', name: 'Gerund', what: 'a verb used as a noun (“by seeing the king”)',
    fits: (X) => { const g = find(X, (t) => t.tag === 'VBG' && /^(pcomp|csubj|nsubj|dobj|xcomp|pobj)$/.test(t.dep) && !X.kids[t.i].some((k) => /^aux/.test(k.dep))); return g && X.said(/^(pcomp|pobj)$/.test(g.dep) ? X.head(g)! : g); },
    missing: (l) => (defs(l, 'gerund').length ? undefined : `a gerund: ${VERBAL} (Kind: gerund)`),
    say: ({ a, b, v, r }) => [`The ${a} ${r.past} by ${v.ing} the ${b}.`, `The ${a} ${v.past} the ${b} by ${r.ing}.`, `The ${a} ${r.past} without ${v.ing} the ${b}.`],
    has: verbalUsed('gerund'), form: 'gerund',
  },
  {
    id: 'gerundive', name: 'Gerundive', what: 'what has to be done (“the king has to be seen”)',
    fits: (X) => {
      const m = find(X, (t) => t.low === 'must' || t.low === 'should');
      if (m) return X.said(X.head(m) ?? m);
      const h = find(X, (t) => /^(have|has|had|need|needs|needed)$/.test(t.low) && X.kids[t.i].some((k) => k.dep === 'xcomp' && inf(X, k)));
      if (h) return X.said(h);
      const p = find(X, (t) => inf(X, t) && X.kids[t.i].some((k) => k.dep === 'auxpass'));
      return p && X.said(p);
    },
    missing: (l) => (defs(l, 'gerundive').length ? undefined : `a gerundive: ${VERBAL} (Kind: gerundive)`),
    say: ({ a, b, v }) => [`The ${b} has to be ${v.pp}.`, `The ${a} has to ${v.base} the ${b}.`],
    has: verbalUsed('gerundive'), form: 'gerundive',
  },
  {
    id: 'supine', name: 'Supine', what: 'what for, after a verb of going (“came to see”)',
    fits: (X) => { const p = find(X, (t) => purpose(X, t) && MOVES.test(X.head(t)?.low ?? '')); return p && X.said(p); },
    missing: (l) => (defs(l, 'supine').length ? undefined : `a supine: ${VERBAL} (Kind: supine)`),
    say: ({ a, b, v, r }) => [`The ${a} came to ${v.base} the ${b}.`, `The ${a} came to ${r.base}.`, `The ${a} went to ${v.base} the ${b}.`],
    has: verbalUsed('supine'), form: 'supine',
  },
  {
    id: 'purpose', name: 'Purpose', what: 'what something is done for (“came to see the king”, “so that he could see”)',
    fits: (X) => { const p = find(X, (t) => purpose(X, t)) ?? find(X, (t) => t.dep === 'advcl' && X.kids[t.i].some((k) => k.low === 'that' && k.dep === 'mark') && X.kids[t.i].some((k) => k.low === 'so' || k.low === 'order')); return p && X.said(p); },
    missing: (l) => (defs(l, 'supine').length || infinitiveBundle(l, resolveSyntax(l)) || l.words.some((w) => w.meanings.some((m) => /^(so that|in order that|in order to)$/i.test(m.gloss.trim())))
      ? undefined : `an infinitive, or a joining word meaning “so that”: ${CLAUSES} → The infinitive is, or the dictionary`),
    say: ({ a, b, v }) => [`The ${a} came to ${v.base} the ${b}.`, `The ${a} came so that he could ${v.base} the ${b}.`, `The ${a} went to ${v.base} the ${b}.`],
  },
  {
    id: 'infinitive', name: 'Infinitive', what: 'a verb under another verb (“wants to see the king”)',
    fits: (X) => { const p = find(X, (t) => inf(X, t) && /^(xcomp|csubj|nsubj)$/.test(t.dep) && !purpose(X, t) && !/^(have|has|had)$/.test(X.head(t)?.low ?? '')); return p && X.said(/subj/.test(p.dep) ? p : X.head(p)!); },
    missing: (l) => (!Object.keys(infinitiveBundle(l, resolveSyntax(l)) ?? {}).length ? `an infinitive: ${CLAUSES} → The infinitive is` : l.words.some((w) => w.complement?.type === 'infinitive') ? undefined : 'a verb that takes one: in its dictionary entry, “Cases it takes” → an infinitive'),
    say: ({ a, b, v }, l) => { const w = verbSaying(l, 'infinitive', ['want', 'try', 'can']); return w ? [w === 'can' ? `The ${a} can ${v.base} the ${b}.` : `The ${a} ${s3(w)} to ${v.base} the ${b}.`] : []; },
    has: infUsed,
  },
  {
    id: 'accInf', name: 'Accusative and infinitive', what: 'what somebody says, knows or wants, with no “that” (“says the boy to run”)',
    fits: (X) => {
      const p = find(X, (t) => t.dep === 'ccomp' && isVerb(t) && X.head(t)?.low !== 'let' && t.head !== t.i && /^V/.test(X.head(t)!.tag) && !X.kids[t.i].some((k) => /^W/.test(k.tag) || /^(if|whether)$/.test(k.low)));
      return p && X.said(X.head(p)!);
    },
    missing: (l) => (!Object.keys(infinitiveBundle(l, resolveSyntax(l)) ?? {}).length ? `an infinitive: ${CLAUSES} → The infinitive is` : l.words.some((w) => w.complement?.type === 'accInf') ? undefined : 'a verb that takes it: in its dictionary entry, “Cases it takes” → accusative + infinitive'),
    say: ({ a, b, v, r }, l) => { const w = verbSaying(l, 'accInf', ['say', 'know', 'think']); return w ? [`The ${a} ${s3(w)} that the ${b} ${s3(r.base)}.`, `The ${a} ${s3(w)} that the ${b} is good.`, `The ${a} ${s3(w)} the ${b} to ${r.base}.`, `The ${b} ${s3(w)} that the ${a} ${s3(v.base)} the ${b}.`] : []; },
    has: infUsed,
  },
  {
    id: 'question', name: 'Question under a verb', what: 'what somebody asks or knows (“asks who came”)',
    fits: (X) => { const p = find(X, (t) => t.dep === 'ccomp' && isVerb(t) && t.head !== t.i && X.under(t).some((k) => /^W/.test(k.tag) || /^(if|whether)$/.test(k.low))); return p && X.said(X.head(p)!); },
    missing: (l) => (l.words.some((w) => w.complement?.type === 'question') ? undefined : 'a verb that takes one: in its dictionary entry, “Cases it takes” → an indirect question'),
    say: ({ a, b, v }, l) => { const w = verbSaying(l, 'question', ['ask', 'know']); return w ? [`The ${a} ${s3(w)} who ${s3(v.base)} the ${b}.`, `The ${a} ${s3(w)} who ${v.past} the ${b}.`] : []; },
  },
  {
    id: 'comparison', name: 'Comparison', what: '“bigger than”, “the biggest”',
    fits: (X) => { const c = find(X, (t) => /^(JJR|JJS|RBR|RBS)$/.test(t.tag)) ?? find(X, (t) => t.low === 'than'); return c && X.said(c); },
    missing: (l) => (Object.keys(resolveSyntax(l).comparison?.degree ?? {}).length ? undefined : 'a comparative form: AI & corpus → Sentence structure → Comparison (“than”)'),
    say: ({ a, b, adj }) => [`The ${a} is ${compare(adj)} than the ${b}.`],
  },
  {
    id: 'passive', name: 'Passive', what: 'what is done to somebody (“the king is seen by the boy”)',
    fits: (X) => { const p = find(X, (t) => isVerb(t) && X.passive(t)); return p && X.said(p); },
    missing: (l) => (means(l, 'passive') ? undefined : 'a passive form: Grammar → a category like “voice” with a value “passive”, used by the verb'),
    say: ({ a, b, v }) => [`The ${b} is ${v.pp} by the ${a}.`, `The ${b} is ${v.pp}.`],
  },
  {
    id: 'adjNoun', name: 'Adjective as a noun', what: 'an adjective with no noun, for people or things like that (“the strong”)',
    fits: (X) => { const a = find(X, (t) => X.asNoun(t)); return a && X.said(X.head(a)?.dep === 'prep' ? X.head(a)! : a); },
    missing: (l) => (l.words.some((w) => wordKind(resolveSyntax(l), w) === 'adjective') ? undefined : 'adjectives: Grammar → Parts of speech'),
    say: ({ a, adj, r, v }) => [`The ${adj} ${r.base}.`, `The ${a} ${v.past} the ${adj}.`, `The ${a} of the ${adj} ${r.past}.`],
  },
  {
    id: 'unreal', name: 'Unreal “if”', what: 'what isn’t so (“if the boy came, the girl would run”)',
    fits: (X) => { const i = find(X, (t) => t.low === 'if' && t.dep === 'mark'); return i && X.T.some((t) => /^(would|'d|could|might)$/.test(t.low)) ? X.said(X.head(i)!) : undefined; },
    missing: (l) => (unrealForms(l, resolveSyntax(l)) ? undefined : 'verb forms for its two halves: AI & corpus → Sentence structure → “If the boy came, I would sing”'),
    say: ({ a, b, r, v }) => [`If the ${a} ${r.past}, the ${b} would ${r.base}.`, `If the ${a} ${v.past} the ${b}, the ${b} would ${r.base}.`],
  },
  {
    id: 'there', name: '“There is”', what: 'that something exists or is somewhere',
    fits: (X) => { const t = find(X, (x) => x.tag === 'EX'); return t && X.said(X.head(t)!); },
    missing: (l) => (l.words.some((w) => wordKind(resolveSyntax(l), w) === 'verb' && isCopula(w)) || resolveSyntax(l).copulaDrop === 'always' ? undefined : 'a verb “to be”: the dictionary'),
    say: ({ a, adj }) => [`There is a ${a}.`, `There is a ${adj} ${a}.`],
  },
  {
    id: 'lets', name: '“Let’s …”', what: 'what we should do',
    fits: (X) => { const t = find(X, (x) => x.low === 'let' && (X.T[x.i + 1]?.low === "'s" || X.T[x.i + 1]?.low === 'us')); return t && X.said(t); },
    missing: (l) => (hortativeForm(l, resolveSyntax(l)) ? undefined : 'a verb form for it: AI & corpus → Sentence structure → “Let’s run!”'),
    say: ({ b, v, r }) => [`Let's ${r.base}!`, `Let's ${v.base} the ${b}!`],
  },
];

/** "When the boy came, he ran": both are about one person */
function sameWho(X: Tree, t: Node): boolean {
  const m = X.head(t);
  const a = X.kid(t, 'nsubj', 'nsubjpass'), b = m && X.subject(m);
  if (!a) return true;
  if (!b) return false;
  return a.low === b.low || /^(he|she|it|they)$/.test(b.i > a.i ? b.low : a.low);
}
const compare = (a: string) => ({ good: 'better', bad: 'worse' } as Record<string, string>)[a] ?? (/^.{1,6}$/.test(a) && !/(ous|ful|ing|ed)$/.test(a) ? (/e$/.test(a) ? `${a}r` : /[^aeiou]y$/.test(a) ? `${a.slice(0, -1)}ier` : /^[^aeiou]*[aeiou][^aeiouwxy]$/.test(a) ? `${a}${a.at(-1)}er` : `${a}er`) : `more ${a}`);

const TRIES = 7;
/** An example that says exactly what its English does, without a warning. */
function exampleOf(lang: LanguageDoc, s: Spec, w: Words, done: boolean): Construction['example'] {
  const ctx = sentenceContext(lang);
  const pairs = w.nouns.flatMap((a, i) => w.nouns.filter((_, k) => k !== i).map((b) => ({ a, b })));
  let left = TRIES;
  const seen = new Set<string>();
  for (let n = 0; n < Math.max(pairs.length, 1) && left > 0; n++) {
    const { a, b } = pairs[n] ?? {};
    const v = w.verbs[n % Math.max(w.verbs.length, 1)], r = w.plain[n % Math.max(w.plain.length, 1)], adj = w.adjs[n % Math.max(w.adjs.length, 1)];
    for (const english of s.say({ a: a ?? '', b: b ?? '', v: v ?? NONE, r: r ?? NONE, adj: adj ?? '', done }, lang)) {
      if (/undefined|\?\?| {2}| [.!]$/.test(english) || seen.has(english) || left <= 0) continue;
      seen.add(english);
      left--;
      const [x] = buildPassage(lang, english);
      const d = x?.built.differences;
      if (!x?.built.text || x.built.missing.length || (d && (d.lost.length || d.added.length || d.changed.length))) continue;
      const [read] = checkPassage(lang, x.built.text, english);
      if (!read || read.result.issues.some((i) => i.severity !== 'note')) continue;
      const toks = read.result.tokens;
      if (s.has && !s.has(lang, toks.map((t) => ctx.byId.get(t.wordId ?? '')).filter((t): t is Word => !!t), toks.map((t) => t.bundle ?? {}))) continue;
      return { text: x.built.text, english };
    }
  }
  return undefined;
}
const NONE: Say = { base: '??', past: '??', pp: '??', ing: '??', third: '??' };

/** "came to see": English builds it with the infinitive, so the supine is put in its place and read. */
function supineOf(lang: LanguageDoc, w: Words): Construction['example'] {
  const ctx = sentenceContext(lang);
  const a = w.nouns[0];
  const text = a ? buildPassage(lang, `The ${a} came.`)[0]?.built : undefined;
  if (!text?.text || text.missing.length) return undefined;
  const plain = text.text.replace(/[.!?]\s*$/, '');
  let left = 12;
  for (const v of [...w.verbs, ...w.plain]) {
    const verb = lang.words.find((x) => wordKind(resolveSyntax(lang), x) === 'verb' && primaryGloss(x).trim().toLowerCase().replace(/^to /, '') === v.base);
    const sup = verb && ctx.participles.find((x) => x.participleOf!.verbId === verb.id && participleDef(lang, x)?.kind === 'supine');
    if (!sup) continue;
    for (const f of new Set(paradigm(lang, sup).filter((c) => !c.form.missing).map((c) => spell(c.form.ipa, lang.orthography)))) {
      if (left-- <= 0) return undefined;
      const said = `The ${a} came to ${v.base}.`;
      const [r] = checkPassage(lang, `${plain} ${f}.`, said);
      if (r?.rendered === said && !r.result.issues.some((i) => i.severity !== 'note')) return { text: `${plain} ${f}.`, english: said };
    }
  }
  return undefined;
}

function formOf(lang: LanguageDoc, kind: VerbalKind): Construction['form'] {
  const ctx = sentenceContext(lang);
  const syn = resolveSyntax(lang);
  const v = lang.words.find((w) => wordKind(syn, w) === 'verb' && /^(to )?(see|praise|love|run|help|find)$/i.test(primaryGloss(w).trim())) ?? lang.words.find((w) => wordKind(syn, w) === 'verb' && !isCopula(w));
  const d = v && lang.grammar.partsOfSpeech.find((p) => p.id === v.posId)?.participles?.find((x) => (x.kind ?? 'participle') === kind && x.declineAs);
  const w = v && d && participleWord(lang, v, d, ctx);
  return w ? { text: spell(w.lemma, lang.orthography), english: `${d.name} of ${q(primaryGloss(v))}, before its ending` } : undefined;
}

/**
 * The constructions of the grammar that fit this English, most telling first. `english` is one sentence or several.
 * Run it in the way the language is read (`index.ts` does).
 */
export function constructionsFor(lang: LanguageDoc, english: string, e: English): Construction[] {
  const trees = sentenceSpans(english).map((s) => treeOf(lang, s.text, e));
  const w = wordsFor(lang, trees);
  /** "the king praised by …", "who was praised": what is done to the noun, not what it does */
  const done = trees.some((X) => { const t = find(X, (x) => /^(relcl|acl|amod)$/.test(x.dep) && isVerb(x) && !inf(X, x)); return !!t && (X.passive(t) || (t.tag === 'VBN' && t.dep !== 'relcl')); });
  return SPECS.flatMap((s): Construction[] => {
    const from = trees.map((X) => s.fits(X)).find(Boolean);
    if (!from) return [];
    const { id, name, what } = s;
    const setting = s.missing(lang);
    if (setting) { const [needs, where] = setting.split(/: (.*)/s); return [{ id, name, what, from, setting: { needs, where } }]; }
    const example = exampleOf(lang, s, w, done) ?? (s.id === 'supine' ? supineOf(lang, w) : undefined);
    const form = !example && s.form ? formOf(lang, s.form) : undefined;
    return [{ id, name, what, from, ...(example ? { example } : form ? { form } : {}) }];
  }).sort((a, b) => +!!a.setting - +!!b.setting);
}

/** Whether a piece of text is in the language rather than in English: most of its words are forms of the dictionary. */
export function looksLikeLanguage(lang: LanguageDoc, s: string): boolean {
  const D = dictionaryOf(lang);
  const words = glossText(lang, s).filter((t) => /\p{L}/u.test(t.text));
  if (!words.length) return false;
  const known = words.filter((t) => t.readings.length).length;
  const english = words.filter((t) => ENGLISH_SMALL.test(t.text) || D.by.has(t.text.toLowerCase())).length;
  return known >= Math.max(1, words.length * 0.6) && known > english;
}
const ENGLISH_SMALL = /^(the|a|an|is|are|was|were|be|of|to|in|on|at|for|with|and|or|but|not|it|this|that|you|your|he|she|they|i|as|by|from|has|have|can|could|would|should|here|there|which|who|if|so|then|means|word|verb|noun|case|form)$/i;

/** Every construction asked about here: whether the grammar has a way for it, or what it needs. */
export const grammarWays = (lang: LanguageDoc): { id: string; name: string; setting?: Construction['setting'] }[] =>
  SPECS.map((s) => { const m = s.missing(lang); if (!m) return { id: s.id, name: s.name }; const [needs, where] = m.split(/: (.*)/s); return { id: s.id, name: s.name, setting: { needs, where } }; });

/** The whole grammar in a few lines, for a model with little room: what there is, not how each form is made. */
export function grammarOutline(lang: LanguageDoc): string {
  const syn = resolveSyntax(lang), g = lang.grammar;
  const value = (b?: Record<ID, ID>) => Object.entries(b ?? {}).map(([c, v]) => g.categories.find((x) => x.id === c)?.values.find((x) => x.id === v)?.name ?? v).join(' ');
  const word = (id?: ID) => { const w = id ? lang.words.find((x) => x.id === id) : undefined; return w && q(spell(effectiveLemma(w, sentenceContext(lang)), lang.orthography)); };
  const seen = new Set<ID>(); // (a category's values are listed once)
  const lines = [`# Outline of ${lang.name} (${lang.words.length} words in the dictionary)`];
  for (const p of g.partsOfSpeech) {
    if (!lang.words.some((w) => w.posId === p.id)) continue;
    const cats = posCategories(lang, p);
    lines.push(`- ${p.name}: ${cats.length ? cats.map((c) => (seen.has(c.id) ? c.name : (seen.add(c.id), `${c.name} (${c.values.map((v) => v.name).join(', ')})`))).join('; ') : 'one form'}${p.participles?.length ? `. Made from it: ${p.participles.map((d) => d.name).join(', ')}` : ''}`);
  }
  const roles = Object.entries(syn.roleMarking).map(([r, b]) => `${r} ${value(b)}`).filter((x) => !/ $/.test(x));
  lines.push(`- Order: ${syn.wordOrder}; adjectives ${syn.adjective} their noun, owners ${syn.genitive} it${syn.adposition === 'none' ? '' : syn.adposition === 'post' ? '; small words like “in” after their noun' : '; small words like “in” before their noun'}${syn.verbSecond ? '; verb second' : ''}.`);
  if (roles.length) lines.push(`- Forms by part in the sentence: ${roles.join(', ')}.`);
  if (syn.verbAgreesWith.length) lines.push(`- The verb agrees with its subject (${syn.verbAgreesWith.map((c) => g.categories.find((x) => x.id === c)?.name ?? c).join(', ')}).`);
  const no = word(syn.negation?.particleWordId), ask = word(syn.question?.particleWordId);
  if (no || ask) lines.push(`- ${[no && `“Not” is ${no}`, ask && `questions take ${ask}`].filter(Boolean).join('; ')}.`);
  const ways = grammarWays(lang);
  lines.push(`- It has a way to say: ${ways.filter((w) => !w.setting).map((w) => w.name.toLowerCase()).join(', ')}.`);
  const none = ways.filter((w) => w.setting);
  if (none.length) lines.push(`- No way yet for: ${none.map((w) => (w.setting!.needs.toLowerCase().endsWith(w.name.toLowerCase()) ? w.name.toLowerCase() : `${w.name.toLowerCase()} (needs ${w.setting!.needs})`)).join(', ')}.`);
  return lines.join('\n');
}
