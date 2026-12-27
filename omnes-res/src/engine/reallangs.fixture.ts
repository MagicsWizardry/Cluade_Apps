import { emptyLanguage } from './defaults';
import { bundleKey } from './morphology';
import type { LanguageDoc, Syntax, Word } from './types';

/**
 * Small pieces of real languages, so the checker and translation are tested against known answers, not rules
 * made up for the purpose: Latin (cases, free order, subjunctive), Russian (SVO, cases, past by gender) and
 * Welsh (verb first, no cases, prepositions). Every form a test uses is written out, as a real form.
 */

type CatSpec = [id: string, name: string, values: [id: string, name: string, abbr: string][]];
interface WordSpec {
  id: string;
  lemma: string;
  pos: string;
  gloss: string | string[];
  fixed?: Record<string, string>;
  valency?: Word['valency'];
  kinds?: string[];
  /** "form: cat=value,cat=value" … every cell a test reads or builds */
  forms?: [string, string][];
  governs?: Record<string, string>;
  /** anything else a word carries (complement, case frame, special) */
  extra?: Partial<Word>;
}

function build(o: {
  name: string;
  letters: string;
  cats: CatSpec[];
  pos: { id: string; name: string; abbr: string; cats: string[]; fixed?: string[]; switchOffs?: { when: Record<string, string[]>; off: string[] }[] }[];
  syntax: Partial<Syntax>;
  words: WordSpec[];
}): LanguageDoc {
  const L = emptyLanguage('p', o.name);
  L.phonology.phonemes = [];
  L.orthography.entries = [];
  for (const x of [...new Set([...o.letters])]) {
    L.phonology.phonemes.push({ ipa: x, weight: 1 });
    L.orthography.entries.push({ ipa: x, spelling: x });
  }
  const g = L.grammar;
  g.categories = o.cats.map(([id, name, vs]) => ({ id, name, values: vs.map(([vid, vname, abbr]) => ({ id: vid, name: vname, abbr })) }));
  g.partsOfSpeech = o.pos.map((p) => ({
    id: p.id,
    name: p.name,
    abbr: p.abbr,
    categoryIds: p.cats,
    ...(p.fixed ? { fixed: p.fixed.map((c) => ({ categoryId: c })) } : {}),
    ...(p.switchOffs ? { switchOffs: p.switchOffs.map((x, k) => ({ id: 'so' + k, ...x })) } : {}),
  }));
  // one class per part of speech with no endings of its own: every form is written out (irregular, as in a grammar book)
  g.classes = o.pos.map((p) => ({ id: 'c_' + p.id, name: p.name + 's', posId: p.id, stems: [], boundaryRules: [], slots: [] }));
  L.words = o.words.map((w) => {
    const overrides: Record<string, string> = {};
    for (const [form, cells] of w.forms ?? []) overrides[bundleKey(Object.fromEntries(cells.split(',').map((c) => c.split('=') as [string, string])))] = form;
    const glosses = Array.isArray(w.gloss) ? w.gloss : [w.gloss];
    return {
      id: w.id,
      lemma: w.lemma,
      posId: w.pos,
      classId: 'c_' + w.pos,
      meanings: glosses.map((gl) => ({ gloss: gl, ...(w.governs ? { governs: w.governs } : {}) })),
      tags: [],
      overrides,
      stems: {},
      origin: { type: 'root' as const },
      created: 0,
      updated: 0,
      ...(w.fixed ? { fixed: w.fixed } : {}),
      ...(w.valency ? { valency: w.valency } : {}),
      ...(w.kinds ? { kinds: w.kinds } : {}),
      ...(w.extra ?? {}),
    };
  });
  g.syntax = {
    wordOrder: 'SVO',
    adjective: 'before',
    genitive: 'after',
    adposition: 'pre',
    roleMarking: {},
    verbAgreesWith: ['person', 'number'],
    nounAgreement: {},
    ...o.syntax,
  } as Syntax;
  return L;
}

/** every case × number of a noun: [nom sg, acc sg, abl sg, nom pl, acc pl, abl pl] */
const nounCells = (cases: string[], f: string[]): [string, string][] => {
  const out: [string, string][] = [];
  ['sg', 'pl'].forEach((n, ni) => cases.forEach((c, ci) => out.push([f[ni * cases.length + ci], `case=${c},number=${n}`])));
  return out;
};

// ------------------------------------------------------------------- Latin

