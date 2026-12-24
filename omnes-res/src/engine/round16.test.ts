import { describe, it, expect } from 'vitest';
import { fixture as pronouns } from './pronouns.fixture';
import { fixture as latin } from './latin.fixture';
import { checkSentence, deriveLemma, englishToConlang, generatePairs, inventory, renderEnglish, alternativeEnglish } from './index';
import type { LanguageDoc } from './types';

/** The Teles-like test language with modal verbs, an imperfect, a superlative, more participles and an adverb. */
function fixture(): LanguageDoc {
  const L = pronouns();
  const g = L.grammar;
  const verb = (id: string, lemma: string, gloss: string, extra: object = {}) =>
    L.words.push({ id, lemma, posId: 'v', classId: 'c1', valency: 'transitive', meanings: [{ gloss }], tags: [], overrides: {}, stems: {}, origin: { type: 'root' }, created: 0, updated: 0, ...extra } as never);
  verb('tar', 'tar', 'can', { complement: { type: 'infinitive' } });
  verb('mus', 'mus', 'must', { complement: { type: 'infinitive' } });
  verb('hab', 'hab', 'have to', { complement: { type: 'infinitive' } });
  g.categories.find((c) => c.id === 'tense')!.values.push({ id: 'impf', name: 'Imperfect', abbr: 'IMPF' } as never);
  for (const c of g.classes.filter((c) => c.posId === 'v')) c.slots[0].rules.push({ id: 'ti', when: { tense: ['impf'] }, op: { type: 'suffix', affix: 'ab' } } as never);
  g.categories.find((c) => c.id === 'deg')!.values.push({ id: 'sup', name: 'Superlative', abbr: 'SUP' } as never);
  g.classes.find((c) => c.id === 'adj1')!.slots.find((s) => s.id === 'dg')!.rules.push({ id: 'sup', when: { deg: ['sup'] }, op: { type: 'suffix', affix: 'rn' } } as never);
  L.words.push({ id: 'saep', lemma: 'saep', posId: g.partsOfSpeech.find((p) => p.name === 'Adverb')!.id, meanings: [{ gloss: 'never' }], tags: [], overrides: {}, stems: {}, origin: { type: 'root' }, created: 0, updated: 0 } as never);
  const v = g.partsOfSpeech.find((p) => p.id === 'v')!;
  v.participles!.push({ id: 'ppf', name: 'perfect passive participle', abbr: 'PTCP.PRF.PASS', english: 'ed', op: { type: 'suffix', affix: 'it' }, declineAs: 'adj1' } as never);
  v.participles!.push({ id: 'paf', name: 'future active participle', abbr: 'PTCP.FUT.ACT', english: 'ing', op: { type: 'suffix', affix: 'ur' }, declineAs: 'adj1' } as never);
  return L;
}
const L = fixture();
const en = (s: string) => renderEnglish(L, checkSentence(L, s));
const both = (conlang: string, english: string) => {
  expect(en(conlang)).toBe(english);
  expect(englishToConlang(L, english)).toMatchObject({ text: conlang[0].toUpperCase() + conlang.slice(1), missing: [] });
};

describe('1. "by" with a passive', () => {
  it('both ways', () => both('mater kore lartur.', 'The mother is praised by the boy.'));
  it('the instrumental stays "with" elsewhere, even where its English says "by"', () => {
    const T = pronouns();
    T.grammar.categories.find((c) => c.id === 'case')!.values.find((v) => v.id === 'ins')!.english = { prep: 'with' };
    expect(renderEnglish(T, checkSentence(T, 'mater kore lartur.'))).toBe('The mother is praised by the boy.');
    expect(renderEnglish(T, checkSentence(T, 'mater korm hene lart.'))).toBe('The mother praises the boy with the stone.');
  });
});

describe('2. modal verbs', () => {
  for (const [c, e] of [
    ['kor gerre tart.', 'The boy can run.'],
    ['kor gerre tarat.', 'The boy could run.'],
    ['kor gerre must.', 'The boy must run.'],
    ['kor gerre habt.', 'The boy has to run.'],
  ])
    it(e, () => both(c, e));
  it('with "not"', () => {
    expect(en('kor gerre tart le.')).toBe('The boy cannot run.');
    expect(englishToConlang(L, 'The boy cannot run.').text).toBe('Kor gerre tart le.');
  });
});

