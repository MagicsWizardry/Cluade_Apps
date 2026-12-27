/**
 * Morphology: inflection paradigms, derivation and compounding.
 *
 * Inflection classes are made of ordered slots (affix positions). For each
 * feature bundle (e.g. case=acc, number=pl), every slot contributes the
 * first of its rules whose conditions match. Boundary sound changes then run
 * over the whole form with morpheme boundaries marked.
 */
import { Inventory, inventory, join, segment, testCondition } from './core';
import { isVowel } from './ipa';
import { syllabify } from './phonotactics';
import { applyRules, splitRules } from './rules';
import { BASE_VOWEL, GENDERED_VOWEL } from './types';
import { englishParticiple, participleWording } from './english';
import type {
  HelperForm,
  Bundle,
  Category,
  DerivationRule,
  HistoryStep,
  InflectionClass,
  InflectionRule,
  LanguageDoc,
  Operation,
  ParticipleDef,
  PartOfSpeech,
  FormGap,
  ID,
  Word,
} from './types';

export interface Morpheme {
  segs: string[];
  gloss: string;
  kind: 'stem' | 'affix';
}

export interface FormResult {
  ipa: string;
  /** The form the rules produce, ignoring overrides. */
  regular: string;
  morphemes: Morpheme[];
  overridden: boolean;
  /** Form explicitly marked as not existing (by the word, or by the part of speech's gaps). */
  missing: boolean;
  /** Why it doesn't exist, when a part-of-speech gap removed it ("Verbs have no subjunctive future"). */
  gap?: string;
  steps: HistoryStep[];
  errors: string[];
  /** other right forms for the same cell ("consili" beside "consilii"), written "a / b" in the form; the first is used when building */
  alternatives?: string[];
}

// ------------------------------------------------------------------ bundles

/** Categories a part of speech inflects for (its fixed categories, like a noun's gender, are left out). */
export function posCategories(lang: LanguageDoc, pos: PartOfSpeech | undefined): Category[] {
  if (!pos) return [];
  const fixed = fixedCategoryIds(pos);
  return pos.categoryIds
    .filter((id) => !fixed.includes(id))
    .map((id) => lang.grammar.categories.find((c) => c.id === id))
    .filter((c): c is Category => !!c && c.values.length > 0);
}

/** Categories each word of this part of speech has as a fixed property (e.g. noun gender). */
export function fixedCategoryIds(pos: PartOfSpeech | undefined): ID[] {
  if (!pos?.fixed) return [];
  return pos.fixed.map((f) => f.categoryId).filter((id) => pos.categoryIds.includes(id));
}

export function allBundles(cats: Category[]): Bundle[] {
  let out: Bundle[] = [{}];
  for (const c of cats) {
    const next: Bundle[] = [];
    for (const b of out) for (const v of c.values) next.push({ ...b, [c.id]: v.id });
    out = next;
  }
  return out;
}

export function bundleKey(b: Bundle): string {
  return Object.keys(b)
    .sort()
    .map((k) => `${k}=${b[k]}`)
    .join('|');
}

export function parseBundleKey(key: string): Bundle {
  const b: Bundle = {};
  if (!key) return b;
  for (const part of key.split('|')) {
    const [k, v] = part.split('=');
    if (k) b[k] = v;
  }
  return b;
}

export function bundleLabel(lang: LanguageDoc, b: Bundle, style: 'abbr' | 'name' = 'abbr'): string {
  const parts: string[] = [];
  for (const c of lang.grammar.categories) {
    const vid = b[c.id];
    if (!vid) continue;
    const v = c.values.find((x) => x.id === vid);
    if (v) parts.push(style === 'abbr' ? v.abbr || v.name : v.name);
  }
  return parts.join(style === 'abbr' ? '.' : ' ');
}

function whenMatches(rule: InflectionRule, b: Bundle): boolean {
  for (const cat in rule.when) {
    const vals = rule.when[cat];
    if (vals && vals.length && !vals.includes(b[cat])) return false;
  }
  return true;
}

/**
 * The gloss of one rule for this form. Automatic glosses name each category once per word: a tag
 * already shown by an earlier piece (`used`) is left out, so praise<IND.PER><ACT>\SG.1, not
 * <IND.PER><IND.PER.ACT>\SG.IND.1. A separate affix whose tags were all shown keeps them all.
 */
function ruleGloss(lang: LanguageDoc, rule: InflectionRule, b: Bundle, used?: Set<ID>): string {
  if (rule.gloss !== undefined && rule.gloss !== '') return rule.gloss;
  if (rule.op.type === 'none') return '';
  const all: [ID, string][] = [];
  for (const c of lang.grammar.categories) {
    if (!rule.when[c.id]?.length) continue;
    const v = c.values.find((x) => x.id === b[c.id]);
    if (v) all.push([c.id, v.abbr || v.name.toUpperCase()]);
  }
  if (!used) return all.map(([, t]) => t).join('.');
  const fresh = all.filter(([c]) => !used.has(c));
  for (const [c] of all) used.add(c);
  const separate = ['suffix', 'prefix', 'circumfix', 'reduplicate'].includes(rule.op.type);
  return (fresh.length || !separate ? fresh : all).map(([, t]) => t).join('.');
}

// ------------------------------------------------------------ switch-offs

const listed = (r: Record<ID, ID[]> | undefined) => Object.entries(r ?? {}).filter(([, vs]) => vs?.length);

/** The categories a bundle's values switch off (e.g. infinitive → person, number). */
export function switchedOff(pos: PartOfSpeech | undefined, b: Bundle): ID[] {
  const out: ID[] = [];
  for (const s of pos?.switchOffs ?? []) {
    const when = listed(s.when);
    if (!when.length || !s.off.length) continue;
    if (when.every(([c, vs]) => b[c] !== undefined && vs.includes(b[c]))) for (const c of s.off) if (!when.some(([w]) => w === c)) out.push(c);
  }
  return out;
}

/** The bundle without the categories its own values switch off. */
export function reduceBundle(pos: PartOfSpeech | undefined, b: Bundle): Bundle {
  const off = switchedOff(pos, b);
  if (!off.length) return b;
  return Object.fromEntries(Object.entries(b).filter(([k]) => !off.includes(k)));
}

/** Every form a part of speech has: all combinations, with switched-off categories dropped (one per form). */
export function posBundles(lang: LanguageDoc, pos: PartOfSpeech | undefined): Bundle[] {
  const seen = new Set<string>();
  const out: Bundle[] = [];
  for (const b of allBundles(posCategories(lang, pos))) {
    const r = reduceBundle(pos, b);
    const k = bundleKey(r);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(r);
  }
  return out;
}