/** Latin: free order (read as SOV), nominative / accusative / ablative, "a" + ablative for the doer of a passive. */
export function latin(): LanguageDoc {
  const verb = (forms: [string, string][]) =>
    forms.map(([f, c]) => [f, c.replace(/^/, '')] as [string, string]);
  return build({
    name: 'Latin',
    letters: 'abcdefghilmnopqrstuvx',
    cats: [
      ['case', 'Case', [['nom', 'Nominative', 'NOM'], ['acc', 'Accusative', 'ACC'], ['abl', 'Ablative', 'ABL']]],
      ['number', 'Number', [['sg', 'Singular', 'SG'], ['pl', 'Plural', 'PL']]],
      ['gender', 'Gender', [['m', 'Masculine', 'M'], ['f', 'Feminine', 'F']]],
      ['mood', 'Mood', [['ind', 'Indicative', 'IND'], ['sbj', 'Subjunctive', 'SBJV']]],
      ['tense', 'Tense', [['prs', 'Present', 'PRS'], ['impf', 'Imperfect', 'IMPF'], ['fut', 'Future', 'FUT']]],
      ['voice', 'Voice', [['act', 'Active', 'ACT'], ['pas', 'Passive', 'PASS']]],
      ['person', 'Person', [['1', '1st', '1'], ['2', '2nd', '2'], ['3', '3rd', '3']]],
    ],
    pos: [
      { id: 'n', name: 'Noun', abbr: 'n', cats: ['case', 'number', 'gender'], fixed: ['gender'] },
      { id: 'v', name: 'Verb', abbr: 'v', cats: ['mood', 'tense', 'voice', 'person', 'number'] },
      { id: 'a', name: 'Adjective', abbr: 'adj', cats: ['case', 'number', 'gender'] },
      { id: 'prep', name: 'Preposition', abbr: 'prep', cats: [] },
      { id: 'conj', name: 'Conjunction', abbr: 'conj', cats: [] },
    ],
    syntax: { wordOrder: 'free', adjective: 'after', adposition: 'pre', roleMarking: { subject: { case: 'nom' }, object: { case: 'acc' } }, connectorWordIds: ['si'] },
    words: [
      { id: 'puer', lemma: 'puer', pos: 'n', gloss: 'boy', fixed: { gender: 'm' }, kinds: ['person'], forms: nounCells(['nom', 'acc', 'abl'], ['puer', 'puerum', 'puero', 'pueri', 'pueros', 'pueris']) },
      { id: 'puella', lemma: 'puella', pos: 'n', gloss: 'girl', fixed: { gender: 'f' }, kinds: ['person'], forms: nounCells(['nom', 'acc', 'abl'], ['puella', 'puellam', 'puella', 'puellae', 'puellas', 'puellis']) },
      {
        id: 'bonus', lemma: 'bonus', pos: 'a', gloss: 'good',
        forms: [
          ...nounCells(['nom', 'acc', 'abl'], ['bonus', 'bonum', 'bono', 'boni', 'bonos', 'bonis']).map(([f, c]) => [f, c + ',gender=m'] as [string, string]),
          ...nounCells(['nom', 'acc', 'abl'], ['bona', 'bonam', 'bona', 'bonae', 'bonas', 'bonis']).map(([f, c]) => [f, c + ',gender=f'] as [string, string]),
        ],
      },
      {
        id: 'video', lemma: 'videre', pos: 'v', gloss: 'see', valency: 'transitive',
        forms: verb([
          ['videt', 'mood=ind,tense=prs,voice=act,person=3,number=sg'],
          ['vident', 'mood=ind,tense=prs,voice=act,person=3,number=pl'],
          ['videtur', 'mood=ind,tense=prs,voice=pas,person=3,number=sg'],
          ['videbit', 'mood=ind,tense=fut,voice=act,person=3,number=sg'],
        ]),
      },
      {
        id: 'venio', lemma: 'venire', pos: 'v', gloss: 'come', valency: 'intransitive',
        forms: [['venit', 'mood=ind,tense=prs,voice=act,person=3,number=sg'], ['veniret', 'mood=sbj,tense=impf,voice=act,person=3,number=sg']],
      },
      {
        id: 'canto', lemma: 'cantare', pos: 'v', gloss: 'sing', valency: 'intransitive',
        forms: [
          ['cantat', 'mood=ind,tense=prs,voice=act,person=3,number=sg'],
          ['cantaret', 'mood=sbj,tense=impf,voice=act,person=3,number=sg'],
          ['cantemus', 'mood=sbj,tense=prs,voice=act,person=1,number=pl'],
        ],
      },
      { id: 'a', lemma: 'a', pos: 'prep', gloss: 'by', governs: { case: 'abl' } },
      { id: 'si', lemma: 'si', pos: 'conj', gloss: 'if' },
    ],
  });
}

// ------------------------------------------------------------------- Russian

/** Russian: SVO, nominative / accusative / instrumental, adjectives before the noun, the past by gender and number. */
export function russian(): LanguageDoc {
  return build({
    name: 'Russian',
    letters: 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя',
    cats: [
      ['case', 'Case', [['nom', 'Nominative', 'NOM'], ['acc', 'Accusative', 'ACC'], ['ins', 'Instrumental', 'INS']]],
      ['number', 'Number', [['sg', 'Singular', 'SG'], ['pl', 'Plural', 'PL']]],
      ['gender', 'Gender', [['m', 'Masculine', 'M'], ['f', 'Feminine', 'F']]],
      ['tense', 'Tense', [['prs', 'Present', 'PRS'], ['pst', 'Past', 'PST']]],
      ['person', 'Person', [['1', '1st', '1'], ['2', '2nd', '2'], ['3', '3rd', '3']]],
    ],
    pos: [
      { id: 'n', name: 'Noun', abbr: 'n', cats: ['case', 'number', 'gender'], fixed: ['gender'] },
      { id: 'v', name: 'Verb', abbr: 'v', cats: ['tense', 'person', 'number', 'gender'] },
      { id: 'a', name: 'Adjective', abbr: 'adj', cats: ['case', 'number', 'gender'] },
    ],
    syntax: { wordOrder: 'SVO', adjective: 'before', roleMarking: { subject: { case: 'nom' }, object: { case: 'acc' }, instrument: { case: 'ins' } }, verbAgreesWith: ['person', 'number', 'gender'] },
    words: [
      { id: 'boy', lemma: 'мальчик', pos: 'n', gloss: 'boy', fixed: { gender: 'm' }, kinds: ['person'], forms: nounCells(['nom', 'acc', 'ins'], ['мальчик', 'мальчика', 'мальчиком', 'мальчики', 'мальчиков', 'мальчиками']) },
      { id: 'girl', lemma: 'девочка', pos: 'n', gloss: 'girl', fixed: { gender: 'f' }, kinds: ['person'], forms: nounCells(['nom', 'acc', 'ins'], ['девочка', 'девочку', 'девочкой', 'девочки', 'девочек', 'девочками']) },
      {
        id: 'good', lemma: 'хороший', pos: 'a', gloss: 'good',
        forms: [
          ...nounCells(['nom', 'acc', 'ins'], ['хороший', 'хорошего', 'хорошим', 'хорошие', 'хороших', 'хорошими']).map(([f, c]) => [f, c + ',gender=m'] as [string, string]),
          ...nounCells(['nom', 'acc', 'ins'], ['хорошая', 'хорошую', 'хорошей', 'хорошие', 'хороших', 'хорошими']).map(([f, c]) => [f, c + ',gender=f'] as [string, string]),
        ],
      },
      {
        id: 'see', lemma: 'видеть', pos: 'v', gloss: 'see', valency: 'transitive',
        forms: [
          ['видит', 'tense=prs,person=3,number=sg,gender=m'],
          ['видит', 'tense=prs,person=3,number=sg,gender=f'],
          ['видят', 'tense=prs,person=3,number=pl,gender=m'],
          ['видят', 'tense=prs,person=3,number=pl,gender=f'],
          ['видел', 'tense=pst,person=3,number=sg,gender=m'],
          ['видела', 'tense=pst,person=3,number=sg,gender=f'],
          ['видели', 'tense=pst,person=3,number=pl,gender=m'],
          ['видели', 'tense=pst,person=3,number=pl,gender=f'],
        ],
      },
    ],
  });
}

