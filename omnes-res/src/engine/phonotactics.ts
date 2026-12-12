/** Syllables, validation against the phonology, pronunciation and word generation. */
import { Elem, findPattern, Inventory, inventory, matchElems, segment, tryParse } from './core';
import { isVowel } from './ipa';
import type { GeneratorProfile, LanguageDoc, SyllablePattern } from './types';

type Role = 'mono' | 'initial' | 'medial' | 'final';

function allowed(p: SyllablePattern, role: Role): boolean {
  if (p.position === 'any') return true;
  if (role === 'mono') return p.position === 'initial' || p.position === 'final';
  return p.position === role;
}

/**
 * Split a word into syllables using the syllable patterns. Prefers the
 * earliest syllable breaks (maximal onsets). Returns null if impossible.
 */
export function syllabify(segs: string[], lang: LanguageDoc, inv = inventory(lang)): string[][] | null {
  const s = segs.filter((x) => x !== '+');
  const n = s.length;
  if (n === 0) return [];
  const pats = lang.phonotactics.patterns
    .map((p) => ({ p, els: tryParse(p.pattern, inv) }))
    .filter((x): x is { p: SyllablePattern; els: Elem[] } => !!x.els);
  if (pats.length === 0) return null;
  const memo = new Map<string, number[] | null>();

  function solve(i: number, first: boolean): number[] | null {
    if (i === n) return [];
    const key = i + (first ? 'f' : '');
    if (memo.has(key)) return memo.get(key)!;
    memo.set(key, null);
    const ends = new Set<number>();
    for (const { p, els } of pats) {
      for (const r of matchElems(els, s, i, 1, false)) {
        if (r.pos <= i) continue;
        const last = r.pos === n;
        const role: Role = first && last ? 'mono' : first ? 'initial' : last ? 'final' : 'medial';
        if (allowed(p, role)) ends.add(r.pos);
      }
    }
    const sorted = [...ends].sort((a, b) => a - b);
    for (const e of sorted) {
      const rest = solve(e, false);
      if (rest) {
        const res = [e, ...rest];
        memo.set(key, res);
        return res;
      }
    }
    return null;
  }
  const breaks = solve(0, true);
  if (!breaks) return null;
  const out: string[][] = [];
  let st = 0;
  for (const b of breaks) {
    out.push(s.slice(st, b));
    st = b;
  }
  return out;
}

/** Fallback syllabification by vowel nuclei (for pronunciation when patterns fail). */
export function roughSyllables(segs: string[]): string[][] {
  const s = segs.filter((x) => x !== '+');
  const nuclei = s.map((x, i) => (isVowel(x) ? i : -1)).filter((i) => i >= 0);
  if (nuclei.length <= 1) return [s];
  const out: string[][] = [];
  let st = 0;
  for (let k = 0; k < nuclei.length - 1; k++) {
    const a = nuclei[k];
    const b = nuclei[k + 1];
    const between = b - a - 1;
    const brk = between <= 1 ? a + 1 : a + 1 + Math.floor(between / 2);
    out.push(s.slice(st, brk));
    st = brk;
  }
  out.push(s.slice(st));
  return out;
}

export function stressIndex(count: number, rule: LanguageDoc['phonotactics']['stress']): number {
  if (count <= 1 || rule === 'none') return -1;
  switch (rule) {
    case 'initial':
      return 0;
    case 'second':
      return Math.min(1, count - 1);
    case 'penult':
      return count - 2;
    case 'antepenult':
      return Math.max(0, count - 3);
    case 'final':
      return count - 1;
  }
  return -1;
}

export interface Pronunciation {
  syllables: string[][];
  stressed: number;
  /** e.g. ta.ˈnir */
  text: string;
  exact: boolean;
}

export function pronounce(ipa: string, lang: LanguageDoc, inv = inventory(lang)): Pronunciation {
  const segs = segment(ipa, inv);
  const syl = syllabify(segs, lang, inv);
  const syllables = syl ?? roughSyllables(segs);
  const stressed = stressIndex(syllables.length, lang.phonotactics.stress);
  const text = syllables.map((x, i) => (i === stressed ? 'ˈ' : '') + x.join('')).join('.');
  return { syllables, stressed, text, exact: !!syl };
}

export interface Issue {
  kind: 'unknown-sound' | 'syllable' | 'forbidden' | 'empty';
  message: string;
}

