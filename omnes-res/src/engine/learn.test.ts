import { describe, it, expect } from 'vitest';
import { fixture } from './translate.fixture';
import { checkEnglish, checkSentence, intentionKey, isHeldOut, learnWords, seededRng, toJsonl, trainingExport, validate, type Word } from './index';

describe('training export', () => {
  const L = fixture();
  L.texts = [
    { id: 't2', title: 'Odd', body: 'Piples vekbon astobt. Pater materm larat. Mater kant.', translation: 'People were walking to the building. The mother praised the father. The mother sings.', updated: 0 },
    { id: 't1', title: 'Walk', body: 'Piples vekbon astobt. Pater materm larat.', translation: 'People were walking in the building. The father praised the mother.', updated: 0 },
    { id: 't3', title: 'Bad', body: 'Pater materm laro.', translation: 'The father praises the mother.', updated: 0 },
    { id: 't4', title: 'No English', body: 'Mater kant.', translation: '', updated: 0 },
  ];
  it('takes sentences that check clean, both directions, with literal English, gloss and words', () => {
    const x = trainingExport(L, 1);
    const all = [...x.train, ...x.test];
    expect(x.sentences).toBe(3);
    expect(all).toHaveLength(6);
    const w = all.find((e) => e.conlang === 'Piples vekbon astobt.' && e.direction === 'to-english')!;
    expect(w).toMatchObject({ input: 'Piples vekbon astobt.', output: 'People were walking in the building.', literal: 'The people were walking in the building.', gloss: 'person-PL building-LOC walk-IPFV-IND.3' });
    expect(w.words[1]).toMatchObject({ form: 'vekbon', lemma: 'vek', meaning: 'building', pos: 'Noun', formUsed: 'SG.LOC.M' });
    expect(all.find((e) => e.conlang === 'Piples vekbon astobt.' && e.direction === 'to-conlang')!.output).toBe('Piples vekbon astobt.');
    expect(toJsonl(all).trim().split('\n')).toHaveLength(6);
  });
  it('skips checker errors and English differences not marked as intended', () => {
    const x = trainingExport(L, 1);
    expect(x.skipped.map((s) => s.text).sort()).toEqual(['Bad', 'Odd', 'Odd']);
    const odd = 'Pater materm larat.';
    const r = checkSentence(L, odd);
    expect(r.issues.filter((i) => i.severity === 'error')).toEqual([]);
    const M = fixture();
    M.texts = [{ ...L.texts[0], intended: checkEnglish(L, r, 'The mother praised the father.').map((i) => intentionKey(odd, 'The mother praised the father.', i.code)) }];
    expect(trainingExport(M, 1).sentences).toBe(2);
  });
  it('holds out about one in ten by a seed, and the same split for the same seed', () => {
    const names = Array.from({ length: 1000 }, (_, i) => `s${i}`);
    const held = names.filter((n) => isHeldOut(7, n)).length;
    expect(held).toBeGreaterThan(70);
    expect(held).toBeLessThan(130);
    expect(names.filter((n) => isHeldOut(7, n))).toEqual(names.filter((n) => isHeldOut(7, n)));
    expect(names.filter((n) => isHeldOut(8, n))).not.toEqual(names.filter((n) => isHeldOut(7, n)));
  });
});

describe('learn from my dictionary', () => {
  const L = fixture();
  const word = (id: string, lemma: string, posId: string): Word => ({ id, lemma, posId, meanings: [{ gloss: id }], tags: [], overrides: {}, stems: {}, origin: { type: 'root' }, created: 0, updated: 0 });
  const nouns = ['tamer', 'pader', 'samer', 'lamer', 'nader', 'tarer', 'paner', 'mater2', 'saner', 'lader', 'mamer', 'tader', 'naper', 'saper', 'laper', 'raner', 'damer', 'haner', 'rader', 'tamer2', 'hader', 'dater'];
  const verbs = ['lit', 'hit', 'nit', 'tit', 'sit', 'mit', 'dit', 'pit', 'rit', 'kit'];
  L.words.push(...nouns.map((n, i) => word('n' + i, n.replace(/\d/, ''), 'n')), ...verbs.map((v, i) => word('v' + i, v + 'a', 'v')));
  it('makes words that sound like the part of speech and fit the phonology', () => {
    const r = learnWords(L, { count: 20, posId: 'n', rng: seededRng(3) });
    expect(r.words.length).toBeGreaterThan(5);
    expect(r.tooFew).toBeUndefined();
    for (const w of r.words) expect(validate(w.ipa, L)).toEqual([]);
    expect(r.words.filter((w) => w.ipa.endsWith('r')).length).toBeGreaterThanOrEqual(r.words.length * 0.5);
    expect(r.words.filter((w) => w.existsAs).length).toBeLessThanOrEqual(5);
    const v = learnWords(L, { count: 10, posId: 'v', rng: seededRng(3) });
    expect(v.tooFew).toMatch(/Only \d+ words/);
    expect(v.words.filter((w) => w.ipa.endsWith('a')).length).toBeGreaterThan(v.words.length * 0.5);
  });
  it('keeps to a length and marks words that exist', () => {
    const r = learnWords(L, { count: 30, posId: 'n', minSyllables: 2, maxSyllables: 2, rng: seededRng(5) });
    for (const w of r.words) expect(w.syllables).toBe(2);
    const ex = r.words.find((w) => w.existsAs);
    if (ex) expect(L.words.find((w) => w.id === ex.existsAs)!.lemma).toBe(ex.ipa);
  });
  it('says when there is nothing to learn from', () => {
    expect(learnWords(L, { count: 5, posId: 'none' }).tooFew).toMatch(/no words/);
  });
});