// ---------------------------------------------------------------------- gaps

/** The gap (if any) that removes this combination for a part of speech, with the values that caused it. */
export function gapFor(pos: PartOfSpeech | undefined, b: Bundle): { gap: FormGap; values: Bundle } | undefined {
  for (const g of pos?.gaps ?? []) {
    const when = listed(g.when);
    const only = listed(g.only);
    if (!when.length && !only.length) continue;
    if (!when.every(([c, vs]) => b[c] !== undefined && vs.includes(b[c]))) continue;
    const values: Bundle = Object.fromEntries(when.map(([c]) => [c, b[c]]));
    if (!only.length) return { gap: g, values };
    const outside = only.filter(([c, vs]) => b[c] !== undefined && !vs.includes(b[c]));
    if (outside.length) return { gap: g, values: { ...values, ...Object.fromEntries(outside.map(([c]) => [c, b[c]])) } };
  }
  return undefined;
}

/** "Verbs have no subjunctive future form." */
export function gapMessage(lang: LanguageDoc, pos: PartOfSpeech | undefined, values: Bundle): string {
  const what = bundleLabel(lang, values, 'name') || 'such';
  return `${pos?.name ?? 'This word'}s have no ${what} form.`.replace(/ss have/, 'ses have');
}

// --------------------------------------------------------------- operations

function infixIndex(segs: string[], pos: Operation['position']): number {
  const vowels = segs.map((s, i) => (isVowel(s) ? i : -1)).filter((i) => i >= 0);
  switch (pos) {
    case 'afterFirstC': {
      const c = segs.findIndex((s) => !isVowel(s));
      return c < 0 ? 0 : c + 1;
    }
    case 'beforeFirstV':
      return vowels[0] ?? 0;
    case 'afterFirstV':
      return vowels.length ? vowels[0] + 1 : segs.length;
    case 'beforeLastV':
      return vowels.length ? vowels[vowels.length - 1] : segs.length;
  }
  return 0;
}

function reduplicant(segs: string[], part: Operation['part'], lang: LanguageDoc, inv: Inventory): string[] {
  if (part === 'whole') return [...segs];
  if (part === 'firstSyllable') {
    const syl = syllabify(segs, lang, inv);
    if (syl?.length) return [...syl[0]];
  }
  const v = segs.findIndex((s) => isVowel(s));
  return v < 0 ? [...segs] : segs.slice(0, v + 1);
}

/** Values for the affix placeholders: {X} the gendered vowel, {V} the base vowel (IPA). */
export interface Placeholders {
  X?: string;
  V?: string;
}

/** Apply an operation to a morpheme list in place. Returns errors. */
export function applyOperation(
  op: Operation,
  morphs: Morpheme[],
  gloss: string,
  lang: LanguageDoc,
  inv: Inventory,
  ph: Placeholders = {},
): string[] {
  const stemIdx = Math.max(0, morphs.findIndex((m) => m.kind === 'stem'));
  const stem = morphs[stemIdx];
  const errs: string[] = [];
  const fill = (s: string) =>
    s.replace(/\{([XV])\}/gi, (_m, k: string) => {
      const v = ph[k.toUpperCase() as 'X' | 'V'];
      if (v === undefined) errs.push(k.toUpperCase() === 'X' ? 'No gendered vowel for this word ({X}): set the class’s gendered vowels and the word’s gender.' : 'The dictionary form has no vowel to use as the base vowel ({V}).');
      return v ?? '';
    });
  const seg = (s?: string) => (s ? segment(fill(s), inv) : []);
  const done = (more: string[] = []) => [...errs, ...more];
  switch (op.type) {
    case 'none':
      if (gloss) stem.gloss += '.' + gloss;
      return done();
    case 'suffix':
      morphs.push({ segs: seg(op.affix), gloss, kind: 'affix' });
      return done();
    case 'prefix':
      morphs.unshift({ segs: seg(op.affix), gloss, kind: 'affix' });
      return done();
    case 'circumfix':
      morphs.unshift({ segs: seg(op.affix), gloss, kind: 'affix' });
      morphs.push({ segs: seg(op.affix2), gloss, kind: 'affix' });
      return done();
    case 'infix': {
      const at = infixIndex(stem.segs, op.position);
      stem.segs = [...stem.segs.slice(0, at), ...seg(op.affix), ...stem.segs.slice(at)];
      if (gloss) stem.gloss += `<${gloss}>`;
      return done();
    }
    case 'reduplicate': {
      const red = reduplicant(stem.segs, op.part, lang, inv);
      const m: Morpheme = { segs: red, gloss: gloss ? `RED.${gloss}` : 'RED', kind: 'affix' };
      if (op.side === 'suffix') morphs.splice(stemIdx + 1, 0, m);
      else morphs.splice(stemIdx, 0, m);
      return done();
    }
    case 'replaceVowel': {
      const vs = stem.segs.map((x, i) => (isVowel(x) ? i : -1)).filter((i) => i >= 0);
      const at = op.vowel === 'first' ? vs[0] : vs[vs.length - 1];
      if (at === undefined) return done(['There is no vowel to replace.']);
      stem.segs = [...stem.segs.slice(0, at), ...seg(op.affix), ...stem.segs.slice(at + 1)];
      if (gloss) stem.gloss += `\\${gloss}`;
      return done();
    }
    case 'change': {
      const r = applyRules(splitRules(op.rule ?? ''), stem.segs, lang, inv);
      stem.segs = r.segs;
      if (gloss) stem.gloss += `\\${gloss}`;
      return done(r.errors.map((e) => `${e.rule}: ${e.error}`));
    }
  }
  return done();
}

function flatten(morphs: Morpheme[]): string[] {
  const out: string[] = [];
  morphs.forEach((m, i) => {
    if (i > 0) out.push('+');
    out.push(...m.segs);
  });
  return out;
}

/** Run boundary rules over the morpheme list, keeping morpheme divisions when possible. */
function runBoundary(rules: string[], morphs: Morpheme[], lang: LanguageDoc, inv: Inventory) {
  const segs = flatten(morphs);
  const res = applyRules(rules, segs, lang, inv);
  const pieces: string[][] = [[]];
  for (const s of res.segs) {
    if (s === '+') pieces.push([]);
    else pieces[pieces.length - 1].push(s);
  }
  let out: Morpheme[];
  if (pieces.length === morphs.length) out = morphs.map((m, i) => ({ ...m, segs: pieces[i] }));
  else out = [{ segs: res.segs.filter((s) => s !== '+'), gloss: morphs.map((m) => m.gloss).filter(Boolean).join('-'), kind: 'stem' }];
  return { morphs: out, steps: res.steps, errors: res.errors.map((e) => `${e.rule}: ${e.error}`) };
}

