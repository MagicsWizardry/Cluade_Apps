import { fixture as base } from './participles.fixture';
import type { LanguageDoc, Word } from './types';

/**
 * The participle test language made more Latin-like: a perfect tense made with "to be" (es-) and the
 * past passive participle, a dative and an instrumental, a gerund, a gerundive and a supine, a deponent
 * verb (lok- "speak"), an impersonal one (pluv- "rain") and a verb of motion (ven- "come").
 */
export function fixture(): LanguageDoc {
  const L = base();
  for (const x of ['k', 'v', 'u', 'i', 'l', 's', 'n', 'p']) if (!L.orthography.entries.some((e) => e.ipa === x)) L.orthography.entries.push({ ipa: x, spelling: x });
  for (const x of ['k', 'v', 'u', 'i', 'l', 's', 'n', 'p']) if (!L.phonology.phonemes.some((p) => p.ipa === x)) L.phonology.phonemes.push({ ipa: x, weight: 1 });
  const g = L.grammar;
  g.categories.find((c) => c.id === 'tense')!.values.push({ id: 'prf', name: 'Perfect', abbr: 'PRF' });
  g.categories.find((c) => c.id === 'case')!.values.push({ id: 'dat', name: 'Dative', abbr: 'DAT' }, { id: 'ins', name: 'Instrumental', abbr: 'INS', english: { prep: 'by' } });
  // the passive: -ur after the person ending (lartur = is praised)
  for (const c of g.classes.filter((c) => c.posId === 'v')) c.slots = [...c.slots, { id: 'vc', name: 'voice', rules: [{ id: 'pas', when: { voice: ['pas'] }, op: { type: 'suffix', affix: 'ur' } }] }];
  const n1 = g.classes.find((c) => c.id === 'n1')!;
  n1.slots[0].rules.push({ id: 'dat', when: { case: ['dat'] }, op: { type: 'suffix', affix: 'i' } }, { id: 'ins', when: { case: ['ins'] }, op: { type: 'suffix', affix: 'e' } });
  const adj = g.classes.find((c) => c.id === 'adj1')!;
  adj.slots[1].rules.unshift({ id: 'dat', when: { case: ['dat'] }, op: { type: 'suffix', affix: 'i' } }, { id: 'ins', when: { case: ['ins'] }, op: { type: 'suffix', affix: 'e' } });
  const verb = g.partsOfSpeech.find((p) => p.id === 'v')!;
  verb.participles!.push(
    { id: 'ger', kind: 'gerund', name: 'gerund', abbr: 'GER', english: 'ing', op: { type: 'suffix', affix: '{X}nd' }, declineAs: 'n1', cases: ['acc', 'dat', 'ins'] },
    { id: 'gdv', kind: 'gerundive', name: 'gerundive', abbr: 'GDV', english: 'ed', op: { type: 'suffix', affix: '{X}nd' }, declineAs: 'adj1' },
    { id: 'sup', kind: 'supine', name: 'supine', abbr: 'SUP', english: 'ing', op: { type: 'suffix', affix: 'tu' }, declineAs: 'n1', cases: ['acc', 'ins'] },
  );
  verb.helperForms = [{ id: 'hf', name: 'perfect passive', when: { voice: ['pas'], tense: ['prf'] }, participleId: 'pp', helperWordId: 'es', helperFixed: { tense: 'prs', voice: 'act' } }];
  const word = (id: string, lemma: string, posId: string, gloss: string, extra: Partial<Word> = {}): Word => ({
    id, lemma, posId, meanings: [{ gloss }], tags: [], overrides: {}, stems: {}, origin: { type: 'root' }, created: 0, updated: 0, ...extra,
  });
  L.words.push(
    word('es', 'es', 'v', 'be', { classId: 'c2', valency: 'intransitive' }),
    word('lok', 'lok', 'v', 'speak', { classId: 'c1', valency: 'either', deponent: true }),
    word('pluv', 'pluv', 'v', 'rain', { classId: 'c2', valency: 'intransitive', impersonal: true }),
    word('lik', 'lik', 'v', 'allow', { classId: 'c2', valency: 'intransitive', impersonal: true }),
    word('ven', 'ven', 'v', 'come', { classId: 'c2', valency: 'intransitive', motion: true }),
    word('spek', 'spek', 'v', 'watch', { classId: 'c1', valency: 'transitive' }),
    word('leg', 'leg', 'v', 'read', { classId: 'c2', valency: 'transitive' }),
    word('urb', 'urb', 'n', 'city', { classId: 'n1', fixed: { gender: 'f' }, kinds: ['place'] }),
    word('lib', 'lib', 'n', 'book', { classId: 'n1', fixed: { gender: 'm' }, kinds: ['object'] }),
    word('mir', 'mir', 'a', 'wonderful', { classId: 'adj1' }),
  );
  g.syntax = { ...g.syntax!, roleMarking: { ...g.syntax!.roleMarking, indirect: { case: 'dat' }, instrument: { case: 'ins' } }, impersonalCase: { case: 'dat' }, obligationAgentCase: { case: 'dat' } };
  return L;
}