// ------------------------------------------------------------------- Welsh

/** Welsh (without articles or mutations): verb first (VSO), no cases, prepositions; "gan" = by, "yn" = in. */
export function welsh(): LanguageDoc {
  return build({
    name: 'Welsh',
    letters: 'abcdefghilmnoprstuwyŷ',
    cats: [
      ['tense', 'Tense', [['prs', 'Present', 'PRS'], ['pst', 'Past', 'PST']]],
      ['voice', 'Voice', [['act', 'Active', 'ACT'], ['pas', 'Passive', 'PASS']]],
      ['person', 'Person', [['1', '1st', '1'], ['2', '2nd', '2'], ['3', '3rd', '3']]],
      ['number', 'Number', [['sg', 'Singular', 'SG'], ['pl', 'Plural', 'PL']]],
      ['gender', 'Gender', [['m', 'Masculine', 'M'], ['f', 'Feminine', 'F']]],
    ],
    pos: [
      { id: 'n', name: 'Noun', abbr: 'n', cats: ['number', 'gender'], fixed: ['gender'] },
      { id: 'v', name: 'Verb', abbr: 'v', cats: ['tense', 'voice', 'person', 'number'] },
      { id: 'prep', name: 'Preposition', abbr: 'prep', cats: [] },
    ],
    syntax: { wordOrder: 'VSO', adposition: 'pre' },
    words: [
      { id: 'boy', lemma: 'bachgen', pos: 'n', gloss: 'boy', fixed: { gender: 'm' }, kinds: ['person'], forms: [['bachgen', 'number=sg'], ['bechgyn', 'number=pl']] },
      { id: 'girl', lemma: 'merch', pos: 'n', gloss: 'girl', fixed: { gender: 'f' }, kinds: ['person'], forms: [['merch', 'number=sg'], ['merched', 'number=pl']] },
      { id: 'house', lemma: 'tŷ', pos: 'n', gloss: 'house', kinds: ['place'], forms: [['tŷ', 'number=sg'], ['tai', 'number=pl']] },
      {
        id: 'see', lemma: 'gweld', pos: 'v', gloss: 'see', valency: 'transitive',
        forms: [
          ['gwelodd', 'tense=pst,voice=act,person=3,number=sg'],
          ['gwelwyd', 'tense=pst,voice=pas,person=3,number=sg'],
          ['gwela', 'tense=prs,voice=act,person=3,number=sg'],
        ],
      },
      { id: 'be', lemma: 'bod', pos: 'v', gloss: 'be', valency: 'intransitive', forms: [['mae', 'tense=prs,voice=act,person=3,number=sg']] },
      { id: 'gan', lemma: 'gan', pos: 'prep', gloss: 'by' },
      { id: 'yn', lemma: 'yn', pos: 'prep', gloss: 'in' },
    ],
  });
}

// ------------------------------------------------------------------- English

/** English without articles: SVO, no cases (word order gives the roles), adjectives first, -s and -ed. */
export function english(): LanguageDoc {
  return build({
    name: 'English',
    letters: 'abcdefghijklmnopqrstuvwxyz',
    cats: [
      ['number', 'Number', [['sg', 'Singular', 'SG'], ['pl', 'Plural', 'PL']]],
      ['tense', 'Tense', [['prs', 'Present', 'PRS'], ['pst', 'Past', 'PST']]],
      ['person', 'Person', [['1', '1st', '1'], ['2', '2nd', '2'], ['3', '3rd', '3']]],
    ],
    pos: [
      { id: 'n', name: 'Noun', abbr: 'n', cats: ['number'] },
      { id: 'v', name: 'Verb', abbr: 'v', cats: ['tense', 'person', 'number'] },
      { id: 'a', name: 'Adjective', abbr: 'adj', cats: [] },
      { id: 'prep', name: 'Preposition', abbr: 'prep', cats: [] },
    ],
    syntax: { wordOrder: 'SVO', adjective: 'before', adposition: 'pre' },
    words: [
      { id: 'boy', lemma: 'boy', pos: 'n', gloss: 'boy', kinds: ['person'], forms: [['boy', 'number=sg'], ['boys', 'number=pl']] },
      { id: 'girl', lemma: 'girl', pos: 'n', gloss: 'girl', kinds: ['person'], forms: [['girl', 'number=sg'], ['girls', 'number=pl']] },
      { id: 'house', lemma: 'house', pos: 'n', gloss: 'house', kinds: ['place'], forms: [['house', 'number=sg'], ['houses', 'number=pl']] },
      { id: 'good', lemma: 'good', pos: 'a', gloss: 'good' },
      {
        id: 'see', lemma: 'see', pos: 'v', gloss: 'see', valency: 'transitive',
        forms: [
          ['sees', 'tense=prs,person=3,number=sg'],
          ['see', 'tense=prs,person=3,number=pl'],
          ['saw', 'tense=pst,person=3,number=sg'],
          ['saw', 'tense=pst,person=3,number=pl'],
        ],
      },
      { id: 'in', lemma: 'in', pos: 'prep', gloss: 'in' },
    ],
  });
}

// ------------------------------------------------------- Latin, five cases

/** every case × number of a noun, five cases: [nom gen dat acc abl] sg, then pl */
const five = (f: string) => nounCells(['nom', 'gen', 'dat', 'acc', 'abl'], f.split(' '));
const adj5 = (m: string, f: string, nt?: string) => [
  ...five(m).map(([x, c]) => [x, c + ',gender=m'] as [string, string]),
  ...five(f).map(([x, c]) => [x, c + ',gender=f'] as [string, string]),
  ...(nt ? five(nt).map(([x, c]) => [x, c + ',gender=n'] as [string, string]) : []),
];
const v3 = (rows: [string, string][]) => rows.map(([f, c]) => [f, c.replace('ind,', 'mood=ind,').replace('inf', 'mood=inf')] as [string, string]);