// ------------------------------------------------------------------- lemmas

export function primaryGloss(w: Word): string {
  return w.meanings[0]?.gloss?.trim() || '?';
}

export interface LemmaContext {
  lang: LanguageDoc;
  /** every word by id, including the participles made from verbs ("verbId~participleId") */
  byId: Map<string, Word>;
  memo: Map<string, string>;
  inv: Inventory;
  /** the participles of every verb, as adjective-like words */
  participles: Word[];
  /** the adverbs made from adjectives ("quickly", "more quickly"), when the part of speech has an ending for them */
  adverbs: Word[];
  /** how many words the language had (see sentenceContext) */
  words?: number;
  /** what all forms of a word share, worked out once */
  facts: WeakMap<Word, WordFacts>;
}

interface WordFacts {
  lemma: string;
  cls?: InflectionClass;
  pos?: PartOfSpeech;
  fixed: Bundle;
  vowel?: string;
  /** irregular forms stored under an older, fuller key (see olderOverrides) */
  older?: Map<string, string>;
}

function wordFacts(lang: LanguageDoc, w: Word, c: LemmaContext): WordFacts {
  let f = c.facts.get(w);
  if (!f) {
    const lemma = effectiveLemma(w, c);
    const pos = posOfWord(lang, w);
    f = { lemma, cls: wordClass(lang, w, c.inv), pos, fixed: fixedValues(lang, w, c), vowel: baseVowel(lemma, c.inv) };
    if (pos?.switchOffs?.length && Object.keys(w.overrides ?? {}).length) f.older = olderOverrides(lang, w, pos, f.fixed);
    c.facts.set(w, f);
  }
  return f;
}

export function lemmaContext(lang: LanguageDoc): LemmaContext {
  const ctx: LemmaContext = { lang, byId: new Map(lang.words.map((w) => [w.id, w])), memo: new Map(), inv: inventory(lang), participles: [], adverbs: [], facts: new WeakMap() };
  if (lang.grammar.partsOfSpeech.some((p) => p.participles?.length)) {
    const kept = keptWords(lang);
    for (const w of lang.words) {
      const defs = posOfWord(lang, w)?.participles;
      if (!defs?.length) continue;
      const k = kept.of(w, effectiveLemma(w, ctx));
      k.participles ??= defs.map((d) => participleWord(lang, w, d, ctx)).filter((x): x is Word => !!x);
      for (const pw of k.participles) {
        ctx.byId.set(pw.id, pw);
        ctx.participles.push(pw);
      }
    }
  }
  const makes = new Set(lang.grammar.partsOfSpeech.filter((p) => p.adverbs?.op).map((p) => p.id));
  const advPos = makes.size ? (lang.grammar.syntax?.posMap?.adverb ?? lang.grammar.partsOfSpeech.find((p) => /^adverb/i.test(p.name))?.id) : undefined;
  if (advPos) {
    const cmp = lang.grammar.syntax?.comparison?.degree;
    const degCat = cmp && lang.grammar.categories.find((c) => c.id in cmp);
    const best = degCat?.values.find((v) => /^super|^elative/i.test(v.name) || /^SUP/i.test(v.abbr));
    const key = JSON.stringify([advPos, cmp ?? null, best?.id ?? null]);
    const kept = keptWords(lang);
    for (const w of lang.words) {
      if (!makes.has(w.posId)) continue;
      const k = kept.of(w, effectiveLemma(w, ctx));
      if (k.adverbs?.key !== key) k.adverbs = { key, words: adverbsOf(lang, w, advPos, cmp, best && degCat ? { [degCat.id]: best.id } : undefined, ctx) };
      for (const a of k.adverbs.words) {
        ctx.byId.set(a.id, a);
        ctx.adverbs.push(a);
      }
    }
  }
  return ctx;
}

/** "good" → "well", "quick" → "quickly", "happy" → "happily"; none for "wooden" said in several words */
export function englishAdverb(adj: string): string | undefined {
  const a = adj.trim().toLowerCase();
  if (!a || /\s/.test(a) || /^(one|two|three|all|every|each|no|some|any|other|another|many|few|this|that|my|your|own)$/.test(a)) return undefined;
  const OWN: Record<string, string> = { good: 'well', fast: 'fast', hard: 'hard', early: 'early', late: 'late', high: 'high', low: 'low', near: 'near', long: 'long', far: 'far', straight: 'straight', much: 'much', little: 'little', whole: 'wholly', true: 'truly', due: 'duly', public: 'publicly' };
  if (OWN[a]) return OWN[a];
  if (/[^aeiou]y$/.test(a)) return a.slice(0, -1) + 'ily';
  if (/[^aeiou]le$/.test(a)) return a.slice(0, -1) + 'y';
  if (/ll$/.test(a)) return a + 'y';
  if (/ic$/.test(a)) return a + 'ally';
  return a + 'ly';
}
/** "well" → "better", "best"; "quickly" → "more quickly", "most quickly" */
export function adverbDegree(adv: string, degree: 'comparative' | 'superlative'): string {
  const more = degree === 'comparative';
  const OWN: Record<string, [string, string]> = { well: ['better', 'best'], badly: ['worse', 'worst'], far: ['farther', 'farthest'], little: ['less', 'least'], much: ['more', 'most'], greatly: ['more', 'most'], 'too little': ['less', 'least'], early: ['earlier', 'earliest'], late: ['later', 'latest'] };
  if (OWN[adv]) return OWN[adv][more ? 0 : 1];
  if (/\s/.test(adv)) return adv; // "by far"
  if (/ly$/.test(adv)) return `${more ? 'more' : 'most'} ${adv}`;
  return adv + (/e$/.test(adv) ? '' : 'e') + (more ? 'r' : 'st');
}

