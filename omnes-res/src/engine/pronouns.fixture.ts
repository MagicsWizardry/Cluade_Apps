import { fixture as teles } from './teles.fixture';
import type { LanguageDoc, Word } from './types';

/**
 * The Teles-style language with the author's pronoun setup: a part of speech "Pronoun" with gender, case
 * and number but no person, one class for all of them (plural stem -en-; endings nom -o, acc -us, gen -op,
 * dat -od, ins -ot, loc -eb), and the words ar "that", er "this", wer "who; which" (relative), open
 * "who; what" (question), eip "someone; something", op "self", pes "own". Also a locative, the postposition
 * ti "with" (instrumental), the verb kerp "ask" (takes an indirect question), and "and" (ato).
 */
export function fixture(): LanguageDoc {
  const L = teles();
  const g = L.grammar;
  for (const x of ['b', 'g', 'f']) {
    if (!L.orthography.entries.some((e) => e.ipa === x)) L.orthography.entries.push({ ipa: x, spelling: x });
    if (!L.phonology.phonemes.some((p) => p.ipa === x)) L.phonology.phonemes.push({ ipa: x, weight: 1 });
  }
  // a locative: -eb, "in"
  g.categories.find((c) => c.id === 'case')!.values.push({ id: 'loc', name: 'Locative', abbr: 'LOC', english: { prep: 'in' } });
  g.classes.find((c) => c.id === 'n1')!.slots[0].rules.push({ id: 'loc', when: { case: ['loc'] }, op: { type: 'suffix', affix: 'eb' } });
  g.classes.find((c) => c.id === 'adj1')!.slots[1].rules.unshift({ id: 'loc', when: { case: ['loc'] }, op: { type: 'suffix', affix: 'eb' } });
  // the pronouns
  g.partsOfSpeech.push({ id: 'pron', name: 'Pronoun', abbr: 'pron', categoryIds: ['gender', 'case', 'number'] });
  const ending = (kase: string, affix: string) => ({ id: kase, when: { case: [kase] }, op: { type: 'suffix' as const, affix } });
  g.classes.push({
    id: 'pr1',
    name: 'Pronouns',
    posId: 'pron',
    stems: [],
    boundaryRules: [],
    slots: [
      { id: 'num', name: 'number', rules: [{ id: 'pl', when: { number: ['pl'] }, op: { type: 'suffix', affix: 'en' } }] },
      { id: 'case', name: 'case', rules: [ending('nom', 'o'), ending('acc', 'us'), ending('gen', 'op'), ending('dat', 'od'), ending('ins', 'ot'), ending('loc', 'eb')] },
    ],
  });
  const part = g.partsOfSpeech.find((p) => p.name === 'Particle')!.id;
  g.partsOfSpeech.push({ id: 'post', name: 'Postposition', abbr: 'post', categoryIds: [] });
  const word = (id: string, lemma: string, posId: string, glosses: string[], extra: Partial<Word> = {}): Word => ({
    id, lemma, posId, meanings: glosses.map((gloss) => ({ gloss })), tags: [], overrides: {}, stems: {}, origin: { type: 'root' }, created: 0, updated: 0, ...extra,
  });
  L.words.push(
    word('ar', 'ar', 'pron', ['that'], { classId: 'pr1' }),
    word('er', 'er', 'pron', ['this'], { classId: 'pr1' }),
    word('wer', 'wer', 'pron', ['who', 'which'], { classId: 'pr1', special: 'relative' }),
    word('open', 'open', 'pron', ['who', 'what'], { classId: 'pr1', special: 'question' }),
    word('eip', 'eip', 'pron', ['someone', 'something'], { classId: 'pr1' }),
    word('op', 'op', 'pron', ['self'], { classId: 'pr1' }),
    word('pes', 'pes', 'pron', ['own'], { classId: 'pr1' }),
    word('ti', 'ti', 'post', ['with'], { meanings: [{ gloss: 'with', governs: { case: 'ins' } }] }),
    word('kerp', 'kerp', 'v', ['ask'], { classId: 'c1', valency: 'transitive', complement: { type: 'question' } }),
    word('ato', 'ato', part, ['and']),
    word('dom', 'dom', 'n', ['house'], { classId: 'n1', fixed: { gender: 'f' }, kinds: ['place'] }),
    word('kak', 'kak', 'v', ['sing'], { classId: 'c1', valency: 'either' }),
    word('ger', 'ger', 'v', ['run'], { classId: 'c1', valency: 'intransitive' }),
    word('ast', 'ast', 'v', ['walk'], { classId: 'c1', valency: 'intransitive' }),
  );
  L.words.find((w) => w.id === 'mater')!.kinds = ['person'];
  L.words.find((w) => w.id === 'pater')!.kinds = ['person'];
  L.words.find((w) => w.id === 'kor')!.kinds = ['person'];
  g.syntax = { ...g.syntax!, connectorWordIds: [...(g.syntax!.connectorWordIds ?? []), 'ato'], roleMarking: { ...g.syntax!.roleMarking, location: { case: 'loc' } }, negation: { particleWordId: 'le', position: 'after-verb' } };
  return L;
}