/**
 * Latin with all five cases, so one form can fit two (puellae: genitive or dative; gladiis: dative or ablative),
 * and the words of the Caesar and Cicero sentences: et / aut / neque / sed, non, is / ea / id, qui / quae / quod,
 * cum and ex, "putare" (accusative + infinitive), "dare" (dative), "manere" / "facere" (says something of
 * its subject / object).
 */
export function latinCases(): LanguageDoc {
  const L = build({
    name: 'Latin (five cases)',
    letters: 'abcdefghilmnopqrstuvx',
    cats: [
      ['case', 'Case', [['nom', 'Nominative', 'NOM'], ['gen', 'Genitive', 'GEN'], ['dat', 'Dative', 'DAT'], ['acc', 'Accusative', 'ACC'], ['abl', 'Ablative', 'ABL']]],
      ['number', 'Number', [['sg', 'Singular', 'SG'], ['pl', 'Plural', 'PL']]],
      ['gender', 'Gender', [['m', 'Masculine', 'M'], ['f', 'Feminine', 'F'], ['n', 'Neuter', 'N']]],
      ['mood', 'Mood', [['ind', 'Indicative', 'IND'], ['sbj', 'Subjunctive', 'SBJV'], ['inf', 'Infinitive', 'INF']]],
      ['tense', 'Tense', [['prs', 'Present', 'PRS'], ['impf', 'Imperfect', 'IMPF'], ['perf', 'Perfect', 'PRF'], ['plpf', 'Pluperfect', 'PLPF']]],
      ['voice', 'Voice', [['act', 'Active', 'ACT'], ['pas', 'Passive', 'PASS']]],
      ['person', 'Person', [['1', '1st', '1'], ['2', '2nd', '2'], ['3', '3rd', '3']]],
      ['deg', 'Degree', [['pos', 'Positive', 'POS'], ['cmp', 'Comparative', 'CMPR']]],
    ],
    pos: [
      { id: 'n', name: 'Noun', abbr: 'n', cats: ['case', 'number', 'gender'], fixed: ['gender'] },
      { id: 'v', name: 'Verb', abbr: 'v', cats: ['mood', 'tense', 'voice', 'person', 'number'], switchOffs: [{ when: { mood: ['inf'] }, off: ['person', 'number'] }] },
      { id: 'a', name: 'Adjective', abbr: 'adj', cats: ['case', 'number', 'gender', 'deg'] },
      { id: 'pron', name: 'Pronoun', abbr: 'pron', cats: ['case', 'number', 'gender'] },
      { id: 'prep', name: 'Preposition', abbr: 'prep', cats: [] },
      { id: 'conj', name: 'Conjunction', abbr: 'conj', cats: [] },
      { id: 'part', name: 'Particle', abbr: 'part', cats: [] },
    ],
    syntax: {
      wordOrder: 'free',
      adjective: 'after',
      adposition: 'pre',
      roleMarking: { subject: { case: 'nom' }, object: { case: 'acc' }, indirect: { case: 'dat' }, possessor: { case: 'gen' }, instrument: { case: 'abl' } },
      connectorWordIds: ['et', 'aut', 'neque', 'sed', 'cum_c'],
      negation: { particleWordId: 'non', position: 'before-verb' },
      passiveAgent: { wordId: 'a' },
      comparison: { marking: 'word', wordId: 'quam', degree: { deg: 'cmp' } },
    },
    words: [
      { id: 'puer', lemma: 'puer', pos: 'n', gloss: 'boy', fixed: { gender: 'm' }, kinds: ['person'], forms: five('puer pueri puero puerum puero pueri puerorum pueris pueros pueris') },
      { id: 'puella', lemma: 'puella', pos: 'n', gloss: 'girl', fixed: { gender: 'f' }, kinds: ['person'], forms: five('puella puellae puellae puellam puella puellae puellarum puellis puellas puellis') },
      { id: 'mater', lemma: 'mater', pos: 'n', gloss: 'mother', fixed: { gender: 'f' }, kinds: ['person'], forms: five('mater matris matri matrem matre matres matrum matribus matres matribus') },
      { id: 'filius', lemma: 'filius', pos: 'n', gloss: 'son', fixed: { gender: 'm' }, kinds: ['person'], forms: five('filius filii filio filium filio filii filiorum filiis filios filiis') },
      { id: 'amicus', lemma: 'amicus', pos: 'n', gloss: 'friend', fixed: { gender: 'm' }, kinds: ['person'], forms: five('amicus amici amico amicum amico amici amicorum amicis amicos amicis') },
      { id: 'miles', lemma: 'miles', pos: 'n', gloss: 'soldier', fixed: { gender: 'm' }, kinds: ['person'], forms: five('miles militis militi militem milite milites militum militibus milites militibus') },
      { id: 'rex', lemma: 'rex', pos: 'n', gloss: 'king', fixed: { gender: 'm' }, kinds: ['person'], forms: five('rex regis regi regem rege reges regum regibus reges regibus') },
      { id: 'consul', lemma: 'consul', pos: 'n', gloss: 'consul', fixed: { gender: 'm' }, kinds: ['person'], forms: five('consul consulis consuli consulem consule consules consulum consulibus consules consulibus') },
      { id: 'marcus', lemma: 'marcus', pos: 'n', gloss: 'Marcus', fixed: { gender: 'm' }, kinds: ['person'], forms: five('marcus marci marco marcum marco marci marcorum marcis marcos marcis') },
      { id: 'romanus', lemma: 'romanus', pos: 'n', gloss: 'Roman', fixed: { gender: 'm' }, kinds: ['person'], forms: five('romanus romani romano romanum romano romani romanorum romanis romanos romanis') },
      { id: 'belga', lemma: 'belga', pos: 'n', gloss: 'Belgian', fixed: { gender: 'm' }, kinds: ['person'], forms: five('belga belgae belgae belgam belga belgae belgarum belgis belgas belgis') },
      { id: 'gladius', lemma: 'gladius', pos: 'n', gloss: 'sword', fixed: { gender: 'm' }, kinds: ['object'], forms: five('gladius gladii gladio gladium gladio gladii gladiorum gladiis gladios gladiis') },
      { id: 'liber', lemma: 'liber', pos: 'n', gloss: 'book', fixed: { gender: 'm' }, kinds: ['object'], forms: five('liber libri libro librum libro libri librorum libris libros libris') },
      { id: 'epistula', lemma: 'epistula', pos: 'n', gloss: 'letter', fixed: { gender: 'f' }, kinds: ['object'], forms: five('epistula epistulae epistulae epistulam epistula epistulae epistularum epistulis epistulas epistulis') },
      { id: 'oppidum', lemma: 'oppidum', pos: 'n', gloss: 'town', fixed: { gender: 'n' }, kinds: ['place'], forms: five('oppidum oppidi oppido oppidum oppido oppida oppidorum oppidis oppida oppidis') },
      { id: 'pars', lemma: 'pars', pos: 'n', gloss: 'part', fixed: { gender: 'f' }, forms: five('pars partis parti partem parte partes partium partibus partes partibus') },
      { id: 'lingua', lemma: 'lingua', pos: 'n', gloss: 'language', fixed: { gender: 'f' }, forms: five('lingua linguae linguae linguam lingua linguae linguarum linguis linguas linguis') },
      { id: 'institutum', lemma: 'institutum', pos: 'n', gloss: 'custom', fixed: { gender: 'n' }, forms: five('institutum instituti instituto institutum instituto instituta institutorum institutis instituta institutis') },
      { id: 'lex', lemma: 'lex', pos: 'n', gloss: 'law', fixed: { gender: 'f' }, forms: five('lex legis legi legem lege leges legum legibus leges legibus') },
      { id: 'annus', lemma: 'annus', pos: 'n', gloss: 'year', fixed: { gender: 'm' }, kinds: ['time'], forms: five('annus anni anno annum anno anni annorum annis annos annis') },
      { id: 'dies', lemma: 'dies', pos: 'n', gloss: 'day', fixed: { gender: 'm' }, kinds: ['time'], forms: five('dies diei diei diem die dies dierum diebus dies diebus') },
      { id: 'tres', lemma: 'tres', pos: 'a', gloss: 'three', forms: [['tres', 'case=nom,number=pl,gender=m,deg=pos'], ['tres', 'case=acc,number=pl,gender=m,deg=pos']] },
      { id: 'utor', lemma: 'uti', pos: 'v', gloss: 'use', valency: 'transitive', extra: { caseFrame: { object: { case: 'abl' } } }, forms: v3([['utitur', 'ind,tense=prs,voice=act,person=3,number=sg']]) },
      { id: 'teneo', lemma: 'tenere', pos: 'v', gloss: 'hold', valency: 'transitive', forms: v3([['tenet', 'ind,tense=prs,voice=act,person=3,number=sg']]) },
      { id: 'regnum', lemma: 'regnum', pos: 'n', gloss: 'kingdom', fixed: { gender: 'n' }, kinds: ['idea'], forms: five('regnum regni regno regnum regno regna regnorum regnis regna regnis') },
      { id: 'animal', lemma: 'animal', pos: 'n', gloss: 'animal', fixed: { gender: 'n' }, kinds: ['animal'], forms: five('animal animalis animali animal animali animalia animalium animalibus animalia animalibus') },
      { id: 'spes', lemma: 'spes', pos: 'n', gloss: 'hope', fixed: { gender: 'f' }, forms: five('spes spei spei spem spe spes sperum spebus spes spebus') },
      { id: 'victoria', lemma: 'victoria', pos: 'n', gloss: 'victory', fixed: { gender: 'f' }, forms: five('victoria victoriae victoriae victoriam victoria victoriae victoriarum victoriis victorias victoriis') },
      { id: 'mons', lemma: 'mons', pos: 'n', gloss: 'mountain', fixed: { gender: 'm' }, kinds: ['place'], forms: five('mons montis monti montem monte montes montium montibus montes montibus') },
      { id: 'collis', lemma: 'collis', pos: 'n', gloss: 'hill', fixed: { gender: 'm' }, kinds: ['place'], forms: five('collis collis colli collem colle colles collium collibus colles collibus') },
      { id: 'navis', lemma: 'navis', pos: 'n', gloss: 'ship', fixed: { gender: 'f' }, kinds: ['object'], forms: five('navis navis navi navem nave naves navium navibus naves navibus') },
      { id: 'magnus', lemma: 'magnus', pos: 'a', gloss: 'great', forms: adj5('magnus magni magno magnum magno magni magnorum magnis magnos magnis', 'magna magnae magnae magnam magna magnae magnarum magnis magnas magnis', 'magnum magni magno magnum magno magna magnorum magnis magna magnis').map(([f, c]) => [f, c + ',deg=pos'] as [string, string]) },
      { id: 'duo', lemma: 'duo', pos: 'a', gloss: 'two', forms: [['duae', 'case=nom,number=pl,gender=f,deg=pos'], ['duas', 'case=acc,number=pl,gender=f,deg=pos'], ['duo', 'case=nom,number=pl,gender=m,deg=pos']] },
      {
        id: 'altus', lemma: 'altus', pos: 'a', gloss: 'high',
        forms: [
          ...adj5('altus alti alto altum alto alti altorum altis altos altis', 'alta altae altae altam alta altae altarum altis altas altis').map(([f, c]) => [f, c + ',deg=pos'] as [string, string]),
          ...adj5('altior altioris altiori altiorem altiore altiores altiorum altioribus altiores altioribus', 'altior altioris altiori altiorem altiore altiores altiorum altioribus altiores altioribus').map(([f, c]) => [f, c + ',deg=cmp'] as [string, string]),
        ],
      },
      { id: 'bonus', lemma: 'bonus', pos: 'a', gloss: 'good', forms: adj5('bonus boni bono bonum bono boni bonorum bonis bonos bonis', 'bona bonae bonae bonam bona bonae bonarum bonis bonas bonis', 'bonum boni bono bonum bono bona bonorum bonis bona bonis').map(([f, c]) => [f, c + ',deg=pos'] as [string, string]) },
      { id: 'unus', lemma: 'unus', pos: 'a', gloss: 'one', forms: adj5('unus unius uni unum uno uni unorum unis unos unis', 'una unius uni unam una unae unarum unis unas unis').map(([f, c]) => [f, c + ',deg=pos'] as [string, string]) },
      { id: 'is', lemma: 'is', pos: 'pron', gloss: 'that', forms: adj5('is eius ei eum eo ei eorum eis eos eis', 'ea eius ei eam ea eae earum eis eas eis', 'id eius ei id eo ea eorum eis ea eis') },
      { id: 'qui', lemma: 'qui', pos: 'pron', gloss: ['who', 'which'], extra: { special: 'relative' }, forms: adj5('qui cuius cui quem quo qui quorum quibus quos quibus', 'quae cuius cui quam qua quae quarum quibus quas quibus', 'quod cuius cui quod quo quae quorum quibus quae quibus') },
      {
        id: 'canto', lemma: 'cantare', pos: 'v', gloss: 'sing', valency: 'intransitive',
        forms: v3([['cantat', 'ind,tense=prs,voice=act,person=3,number=sg'], ['cantant', 'ind,tense=prs,voice=act,person=3,number=pl'], ['cantare', 'inf,tense=prs,voice=act']]),
      },
      {
        id: 'pugno', lemma: 'pugnare', pos: 'v', gloss: 'fight', valency: 'intransitive',
        forms: v3([['pugnat', 'ind,tense=prs,voice=act,person=3,number=sg'], ['pugnant', 'ind,tense=prs,voice=act,person=3,number=pl']]),
      },
      {
        id: 'ambulo', lemma: 'ambulare', pos: 'v', gloss: 'walk', valency: 'intransitive',
        forms: v3([['ambulo', 'ind,tense=prs,voice=act,person=1,number=sg'], ['ambulat', 'ind,tense=prs,voice=act,person=3,number=sg']]),
      },
      {
        id: 'venio', lemma: 'venire', pos: 'v', gloss: 'come', valency: 'intransitive',
        forms: v3([['venit', 'ind,tense=prs,voice=act,person=3,number=sg'], ['veniunt', 'ind,tense=prs,voice=act,person=3,number=pl']]),
      },
      {
        id: 'do', lemma: 'dare', pos: 'v', gloss: 'give', valency: 'ditransitive',
        forms: v3([['dat', 'ind,tense=prs,voice=act,person=3,number=sg'], ['dant', 'ind,tense=prs,voice=act,person=3,number=pl']]),
      },
      {
        id: 'video', lemma: 'videre', pos: 'v', gloss: 'see', valency: 'transitive',
        forms: v3([['videt', 'ind,tense=prs,voice=act,person=3,number=sg'], ['vident', 'ind,tense=prs,voice=act,person=3,number=pl'], ['videtis', 'ind,tense=prs,voice=act,person=2,number=pl'], ['videmus', 'ind,tense=prs,voice=act,person=1,number=pl']]),
      },
      {
        id: 'incolo', lemma: 'incolere', pos: 'v', gloss: 'inhabit', valency: 'transitive',
        forms: v3([['incolit', 'ind,tense=prs,voice=act,person=3,number=sg'], ['incolunt', 'ind,tense=prs,voice=act,person=3,number=pl']]),
      },
      {
        id: 'scribo', lemma: 'scribere', pos: 'v', gloss: 'write', valency: 'transitive',
        forms: v3([['scribit', 'ind,tense=prs,voice=act,person=3,number=sg']]),
      },
      {
        id: 'puto', lemma: 'putare', pos: 'v', gloss: 'think', valency: 'transitive', extra: { complement: { type: 'accInf' } },
        forms: v3([['putat', 'ind,tense=prs,voice=act,person=3,number=sg']]),
      },
      {
        id: 'dico', lemma: 'dicere', pos: 'v', gloss: 'say', valency: 'transitive', extra: { complement: { type: 'accInf' } },
        forms: v3([['dicit', 'ind,tense=prs,voice=act,person=3,number=sg']]),
      },
      {
        id: 'differo', lemma: 'differre', pos: 'v', gloss: 'differ', valency: 'intransitive',
        forms: v3([['differt', 'ind,tense=prs,voice=act,person=3,number=sg'], ['differunt', 'ind,tense=prs,voice=act,person=3,number=pl']]),
      },
      {
        id: 'maneo', lemma: 'manere', pos: 'v', gloss: 'remain', valency: 'intransitive',
        forms: v3([['manet', 'ind,tense=prs,voice=act,person=3,number=sg']]),
      },
      {
        id: 'facio', lemma: 'facere', pos: 'v', gloss: 'make', valency: 'transitive',
        forms: v3([['facit', 'ind,tense=prs,voice=act,person=3,number=sg'], ['fecerunt', 'ind,tense=perf,voice=act,person=3,number=pl'], ['fecit', 'ind,tense=perf,voice=act,person=3,number=sg'], ['faciebant', 'ind,tense=impf,voice=act,person=3,number=pl']]),
      },
      {
        id: 'sum', lemma: 'esse', pos: 'v', gloss: 'be', valency: 'intransitive',
        forms: v3([
          ['sum', 'ind,tense=prs,voice=act,person=1,number=sg'], ['est', 'ind,tense=prs,voice=act,person=3,number=sg'], ['sunt', 'ind,tense=prs,voice=act,person=3,number=pl'],
          ['eram', 'ind,tense=impf,voice=act,person=1,number=sg'], ['fui', 'ind,tense=perf,voice=act,person=1,number=sg'], ['fuit', 'ind,tense=perf,voice=act,person=3,number=sg'], ['erat', 'ind,tense=impf,voice=act,person=3,number=sg'], ['esse', 'inf,tense=prs,voice=act'],
        ]),
      },
      { id: 'scriptus', lemma: 'scriptus', pos: 'a', gloss: 'written', forms: adj5('scriptus scripti scripto scriptum scripto scripti scriptorum scriptis scriptos scriptis', 'scripta scriptae scriptae scriptam scripta scriptae scriptarum scriptis scriptas scriptis').map(([f, c]) => [f, c + ',deg=pos'] as [string, string]) },
      { id: 'a', lemma: 'a', pos: 'prep', gloss: 'by', governs: { case: 'abl' } },
      { id: 'cum', lemma: 'cum', pos: 'prep', gloss: 'with', governs: { case: 'abl' } },
      { id: 'ex', lemma: 'ex', pos: 'prep', gloss: 'from', governs: { case: 'abl' } },
      { id: 'cum_c', lemma: 'cum', pos: 'conj', gloss: 'when', extra: { meanings: [{ gloss: 'when', clauseNeeds: {} }] } },
      { id: 'nuntio', lemma: 'nuntiare', pos: 'v', gloss: 'announce', valency: 'transitive', extra: { complement: { type: 'accInf' } }, forms: v3([['nuntiat', 'ind,tense=prs,voice=act,person=3,number=sg'], ['nuntiavit', 'ind,tense=perf,voice=act,person=3,number=sg']]) },
      { id: 'maturo', lemma: 'maturare', pos: 'v', gloss: 'hurry', valency: 'intransitive', forms: v3([['maturat', 'ind,tense=prs,voice=act,person=3,number=sg']]) },
      { id: 'et', lemma: 'et', pos: 'conj', gloss: 'and' },
      { id: 'aut', lemma: 'aut', pos: 'conj', gloss: 'or' },
      { id: 'neque', lemma: 'neque', pos: 'conj', gloss: 'nor' },
      { id: 'sed', lemma: 'sed', pos: 'conj', gloss: 'but' },
      { id: 'non', lemma: 'non', pos: 'part', gloss: 'not' },
      { id: 'quam', lemma: 'quam', pos: 'conj', gloss: 'than' },
    ],
  });
  return L;
}

