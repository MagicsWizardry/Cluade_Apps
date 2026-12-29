/**
 * English → the language, with both readers. In stage 1 the old answer stays unless the new one is better.
 */
import { englishToConlang, withReader, type EnglishDifferences, type LanguageDoc } from '../engine';
import { readBest } from './best';
import type { English } from './model';
import { compareRoles, parseEnglish, rolesOf, sayRole, type RoleDifferences } from './roles';

export type Built = ReturnType<typeof englishToConlang>;
export interface Judged {
  built: Built;
  /** English words lost, said differently or added; `Infinity`: nothing was built */
  words: number;
  /** relations lost or added */
  roles: number;
  roleDifferences?: RoleDifferences;
}
export interface Both { old: Judged; new?: Judged; pick: 'old' | 'new' }

/** What went wrong inside the new reader, by answer: for these the old one read the English. */
const failures = new WeakMap<Built, string>();
export const failed = (b: Built): string | undefined => failures.get(b);
export const FELL_BACK = 'The new reader stopped on this sentence, so the old one read it.';

/** The old engine, with the new reader in place of the old one. If that one fails, the old one reads it, and a note says so. */
export function buildNew(lang: LanguageDoc, typed: string, english: English, before?: string): Built {
  let error: string | undefined;
  const run = (read: boolean) => withReader(read ? (l, s) => {
    try { return readBest(l, s, english).clauses; } catch (e) { error ??= (e as Error).stack ?? String(e); return undefined; }
  } : undefined, () => englishToConlang(lang, typed, before));
  let built: Built;
  // (what it made can also be something the old builder can't take)
  try { built = run(true); } catch (e) { error = (e as Error).stack ?? String(e); built = run(false); }
  if (error) { built = { ...built, notes: [...(built.notes ?? []), FELL_BACK] }; failures.set(built, error); }
  return built;
}
export const buildOld = (lang: LanguageDoc, typed: string, before?: string): Built => withReader(undefined, () => englishToConlang(lang, typed, before));

const count = (d?: EnglishDifferences) => (d ? d.lost.length + d.changed.length + d.added.length : 0);

export function judge(english: English, typed: string, built: Built, said = rolesOf(parseEnglish(english, typed))): Judged {
  if (!built.text || !built.readBack) return { built, words: Infinity, roles: Infinity };
  const d = compareRoles(said, rolesOf(parseEnglish(english, built.readBack)));
  return { built, words: count(built.differences), roles: d.lost.length + d.added.length, ...(d.lost.length || d.added.length ? { roleDifferences: d } : {}) };
}
/** every word said, and nothing added */
export const whole = (j?: Judged): boolean => !!j && j.words === 0;
/** … and everybody does what they did */
export const right = (j?: Judged): boolean => whole(j) && j!.roles === 0;

/** Better by its words or by who does what, and worse by neither. */
export const better = (a: Judged, b: Judged): boolean => a.words <= b.words && a.roles <= b.roles && (a.words < b.words || a.roles < b.roles);

/** The words are all there, and yet it says something else: that is told, not passed over. */
const tellRoles = (j: Judged): Judged => (whole(j) && j.roleDifferences
  ? { ...j, built: { ...j.built, notes: [...(j.built.notes ?? []), `Read back, it may say something else: ${[...j.roleDifferences.lost.map((r) => `“${sayRole(r)}” is gone`), ...j.roleDifferences.added.map((r) => `“${sayRole(r)}” is new`)].join('; ')}.`] } }
  : j);

/** `always`: build with both, also when nothing is wrong with the old answer */
export function buildBoth(lang: LanguageDoc, langNew: LanguageDoc, typed: string, english: English, before?: string, always = false): Both {
  const said = rolesOf(parseEnglish(english, typed));
  const old = judge(english, typed, buildOld(lang, typed, before), said);
  if (right(old) && !always) return { old, pick: 'old' };
  const plain = judge(english, typed, buildNew(langNew, typed, english, before), said);
  const fresh = tellRoles(plain);
  return { old, new: fresh, pick: better(fresh, old) ? 'new' : 'old' };
}
