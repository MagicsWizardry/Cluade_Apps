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
import type {
  Bundle,
  Category,
  DerivationRule,
  HistoryStep,
  InflectionClass,
  InflectionRule,
  LanguageDoc,
  Operation,
  PartOfSpeech,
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
  /** Form explicitly marked as not existing. */
  missing: boolean;
  steps: HistoryStep[];
  errors: string[];
}

// ------------------------------------------------------------------ bundles

export function posCategories(lang: LanguageDoc, pos: PartOfSpeech | undefined): Category[] {
  if (!pos) return [];
  return pos.categoryIds
    .map((id) => lang.grammar.categories.find((c) => c.id === id))
    .filter((c): c is Category => !!c && c.values.length > 0);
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
  for (const [cat, vals] of Object.entries(rule.when)) {
    if (!vals || vals.length === 0) continue;
    if (!vals.includes(b[cat])) return false;
  }
  return true;
}

function ruleGloss(lang: LanguageDoc, rule: InflectionRule, b: Bundle): string {
  if (rule.gloss !== undefined && rule.gloss !== '') return rule.gloss;
  if (rule.op.type === 'none') return '';
  const parts: string[] = [];
  for (const c of lang.grammar.categories) {
    if (!rule.when[c.id]?.length) continue;
    const v = c.values.find((x) => x.id === b[c.id]);
    if (v) parts.push(v.abbr || v.name.toUpperCase());
  }
  return parts.join('.');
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

/** Apply an operation to a morpheme list in place. Returns errors. */
export function applyOperation(
  op: Operation,
  morphs: Morpheme[],
  gloss: string,
  lang: LanguageDoc,
  inv: Inventory,
): string[] {
  const stemIdx = Math.max(0, morphs.findIndex((m) => m.kind === 'stem'));
  const stem = morphs[stemIdx];
  const seg = (s?: string) => (s ? segment(s, inv) : []);
  switch (op.type) {
    case 'none':
      if (gloss) stem.gloss += '.' + gloss;
      return [];
    case 'suffix':
      morphs.push({ segs: seg(op.affix), gloss, kind: 'affix' });
      return [];
    case 'prefix':
      morphs.unshift({ segs: seg(op.affix), gloss, kind: 'affix' });
      return [];
    case 'circumfix':
      morphs.unshift({ segs: seg(op.affix), gloss, kind: 'affix' });
      morphs.push({ segs: seg(op.affix2), gloss, kind: 'affix' });
      return [];
    case 'infix': {
      const at = infixIndex(stem.segs, op.position);
      stem.segs = [...stem.segs.slice(0, at), ...seg(op.affix), ...stem.segs.slice(at)];
      if (gloss) stem.gloss += `<${gloss}>`;
      return [];
    }
    case 'reduplicate': {
      const red = reduplicant(stem.segs, op.part, lang, inv);
      const m: Morpheme = { segs: red, gloss: gloss ? `RED.${gloss}` : 'RED', kind: 'affix' };
      if (op.side === 'suffix') morphs.splice(stemIdx + 1, 0, m);
      else morphs.splice(stemIdx, 0, m);
      return [];
    }
    case 'change': {
      const r = applyRules(splitRules(op.rule ?? ''), stem.segs, lang, inv);
      stem.segs = r.segs;
      if (gloss) stem.gloss += `\\${gloss}`;
      return r.errors.map((e) => `${e.rule}: ${e.error}`);
    }
  }
  return [];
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
  byId: Map<string, Word>;
  memo: Map<string, string>;
  inv: Inventory;
}

export function lemmaContext(lang: LanguageDoc): LemmaContext {
  return { lang, byId: new Map(lang.words.map((w) => [w.id, w])), memo: new Map(), inv: inventory(lang) };
}

/** Morphemes of a derived lemma from its source, using a derivation rule. */
export function deriveLemma(rule: DerivationRule, sourceIpa: string, lang: LanguageDoc, inv: Inventory): { ipa: string; morphs: Morpheme[] } {
  const morphs: Morpheme[] = [{ segs: segment(sourceIpa, inv), gloss: '', kind: 'stem' }];
  applyOperation(rule.op, morphs, rule.gloss, lang, inv);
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
    if (src && rule) out = deriveLemma(rule, effectiveLemma(src, ctx, depth + 1), ctx.lang, ctx.inv).ipa;
  } else if (o.type === 'compound') {
    const pat = ctx.lang.grammar.compounds.find((c) => c.id === o.patternId);
    const parts = o.sourceIds.map((id) => ctx.byId.get(id));
    if (parts.every(Boolean)) out = compoundLemma(pat?.linker ?? '', parts.map((p) => effectiveLemma(p!, ctx, depth + 1)), ctx.lang, ctx.inv);
  }
  ctx.memo.set(w.id, out);
  return out;
}

// --------------------------------------------------------------- inflection

export function wordClass(lang: LanguageDoc, w: Word): InflectionClass | undefined {
  return w.classId ? lang.grammar.classes.find((c) => c.id === w.classId) : undefined;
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
  const lemma = effectiveLemma(w, c);
  const cls = wordClass(lang, w);
  const errors: string[] = [];
  let morphs: Morpheme[] = [{ segs: segment(lemma, inv), gloss: primaryGloss(w), kind: 'stem' }];
  let steps: HistoryStep[] = [];
  if (cls) {
    for (const slot of cls.slots) {
      const cur = flatten(morphs).filter((s) => s !== '+');
      const rule = slot.rules.find((r) => whenMatches(r, b) && testCondition(r.condition, cur, inv));
      if (!rule) continue;
      if (rule.stem) {
        const si = morphs.findIndex((m) => m.kind === 'stem');
        if (si >= 0) morphs[si] = { ...morphs[si], segs: stemFor(cls, rule.stem, w, lemma, lang, inv) };
      }
      errors.push(...applyOperation(rule.op, morphs, ruleGloss(lang, rule, b), lang, inv));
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
  const key = bundleKey(b);
  const ov = w.overrides?.[key];
  if (ov !== undefined) {
    const all = bundleLabel(lang, b);
    return {
      ipa: ov,
      regular,
      morphemes: [{ segs: segment(ov, inv), gloss: primaryGloss(w) + (all ? '.' + all : ''), kind: 'stem' }],
      overridden: true,
      missing: ov === '',
      steps: [],
      errors,
    };
  }
  return { ipa: regular, regular, morphemes: morphs, overridden: false, missing: false, steps, errors };
}

export interface ParadigmCell {
  bundle: Bundle;
  key: string;
  form: FormResult;
}

export function paradigm(lang: LanguageDoc, w: Word, ctx?: LemmaContext): ParadigmCell[] {
  const pos = lang.grammar.partsOfSpeech.find((p) => p.id === w.posId);
  const cats = posCategories(lang, pos);
  const c = ctx ?? lemmaContext(lang);
  if (!wordClass(lang, w) || cats.length === 0) return [];
  return allBundles(cats).map((b) => ({ bundle: b, key: bundleKey(b), form: inflect(lang, w, b, c) }));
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
  return paradigm(lang, w, ctx)
    .filter((c) => c.form.overridden && c.form.ipa === c.form.regular)
    .map((c) => c.key);
}
