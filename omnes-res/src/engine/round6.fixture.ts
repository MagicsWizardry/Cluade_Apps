import { fixture as base } from './participles.fixture';
import type { LanguageDoc, Meaning, Word } from './types';

/**
 * The participle test language plus: a subjunctive (-i-), an enclitic "and" (-ke) and question
 * marker (-ne), a postposition "per" (+ accusative), a relative pronoun "k-" (declined like an
 * adjective), verbs with frames (say + accusative and infinitive, want + infinitive, ask + an
 * indirect question in the subjunctive), "ut" (so that + subjunctive), "si" (if, with its own tense
 * pairs) and a sequence of tenses for subjunctive clauses.
 */
export function fixture(): LanguageDoc {
  const L = base();
  for (const x of ['b', 'g', 'k', 'w']) if (!L.orthography.entries.some((e) => e.ipa === x)) L.orthography.entries.push({ ipa: x, spelling: x });
  const g = L.grammar;
  for (const c of g.classes.filter((c) => c.posId === 'v')) {
    c.slots = [
      c.slots[0],
      { id: 'm', name: 'mood', rules: [{ id: 'sb', when: { mood: ['sbj'] }, op: { type: 'suffix', affix: 'i' } }] },
      {
        id: 'pn',
        name: 'person',
        rules: [
          { id: 'p1', when: { person: ['1'], number: ['sg'] }, op: { type: 'suffix', affix: 'o' } },
          { id: 'p3', when: { person: ['3'], mood: ['ind', 'sbj'] }, op: { type: 'suffix', affix: 't' } },
          { id: 'inf', when: { mood: ['inf'] }, op: { type: 'suffix', affix: 're' } },
        ],
      },
    ];
  }
  g.partsOfSpeech.push({ id: 'pron', name: 'Pronoun', abbr: 'pron', categoryIds: ['case', 'number', 'gender'] });
  g.partsOfSpeech.push({ id: 'postp', name: 'Postposition', abbr: 'postp', categoryIds: [] });
  const part = g.partsOfSpeech.find((p) => p.name === 'Particle')!.id;
  const adv = g.partsOfSpeech.find((p) => p.name === 'Adverb')!.id;
  const word = (id: string, lemma: string, posId: string, gloss: string | Meaning[], extra: Partial<Word> = {}): Word => ({
    id, lemma, posId, meanings: typeof gloss === 'string' ? [{ gloss }] : gloss, tags: [], overrides: {}, stems: {}, origin: { type: 'root' }, created: 0, updated: 0, ...extra,
  });
  L.words.push(
    word('ke', 'ke', part, 'and', { clitic: 'before' }),
    word('et', 'et', part, 'and'),
    word('ne', 'ne', part, 'Q', { clitic: 'before' }),
    word('ut', 'ut', part, [{ gloss: 'so that', clauseNeeds: { mood: ['sbj'] } }]),
    word('si', 'si', part, [{ gloss: 'if', tensePairs: { tense: 'tense', pairs: [{ main: ['prs'], sub: ['pst'] }] } }]),
    word('per', 'per', 'postp', [{ gloss: 'through', governs: { case: 'acc' } }]),
    word('k', 'k', 'pron', 'who', { classId: 'adj1', special: 'relative' }),
    word('ubi', 'ubi', adv, 'where', { special: 'question' }),
    word('dik', 'dik', 'v', 'say', { classId: 'c1', valency: 'transitive', complement: { type: 'accInf' } }),
    word('wol', 'wol', 'v', 'want', { classId: 'c2', valency: 'transitive', complement: { type: 'infinitive' } }),
    word('rog', 'rog', 'v', 'ask', { classId: 'c1', valency: 'transitive', complement: { type: 'question', needs: { mood: ['sbj'] } } }),
    word('kur', 'kur', 'v', 'run', { classId: 'c1', valency: 'intransitive' }),
    word('pipl', 'pipl', 'n', 'person', { classId: 'n1', fixed: { gender: 'm' }, kinds: ['person'] }),
  );
  g.syntax = {
    ...g.syntax!,
    adposition: 'post',
    connectorWordIds: ['ke', 'et', 'ut', 'si'],
    question: { particleWordId: 'ne' },
    sequence: { tense: 'tense', when: { mood: ['sbj'] }, pairs: [{ main: ['prs'], sub: ['prs'] }, { main: ['pst'], sub: ['pst'] }] },
  };
  return L;
}