/** Check a word against the phonology. */
export function validate(ipa: string, lang: LanguageDoc, inv = inventory(lang)): Issue[] {
  const issues: Issue[] = [];
  if (!ipa.trim()) return [{ kind: 'empty', message: 'No pronunciation' }];
  const segs = segment(ipa, inv);
  const known = new Set(inv.symbols);
  const unknown = [...new Set(segs.filter((s) => s !== '+' && !known.has(s)))];
  if (unknown.length) issues.push({ kind: 'unknown-sound', message: `Not in the sound inventory: ${unknown.map((u) => `/${u}/`).join(', ')}` });
  for (const f of lang.phonotactics.forbidden) {
    const els = tryParse(f, inv);
    if (els && findPattern(els, segs) >= 0) issues.push({ kind: 'forbidden', message: `Contains forbidden sequence "${f}"` });
  }
  if (!unknown.length && lang.phonotactics.patterns.length && !syllabify(segs, lang, inv))
    issues.push({ kind: 'syllable', message: "Can't be split into your syllable patterns" });
  return issues;
}

// --------------------------------------------------------------- generator

export type Rng = () => number;

export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickWeighted<T>(items: T[], weight: (t: T) => number, rng: Rng): T | undefined {
  const total = items.reduce((s, x) => s + Math.max(0, weight(x)), 0);
  if (total <= 0) return items.length ? items[Math.floor(rng() * items.length)] : undefined;
  let r = rng() * total;
  for (const it of items) {
    r -= Math.max(0, weight(it));
    if (r < 0) return it;
  }
  return items[items.length - 1];
}

function instantiate(els: Elem[], weights: Map<string, number>, optChance: number, rng: Rng, out: string[]): boolean {
  for (const el of els) {
    if (el.k === 'seg') out.push(el.v);
    else if (el.k === 'set') {
      const item = pickWeighted(el.items, (it) => (it.length === 1 ? weights.get(it[0]) ?? 1 : 1), rng);
      if (!item) return false;
      out.push(...item);
    } else if (el.k === 'opt') {
      if (rng() < optChance && !instantiate(el.els, weights, optChance, rng, out)) return false;
    }
  }
  return true;
}

export interface GenerateOptions {
  count: number;
  profile?: GeneratorProfile;
  rng?: Rng;
  /** IPA strings to avoid (existing words). */
  avoid?: Set<string>;
}

export function generateWords(lang: LanguageDoc, opts: GenerateOptions): string[] {
  const inv = inventory(lang);
  const rng = opts.rng ?? Math.random;
  const pt = lang.phonotactics;
  const weights = new Map(lang.phonology.phonemes.map((p) => [p.ipa, p.weight]));
  const pats = pt.patterns
    .map((p) => ({ p, els: tryParse(p.pattern, inv) }))
    .filter((x): x is { p: SyllablePattern; els: Elem[] } => !!x.els && x.p.weight > 0);
  if (!pats.length) return [];
  const sylW = opts.profile?.syllableWeights?.some((w) => w > 0) ? opts.profile.syllableWeights : pt.syllableWeights;
  const counts = sylW.map((w, i) => ({ n: i + 1, w }));
  const forbidden = pt.forbidden.map((f) => tryParse(f, inv)).filter((x): x is Elem[] => !!x);
  const must = opts.profile?.mustMatch?.trim() ? tryParse(opts.profile.mustMatch, inv) : null;
  const out: string[] = [];
  const seen = new Set<string>();
  let attempts = 0;
  while (out.length < opts.count && attempts < opts.count * 60) {
    attempts++;
    const n = pickWeighted(counts, (c) => c.w, rng)?.n ?? 1;
    const segs: string[] = [];
    let ok = true;
    for (let i = 0; i < n; i++) {
      const role: Role = n === 1 ? 'mono' : i === 0 ? 'initial' : i === n - 1 ? 'final' : 'medial';
      const cands = pats.filter((x) => allowed(x.p, role));
      const pick = pickWeighted(cands, (x) => x.p.weight, rng);
      if (!pick || !instantiate(pick.els, weights, pt.optionalChance, rng, segs)) {
        ok = false;
        break;
      }
    }
    if (!ok || segs.length === 0) continue;
    if (forbidden.some((f) => findPattern(f, segs) >= 0)) continue;
    if (must && findPattern(must, segs) < 0) continue;
    const w = segs.join('');
    if (seen.has(w) || opts.avoid?.has(w)) continue;
    seen.add(w);
    out.push(w);
  }
  return out;
}
