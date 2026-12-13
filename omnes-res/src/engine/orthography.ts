/** Spelling ↔ sound conversion and alphabetical order. */
import type { LanguageDoc, Orthography } from './types';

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

/** Spelling → IPA (greedy longest match, case-insensitive). */
export function read(text: string, o: Orthography): ReadResult {
  const { bySpelling } = index(o);
  const s = text.toLowerCase().normalize('NFC');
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
    ipa += ch === '-' || ch === "'" ? '' : ch;
  }
  return { ipa, unknown };
}

/** Sort key following the language's own alphabet order. */
export function collationKey(spelling: string, o: Orthography): number[] {
  const { bySpelling } = index(o);
  const s = spelling.toLowerCase().normalize('NFC');
  const key: number[] = [];
  let i = 0;
  outer: while (i < s.length) {
    for (const e of bySpelling) {
      if (s.startsWith(e.spelling, i)) {
        key.push(e.order);
        i += e.spelling.length;
        continue outer;
      }
    }
    key.push(10000 + s.charCodeAt(i++));
  }
  return key;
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