/** Welsh with its article "y" and the soft change after it before a feminine singular noun: y ferch (merch). */
export function welshMutation(): LanguageDoc {
  const L = welsh();
  L.grammar.partsOfSpeech.push({ id: 'art', name: 'Article', abbr: 'art', categoryIds: [] });
  L.grammar.classes.push({ id: 'c_art', name: 'Articles', posId: 'art', stems: [], boundaryRules: [], slots: [] });
  L.words.push({ id: 'y', lemma: 'y', posId: 'art', classId: 'c_art', meanings: [{ gloss: 'the' }], tags: [], overrides: {}, stems: {}, origin: { type: 'root' }, created: 0, updated: 0 });
  L.grammar.initialChanges = [{ id: 'soft', name: 'soft change after "y"', afterWordIds: ['y'], ownValues: { gender: ['f'], number: ['sg'] }, changes: [['m', 'f'], ['b', 'f'], ['p', 'b'], ['t', 'd'], ['c', 'g']] }];
  return L;
}

/** English with its articles, "do" for "not" and questions, and questions that turn round. */
export function englishDo(): LanguageDoc {
  return build({
    name: 'English (do)',
    letters: 'abcdefghijklmnopqrstuvwxyz',
    cats: [
      ['number', 'Number', [['sg', 'Singular', 'SG'], ['pl', 'Plural', 'PL']]],
      ['mood', 'Mood', [['ind', 'Indicative', 'IND'], ['inf', 'Infinitive', 'INF']]],
      ['tense', 'Tense', [['prs', 'Present', 'PRS'], ['pst', 'Past', 'PST']]],
      ['person', 'Person', [['1', '1st', '1'], ['2', '2nd', '2'], ['3', '3rd', '3']]],
    ],
    pos: [
      { id: 'n', name: 'Noun', abbr: 'n', cats: ['number'] },
      { id: 'v', name: 'Verb', abbr: 'v', cats: ['mood', 'tense', 'person', 'number'], switchOffs: [{ when: { mood: ['inf'] }, off: ['tense', 'person', 'number'] }] },
      { id: 'art', name: 'Article', abbr: 'art', cats: [] },
      { id: 'part', name: 'Particle', abbr: 'part', cats: [] },
    ],
    syntax: { wordOrder: 'SVO', adjective: 'before', adposition: 'pre', negation: { particleWordId: 'not', position: 'after-verb' }, question: { invert: true } },
    words: [
      { id: 'boy', lemma: 'boy', pos: 'n', gloss: 'boy', kinds: ['person'], forms: [['boy', 'number=sg'], ['boys', 'number=pl']] },
      { id: 'girl', lemma: 'girl', pos: 'n', gloss: 'girl', kinds: ['person'], forms: [['girl', 'number=sg'], ['girls', 'number=pl']] },
      { id: 'apple', lemma: 'apple', pos: 'n', gloss: 'apple', kinds: ['object'], forms: [['apple', 'number=sg'], ['apples', 'number=pl']] },
      { id: 'the', lemma: 'the', pos: 'art', gloss: 'the' },
      { id: 'a', lemma: 'a', pos: 'art', gloss: 'a' },
      { id: 'an', lemma: 'an', pos: 'art', gloss: 'a' },
      { id: 'not', lemma: 'not', pos: 'part', gloss: 'not' },
      {
        id: 'see', lemma: 'see', pos: 'v', gloss: 'see', valency: 'transitive',
        forms: [['sees', 'mood=ind,tense=prs,person=3,number=sg'], ['see', 'mood=ind,tense=prs,person=3,number=pl'], ['saw', 'mood=ind,tense=pst,person=3,number=sg'], ['saw', 'mood=ind,tense=pst,person=3,number=pl'], ['see', 'mood=inf']],
      },
      {
        id: 'do', lemma: 'do', pos: 'v', gloss: 'do', valency: 'transitive',
        forms: [['does', 'mood=ind,tense=prs,person=3,number=sg'], ['do', 'mood=ind,tense=prs,person=3,number=pl'], ['did', 'mood=ind,tense=pst,person=3,number=sg'], ['did', 'mood=ind,tense=pst,person=3,number=pl'], ['do', 'mood=inf']],
      },
    ],
  });
}