/** The adverbs of an adjective: its own ending in the place of the ones that agree, after or before the degree's as in the class. */
function adverbsOf(lang: LanguageDoc, w: Word, posId: ID, cmp: Bundle | undefined, sup: Bundle | undefined, ctx: LemmaContext): Word[] {
  const def = posOfWord(lang, w)?.adverbs;
  const glosses = w.meanings.map((m) => englishAdverb(m.gloss)).filter((g): g is string => !!g);
  if (!def || !glosses.length) return [];
  const { lemma, cls, vowel } = wordFacts(lang, w, ctx);
  const made = (deg: Bundle | undefined): string => {
    const morphs: Morpheme[] = [{ segs: segment(lemma, ctx.inv), gloss: primaryGloss(w), kind: 'stem' }];
    const ph: Placeholders = { V: vowel, ...(cls?.vowel ? { X: cls.vowel } : {}) };
    const cats = Object.keys({ ...cmp, ...sup });
    let done = false;
    const ending = () => { if (!done) applyOperation(def.op, morphs, 'ADV', lang, ctx.inv, ph); done = true; };
    for (const slot of cls?.slots ?? []) {
      if (!slot.rules.some((r) => cats.some((c) => r.when[c]?.length))) { ending(); continue; }
      const rule = deg && slot.rules.find((r) => Object.entries(r.when).every(([c, vs]) => !vs?.length || !cats.includes(c) || vs.includes(deg[c])) && cats.some((c) => r.when[c]?.includes(deg[c])));
      if (rule) applyOperation(rule.op, morphs, '', lang, ctx.inv, ph);
    }
    ending();
    const rules = [...(cls?.boundaryRules ?? []), ...lang.grammar.sandhi];
    return join(flatten(rules.length ? runBoundary(rules, morphs, lang, ctx.inv).morphs : morphs));
  };
  const plain = made(undefined);
  const word = (lemma: string, id: string, degree?: 'comparative' | 'superlative'): Word => ({
    id: `${w.id}${PTCP}adv${id}`, lemma, posId, tags: w.tags, overrides: {}, stems: {}, origin: { type: 'root' }, created: w.created, updated: w.updated,
    meanings: [...new Set(glosses)].map((g) => ({ gloss: degree ? adverbDegree(g, degree) : g })), adverbOf: { adjectiveId: w.id, ...(degree ? { degree } : {}) },
  });
  const c = cmp && made(cmp), s = sup && made(sup);
  return [word(plain, ''), ...(c && c !== plain ? [word(c, '.cmp', 'comparative')] : []), ...(s && s !== plain ? [word(s, '.sup', 'superlative')] : [])];
}

// ---------------------------------------------- work kept from one version of a language to the next

/** What was worked out for one word. It holds as long as the word and the grammar are the same, so a change to one word redoes only that word. */
export interface KeptWord {
  participles?: Word[];
  adverbs?: { key: string; words: Word[] };
  /** its forms for the index: the sounds, and which cell of its table they are (−1: the dictionary form; gaps apart) */
  forms?: { ipa: string[]; cell: number[]; gapIpa: string[]; gapCell: number[] };
}

const keptGrammars = new Map<string, Map<string, KeptWord>>();

/** What's kept for a language's words. By content, not by object: the server reads a language from the database again after each change. */
export function keptWords(lang: LanguageDoc): { of(w: Word, lemma: string): KeptWord; trim(): void } {
  const g = lang.grammar;
  // (neither the syntax settings nor what a value means in English changes a form)
  const sig = JSON.stringify([lang.phonology, lang.phonotactics, { ...g, syntax: undefined, categories: g.categories.map((c) => [c.id, c.values.map((v) => [v.id, v.name, v.abbr])]) }]);
  const all = keptGrammars.get(sig) ?? new Map<string, KeptWord>();
  keptGrammars.delete(sig);
  keptGrammars.set(sig, all);
  if (keptGrammars.size > 4) keptGrammars.delete(keptGrammars.keys().next().value!);
  const used = new Set<string>();
  return {
    of(w: Word, lemma: string) {
      const k = `${lemma}\n${JSON.stringify(w)}`;
      used.add(k);
      let x = all.get(k);
      if (!x) all.set(k, (x = {}));
      return x;
    },
    // words as they were many edits ago
    trim() {
      if (all.size > used.size * 1.5 + 200) for (const k of all.keys()) if (!used.has(k)) all.delete(k);
    },
  };
}

const engineContexts = new WeakMap<LanguageDoc, LemmaContext>();
/** The same context for as long as the language is the same object, for reading and building sentences (every verb's
 * participles are worked out for it). Not for a document that is still being changed in place. */
export function sentenceContext(lang: LanguageDoc): LemmaContext {
  let ctx = engineContexts.get(lang);
  if (!ctx || ctx.words !== lang.words.length) engineContexts.set(lang, (ctx = { ...lemmaContext(lang), words: lang.words.length }));
  return ctx;
}

// -------------------------------------------------------------- participles

/** Separates a verb's id from its participle's in the participle's id and override keys. */
export const PTCP = '~';
const ptcpStems = new WeakMap<Word, Morpheme[]>();

/** The participle's stem: the verb (or its named stem) with the participle's marker. */
export function participleStem(lang: LanguageDoc, verb: Word, def: ParticipleDef, ctx: LemmaContext): { ipa: string; morphs: Morpheme[]; errors: string[] } {
  const inv = ctx.inv;
  const lemma = effectiveLemma(verb, ctx);
  const cls = wordClass(lang, verb, inv);
  const how = (cls && def.byClass?.[cls.id]) || def;
  const segs = how.stem && cls ? stemFor(cls, how.stem, verb, lemma, lang, inv) : segment(lemma, inv);
  let morphs: Morpheme[] = [{ segs, gloss: primaryGloss(verb), kind: 'stem' }];
  const ph: Placeholders = { V: baseVowel(lemma, inv) };
  if (cls?.vowel) ph.X = cls.vowel;
  const errors = applyOperation(how.op, morphs, def.abbr, lang, inv, ph).map((e) => e.replace(/No gendered vowel.*$/, 'No conjugation vowel for {X}: set the vowel of this verb’s class under Grammar.'));
  if (lang.grammar.sandhi.length) {
    const r = runBoundary(lang.grammar.sandhi, morphs, lang, inv);
    morphs = r.morphs;
    errors.push(...r.errors);
  }
  morphs = morphs.filter((m) => m.segs.length > 0 || m.kind === 'stem');
  return { ipa: join(flatten(morphs)), morphs, errors };
}

/** A verb's participle as an adjective-like word, declined with the participle's adjective class. */
export function participleWord(lang: LanguageDoc, verb: Word, def: ParticipleDef, ctx: LemmaContext): Word | undefined {
  const cls = def.declineAs ? lang.grammar.classes.find((c) => c.id === def.declineAs) : undefined;
  if (!cls) return undefined;
  const st = participleStem(lang, verb, def, ctx);
  const prefix = `${PTCP}${def.id}:`;
  const overrides: Record<string, string> = {};
  for (const [k, v] of Object.entries(verb.overrides ?? {})) if (k.startsWith(prefix)) overrides[k.slice(prefix.length)] = v;
  const w: Word = {
    id: `${verb.id}${PTCP}${def.id}`,
    lemma: st.ipa,
    posId: cls.posId,
    classId: cls.id,
    meanings: [{ gloss: englishParticiple(primaryGloss(verb), def.english, participleWording(def)) }],
    tags: verb.tags,
    overrides,
    stems: {},
    origin: { type: 'root' },
    participleOf: { verbId: verb.id, participleId: def.id },
    created: verb.created,
    updated: verb.updated,
  };
  ptcpStems.set(w, st.morphs);
  return w;
}

