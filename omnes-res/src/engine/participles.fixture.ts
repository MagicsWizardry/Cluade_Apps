import { emptyLanguage } from './defaults';
import type { Category, InflectionRule, LanguageDoc, Operation, Word } from './types';

/**
 * A language shaped like a Latin-style sheet: verbs by mood · voice (tables), tense (blocks),
 * person (rows) × number (columns); an infinitive without person or number; two conjugations
 * with their own vowel ({X}); adjectives declined by case × number × gender with gendered vowels.
 */
export function fixture(): LanguageDoc {
  const L = emptyLanguage('p', 'Test');
  for (const x of ['r', 'h', 'd']) {
    L.phonology.phonemes.push({ ipa: x, weight: 1 });
    L.orthography.entries.push({ ipa: x, spelling: x });
  }
  const cat = (id: string, name: string, vals: [string, string, string][]): Category => ({ id, name, values: vals.map(([vid, n, abbr]) => ({ id: vid, name: n, abbr })) });
  L.grammar.categories = [
    cat('mood', 'Mood', [['ind', 'Indicative', 'IND'], ['sbj', 'Subjunctive', 'SBJV'], ['inf', 'Infinitive', 'INF']]),
    cat('voice', 'Voice', [['act', 'Active', 'ACT'], ['pas', 'Passive', 'PASS']]),
    cat('tense', 'Tense', [['prs', 'Present', 'PRS'], ['pst', 'Past', 'PST']]),
    cat('person', 'Person', [['1', '1st', '1'], ['2', '2nd', '2'], ['3', '3rd', '3']]),
    cat('number', 'Number', [['sg', 'Singular', 'SG'], ['pl', 'Plural', 'PL']]),
    cat('case', 'Case', [['nom', 'Nominative', 'NOM'], ['acc', 'Accusative', 'ACC']]),
    cat('gender', 'Gender', [['m', 'Masculine', 'M'], ['f', 'Feminine', 'F']]),
  ];
  const [noun, verb, adj] = L.grammar.partsOfSpeech;
  Object.assign(noun, { id: 'n', name: 'Noun', categoryIds: ['case', 'number', 'gender'], fixed: [{ categoryId: 'gender' }] });
  Object.assign(verb, {
    id: 'v',
    name: 'Verb',
    categoryIds: ['mood', 'voice', 'tense', 'person', 'number'],
    switchOffs: [{ id: 'so', when: { mood: ['inf'] }, off: ['person', 'number'] }],
    participles: [
      { id: 'pa', name: 'present active participle', abbr: 'PTCP.PRS.ACT', english: 'ing', op: { type: 'prefix', affix: '{X}n' }, declineAs: 'adj1' },
      { id: 'pp', name: 'past passive participle', abbr: 'PTCP.PST.PASS', english: 'ed', op: { type: 'infix', affix: '{X}d', position: 'beforeLastV' }, declineAs: 'adj1' },
    ],
  });
  Object.assign(adj, { id: 'a', name: 'Adjective', categoryIds: ['case', 'number', 'gender'] });
  const r = (id: string, when: Record<string, string[]>, op: Operation): InflectionRule => ({ id, when, op });
  const verbSlots = [
    { id: 't', name: 'tense', rules: [r('t1', { tense: ['pst'] }, { type: 'suffix', affix: '{X}' })] },
    { id: 'pn', name: 'person', rules: [r('p1', { person: ['1'], number: ['sg'] }, { type: 'suffix', affix: 'o' }), r('p3', { person: ['3'] }, { type: 'suffix', affix: 't' }), r('inf', { mood: ['inf'] }, { type: 'suffix', affix: 're' })] },
  ];
  L.grammar.classes = [
    { id: 'c1', name: '1st conjugation', posId: 'v', vowel: 'a', stems: [], boundaryRules: [], slots: verbSlots },
    { id: 'c2', name: '2nd conjugation', posId: 'v', vowel: 'e', stems: [], boundaryRules: [], slots: verbSlots },
    { id: 'n1', name: 'Nouns', posId: 'n', stems: [], boundaryRules: [], slots: [{ id: 'c', name: 'case', rules: [r('acc', { case: ['acc'] }, { type: 'suffix', affix: 'm' })] }] },
    {
      id: 'adj1',
      name: '1st/2nd declension',
      posId: 'a',
      stems: [],
      boundaryRules: [],
      gendered: { categoryId: 'gender', vowels: { m: 'o', f: 'a' } },
      slots: [
        { id: 'g', name: 'gender', rules: [r('g', { gender: ['m', 'f'] }, { type: 'suffix', affix: '{X}' })] },
        { id: 'c', name: 'case', rules: [r('acc', { case: ['acc'] }, { type: 'suffix', affix: 'm' }), r('pl', { number: ['pl'] }, { type: 'suffix', affix: 's' })] },
      ],
    },
  ];
  const word = (id: string, lemma: string, posId: string, gloss: string, extra: Partial<Word> = {}): Word => ({
    id, lemma, posId, meanings: [{ gloss }], tags: [], overrides: {}, stems: {}, origin: { type: 'root' }, created: 0, updated: 0, ...extra,
  });
  L.words = [
    word('lar', 'lar', 'v', 'praise', { classId: 'c1', valency: 'transitive', subjectKinds: ['person'], objectKinds: ['person'] }),
    word('tem', 'tem', 'v', 'fear', { classId: 'c2', valency: 'transitive', subjectKinds: ['person'], objectKinds: [] }),
    word('pater', 'pater', 'n', 'father', { classId: 'n1', fixed: { gender: 'm' }, kinds: ['person'] }),
    word('mater', 'mater', 'n', 'mother', { classId: 'n1', fixed: { gender: 'f' }, kinds: ['person'] }),
    word('hen', 'hen', 'n', 'stone', { classId: 'n1', fixed: { gender: 'm' }, kinds: ['object'] }),
    word('bon', 'bon', 'a', 'good', { classId: 'adj1' }),
  ];
  L.grammar.syntax = {
    wordOrder: 'SOV',
    adjective: 'after',
    genitive: 'before',
    adposition: 'none',
    roleMarking: { subject: { case: 'nom' }, object: { case: 'acc' } },
    verbAgreesWith: ['person', 'number'],
    nounAgreement: { person: '3' },
  };
  return L;
}

