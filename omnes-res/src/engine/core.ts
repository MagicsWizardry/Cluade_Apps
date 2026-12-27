/**
 * Shared core: segmentation into phonemes, sound groups, and the pattern
 * language used everywhere (syllable patterns, forbidden sequences, stem
 * conditions and sound-change rules).
 *
 * Pattern syntax:
 *   C, V, N …      sound group (capital letter A–Z)
 *   t, tʃ, aː …    literal sound
 *   {a, e, i}      set of sounds (or sequences)
 *   ( … )          optional
 *   #              word boundary
 *   +              morpheme boundary
 */
import { isCombining, NATURAL_CLASSES } from './ipa';
import type { LanguageDoc, SoundGroup } from './types';

export type Elem =
  | { k: 'seg'; v: string }
  | { k: 'set'; items: string[][]; label: string }
  | { k: 'bound' }
  | { k: 'morph' }
  | { k: 'opt'; els: Elem[] };

export interface Inventory {
  /** Phoneme symbols sorted longest first, for greedy segmentation. */
  symbols: string[];
  groups: Map<string, string[]>;
  groupNames: Map<string, string>;
}

const invCache = new WeakMap<object, Inventory>();

export function groupMembers(group: SoundGroup, phonemes: string[]): string[] {
  if (group.natural) {
    const nc = NATURAL_CLASSES.find((n) => n.key === group.natural);
    return nc ? phonemes.filter(nc.test) : [];
  }
  return group.members;
}

export function inventory(lang: Pick<LanguageDoc, 'phonology'>): Inventory {
  const cached = invCache.get(lang.phonology);
  if (cached) return cached;
  const phonemes = lang.phonology.phonemes.map((p) => p.ipa);
  const groups = new Map<string, string[]>();
  const groupNames = new Map<string, string>();
  for (const g of lang.phonology.groups) {
    groups.set(g.symbol, groupMembers(g, phonemes));
    groupNames.set(g.symbol, g.name);
  }
  const symbols = [...new Set(phonemes)].sort((a, b) => b.length - a.length);
  const inv = { symbols, groups, groupNames };
  invCache.set(lang.phonology, inv);
  return inv;
}

const segmented = new WeakMap<Inventory, Map<string, string[]>>();

/** Split an IPA string into segments: longest inventory match, else one char plus modifiers. */
export function segment(ipa: string, inv: Inventory): string[] {
  // (the same stems and endings are split again for every form)
  let had = segmented.get(inv);
  if (!had) segmented.set(inv, (had = new Map()));
  let out = had.get(ipa);
  if (!out) {
    if (had.size > 5000) had.clear();
    had.set(ipa, (out = splitSounds(ipa, inv)));
  }
  return out.slice();
}

function splitSounds(ipa: string, inv: Inventory): string[] {
  const s = ipa.normalize('NFC');
  const out: string[] = [];
  let i = 0;
  outer: while (i < s.length) {
    const ch = s[i];
    if (ch === ' ' || ch === '.' || ch === 'ˈ' || ch === 'ˌ') {
      i++;
      continue;
    }
    for (const sym of inv.symbols) {
      if (sym && s.startsWith(sym, i)) {
        // Do not split a modifier off its base: require the next char not be a combining mark
        // unless the inventory symbol would otherwise be cut.
        const next = s[i + sym.length];
        if (next && isCombining(next) && !inv.symbols.includes(sym + next)) {
          // take the longer custom segment instead
          let j = i + sym.length;
          while (j < s.length && isCombining(s[j])) j++;
          out.push(s.slice(i, j));
          i = j;
          continue outer;
        }
        out.push(sym);
        i += sym.length;
        continue outer;
      }
    }
    // fallback: code point + following combining marks/modifiers
    const cp = String.fromCodePoint(s.codePointAt(i)!);
    let j = i + cp.length;
    while (j < s.length && isCombining(s[j]) && s[j] !== '+') j++;
    out.push(s.slice(i, j));
    i = j;
  }
  return out;
}

export function join(segs: string[]): string {
  return segs.filter((s) => s !== '+').join('');
}

// ------------------------------------------------------------------ parsing

export class PatternError extends Error {}

/** Tokenize a sound string written in a pattern (no group letters). */
function soundTokens(text: string, inv: Inventory): string[] {
  return segment(text, inv);
}

/**
 * Parse a pattern string into elements. Group letters must be defined.
 * `allowGroups` false treats capitals as errors.
 */
export function parsePattern(src: string, inv: Inventory): Elem[] {
  let i = 0;
  const s = src.normalize('NFC');

  function parseSeq(stop: string | null): Elem[] {
    const els: Elem[] = [];
    let buf = '';
    const flush = () => {
      if (buf.trim()) for (const t of soundTokens(buf.trim(), inv)) els.push({ k: 'seg', v: t });
      buf = '';
    };
    while (i < s.length) {
      const ch = s[i];
      if (stop && ch === stop) {
        flush();
        i++;
        return els;
      }
      if (ch === ')' || ch === '}') throw new PatternError(`Unexpected "${ch}"`);
      if (ch === ' ' || ch === '\t') {
        flush();
        i++;
      } else if (ch === '#') {
        flush();
        els.push({ k: 'bound' });
        i++;
      } else if (ch === '+') {
        flush();
        els.push({ k: 'morph' });
        i++;
      } else if (ch === '(') {
        flush();
        i++;
        const inner = parseSeq(')');
        els.push({ k: 'opt', els: inner });
      } else if (ch === '{' || ch === '[') {
        flush();
        const close = ch === '{' ? '}' : ']';
        const end = s.indexOf(close, i);
        if (end < 0) throw new PatternError(`Missing "${close}"`);
        const body = s.slice(i + 1, end);
        const parts = body.includes(',') || body.includes('|') ? body.split(/[,|]/) : body.includes(' ') ? body.split(/\s+/) : [...soundTokens(body, inv)];
        const items = parts
          .map((p) => p.trim())
          .filter((p) => p !== '')
          .flatMap((p) => {
            if (p === '∅') return [[]];
            if (/^[A-Z]$/.test(p)) {
              const g = inv.groups.get(p);
              if (!g) throw new PatternError(`No sound group "${p}" — define it under Phonology`);
              return g.map((m) => [m]);
            }
            return [soundTokens(p, inv)];
          });
        els.push({ k: 'set', items, label: `{${body}}` });
        i = end + 1;
      } else if (/[A-Z]/.test(ch)) {
        flush();
        const members = inv.groups.get(ch);
        if (!members) throw new PatternError(`No sound group "${ch}" — define it under Phonology`);
        els.push({ k: 'set', items: members.map((m) => [m]), label: ch });
        i++;
      } else if (ch === '∅' || ch === 'Ø') {
        flush();
        i++;
      } else {
        buf += ch;
        i++;
      }
    }
    if (stop) throw new PatternError(`Missing "${stop}"`);
    flush();
    return els;
  }
  return parseSeq(null);
}