/** Label for a form key, including a participle's ("~p1:case=acc" → "PTCP.PRS.ACT ACC"). */
export function formKeyLabel(lang: LanguageDoc, verb: Word, key: string): string {
  if (!key.startsWith(PTCP)) return bundleLabel(lang, parseBundleKey(key));
  const [pid, rest] = key.slice(1).split(/:(.*)/s);
  if (/^adv(\.|$)/.test(pid)) return pid === 'adv.cmp' ? 'ADV CMPR' : pid === 'adv.sup' ? 'ADV SUP' : 'ADV';
  const d = posOfWord(lang, verb)?.participles?.find((x) => x.id === pid);
  return [d?.abbr || 'PTCP', bundleLabel(lang, parseBundleKey(rest ?? ''))].filter(Boolean).join(' ');
}

/** The participle definition behind a participle word. */
export function participleDef(lang: LanguageDoc, w: Word): ParticipleDef | undefined {
  const p = w.participleOf;
  if (!p) return undefined;
  const verb = lang.words.find((x) => x.id === p.verbId);
  return verb ? posOfWord(lang, verb)?.participles?.find((d) => d.id === p.participleId) : undefined;
}

/** Morphemes of a derived lemma from its source, using a derivation rule. */
export function deriveLemma(rule: DerivationRule, sourceIpa: string, lang: LanguageDoc, inv: Inventory, source?: Word): { ipa: string; morphs: Morpheme[] } {
  const morphs: Morpheme[] = [{ segs: segment(sourceIpa, inv), gloss: '', kind: 'stem' }];
  // {V} (the word's own vowel) and {X} (its class vowel) fill in as they do in inflections: rer + {V}z → rerez
  const ph: Placeholders = { V: baseVowel(sourceIpa, inv) };
  const cls = source ? wordClass(lang, source, inv) : undefined;
  if (cls?.vowel) ph.X = cls.vowel;
  applyOperation(rule.op, morphs, rule.gloss, lang, inv, ph);
  const b = runBoundary(lang.grammar.sandhi, morphs, lang, inv);
  return { ipa: join(flatten(b.morphs)), morphs: b.morphs };
}

export function compoundLemma(linker: string, parts: string[], lang: LanguageDoc, inv: Inventory): string {
  const morphs: Morpheme[] = [];
  parts.forEach((p, i) => {
    if (i > 0 && linker) morphs.push({ segs: segment(linker, inv), gloss: 'LNK', kind: 'affix' });
    morphs.push({ segs: segment(p, inv), gloss: '', kind: 'stem' });
  });
  const b = runBoundary(lang.grammar.sandhi, morphs, lang, inv);
  return join(flatten(b.morphs));
}

/** The dictionary form, recomputed from sources for derived/compound words. */
export function effectiveLemma(w: Word, ctx: LemmaContext, depth = 0): string {
  if (!w.lemmaAuto || depth > 12) return w.lemma;
  const hit = ctx.memo.get(w.id);
  if (hit !== undefined) return hit;
  ctx.memo.set(w.id, w.lemma); // cycle guard
  let out = w.lemma;
  const o = w.origin;
  if (o.type === 'derived') {
    const src = ctx.byId.get(o.sourceId);
    const rule = ctx.lang.grammar.derivations.find((d) => d.id === o.ruleId);
    if (src && rule) out = deriveLemma(rule, effectiveLemma(src, ctx, depth + 1), ctx.lang, ctx.inv, src).ipa;
  } else if (o.type === 'compound') {
    const pat = ctx.lang.grammar.compounds.find((c) => c.id === o.patternId);
    const parts = o.sourceIds.map((id) => ctx.byId.get(id));
    if (parts.every(Boolean)) out = compoundLemma(pat?.linker ?? '', parts.map((p) => effectiveLemma(p!, ctx, depth + 1)), ctx.lang, ctx.inv);
  }
  ctx.memo.set(w.id, out);
  return out;
}

// --------------------------------------------------------------- inflection

/** The last vowel sound of a form (diphthongs and long vowels in the inventory count as one). */
export function baseVowel(ipa: string, inv: Inventory): string | undefined {
  const segs = segment(ipa, inv);
  for (let i = segs.length - 1; i >= 0; i--) if (isVowel(segs[i])) return segs[i];
  return undefined;
}

/** Syllables = vowel sounds (diphthongs count once). */
export function syllableCount(ipa: string, inv: Inventory): number {
  return segment(ipa, inv).filter((x) => isVowel(x)).length;
}

const posOfWord = (lang: LanguageDoc, w: Word) => lang.grammar.partsOfSpeech.find((p) => p.id === w.posId);

/** The class picked automatically by syllable count, if the part of speech has that set up. */
export function autoClassId(lang: LanguageDoc, w: Word, inv: Inventory = inventory(lang)): ID | undefined {
  const auto = posOfWord(lang, w)?.autoClass?.filter(Boolean);
  if (!auto?.length) return undefined;
  const n = Math.max(1, syllableCount(w.lemma, inv));
  return auto[Math.min(n, auto.length) - 1];
}

/** The class a new word of this part of speech starts with: none when it's picked automatically. */
export function defaultClassId(lang: Pick<LanguageDoc, 'grammar'>, posId: ID): ID | undefined {
  const pos = lang.grammar.partsOfSpeech.find((p) => p.id === posId);
  if (pos?.autoClass?.some(Boolean)) return undefined;
  return lang.grammar.classes.find((c) => c.posId === posId)?.id;
}

export function wordClass(lang: LanguageDoc, w: Word, inv?: Inventory): InflectionClass | undefined {
  const id = w.classId ?? autoClassId(lang, w, inv);
  return id ? lang.grammar.classes.find((c) => c.id === id) : undefined;
}

export interface FixedValue {
  categoryId: ID;
  valueId?: ID;
  /** word: set by hand; key: from the base vowel; none: the base vowel isn't in the key */
  source: 'word' | 'key' | 'none';
  vowel?: string;
}

const nfc = (s: string) => s.normalize('NFC');

