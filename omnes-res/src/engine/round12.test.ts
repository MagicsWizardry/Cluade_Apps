import { describe, it, expect } from 'vitest';
import { fixture } from './latin.fixture';
import { fixture as withLocative } from './translate.fixture';
import { checkSentence, englishToConlang, generatePairs, glossText, notForTranslation, renderEnglish } from './index';
import type { LanguageDoc } from './types';

/** The Latin-like language with an archaic "be", identical in form, added before the standard one. */
function withArchaic(): LanguageDoc {
  const L = fixture();
  L.tags.push({ id: 'arch', name: 'Archaic', color: '#888', noTranslate: true }, { id: 'irr', name: 'Irregular', color: '#999' });
  const es = L.words.find((w) => w.id === 'es')!;
  L.words.unshift({ ...es, id: 'es_old', tags: ['irr', 'arch'] });
  return L;
}

describe('tags kept out of translation', () => {
  const L = withArchaic();
  it('know which words they cover', () => {
    expect(notForTranslation(L, L.words.find((w) => w.id === 'es_old')!)).toBe(true);
    expect(notForTranslation(L, L.words.find((w) => w.id === 'es')!)).toBe(false);
  });
  it('are skipped when English is turned into the conlang, though added first', () => {
    const t = englishToConlang(L, 'The mother is.');
    expect(t.text).toBe('Mater est.');
    expect(t.notes).toBeUndefined();
  });
  it('are still read, offered after the usable word', () => {
    const tok = glossText(L, 'est').find((g) => g.text === 'est')!;
    expect(tok.readings.map((r) => r.wordId).slice(0, 2)).toContain('es');
    expect(tok.readings[0].wordId).toBe('es');
    expect(tok.readings.some((r) => r.wordId === 'es_old')).toBe(true);
    expect(checkSentence(L, 'mater est.').tokens[1].wordId).toBe('es');
  });
  it('never appear in generated practice sentences', () => {
    const pairs = generatePairs(L, { count: 80, seed: 3 } as never);
    expect(pairs.length).toBeGreaterThan(20);
    expect(pairs.some((p) => p.wordIds.includes('es_old'))).toBe(false);
  });
  it('leave a gap when no other word has the meaning, with a note (1.14.0)', () => {
    const M = withArchaic();
    M.words = M.words.filter((w) => w.id !== 'es');
    for (const p of M.grammar.partsOfSpeech) for (const h of p.helperForms ?? []) h.helperWordId = 'es_old';
    const t = englishToConlang(M, 'The mother is.');
    expect(t.text).not.toMatch(/est/);
    expect(t.notes?.join(' ')).toMatch(/“es” means “be”, but it’s tagged Archaic, so it’s left out\./);
  });
});

describe('“to be” as the main verb, English → conlang', () => {
  const L = withArchaic();
  it('builds “X is”, “X is good”, “X is a Y” and “X was in Y”', () => {
    expect(englishToConlang(L, 'The mother is.').text).toBe('Mater est.');
    expect(englishToConlang(L, 'The mother is good.').text).toBe('Mater bona est.');
    expect(englishToConlang(L, 'The father is good.').text).toBe('Pater bono est.');
    expect(englishToConlang(L, 'The father is a mother.').text).toBe('Pater mater est.');
    expect(englishToConlang(L, 'The father was.').text).toBe('Pater eset.');
  });
  it('reads the same sentences back as English', () => {
    for (const [s, e] of [
      ['Mater bona est.', 'The mother is good.'],
      ['Pater mater est.', 'The father is a mother.'],
    ]) {
      const r = checkSentence(L, s);
      expect(r.issues.filter((i) => i.severity !== 'note')).toEqual([]);
      expect(renderEnglish(L, r)).toBe(e);
    }
  });
  it('names “be” as missing when the dictionary has no word for it', () => {
    const M = withArchaic();
    M.words = M.words.filter((w) => !['es', 'es_old'].includes(w.id));
    expect(englishToConlang(M, 'The mother is good.').missing).toContain('be');
  });
  it('puts a place phrase with “be” in its case', () => {
    const M = withLocative();
    M.words.push({ ...M.words.find((w) => w.id === 'ast')!, id: 'be', lemma: 'es', meanings: [{ gloss: 'be' }] });
    const t = englishToConlang(M, 'The people were in the building.');
    expect(t.text).toMatch(/^Piples vekbon es\w*\.$/);
    expect(renderEnglish(M, checkSentence(M, t.text))).toMatch(/^The people (were|was) in the building\.$/);
  });
});

describe('“not” in English → conlang', () => {
  it('is listed as missing when the language has no negation set up', () => {
    const L = withArchaic();
    for (const e of ['The mother is not good.', 'The father did not praise the mother.']) {
      const t = englishToConlang(L, e);
      expect(t.missing).toContain('not');
    }
    expect(englishToConlang(L, 'The mother is good.').missing).not.toContain('not');
  });
  it('uses the language’s negation word when there is one', () => {
    const L = withArchaic();
    const part = L.grammar.partsOfSpeech.find((p) => p.name === 'Particle')!.id;
    L.words.push({ id: 'non', lemma: 'non', posId: part, meanings: [{ gloss: 'not' }], tags: [], overrides: {}, stems: {}, origin: { type: 'root' }, created: 0, updated: 0 });
    L.grammar.syntax = { ...L.grammar.syntax!, negation: { particleWordId: 'non', position: 'before-verb' } };
    const t = englishToConlang(L, 'The mother is not good.');
    expect(t.missing).toEqual([]);
    expect(t.text).toBe('Mater bona non est.');
    expect(renderEnglish(L, checkSentence(L, t.text))).toBe('The mother is not good.');
    expect(englishToConlang(L, 'The father did not praise the mother.').text).toBe('Pater materm non larat.');
  });
});