// ------------------------------------------------------------------- German

/** German (a little): verb second, articles with case and gender, adjective endings set by the article, nouns with
 * capitals; "das" is also the relative word that points ("Das ist das Haus"). */
export function german(): LanguageDoc {
  const art = (forms: string[]) => forms.flatMap((f, k) => (k < 6 ? [[f, `case=${['nom', 'acc', 'dat'][k % 3]},number=sg,gender=${k < 3 ? 'm' : 'n'}`]] : ['m', 'n'].map((g) => [f, `case=${['nom', 'acc', 'dat'][k % 3]},number=pl,gender=${g}`])) as [string, string][]);
  const adj = (stem: string) => {
    const out: [string, string][] = [];
    const ends: Record<string, string[]> = { weak: ['e', 'en', 'en', 'e', 'e', 'en'], mixed: ['er', 'en', 'en', 'es', 'es', 'en'], strong: ['er', 'en', 'em', 'es', 'es', 'em'] };
    for (const [e, fs] of Object.entries(ends))
      fs.forEach((x, k) => out.push([stem + x, `case=${['nom', 'acc', 'dat'][k % 3]},number=sg,gender=${k < 3 ? 'm' : 'n'},ending=${e}`]));
    for (const e of Object.keys(ends)) for (const c of ['nom', 'acc', 'dat']) for (const g of ['m', 'n']) out.push([stem + (e === 'strong' ? (c === 'dat' ? 'en' : 'e') : 'en'), `case=${c},number=pl,gender=${g},ending=${e}`]);
    return out;
  };
  const verb = (sg: string, pl: string, extra: [string, string][] = []): [string, string][] => [[sg, 'tense=prs,person=3,number=sg'], [pl, 'tense=prs,person=3,number=pl'], ...extra];
  const L = build({
    name: 'German',
    letters: 'abcdefghijklmnopqrstuvwxyzäöüß',
    cats: [
      ['case', 'Case', [['nom', 'Nominative', 'NOM'], ['acc', 'Accusative', 'ACC'], ['dat', 'Dative', 'DAT']]],
      ['number', 'Number', [['sg', 'Singular', 'SG'], ['pl', 'Plural', 'PL']]],
      ['gender', 'Gender', [['m', 'Masculine', 'M'], ['n', 'Neuter', 'N']]],
      ['ending', 'Ending', [['weak', 'weak', 'WK'], ['mixed', 'mixed', 'MX'], ['strong', 'strong', 'ST']]],
      ['tense', 'Tense', [['prs', 'Present', 'PRS']]],
      ['person', 'Person', [['1', '1st', '1'], ['2', '2nd', '2'], ['3', '3rd', '3']]],
    ],
    pos: [
      { id: 'n', name: 'Noun', abbr: 'n', cats: ['case', 'number', 'gender'], fixed: ['gender'] },
      { id: 'v', name: 'Verb', abbr: 'v', cats: ['tense', 'person', 'number'] },
      { id: 'a', name: 'Adjective', abbr: 'adj', cats: ['case', 'number', 'gender', 'ending'] },
      { id: 'art', name: 'Article', abbr: 'art', cats: ['case', 'number', 'gender'] },
      { id: 'pr', name: 'Pronoun', abbr: 'pron', cats: ['case', 'number', 'gender'] },
    ],
    syntax: { wordOrder: 'SVO', verbSecond: true, adjective: 'before', roleMarking: { subject: { case: 'nom' }, object: { case: 'acc' }, indirect: { case: 'dat' } }, verbAgreesWith: ['person', 'number'], adjectiveNoArticle: { ending: 'strong' } },
    words: [
      { id: 'mann', lemma: 'mann', pos: 'n', gloss: 'man', fixed: { gender: 'm' }, kinds: ['person'], forms: nounCells(['nom', 'acc', 'dat'], ['mann', 'mann', 'mann', 'männer', 'männer', 'männern']) },
      { id: 'kind', lemma: 'kind', pos: 'n', gloss: 'child', fixed: { gender: 'n' }, kinds: ['person'], forms: nounCells(['nom', 'acc', 'dat'], ['kind', 'kind', 'kind', 'kinder', 'kinder', 'kindern']) },
      { id: 'haus', lemma: 'haus', pos: 'n', gloss: 'house', fixed: { gender: 'n' }, forms: nounCells(['nom', 'acc', 'dat'], ['haus', 'haus', 'haus', 'häuser', 'häuser', 'häusern']) },
      { id: 'der', lemma: 'der', pos: 'art', gloss: 'the', forms: art(['der', 'den', 'dem', 'das', 'das', 'dem', 'die', 'die', 'den']), extra: { adjectiveAfter: { ending: 'weak' } } },
      { id: 'ein', lemma: 'ein', pos: 'art', gloss: 'a', forms: art(['ein', 'einen', 'einem', 'ein', 'ein', 'einem']), extra: { adjectiveAfter: { ending: 'mixed' } } },
      { id: 'der_rel', lemma: 'der', pos: 'pr', gloss: ['who', 'which'], forms: art(['der', 'den', 'dem', 'das', 'das', 'dem', 'die', 'die', 'denen']), extra: { special: 'relative' } },
      { id: 'alt', lemma: 'alt', pos: 'a', gloss: 'old', forms: adj('alt') },
      { id: 'kommen', lemma: 'kommen', pos: 'v', gloss: 'come', valency: 'intransitive', forms: verb('kommt', 'kommen') },
      { id: 'schlafen', lemma: 'schlafen', pos: 'v', gloss: 'sleep', valency: 'intransitive', forms: verb('schläft', 'schlafen') },
      { id: 'sehen', lemma: 'sehen', pos: 'v', gloss: 'see', valency: 'transitive', forms: verb('sieht', 'sehen') },
      { id: 'sein', lemma: 'sein', pos: 'v', gloss: 'be', forms: verb('ist', 'sind') },
    ],
  });
  L.grammar.partsOfSpeech.find((p) => p.id === 'n')!.capital = true;
  L.grammar.syntax!.posMap = { article: 'art' } as never;
  return L;
}