/** A word's fixed categories (e.g. a noun's gender) and where each value came from. */
export function fixedInfo(lang: LanguageDoc, w: Word, ctx?: LemmaContext): FixedValue[] {
  const pos = posOfWord(lang, w);
  if (!pos?.fixed?.length) return [];
  const c = ctx ?? lemmaContext(lang);
  const lemma = effectiveLemma(w, c);
  const vowel = baseVowel(lemma, c.inv);
  const cls = wordClass(lang, w, c.inv);
  const out: FixedValue[] = [];
  for (const f of pos.fixed) {
    if (!pos.categoryIds.includes(f.categoryId)) continue;
    const cat = lang.grammar.categories.find((x) => x.id === f.categoryId);
    const own = w.fixed?.[f.categoryId];
    if (own && cat?.values.some((v) => v.id === own)) {
      out.push({ categoryId: f.categoryId, valueId: own, source: 'word', vowel });
      continue;
    }
    const key = cls?.fixedKeys?.[f.categoryId] ?? f.byBaseVowel ?? {};
    const hit = vowel ? Object.entries(key).find(([vid, vs]) => cat?.values.some((v) => v.id === vid) && vs.some((x) => nfc(x) === nfc(vowel))) : undefined;
    out.push(hit ? { categoryId: f.categoryId, valueId: hit[0], source: 'key', vowel } : { categoryId: f.categoryId, source: 'none', vowel });
  }
  return out;
}

/** A word's fixed category values as a bundle. */
export function fixedValues(lang: LanguageDoc, w: Word, ctx?: LemmaContext): Bundle {
  const out: Bundle = {};
  for (const f of fixedInfo(lang, w, ctx)) if (f.valueId) out[f.categoryId] = f.valueId;
  return out;
}

/** The bundle without the word's fixed categories (how forms and overrides are keyed). */
function inflectedPart(lang: LanguageDoc, w: Word, b: Bundle): Bundle {
  const fixed = fixedCategoryIds(posOfWord(lang, w));
  if (!fixed.length) return b;
  return Object.fromEntries(Object.entries(b).filter(([k]) => !fixed.includes(k)));
}

export function stemFor(cls: InflectionClass, stemId: string, w: Word, lemma: string, lang: LanguageDoc, inv: Inventory): string[] {
  const given = w.stems?.[stemId];
  if (given) return segment(given, inv);
  const def = cls.stems.find((s) => s.id === stemId);
  if (def?.derive?.trim()) return applyRules(splitRules(def.derive), segment(lemma, inv), lang, inv).segs;
  return segment(lemma, inv);
}

export function inflect(lang: LanguageDoc, w: Word, b: Bundle, ctx?: LemmaContext): FormResult {
  const c = ctx ?? lemmaContext(lang);
  const inv = c.inv;
  // (its fixed values, e.g. a noun's gender, always win over the asked-for bundle)
  const { lemma, cls, pos, fixed, vowel, older } = wordFacts(lang, w, c);
  const errors: string[] = [];
  // Categories a value switches off (an infinitive's person) are dropped before any rule sees them.
  b = reduceBundle(pos, { ...b, ...fixed });
  for (const k of Object.keys(fixed)) delete b[k];
  const full: Bundle = { ...b, ...fixed };
  // A participle starts from its marked stem (lar-an-), so its gloss shows the marker too.
  const ps = ptcpStems.get(w);
  let morphs: Morpheme[] = ps ? ps.map((m) => ({ ...m, segs: [...m.segs] })) : [{ segs: segment(lemma, inv), gloss: primaryGloss(w), kind: 'stem' }];
  let steps: HistoryStep[] = [];
  if (cls) {
    // Placeholders come from the dictionary form, once, before any affix: {V} = its last vowel,
    // {X} = the class's vowel for the word's value of the gendered category.
    const ph: Placeholders = { V: vowel };
    if (cls.gendered) {
      const x = cls.gendered.vowels[full[cls.gendered.categoryId]];
      if (x) ph.X = x;
    } else if (cls.vowel) ph.X = cls.vowel;
    const used = new Set<ID>();
    for (const slot of cls.slots) {
      const cur = flatten(morphs).filter((s) => s !== '+');
      const rule = slot.rules.find((r) => whenMatches(r, full) && testCondition(r.condition, cur, inv));
      if (!rule) continue;
      if (rule.stem) {
        const si = morphs.findIndex((m) => m.kind === 'stem');
        if (si >= 0) morphs[si] = { ...morphs[si], segs: stemFor(cls, rule.stem, w, lemma, lang, inv) };
      }
      errors.push(...applyOperation(rule.op, morphs, ruleGloss(lang, rule, full, used), lang, inv, ph));
    }
    const rules = [...cls.boundaryRules, ...lang.grammar.sandhi];
    if (rules.length) {
      const r = runBoundary(rules, morphs, lang, inv);
      morphs = r.morphs;
      steps = r.steps;
      errors.push(...r.errors);
    }
  }
  morphs = morphs.filter((m) => m.segs.length > 0 || m.kind === 'stem');
  const regular = join(flatten(morphs));
  const key = Object.keys(w.overrides ?? {}).length ? bundleKey(inflectedPart(lang, w, b)) : '';
  const ov = w.overrides?.[key] ?? older?.get(key);
  const gap = ov === undefined ? gapFor(pos, full) : undefined;
  if (gap) return { ipa: '', regular, morphemes: morphs, overridden: false, missing: true, gap: gapMessage(lang, pos, gap.values), steps, errors };
  if (ov !== undefined) {
    const all = bundleLabel(lang, full);
    // "consilii / consili": two right forms; the first is the one built
    const [first, ...alts] = ov.split('/').map((x) => x.trim());
    return {
      ipa: first,
      regular,
      morphemes: [{ segs: segment(first, inv), gloss: primaryGloss(w) + (all ? '.' + all : ''), kind: 'stem' }],
      overridden: true,
      missing: first === '',
      steps: [],
      errors,
      ...(alts.filter(Boolean).length ? { alternatives: alts.filter(Boolean) } : {}),
    };
  }
  return { ipa: regular, regular, morphemes: morphs, overridden: false, missing: false, steps, errors };
}

/**
 * An irregular form typed before a category was switched off is stored under the full bundle
 * (e.g. the infinitive under "3rd singular"). Use it for the single form, preferring one that a
 * "forms that don't exist" rule didn't remove.
 */
function olderOverrides(lang: LanguageDoc, w: Word, pos: PartOfSpeech, fixed: Bundle): Map<string, string> {
  const found = new Map<string, string>(), sure = new Set<string>();
  for (const [k, v] of Object.entries(w.overrides ?? {})) {
    if (k.startsWith(PTCP)) continue;
    const kb = parseBundleKey(k);
    const key = bundleKey(inflectedPart(lang, w, reduceBundle(pos, { ...kb, ...fixed })));
    if (bundleKey(kb) === key || sure.has(key)) continue;
    if (!gapFor(pos, kb) && v !== '') {
      found.set(key, v);
      sure.add(key);
    } else if (!found.has(key)) found.set(key, v);
  }
  return found;
}

