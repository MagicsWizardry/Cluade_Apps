/** Spelling ↔ sound conversion and alphabetical order. */
import type { AlphabetLetter, LanguageDoc, Orthography } from './types';

interface OrthoIndex {
  byIpa: { ipa: string; spelling: string }[];
  bySpelling: { ipa: string; spelling: string; order: number }[];
  order: Map<string, number>;
}

const cache = new WeakMap<Orthography, OrthoIndex>();

function index(o: Orthography): OrthoIndex {
  let ix = cache.get(o);
  if (ix) return ix;
  const entries = o.entries.filter((e) => e.ipa);
  const seenIpa = new Set<string>();
  const byIpa = entries
    .filter((e) => (seenIpa.has(e.ipa) ? false : (seenIpa.add(e.ipa), true)))
    .sort((a, b) => b.ipa.length - a.ipa.length);
  const bySpelling = entries
    .map((e, i) => ({ ipa: e.ipa, spelling: e.spelling.toLowerCase().normalize('NFC'), order: i }))
    .filter((e) => e.spelling)
    .sort((a, b) => b.spelling.length - a.spelling.length);
  const order = new Map<string, number>();
  entries.forEach((e, i) => {
    const s = e.spelling.toLowerCase().normalize('NFC');
    if (!order.has(s)) order.set(s, i);
  });
  ix = { byIpa, bySpelling, order };
  cache.set(o, ix);
  return ix;
}

/** Affix placeholders ({X} gendered vowel, {V} base vowel) pass through spelling unchanged. */
function placeholderAt(s: string, i: number): string | null {
  if (s[i] !== '{' || s[i + 2] !== '}') return null;
  const k = s[i + 1]?.toUpperCase();
  return k === 'X' || k === 'V' ? `{${k}}` : null;
}

/** IPA → spelling. Unmapped sounds pass through unchanged. */
export function spell(ipa: string, o: Orthography): string {
  const { byIpa } = index(o);
  const s = ipa.normalize('NFC').replace(/[+ˈˌ.]/g, '');
  let out = '';
  let i = 0;
  outer: while (i < s.length) {
    const ph = placeholderAt(s, i);
    if (ph) {
      out += ph;
      i += ph.length;
      continue;
    }
    for (const e of byIpa) {
      if (s.startsWith(e.ipa, i)) {
        out += e.spelling;
        i += e.ipa.length;
        continue outer;
      }
    }
    out += s[i++];
  }
  return out;
}

export interface ReadResult {
  ipa: string;
  /** Characters that had no spelling rule. */
  unknown: string[];
}