describe('3. participles', () => {
  it('a participle keeps its own object', () => expect(en('mater korm anlara gert.')).toBe('The mother praising the boy runs.'));
  it('"the running mother" from English', () => both('mater angera korm put.', 'The running mother sees the boy.'));
  it('wordings: having been …, about to …', () => {
    both('mater larita gert.', 'The mother, having been praised, runs.');
    both('mater larura gert.', 'The mother, about to praise, runs.');
  });
  it('in an absolute phrase', () => both('matere laritae, kor kakt.', 'The mother having been praised, the boy sings.'));
});

describe('4. unreal conditions', () => {
  it('both ways', () => both('sid kor venabit, e kakabio.', 'If the boy came, I would sing.'));
  it('a real condition stays as it was', () => both('sid kor gert, mater kakt.', 'If the boy runs, the mother sings.'));
});

describe('5–10', () => {
  it('there is', () => {
    both('rit domeb kor.', 'There is a boy in the house.');
    expect(checkSentence(L, 'rit domeb kor.').issues).toEqual([]);
    expect(en('kor domeb rit.')).toBe('The boy is in the house.');
    expect(en('rit bono kor.')).toBe('The boy is good.');
  });
  it("let's, only with !", () => {
    both('geri!', "Let's run!");
    expect(en('geri le!')).toBe("Let's not run!");
    expect(en('geri.')).toBe('We may run.');
  });
  it('be praised!', () => {
    both('ladaro ris!', 'Be praised!');
    expect(checkSentence(L, 'ladaro ris!').issues).toEqual([]);
  });
  it('calling someone', () => both('kor, gers!', 'Boy, run!'));
  it('the best', () => {
    both('mater bonarn rit.', 'The mother is the best.');
    expect(englishToConlang(L, 'The best boy runs.').text).toBe('Kor bonorn gert.');
  });
  it('adverbs of frequency before the verb', () => both('kor saep gert.', 'The boy never runs.'));
});

describe('11. whose / that / what', () => {
  it('whose?', () => both('openop dom bona rit?', 'Whose house is good?'));
  it('"the house that …"', () => {
    expect(englishToConlang(L, 'The boy sees the house that the mother praises.')).toMatchObject({ text: 'Kor domm, werus mater lart, put.', missing: [] });
  });
  it('what and something: by the verb, and offered in the note', () => {
    const T = fixture();
    T.words.find((w) => w.id === 'lar')!.objectKinds = ['place'];
    expect(renderEnglish(T, checkSentence(T, 'kor eipus lart.'))).toBe('The boy praises something.');
    const r = checkSentence(L, 'eipo gert.');
    expect(alternativeEnglish(L, r, 0).map((a) => a.text)).toContain('something');
  });
});

describe('12. gerundive with no helper form', () => {
  it('has to be praised', () => {
    const T = fixture();
    for (const p of T.grammar.partsOfSpeech) delete p.helperForms;
    expect(renderEnglish(T, checkSentence(T, 'dom laranda rit.'))).toBe('The house has to be praised.');
  });
});

describe('13. vowel placeholders in derivations', () => {
  it('{V} and {X}', () => {
    const T = latin();
    const inv = inventory(T);
    expect(deriveLemma({ id: 'd', name: 'x', gloss: 'X', op: { type: 'suffix', affix: '{V}z' } } as never, 'rer', T, inv).ipa).toBe('rerez');
    expect(deriveLemma({ id: 'd', name: 'x', gloss: 'X', op: { type: 'suffix', affix: '{X}tor' } } as never, 'lar', T, inv, T.words.find((w) => w.id === 'lar')).ipa).toBe('larator');
  });
});

describe('practice sentences', () => {
  it('400 still check clean', () => {
    const pairs = generatePairs(L, { count: 400, seed: 11 } as never);
    expect(pairs.filter((p) => checkSentence(L, p.conlang.replace(/[“”]/g, '')).issues.some((i) => i.severity === 'error'))).toEqual([]);
  }, 120000);
});
