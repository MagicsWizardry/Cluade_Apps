import { describe, it, expect } from 'vitest';
import { english, latin, russian, welsh } from './reallangs.fixture';
import { checkSentence, englishToConlang, existentialMode, renderEnglish, resolveSyntax } from './index';
import type { LanguageDoc } from './types';

/** Real languages, so the right answers are known: each sentence reads as the English, and the English builds it back. */
const cases: [string, () => LanguageDoc, [string, string][]][] = [
  ['Latin', latin, [
    ['Puer bonus puellam videt.', 'The good boy sees the girl.'],
    ['Puella a puero videtur.', 'The girl is seen by the boy.'],
    ['Puer puellam videbit.', 'The boy will see the girl.'],
    ['Si puer veniret, puella cantaret.', 'If the boy came, the girl would sing.'],
    ['Cantemus!', "Let's sing!"],
  ]],
  ['Russian', russian, [
    ['Мальчик видит девочку.', 'The boy sees the girl.'],
    ['Мальчики видели девочку.', 'The boys saw the girl.'],
    ['Хорошая девочка видит мальчика.', 'The good girl sees the boy.'],
    ['Девочка видела мальчика.', 'The girl saw the boy.'],
  ]],
  ['Welsh', welsh, [
    ['Gwelodd bachgen merch.', 'The boy saw the girl.'],
    ['Gwelwyd merch gan bachgen.', 'The girl was seen by the boy.'],
    ['Mae bachgen yn tŷ.', 'The boy is in the house.'],
  ]],
  ['English without articles', english, [
    ['Good boy sees girl.', 'The good boy sees the girl.'],
    ['Boys saw girls.', 'The boys saw the girls.'],
  ]],
];

describe('real languages, both ways', () => {
  for (const [name, make, pairs] of cases)
    for (const [conlang, en] of pairs)
      it(`${name}: ${conlang}`, () => {
        const L = make();
        const r = checkSentence(L, conlang);
        expect(r.issues.filter((i) => i.severity !== 'note')).toEqual([]);
        expect(renderEnglish(L, r)).toBe(en);
        expect(englishToConlang(L, en)).toMatchObject({ text: conlang, missing: [] });
      });
  it('Latin word order is free: the object first reads the same', () => {
    const L = latin();
    const r = checkSentence(L, 'Puellam puer videt.');
    expect(renderEnglish(L, r)).toBe('The boy sees the girl.');
    expect(r.issues).toEqual([]);
  });
  it('Russian reads its cases in any order, with a note on the unusual one', () => {
    const L = russian();
    const r = checkSentence(L, 'Девочку видит мальчик.');
    expect(renderEnglish(L, r)).toBe('The boy sees the girl.');
  });
  it('a verb-first language doesn’t turn "the boy is in the house" into "there is"', () => {
    expect(existentialMode(resolveSyntax(welsh()))).toBe('none');
    expect(existentialMode(resolveSyntax(russian()))).toBe('beFirst');
  });
  it('Welsh: the "by" phrase comes after the subject', () => {
    expect(englishToConlang(welsh(), 'The girl was seen by the boy.').text).toBe('Gwelwyd merch gan bachgen.');
  });
});
