// Word meanings: what kind of thing a noun is, and what a verb needs.
// Used by the sentence generator (to make sensible sentences) and by the
// checker (to flag "the stone sings", unless the author says it's intended).

import type { ID, LanguageDoc, Word } from './types';

export interface MeaningKind {
  id: string;
  name: string;
  /** a group stands for several kinds */
  group?: string[];
  custom?: boolean;
}

export const BUILTIN_KINDS: MeaningKind[] = [
  { id: 'person', name: 'person' },
  { id: 'animal', name: 'animal' },
  { id: 'plant', name: 'plant' },
  { id: 'place', name: 'place' },
  { id: 'object', name: 'object' },
  { id: 'substance', name: 'substance' },
  { id: 'body', name: 'body part' },
  { id: 'food', name: 'food' },
  { id: 'idea', name: 'idea' },
  { id: 'event', name: 'event' },
  { id: 'time', name: 'time' },
];

export const KIND_GROUPS: MeaningKind[] = [
  { id: 'living', name: 'living things', group: ['person', 'animal', 'plant'] },
  { id: 'agent', name: 'things that can act', group: ['person', 'animal'] },
];

/** Built-in kinds plus the language's own. */
export function allKinds(lang: LanguageDoc): MeaningKind[] {
  return [...BUILTIN_KINDS, ...(lang.meaningKinds ?? []).map((k) => ({ ...k, custom: true }))];
}

export function kindName(lang: LanguageDoc, id: string): string {
  return [...allKinds(lang), ...KIND_GROUPS].find((k) => k.id === id)?.name ?? id;
}

/** A verb requirement (kinds and groups) as a set of plain kinds. */
export function expandKinds(req: string[]): Set<string> {
  const out = new Set<string>();
  for (const r of req) {
    const g = KIND_GROUPS.find((k) => k.id === r);
    for (const x of g?.group ?? [r]) out.add(x);
  }
  return out;
}

export type MeaningRole = 'subject' | 'object';

export const markKey = (verbId: ID, role: MeaningRole, nounId: ID) => `${verbId}|${role}|${nounId}`;

/** What a verb needs in a role; empty when it takes anything. */
export function requirement(verb: Word, role: MeaningRole): string[] {
  return (role === 'subject' ? verb.subjectKinds : verb.objectKinds) ?? [];
}

/**
 * Does a noun fit a verb's role?
 * 'unknown' when either word isn't marked (nothing to say), 'ok' / 'mismatch' otherwise.
 * The author's mark on that pair wins: 'accepted' or 'wrong'.
 */
export function fits(lang: LanguageDoc, verb: Word, role: MeaningRole, noun: Word): 'ok' | 'unknown' | 'mismatch' | 'accepted' | 'wrong' {
  const mark = lang.meaningMarks?.[markKey(verb.id, role, noun.id)];
  if (mark === 'ok') return 'accepted';
  const req = requirement(verb, role);
  if (!req.length || !noun.kinds?.length) return mark === 'wrong' ? 'wrong' : 'unknown';
  const want = expandKinds(req);
  if (noun.kinds.some((k) => want.has(k))) return mark === 'wrong' ? 'wrong' : 'ok';
  return mark === 'wrong' ? 'wrong' : 'mismatch';
}

/** "living things or places" */
export function describeRequirement(lang: LanguageDoc, req: string[]): string {
  const names = req.map((r) => kindName(lang, r));
  return names.length <= 1 ? names.join('') : names.slice(0, -1).join(', ') + ' or ' + names[names.length - 1];
}

/** "a place", "an animal" */
export function describeNoun(lang: LanguageDoc, noun: Word): string {
  const n = (noun.kinds ?? []).map((k) => kindName(lang, k));
  if (!n.length) return 'unmarked';
  const first = n[0];
  return (/^[aeiou]/i.test(first) ? 'an ' : 'a ') + n.join(' / ');
}

/** Whether a word still needs meaning marks (nouns: a kind; verbs: what can do it). */
export function needsMeaning(word: Word, kind: 'noun' | 'verb' | string): boolean {
  if (kind === 'noun') return !word.kinds?.length;
  if (kind === 'verb') return !word.subjectKinds?.length && !word.objectKinds?.length;
  return false;
}
