import { describe, expect, it } from 'vitest';
import {
  buildClause, checkSentence, emptyLanguage, englishParticiple, formIndex, formLayout, generatePairs, inflect, lemmaContext, searchDictionary, spell,
} from './index';
import type { Category, InflectionRule, LanguageDoc, Operation, Word } from './types';

/**
 * A language shaped like a Latin-style sheet: verbs by mood · voice (tables), tense (blocks),
 * person (rows) × number (columns); an infinitive without person or number; two conjugations
 * with their own vowel ({X}); adjectives declined by case × number × gender with gendered vowels.
 */
function fixture(): LanguageDoc {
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

const L = fixture();
const ctx = lemmaContext(L);
const P = (verb: string, p: string) => ctx.byId.get(`${verb}~${p}`)!;
const form = (w: Word, b: Record<string, string>) => spell(inflect(L, w, b, ctx).ipa, L.orthography);

describe('participles', () => {
  it('builds each participle from the verb with the conjugation vowel, as a prefix or an infix', () => {
    expect(P('lar', 'pa').lemma).toBe('anlar');
    expect(P('tem', 'pa').lemma).toBe('entem');
    expect(P('lar', 'pp').lemma).toBe('ladar');
    expect(P('tem', 'pp').lemma).toBe('tedem');
    // the conjugation vowel works in ordinary verb endings too
    expect(form(L.words[0], { mood: 'ind', voice: 'act', tense: 'pst', person: '3', number: 'sg' })).toBe('larat');
    expect(form(L.words[1], { mood: 'ind', voice: 'act', tense: 'pst', person: '3', number: 'sg' })).toBe('temet');
  });

  it('declines like the adjective class, by case, number and gender', () => {
    const pa = P('lar', 'pa');
    expect(form(pa, { case: 'nom', number: 'sg', gender: 'm' })).toBe('anlaro');
    expect(form(pa, { case: 'acc', number: 'sg', gender: 'f' })).toBe('anlaram');
    expect(form(pa, { case: 'nom', number: 'pl', gender: 'f' })).toBe('anlaras');
    const r = inflect(L, pa, { case: 'acc', number: 'sg', gender: 'f' }, ctx);
    expect(r.morphemes.map((m) => m.gloss)).toEqual(['PTCP.PRS.ACT', 'praise', 'F', 'ACC']);
    expect(pa.meanings[0].gloss).toBe('praising');
    expect(P('lar', 'pp').meanings[0].gloss).toBe('praised');
  });

  it('keeps irregular participle forms on the verb', () => {
    const M = structuredClone(L);
    M.words[0].overrides['~pa:case=acc|gender=f|number=sg'] = 'larandam';
    const c = lemmaContext(M);
    expect(spell(inflect(M, c.byId.get('lar~pa')!, { case: 'acc', number: 'sg', gender: 'f' }, c).ipa, M.orthography)).toBe('larandam');
  });

  it('a conjugation can make it its own way', () => {
    const M = structuredClone(L);
    M.grammar.partsOfSpeech[1].participles![0].byClass = { c2: { op: { type: 'suffix', affix: 'ns' } } };
    const c = lemmaContext(M);
    expect(c.byId.get('tem~pa')!.lemma).toBe('temns');
    expect(c.byId.get('lar~pa')!.lemma).toBe('anlar');
  });

  it('participle forms are found as forms of the verb', () => {
    const hits = formIndex(L).byIpa.get('anlaram');
    expect(hits?.[0].wordId).toBe('lar~pa');
    const s = searchDictionary(L, { query: 'anlaram', direction: 'conlang', includeForms: true });
    expect(s[0].entry.word.id).toBe('lar');
    expect(s[0].via).toBe('~pa:case=acc|gender=f|number=sg');
  });

  it('the checker makes a participle agree with its noun and glosses it', () => {
    const ok = checkSentence(L, 'pater anlaro materm larat.');
    expect(ok.issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(ok.links).toContainEqual({ from: 1, to: 0, type: 'modifier' });
    expect(ok.tokens[1].gloss).toBe('PTCP.PRS.ACT-praise-M');
    const bad = checkSentence(L, 'pater anlara materm larat.');
    const e = bad.issues.find((i) => i.severity === 'error')!;
    expect(e.message).toMatch(/agree with its noun in gender/);
    expect(e.suggestion).toBe('anlaro');
  });

  it('flags a participle that makes no sense with its noun', () => {
    const r = checkSentence(L, 'hen anlaro materm larat.');
    const m = r.issues.find((i) => i.kind === 'meaning' && i.token === 1)!;
    expect(m.message).toMatch(/“praising” goes with something that can praise \(person\); “stone” is an object/);
    const pass = checkSentence(L, 'hen ladaro materm larat.');
    expect(pass.issues.some((i) => i.kind === 'meaning' && i.token === 1 && /can be praised/.test(i.message))).toBe(true);
  });

  it('builds and places participles by their own setting', () => {
    const spec = { verb: { wordId: 'lar', bundle: { mood: 'ind', voice: 'act', tense: 'prs' } }, subject: { wordId: 'pater', modifiers: [{ wordId: 'lar~pa' }, { wordId: 'bon' }] }, object: { wordId: 'mater' } };
    expect(buildClause(L, spec).text).toBe('Pater bono anlaro materm lart.');
    const M = structuredClone(L);
    M.grammar.syntax!.participle = 'before';
    expect(buildClause(M, spec).text).toBe('Anlaro pater bono materm lart.');
  });

  it('generated sentences use participles that make sense, with English -ing / -ed', () => {
    const pairs = generatePairs(L, { count: 300, seed: 3, typeWeights: { description: 1 } });
    const withP = pairs.filter((p) => /\b(praising|praised|fearing|feared)\b/.test(p.english));
    expect(withP.length).toBeGreaterThan(0);
    // "praising" only with people, never "the praising stone"
    expect(pairs.some((p) => /praising stone|praised stone/.test(p.english))).toBe(false);
    for (const p of withP.slice(0, 20)) expect(checkSentence(L, p.conlang).issues.filter((i) => i.severity === 'error')).toEqual([]);
  });
});

describe('English participles', () => {
  it('handles regular and irregular verbs', () => {
    const t = (g: string) => [englishParticiple(g, 'ing'), englishParticiple(g, 'ed')];
    expect(t('to praise')).toEqual(['praising', 'praised']);
    expect(t('sing')).toEqual(['singing', 'sung']);
    expect(t('run')).toEqual(['running', 'run']);
    expect(t('die')).toEqual(['dying', 'died']);
    expect(t('see')).toEqual(['seeing', 'seen']);
    expect(t('carry')).toEqual(['carrying', 'carried']);
    expect(t('look at')).toEqual(['looking at', 'looked at']);
  });
});

describe('forms layout', () => {
  it('places categories like a grammar sheet by default, and follows the author', () => {
    const lay = (posId: string) => {
      const l = formLayout(L, L.grammar.partsOfSpeech.find((p) => p.id === posId));
      return Object.fromEntries(Object.entries(l).map(([k, cs]) => [k, cs.map((c: Category) => c.id)]));
    };
    expect(lay('v')).toEqual({ rows: ['person'], cols: ['number'], blocks: ['tense'], tables: ['mood', 'voice'] });
    expect(lay('a')).toEqual({ rows: ['case'], cols: ['number'], blocks: [], tables: ['gender'] });
    const M = structuredClone(L);
    M.grammar.partsOfSpeech[1].layout = { tense: 'tables', voice: 'blocks' };
    const l = formLayout(M, M.grammar.partsOfSpeech[1]);
    expect(l.tables.map((c) => c.id)).toEqual(['mood', 'tense']);
    expect(l.blocks.map((c) => c.id)).toEqual(['voice']);
  });
});
