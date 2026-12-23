import { fixture as base } from './round6.fixture';
import type { LanguageDoc, Word } from './types';

/**
 * The round-6 language plus: a locative case (-bon, "in"), an imperfect tense (-ob-), an intransitive
 * "walk", a noun "building" and a verb "sing" whose English forms are irregular.
 */
export function fixture(): LanguageDoc {
  const L = base();
  const g = L.grammar;
  g.categories.find((c) => c.id === 'case')!.values.push({ id: 'loc', name: 'Locative', abbr: 'LOC' }, { id: 'ins', name: 'Instrumental', abbr: 'INS' });
  g.categories.find((c) => c.id === 'tense')!.values.push({ id: 'ipf', name: 'Imperfect', abbr: 'IPFV' }, { id: 'prf', name: 'Perfect', abbr: 'PRF' });
  for (const c of g.classes.filter((c) => c.posId === 'v'))
    c.slots[0].rules.push({ id: 'ipf', when: { tense: ['ipf'] }, op: { type: 'suffix', affix: 'ob' } }, { id: 'prf', when: { tense: ['prf'] }, op: { type: 'suffix', affix: 'ev' } });
  const n1 = g.classes.find((c) => c.id === 'n1')!;
  n1.slots[0].rules.push({ id: 'loc', when: { case: ['loc'] }, op: { type: 'suffix', affix: 'bon' } }, { id: 'ins', when: { case: ['ins'] }, op: { type: 'suffix', affix: 'ek' } });
  n1.slots.push({ id: 'n', name: 'number', rules: [{ id: 'pl', when: { number: ['pl'] }, op: { type: 'suffix', affix: 'es' } }] });
  // case and number get slots of their own, so an instrumental plural shows both
  const adj1 = g.classes.find((c) => c.id === 'adj1')!;
  adj1.slots[1].rules = adj1.slots[1].rules.filter((r) => r.id !== 'pl');
  adj1.slots[1].rules.push({ id: 'ins', when: { case: ['ins'] }, op: { type: 'suffix', affix: 'k' } });
  adj1.slots.push({ id: 'n', name: 'number', rules: [{ id: 'pl', when: { number: ['pl'] }, op: { type: 'suffix', affix: 's' } }] });
  const word = (id: string, lemma: string, posId: string, gloss: string, extra: Partial<Word> = {}): Word => ({
    id, lemma, posId, meanings: [{ gloss }], tags: [], overrides: {}, stems: {}, origin: { type: 'root' }, created: 0, updated: 0, ...extra,
  });
  L.words.push(
    word('ast', 'ast', 'v', 'walk', { classId: 'c1', valency: 'intransitive' }),
    word('vek', 'vek', 'n', 'building', { classId: 'n1', fixed: { gender: 'm' }, kinds: ['place'] }),
    word('kan', 'kan', 'v', 'sing', { classId: 'c1', valency: 'transitive' }),
    word('dom', 'dom', 'n', 'house', { classId: 'n1', fixed: { gender: 'f' }, kinds: ['place'] }),
  );
  return L;
}