export interface ParadigmCell {
  bundle: Bundle;
  key: string;
  form: FormResult;
  /** a form of two words: the participle and the helper ("amatus est"); not a single word, so not indexed */
  helper?: HelperCell;
}

export interface HelperCell {
  def: HelperForm;
  /** both words, as they're written in the table (the participle in its first gender) */
  ipa: string;
  participle: { wordId: ID; bundle: Bundle; ipa: string };
  helper: { wordId: ID; bundle: Bundle; ipa: string };
  /** the participle in each other gender, for the table ("-a, -um") */
  otherGenders: string[];
}

const matchesWhen = (when: Record<ID, ID[]>, b: Bundle) => Object.entries(when).every(([cid, vs]) => !vs?.length || vs.includes(b[cid]));

/** The helper-verb form that makes this cell, if any. */
export function helperFormFor(lang: LanguageDoc, verb: Word, b: Bundle): HelperForm | undefined {
  const pos = lang.grammar.partsOfSpeech.find((p) => p.id === verb.posId);
  const all = (pos?.helperForms ?? []).filter((h) => Object.keys(h.when).length && matchesWhen(h.when, b));
  // "ist gekommen": the helper this verb takes, when there are two for the same forms
  return all.find((h) => verb.helperIds?.includes(h.id)) ?? all[0];
}

/** Person/number values of a category: 3rd person and singular, by name or abbreviation. */
const isThird = (v?: { abbr: string; name: string }) => !!v && (v.abbr === '3' || /^(third|3rd)/i.test(v.name));
const isSingular = (v?: { abbr: string; name: string }) => !!v && (v.abbr.toUpperCase() === 'SG' || /^singular/i.test(v.name));

/** An impersonal verb has only its 3rd person singular. */
export function impersonalCell(lang: LanguageDoc, b: Bundle): boolean {
  for (const [cid, vid] of Object.entries(b)) {
    const c = lang.grammar.categories.find((x) => x.id === cid);
    const v = c?.values.find((x) => x.id === vid);
    if (!c || !v) continue;
    if (c.values.some(isThird) && !isThird(v)) return false;
    if (c.values.some(isSingular) && !isSingular(v)) return false;
  }
  return true;
}

/** The two words of a helper-verb cell: the participle (agreeing with a subject in `agree`) and the helper. */
export function helperCell(lang: LanguageDoc, verb: Word, def: HelperForm, b: Bundle, c: LemmaContext, agree: Bundle = {}): HelperCell | undefined {
  const helper = c.byId.get(def.helperWordId);
  // "wird sehen": the helper with the verb's own infinitive
  if (def.infinitive && helper) {
    const vpos = lang.grammar.partsOfSpeech.find((p) => p.id === verb.posId);
    const ib: Bundle = { ...(lang.grammar.syntax?.infinitive ?? {}) };
    if (!Object.keys(ib).length)
      for (const cat of posCategories(lang, vpos)) {
        const v = cat.values.find((x) => /^infinitive$/i.test(x.name) || x.abbr.toUpperCase() === 'INF');
        if (v) ib[cat.id] = v.id;
      }
    const vb = reduceBundle(vpos, { ...b, ...ib });
    const hpos0 = lang.grammar.partsOfSpeech.find((p) => p.id === helper.posId);
    const hb0: Bundle = {};
    for (const cat of posCategories(lang, hpos0)) if (b[cat.id]) hb0[cat.id] = b[cat.id];
    Object.assign(hb0, def.helperFixed ?? {});
    const vf = inflect(lang, verb, vb, c).ipa;
    const hf0 = inflect(lang, helper, reduceBundle(hpos0, hb0), c).ipa;
    return { def, ipa: `${hf0} ${vf}`, participle: { wordId: verb.id, bundle: vb, ipa: vf }, helper: { wordId: helper.id, bundle: hb0, ipa: hf0 }, otherGenders: [] };
  }
  const ptcp = c.byId.get(`${verb.id}${PTCP}${def.participleId}`);
  if (!ptcp || !helper) return undefined;
  const ppos = lang.grammar.partsOfSpeech.find((p) => p.id === ptcp.posId);
  const pcats = posCategories(lang, ppos);
  const syn = lang.grammar.syntax;
  const subjCase = syn?.roleMarking?.subject ?? {};
  // the participle: the subject's case, the cell's number, a gender (the first unless given)
  const pb: Bundle = {};
  for (const cat of pcats) {
    if (agree[cat.id]) pb[cat.id] = agree[cat.id];
    else if (subjCase[cat.id]) pb[cat.id] = subjCase[cat.id];
    else if (b[cat.id]) pb[cat.id] = b[cat.id];
    else pb[cat.id] = cat.values[0]?.id;
  }
  // the helper: the cell's values for its own categories, then its fixed values
  const hpos = lang.grammar.partsOfSpeech.find((p) => p.id === helper.posId);
  const hb: Bundle = {};
  for (const cat of posCategories(lang, hpos)) if (b[cat.id]) hb[cat.id] = b[cat.id];
  Object.assign(hb, def.helperFixed ?? {});
  const pf = inflect(lang, ptcp, reduceBundle(ppos, pb), c).ipa;
  const hf = inflect(lang, helper, reduceBundle(hpos, hb), c).ipa;
  const genderCat = pcats.find((cat) => cat.values.length > 1 && !b[cat.id] && !subjCase[cat.id] && !agree[cat.id]);
  const otherGenders = genderCat ? genderCat.values.slice(1).map((v) => inflect(lang, ptcp, reduceBundle(ppos, { ...pb, [genderCat.id]: v.id }), c).ipa) : [];
  return { def, ipa: `${pf} ${hf}`, participle: { wordId: ptcp.id, bundle: pb, ipa: pf }, helper: { wordId: helper.id, bundle: hb, ipa: hf }, otherGenders };
}

export function paradigm(lang: LanguageDoc, w: Word, ctx?: LemmaContext): ParadigmCell[] {
  const c = ctx ?? lemmaContext(lang);
  return paradigmBundles(lang, w, c).map((b) => {
    const cell = paradigmCell(lang, w, b, c);
    const h = !w.participleOf && helperFormFor(lang, w, b);
    if (h) {
      const hc = helperCell(lang, w, h, b, c);
      if (hc) cell.helper = hc;
    }
    return cell;
  });
}

