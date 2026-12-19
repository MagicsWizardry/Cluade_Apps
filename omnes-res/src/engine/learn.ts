/**
 * "Learn from my dictionary": new words that sound like the author's own. A letter-by-letter model of
 * which sound follows which (two sounds of context, falling back to one), with word lengths and endings
 * taken per part of speech. Every word still has to fit the syllable patterns and avoid forbidden clusters.
 */
import { inventory, segment } from './core';
import { lemmaContext, effectiveLemma } from './morphology';
import { roughSyllables, syllabify, validate, type Rng } from './phonotactics';
import type { ID, LanguageDoc } from './types';

export interface LearnOptions {
  count: number;
  /** learn only from words of this part of speech (and make words for it) */
  posId?: ID;
  /** words to sound most like: they count five times over */
  likeWordIds?: ID[];
  minSyllables?: number;
  maxSyllables?: number;
  rng?: Rng;
}

export interface LearnedWord {
  ipa: string;
  syllables: number;
  /** the id of a dictionary word that already has this form */
  existsAs?: ID;
}

export interface LearnResult {
  words: LearnedWord[];
  /** how many dictionary words the model learned from */
  learnedFrom: number;
  /** said when there are too few words to learn from */
  tooFew?: string;
}

/** Below this, the model mostly copies the words it has; it still works, with a warning. */
export const LEARN_MINIMUM = 20;

const START = '^';
const END = '$';

export function learnWords(lang: LanguageDoc, o: LearnOptions): LearnResult {
  const inv = inventory(lang);
  const ctx = lemmaContext(lang);
  const rng = o.rng ?? Math.random;
  const like = new Set(o.likeWordIds ?? []);
  const pool = lang.words.filter((w) => !o.posId || w.posId === o.posId || like.has(w.id));
  const existing = new Map<string, ID>();
  for (const w of lang.words) existing.set(effectiveLemma(w, ctx).replace(/[\s+]/g, ''), w.id);
  const sylCount = (segs: string[]) => (syllabify(segs, lang, inv) ?? roughSyllables(segs)).length;
  // transitions: context (one or two sounds) → next sound → weight
  const t2 = new Map<string, Map<string, number>>();
  const t1 = new Map<string, Map<string, number>>();
  const add = (m: Map<string, Map<string, number>>, k: string, next: string, n: number) => {
    const row = m.get(k) ?? new Map<string, number>();
    row.set(next, (row.get(next) ?? 0) + n);
    m.set(k, row);
  };
  const lengths = new Map<number, number>();
  let learned = 0;
  for (const w of pool) {
    const segs = segment(effectiveLemma(w, ctx), inv).filter((s) => s !== '+' && s.trim());
    if (segs.length < 2) continue;
    learned++;
    const n = like.has(w.id) ? 5 : 1;
    const seq = [START, START, ...segs, END];
    for (let i = 2; i < seq.length; i++) {
      add(t2, seq[i - 2] + '\u0001' + seq[i - 1], seq[i], n);
      add(t1, seq[i - 1], seq[i], n);
    }
    const sc = sylCount(segs);
    lengths.set(sc, (lengths.get(sc) ?? 0) + n);
  }
  const res: LearnResult = { words: [], learnedFrom: learned };
  if (learned === 0) {
    res.tooFew = 'There are no words to learn from yet. Add some words first, or use the pattern generator.';
    return res;
  }
  if (learned < LEARN_MINIMUM)
    res.tooFew = `Only ${learned} word${learned === 1 ? '' : 's'} to learn from: the new words will stay close to them. ${LEARN_MINIMUM} or more works better.`;
  const pick = (row: Map<string, number>): string => {
    let total = 0;
    for (const v of row.values()) total += v;
    let r = rng() * total;
    for (const [k, v] of row) {
      r -= v;
      if (r < 0) return k;
    }
    return [...row.keys()].pop()!;
  };
  const min = o.minSyllables ?? 1;
  const max = o.maxSyllables ?? 99;
  const seen = new Set<string>();
  let tries = 0;
  while (res.words.length < o.count && tries < o.count * 200) {
    tries++;
    const segs: string[] = [];
    let a = START;
    let b = START;
    while (segs.length < 24) {
      const row = t2.get(a + '\u0001' + b) ?? t1.get(b);
      if (!row) break;
      // Two sounds of context most of the time; one now and then, so words aren't only copies.
      const next = pick(rng() < 0.85 || !t1.get(b) ? row : t1.get(b)!);
      if (next === END) break;
      segs.push(next);
      a = b;
      b = next;
    }
    if (segs.length < 2) continue;
    const ipa = segs.join('');
    if (seen.has(ipa)) continue;
    if (validate(ipa, lang, inv).length) continue;
    const syl = sylCount(segs);
    if (syl < min || syl > max) continue;
    const existsAs = existing.get(ipa);
    // Copies of existing words are shown (marked), but only a few, so most of the list is new.
    if (existsAs && res.words.filter((w) => w.existsAs).length >= Math.ceil(o.count / 6)) continue;
    seen.add(ipa);
    res.words.push({ ipa, syllables: syl, existsAs });
  }
  res.words.sort((a, b) => Number(!!a.existsAs) - Number(!!b.existsAs));
  return res;
}
