// Three-way merge of two edited copies of a language, so edits made in two places (the app and a
// connector, or the Windows app and the server) are both kept. Words, texts, tags and other lists of
// things with an id are merged item by item; everything else value by value. Only where the same
// thing was changed differently on both sides does one side win ("prefer"), and that is reported.

import type { LanguageDoc } from './types';

export interface MergeConflict {
  /** where: "words", "texts", "grammar.syntax"… */
  path: string;
  /** the item's id, for things in a list */
  id?: string;
  /** a readable name: the word's spelling, the text's title */
  label: string;
}

export interface MergeResult {
  doc: LanguageDoc;
  conflicts: MergeConflict[];
}

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const idList = (x: unknown): x is { id: string }[] => Array.isArray(x) && x.length > 0 && x.every((e) => isObj(e) && typeof e.id === 'string');
const labelOf = (x: unknown) => (isObj(x) ? String(x.lemma ?? x.title ?? x.name ?? x.id ?? '') : '');

/**
 * Merge `mine` and `theirs`, which were both edited from `base`. With no base (never synced), a thing on
 * one side only is kept, and a thing changed on both sides is taken from `prefer`.
 */
export function mergeLanguages(base: LanguageDoc | undefined, mine: LanguageDoc, theirs: LanguageDoc, prefer: 'mine' | 'theirs' = 'mine'): MergeResult {
  const conflicts: MergeConflict[] = [];
  const pick = <T,>(m: T, t: T) => (prefer === 'mine' ? m : t);

  const merge = (b: unknown, m: unknown, t: unknown, path: string): unknown => {
    if (same(m, t)) return m;
    // edit times: the later one, never a conflict
    if (/(^|\.)updated$/.test(path) && typeof m === 'number' && typeof t === 'number') return Math.max(m, t);
    if (base !== undefined && same(b, m)) return t;
    if (base !== undefined && same(b, t)) return m;
    // lists of things with an id: merge by id
    if ((idList(m) || (Array.isArray(m) && !m.length)) && (idList(t) || (Array.isArray(t) && !t.length)) && (idList(m) || idList(t))) {
      return mergeList(Array.isArray(b) ? (b as { id: string }[]) : undefined, m as { id: string }[], t as { id: string }[], path);
    }
    if (isObj(m) && isObj(t)) {
      const bo = isObj(b) ? b : undefined;
      const out: Record<string, unknown> = {};
      for (const k of new Set([...Object.keys(m), ...Object.keys(t)])) {
        const v = merge(bo?.[k], m[k], t[k], path ? `${path}.${k}` : k);
        if (v !== undefined) out[k] = v;
      }
      return out;
    }
    // changed differently on both sides (or no base to tell): one side wins
    conflicts.push({ path, label: path });
    return pick(m, t);
  };

  const mergeList = (b: { id: string }[] | undefined, m: { id: string }[], t: { id: string }[], path: string) => {
    const B = new Map((b ?? []).map((x) => [x.id, x]));
    const M = new Map(m.map((x) => [x.id, x]));
    const T = new Map(t.map((x) => [x.id, x]));
    const out: { id: string }[] = [];
    // keep the preferred side's order, then add what only the other side has, where it stood
    const order = prefer === 'mine' ? [...m, ...t] : [...t, ...m];
    const seen = new Set<string>();
    for (const x of order) {
      if (seen.has(x.id)) continue;
      seen.add(x.id);
      const bx = B.get(x.id);
      const mx = M.get(x.id);
      const tx = T.get(x.id);
      if (mx && tx) {
        if (same(mx, tx)) out.push(mx);
        else if (b && bx && same(bx, mx)) out.push(tx);
        else if (b && bx && same(bx, tx)) out.push(mx);
        else {
          // the same word changed on both sides: field by field where possible
          const before = conflicts.length;
          const v = merge(bx, mx, tx, `${path}#${x.id}`) as { id: string };
          if (conflicts.length > before) {
            conflicts.splice(before);
            conflicts.push({ path, id: x.id, label: labelOf(pick(mx, tx)) });
          }
          out.push(v);
        }
      } else {
        const only = (mx ?? tx)!;
        const other = mx ? 'theirs' : 'mine';
        // on one side only: new there (keep it), or deleted on the other side
        if (!b || !bx) out.push(only);
        else if (!same(bx, only)) {
          // deleted on one side, changed on the other: keep the change, and say so
          conflicts.push({ path, id: x.id, label: labelOf(only) });
          out.push(only);
        } else void other; // deleted on the other side and unchanged here: stays deleted
      }
    }
    return out;
  };

  const doc = merge(base, mine, theirs, '') as LanguageDoc;
  return { doc, conflicts };
}

/** "the words tiri, tara and 2 more" for a notice. */
export function describeConflicts(c: MergeConflict[]): string {
  const words = c.filter((x) => x.path === 'words').map((x) => x.label);
  const other = c.filter((x) => x.path !== 'words').map((x) => (x.path.split('.')[0] === 'texts' ? `text “${x.label}”` : x.label));
  const all = [...words.map((w) => `“${w}”`), ...other];
  if (!all.length) return '';
  return all.length > 4 ? `${all.slice(0, 3).join(', ')} and ${all.length - 3} more` : all.join(', ');
}