// ----------------------------------------------------------------- matching

export interface MatchResult {
  pos: number;
  caps: number[];
}

/**
 * Match elements against segments starting at `pos`, moving in direction `dir`.
 * Morpheme boundaries ("+") in the word are skipped transparently unless
 * the pattern explicitly asks for one. Returns all possible end positions,
 * longest/greediest first.
 */
export function matchElems(
  els: Elem[],
  segs: string[],
  pos: number,
  dir: 1 | -1,
  skipFirst: boolean,
  caps: number[] = [],
): MatchResult[] {
  const inRange = (p: number) => p >= 0 && p < segs.length;
  const results: MatchResult[] = [];

  function rec(idx: number, p: number, cs: number[], skipNext: boolean, list: Elem[], cont: (p: number, cs: number[]) => void) {
    if (idx === list.length) {
      cont(p, cs);
      return;
    }
    const el = list[idx];
    let q = p;
    if (skipNext && el.k !== 'morph') while (inRange(q) && segs[q] === '+') q += dir;
    switch (el.k) {
      case 'seg':
        if (inRange(q) && segs[q] === el.v) rec(idx + 1, q + dir, cs, true, list, cont);
        break;
      case 'bound':
        if (!inRange(q)) rec(idx + 1, q, cs, true, list, cont);
        break;
      case 'morph':
        if (inRange(q) && segs[q] === '+') rec(idx + 1, q + dir, cs, true, list, cont);
        break;
      case 'set':
        el.items.forEach((item, j) => {
          const seq = dir === 1 ? item : [...item].reverse();
          let r = q;
          for (const sg of seq) {
            if (!inRange(r) || segs[r] !== sg) return;
            r += dir;
          }
          rec(idx + 1, r, [...cs, j], true, list, cont);
        });
        break;
      case 'opt': {
        const inner = dir === 1 ? el.els : [...el.els].reverse();
        rec(0, q, cs, skipNext, inner, (p2, cs2) => rec(idx + 1, p2, cs2, true, list, cont));
        rec(idx + 1, p, cs, skipNext, list, cont);
        break;
      }
    }
  }
  const list = dir === 1 ? els : [...els].reverse();
  rec(0, pos, caps, skipFirst, list, (p, cs) => results.push({ pos: p, caps: cs }));
  return results;
}

/** Does a sequence pattern occur anywhere in the word? Handles leading/trailing #. */
export function findPattern(els: Elem[], segs: string[]): number {
  const clean = segs.filter((s) => s !== '+');
  let body = els;
  let anchoredStart = false;
  let anchoredEnd = false;
  if (body[0]?.k === 'bound') {
    anchoredStart = true;
    body = body.slice(1);
  }
  if (body[body.length - 1]?.k === 'bound') {
    anchoredEnd = true;
    body = body.slice(0, -1);
  }
  const starts = anchoredStart ? [0] : clean.map((_, i) => i).concat(body.length === 0 ? [clean.length] : []);
  for (const st of starts) {
    const res = matchElems(body, clean, st, 1, false);
    if (res.some((r) => !anchoredEnd || r.pos === clean.length)) return st;
  }
  return -1;
}

const patCache = new Map<string, { inv: Inventory; els: Elem[] | PatternError }>();

/** Cached parse; returns null on error. */
export function tryParse(src: string, inv: Inventory): Elem[] | null {
  const key = src;
  const c = patCache.get(key);
  if (c && c.inv === inv) return c.els instanceof PatternError ? null : c.els;
  let els: Elem[] | PatternError;
  try {
    els = parsePattern(src, inv);
  } catch (e) {
    els = e instanceof PatternError ? e : new PatternError(String(e));
  }
  if (patCache.size > 5000) patCache.clear();
  patCache.set(key, { inv, els });
  return els instanceof PatternError ? null : els;
}

/** Test a condition like "V#" or "!#s" against a form. Empty condition = true. */
export function testCondition(cond: string | undefined, segs: string[], inv: Inventory): boolean {
  if (!cond || !cond.trim()) return true;
  let c = cond.trim();
  let neg = false;
  if (c.startsWith('!')) {
    neg = true;
    c = c.slice(1).trim();
  }
  const els = tryParse(c, inv);
  if (!els) return false;
  const found = findPattern(els, segs) >= 0;
  return neg ? !found : found;
}

let counter = 0;
export function uid(prefix = ''): string {
  counter = (counter + 1) % 1679616;
  return prefix + Date.now().toString(36).slice(-6) + Math.random().toString(36).slice(2, 7) + counter.toString(36);
}