const posBundlesOf = new WeakMap<LemmaContext['memo'], Map<string, Bundle[]>>();
/** The forms in a word's table: the inflected categories only (what overrides are keyed by). */
export function paradigmBundles(lang: LanguageDoc, w: Word, c: LemmaContext): Bundle[] {
  const { cls, pos } = wordFacts(lang, w, c);
  if (!cls) return [];
  let had = posBundlesOf.get(c.memo);
  if (!had) posBundlesOf.set(c.memo, (had = new Map()));
  let all = had.get(pos?.id ?? '');
  if (!all) had.set(pos?.id ?? '', (all = posCategories(lang, pos).length ? posBundles(lang, pos) : []));
  return w.impersonal ? all.filter((b) => impersonalCell(lang, b)) : all;
}

/** One cell of the table (without its helper verb). `bundle` has the word's fixed values too, for agreement. */
export function paradigmCell(lang: LanguageDoc, w: Word, b: Bundle, c: LemmaContext): ParadigmCell {
  const cell: ParadigmCell = { bundle: { ...b, ...wordFacts(lang, w, c).fixed }, key: bundleKey(b), form: inflect(lang, w, b, c) };
  const def = w.participleOf ? participleDefOf(lang, w, c) : undefined;
  // a gerund or supine has only some cases
  if (def?.cases?.length) {
    const caseCat = lang.grammar.categories.find((cat) => cat.values.some((v) => def.cases!.includes(v.id)));
    if (caseCat && b[caseCat.id] && !def.cases.includes(b[caseCat.id])) {
      const v = caseCat.values.find((x) => x.id === b[caseCat.id]);
      cell.form = { ...cell.form, missing: true, gap: `The ${def.name} has no ${v?.name.toLowerCase() ?? 'such'} form.`, regular: '' };
    }
  }
  return cell;
}

const participleDefOf = (lang: LanguageDoc, w: Word, c: LemmaContext) => {
  const verb = c.byId.get(w.participleOf!.verbId);
  return verb ? posOfWord(lang, verb)?.participles?.find((d) => d.id === w.participleOf!.participleId) : undefined;
};

/** Whether this form of a verb is written with a helper verb ("amatus est"): two words, not one. */
export function saidWithHelper(lang: LanguageDoc, w: Word, b: Bundle, c: LemmaContext): boolean {
  const h = w.participleOf ? undefined : helperFormFor(lang, w, b);
  return !!h && c.byId.has(h.helperWordId) && (!!h.infinitive || c.byId.has(`${w.id}${PTCP}${h.participleId}`));
}

// --------------------------------------------------------- change previews

export interface FormSnapshot {
  lemma: string;
  forms: Map<string, string>;
  regular: Map<string, string>;
}

export function snapshotForms(lang: LanguageDoc, wordIds?: Set<string>): Map<string, FormSnapshot> {
  const ctx = lemmaContext(lang);
  const out = new Map<string, FormSnapshot>();
  for (const w of lang.words) {
    if (wordIds && !wordIds.has(w.id)) continue;
    const forms = new Map<string, string>();
    const regular = new Map<string, string>();
    for (const cell of paradigm(lang, w, ctx)) {
      forms.set(cell.key, cell.form.ipa);
      regular.set(cell.key, cell.form.regular);
    }
    out.set(w.id, { lemma: effectiveLemma(w, ctx), forms, regular });
  }
  return out;
}

export interface FormChange {
  wordId: string;
  key: string; // '' for the lemma
  before: string;
  after: string;
  /** An override that now equals the regular form (could be removed). */
  redundantOverride?: boolean;
}

export function diffSnapshots(before: Map<string, FormSnapshot>, after: Map<string, FormSnapshot>): FormChange[] {
  const out: FormChange[] = [];
  for (const [id, a] of after) {
    const b = before.get(id);
    if (!b) continue;
    if (a.lemma !== b.lemma) out.push({ wordId: id, key: '', before: b.lemma, after: a.lemma });
    const keys = new Set([...a.forms.keys(), ...b.forms.keys()]);
    for (const k of keys) {
      const x = b.forms.get(k) ?? '—';
      const y = a.forms.get(k) ?? '—';
      if (x !== y) out.push({ wordId: id, key: k, before: x, after: y });
      else if (y === a.regular.get(k) && x !== b.regular.get(k))
        out.push({ wordId: id, key: k, before: x, after: y, redundantOverride: true });
    }
  }
  return out;
}

/** Find overrides equal to their regular form. */
export function redundantOverrides(lang: LanguageDoc, w: Word): string[] {
  const ctx = lemmaContext(lang);
  const same = (cs: ParadigmCell[]) => cs.filter((c) => c.form.overridden && c.form.ipa === c.form.regular);
  const own = same(paradigm(lang, w, ctx)).map((c) => c.key);
  // and its participles' irregular forms, stored on the verb as "~participle:key"
  const ptcp = ctx.participles.filter((p) => p.participleOf?.verbId === w.id).flatMap((p) => same(paradigm(lang, p, ctx)).map((c) => `${PTCP}${p.participleOf!.participleId}:${c.key}`));
  return [...own, ...ptcp];
}

/** The change at the start of a word after the one before it ("merch" after "y" → "ferch"), or nothing. */
export function initialChangeFor(lang: LanguageDoc, prev: { wordId: ID; bundle: Bundle } | undefined, word: { wordId: ID; bundle: Bundle; ipa: string; posId?: ID }): string | undefined {
  if (!prev) return undefined;
  for (const r of lang.grammar.initialChanges ?? []) {
    const prevBase = prev.wordId.split('~')[0];
    const byWord = !!r.afterWordIds?.length && r.afterWordIds.includes(prevBase);
    const byValues = !!r.afterValues && Object.keys(r.afterValues).length > 0 && Object.entries(r.afterValues).every(([c, vs]) => vs.includes(prev.bundle[c]));
    if (!byWord && !byValues) continue;
    if (r.ownValues && !Object.entries(r.ownValues).every(([c, vs]) => vs.includes(word.bundle[c]))) continue;
    if (r.posIds?.length && word.posId && !r.posIds.includes(word.posId)) continue;
    const ch = r.changes.find(([from]) => from && word.ipa.startsWith(from));
    if (ch) return ch[1] + word.ipa.slice(ch[0].length);
  }
  return undefined;
}

/** The forms a changed word could come from ("ferch" ← "merch", "berch"): every rule undone at the start. */
export function undoInitialChanges(lang: LanguageDoc, ipa: string): string[] {
  const out = new Set<string>();
  for (const r of lang.grammar.initialChanges ?? []) for (const [from, to] of r.changes) if (to && ipa.startsWith(to)) out.add(from + ipa.slice(to.length));
  return [...out];
}
