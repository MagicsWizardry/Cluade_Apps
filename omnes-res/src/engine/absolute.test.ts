import { describe, it, expect } from 'vitest';
import { fixture } from './translate.fixture';
import { absoluteCase, checkEnglish, checkSentence, englishToConlang, renderEnglish } from './index';

const L = fixture();
// domek = house-INS, kadanak = sung (past passive participle, F INS), paterek = father-INS, anlarok = praising (M INS)
const sung = 'domek kadanak, mater astat.';
const praising = 'paterek anlarok mater astt.';
const msgs = (lang: typeof L, s: string, e: string) => checkEnglish(lang, checkSentence(lang, s), e).map((i) => i.message);

describe('absolute phrases', () => {
  it('guess the instrumental as their case', () => {
    expect(absoluteCase(L, L.grammar.syntax!)).toEqual({ case: 'ins' });
  });
  it('hang on the main verb, with or without a comma, and are not flagged', () => {
    for (const s of [sung, praising]) {
      const r = checkSentence(L, s);
      expect(r.issues.filter((i) => i.severity !== 'note')).toEqual([]);
      expect(r.links).toContainEqual({ from: 0, to: 3, type: 'absolute' });
      expect(r.links).toContainEqual({ from: 1, to: 0, type: 'modifier' });
      expect(r.links).toContainEqual({ from: 2, to: 3, type: 'subject' });
    }
    expect(checkSentence(L, sung).clauses[0]).toMatchObject({ kind: 'absolute', head: 0, parent: 1 });
  });
  it('flag a participle that does not agree with its noun', () => {
    const r = checkSentence(L, 'domek kadanok, mater astat.');
    expect(r.issues).toContainEqual(expect.objectContaining({ severity: 'error', message: 'The participle should agree with its noun in gender.', suggestion: 'kadanak' }));
    expect(r.links).toContainEqual({ from: 0, to: 3, type: 'absolute' });
  });
  it('read in English by the participle’s tense', () => {
    expect(renderEnglish(L, checkSentence(L, sung))).toBe('After the house had been sung, the mother walked.');
    expect(renderEnglish(L, checkSentence(L, praising))).toBe('While the father is praising, the mother walks.');
    expect(renderEnglish(L, checkSentence(L, 'domekes kadanaks, mater astt.'))).toBe('After the houses have been sung, the mother walks.');
  });
  it('can read “with …” instead, and can be switched off or moved to another case', () => {
    const W = fixture();
    W.grammar.syntax!.absolute = { enabled: true, case: { case: 'ins' }, english: 'with' };
    expect(renderEnglish(W, checkSentence(W, sung))).toBe('With the house sung, the mother walked.');
    const Off = fixture();
    Off.grammar.syntax!.absolute = { enabled: false, case: { case: 'ins' } };
    expect(checkSentence(Off, praising).links.some((l) => l.type === 'absolute')).toBe(false);
    const Loc = fixture();
    Loc.grammar.syntax!.absolute = { enabled: true, case: { case: 'loc' } };
    expect(checkSentence(Loc, praising).links.some((l) => l.type === 'absolute')).toBe(false);
  });
  it('are checked against the English for meaning only', () => {
    expect(msgs(L, sung, 'After the house had been sung, the mother walked.')).toEqual([]);
    expect(msgs(L, sung, 'With the house sung, the mother walked.')).toEqual([]);
    expect(msgs(L, sung, 'Once the house was sung, the mother walked.')).toEqual([]);
    expect(msgs(L, sung, 'The mother walked.')).toEqual([]);
    expect(msgs(L, sung, 'After the house had been praised, the mother walked.')).toEqual(['Your English has “had been praised” (praise), but “kadanak” means “sing”.']);
    expect(msgs(L, sung, 'After the houses had been sung, the mother walked.')).toEqual(['Your English has “the houses” (plural), but “domek” is singular.']);
    expect(msgs(L, sung, 'While the house was singing, the mother walked.')).toEqual(['Your English is active (“was singing”), but “kadanak” is passive.']);
  });
  it('are built from English', () => {
    expect(englishToConlang(L, 'After the house had been sung, the mother walked.').text).toBe('Domek kadanak, mater astat.');
    expect(englishToConlang(L, 'While the father was praising, the mother walks.').text).toBe('Paterek anlarok, mater astt.');
  });
  it('can be read as ordinary words instead, and that choice sticks', () => {
    const r = checkSentence(L, praising);
    expect(r.ambiguities).toEqual([
      expect.objectContaining({
        clause: 0,
        chosen: 0,
        options: [
          { summary: expect.stringMatching(/^paterek = absolute phrase/) },
          { summary: expect.stringMatching(/^paterek = “with …”/) },
        ],
      }),
    ]);
    const plain = checkSentence(L, praising, { 0: 1 });
    expect(plain.links.some((l) => l.type === 'absolute')).toBe(false);
    expect(plain.links).toContainEqual({ from: 0, to: 3, type: 'oblique' });
    expect(plain.issues.filter((i) => i.severity !== 'note')).toEqual([]);
    expect(renderEnglish(L, plain)).toBe('The mother walks with the praising father.');
  });
});
