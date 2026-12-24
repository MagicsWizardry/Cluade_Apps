import { fixture as pronouns } from './pronouns.fixture';
import type { LanguageDoc } from './types';

/** Set up like the live Teles grammar: a perfect passive participle (wording unset), "ler" for commands, pronouns by gender. */
export function liveLike(): LanguageDoc {
  const L = pronouns();
  const g = L.grammar;
  const verb = (id: string, lemma: string, gloss: string, extra: object = {}) => L.words.push({ id, lemma, posId: 'v', classId: 'c1', valency: 'transitive', meanings: [{ gloss }], tags: [], overrides: {}, stems: {}, origin: { type: 'root' }, created: 0, updated: 0, ...extra } as never);
  verb('tar', 'tar', 'can', { complement: { type: 'infinitive' } });
  g.categories.find((c) => c.id === 'tense')!.values.push({ id: 'impf', name: 'Imperfect', abbr: 'IMPF' } as never);
  for (const c of g.classes.filter((c) => c.posId === 'v')) c.slots[0].rules.push({ id: 'ti', when: { tense: ['impf'] }, op: { type: 'suffix', affix: 'ab' } } as never);
  L.words.push({ id: 'saep', lemma: 'saep', posId: g.partsOfSpeech.find((p) => p.name === 'Adverb')!.id, meanings: [{ gloss: 'never' }], tags: [], overrides: {}, stems: {}, origin: { type: 'root' }, created: 0, updated: 0 } as never);
  const v = g.partsOfSpeech.find((p) => p.id === 'v')!;
  v.participles = v.participles!.filter((p) => p.id !== 'pp');
  v.participles!.push({ id: 'ppf', name: 'perfect passive participle', abbr: 'PTCP.PEF.PAS', english: 'ed', op: { type: 'suffix', affix: 'it' }, declineAs: 'adj1' } as never);
  g.syntax = { ...g.syntax!, negation: { particleWordId: 'le', position: 'after-verb', commandWordId: 'ler' } };
  // pronoun gender endings: m -, f -u, n -ae
  g.classes.find((c) => c.id === 'pr1')!.slots.push({ id: 'gen', name: 'gender', rules: [{ id: 'f', when: { gender: ['f'] }, op: { type: 'suffix', affix: 'u' } }, { id: 'n', when: { gender: ['n'] }, op: { type: 'suffix', affix: 'ae' } }] } as never);
  return L;
}

