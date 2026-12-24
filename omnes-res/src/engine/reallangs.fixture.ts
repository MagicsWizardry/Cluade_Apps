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
}

function build(o: {
  name: string;
  letters: string;
  cats: CatSpec[];
  pos: { id: string; name: string; abbr: string; cats: string[]; fixed?: string[] }[];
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
  g.partsOfSpeech = o.pos.map((p) => ({ id: p.id, name: p.name, abbr: p.abbr, categoryIds: p.cats, ...(p.fixed ? { fixed: p.fixed.map((c) => ({ categoryId: c })) } : {}) }));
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
    ],
    pos: [
      { id: 'n', name: 'Noun', abbr: 'n', cats: ['number'] },
      { id: 'v', name: 'Verb', abbr: 'v', cats: ['tense', 'voice', 'person', 'number'] },
      { id: 'prep', name: 'Preposition', abbr: 'prep', cats: [] },
    ],
    syntax: { wordOrder: 'VSO', adposition: 'pre' },
    words: [
      { id: 'boy', lemma: 'bachgen', pos: 'n', gloss: 'boy', kinds: ['person'], forms: [['bachgen', 'number=sg'], ['bechgyn', 'number=pl']] },
      { id: 'girl', lemma: 'merch', pos: 'n', gloss: 'girl', kinds: ['person'], forms: [['merch', 'number=sg'], ['merched', 'number=pl']] },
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
