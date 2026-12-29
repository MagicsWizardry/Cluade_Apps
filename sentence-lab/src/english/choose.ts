/**
 * English → the language, with both readers. In stage 1 the old answer stays unless the new one is better.
 */
import { englishToConlang, withReader, type EnglishDifferences, type LanguageDoc } from '../engine';
import { readBest } from './best';
import type { English } from './model';
import { compareRoles, parseEnglish, rolesOf, type RoleDifferences } from './roles';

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

/** The old engine, with the new reader in place of the old one. */
export const buildNew = (lang: LanguageDoc, typed: string, english: English, before?: string): Built =>
  withReader((l, s) => readBest(l, s, english).clauses, () => englishToConlang(lang, typed, before));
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

/** `always`: build with both, also when nothing is wrong with the old answer */
export function buildBoth(lang: LanguageDoc, langNew: LanguageDoc, typed: string, english: English, before?: string, always = false): Both {
  const said = rolesOf(parseEnglish(english, typed));
  const old = judge(english, typed, buildOld(lang, typed, before), said);
  if (right(old) && !always) return { old, pick: 'old' };
  const fresh = judge(english, typed, buildNew(langNew, typed, english, before), said);
  return { old, new: fresh, pick: better(fresh, old) ? 'new' : 'old' };
}