const APOSTROPHES = /['’ʼʻ‘]/g;
/** Whether the language spells a sound with an apostrophe. */
export const apostropheLetter = (o: Orthography): boolean => o.entries.some((e) => /['’ʼʻ‘]/.test(e.spelling));
/** The one apostrophe the language spells with, when it only has one: any other is a way of typing it. */
function theApostrophe(o: Orthography): string | undefined {
  const all = new Set(o.entries.flatMap((e) => e.spelling.match(APOSTROPHES) ?? []));
  return all.size === 1 ? [...all][0] : undefined;
}

/** Spelling → IPA (greedy longest match, case-insensitive). */
export function read(text: string, o: Orthography): ReadResult {
  const { bySpelling } = index(o);
  const mark = theApostrophe(o);
  let s = text.toLowerCase().normalize('NFC');
  if (mark) s = s.replace(APOSTROPHES, mark);
  let ipa = '';
  const unknown: string[] = [];
  let i = 0;
  outer: while (i < s.length) {
    const ph = placeholderAt(s, i);
    if (ph) {
      ipa += ph;
      i += ph.length;
      continue;
    }
    for (const e of bySpelling) {
      if (s.startsWith(e.spelling, i)) {
        ipa += e.ipa;
        i += e.spelling.length;
        continue outer;
      }
    }
    const ch = s[i++];
    if (!/[\s'’\-]/.test(ch)) unknown.push(ch);
    ipa += ch === '-' || ch === "'" || ch === '’' ? '' : ch;
  }
  return { ipa, unknown };
}

const normLetter = (x: string) => x.toLowerCase().normalize('NFC');
/** A letter without its marks: ā → a, ou stays ou. */
const bare = (x: string) => x.normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC');

/**
 * The alphabet order the author would start from: the spellings in the order of the spelling list,
 * each letter once, and a letter with a mark (ā) sorting with its plain letter (a) when that is a letter too.
 */
export function defaultAlphabet(o: Orthography): AlphabetLetter[] {
  const seen = new Set<string>();
  const letters: string[] = [];
  for (const e of o.entries) {
    const l = normLetter(e.spelling ?? '');
    if (!l || seen.has(l) || /\s/.test(l)) continue;
    seen.add(l);
    letters.push(l);
  }
  return letters.map((letter) => {
    const b = bare(letter);
    return b !== letter && seen.has(b) ? { letter, sortsWith: b } : { letter };
  });
}

/** The alphabet in use: the author's own order, else the one made from the spelling list. */
export const alphabetOf = (o: Orthography): AlphabetLetter[] => (o.alphabet?.length ? o.alphabet : defaultAlphabet(o));

interface Collation {
  /** letters longest first, with their sort weights */
  letters: { s: string; primary: number; secondary: number }[];
}
const collCache = new WeakMap<Orthography, Collation>();

function collation(o: Orthography): Collation {
  const hit = collCache.get(o);
  if (hit) return hit;
  const alpha = alphabetOf(o).map((a) => ({ letter: normLetter(a.letter), sortsWith: a.sortsWith ? normLetter(a.sortsWith) : undefined }));
  // A letter's group is the letter it sorts with (followed down a chain), else itself.
  const listed = new Map(alpha.map((a, i) => [a.letter, i]));
  const groupOf = (l: string, depth = 0): string => {
    const a = alpha[listed.get(l)!];
    return a?.sortsWith && listed.has(a.sortsWith) && a.sortsWith !== l && depth < 8 ? groupOf(a.sortsWith, depth + 1) : l;
  };
  const primary = new Map<string, number>();
  for (const a of alpha) {
    const g = groupOf(a.letter);
    if (!primary.has(g)) primary.set(g, primary.size + 1);
  }
  const letters: Collation['letters'] = alpha.map((a, i) => ({ s: a.letter, primary: primary.get(groupOf(a.letter))!, secondary: i + 1 }));
  // Spellings left out of the alphabet: with their plain letter if it's listed, else after everything listed.
  const extra = primary.size + 1;
  o.entries.forEach((e, i) => {
    const l = normLetter(e.spelling ?? '');
    if (!l || listed.has(l) || letters.some((x) => x.s === l)) return;
    const b = bare(l);
    if (listed.has(b)) letters.push({ s: l, primary: primary.get(groupOf(b))!, secondary: 5000 + i });
    else letters.push({ s: l, primary: extra + i, secondary: 5000 + i });
  });
  letters.sort((x, y) => y.s.length - x.s.length);
  const c = { letters };
  collCache.set(o, c);
  return c;
}

/**
 * Sort key following the language's own alphabet order. Letters are matched longest first, so "sh"
 * counts as one letter. Words compare by their letters' places first; letters that sort together
 * (a and ā) only break a tie after that.
 */
export function collationKey(spelling: string, o: Orthography): number[] {
  const { letters } = collation(o);
  const s = spelling.toLowerCase().normalize('NFC');
  const prim: number[] = [];
  const sec: number[] = [];
  let i = 0;
  outer: while (i < s.length) {
    for (const l of letters) {
      if (s.startsWith(l.s, i)) {
        prim.push(l.primary + 1);
        sec.push(l.secondary);
        i += l.s.length;
        continue outer;
      }
    }
    // not a letter of the alphabet: a marked letter sorts with its plain one, anything else after all letters
    const ch = s[i++];
    const b = bare(ch);
    const base = b !== ch ? letters.find((l) => l.s === b) : undefined;
    prim.push(base ? base.primary + 1 : 100000 + ch.charCodeAt(0));
    sec.push(base ? 9000 : 0);
  }
  return [...prim, 0, ...sec];
}

export function compareKeys(a: number[], b: number[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i];
  return a.length - b.length;
}

/** Spelling of a word in the given language. */
export function spellIn(lang: Pick<LanguageDoc, 'orthography'>, ipa: string): string {
  return spell(ipa, lang.orthography);
}

/** Remove diacritics and lowercase, for loose matching. */
export function fold(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[ːˈˌ.]/g, '');
}
