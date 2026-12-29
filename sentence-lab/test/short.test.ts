import { describe, expect, it } from 'vitest';
import { word } from '../../omnes-res/src/engine/telesbig.fixture';
import type { LanguageDoc } from '../src/engine';
import { englishFrom } from '../src/english/load-node';
import { better, type Judged } from '../src/english/choose';
import { lab } from '../src/lab';
import { madeUp } from './lang';

const english = englishFrom(new URL('../model', import.meta.url).pathname);
const L = madeUp();
/** English → the language → English */
const back = (s: string, mode: 'new' | 'both' = 'both', l: LanguageDoc = L) => lab(l, mode, english).englishToConlang(s).readBack;

describe('short sentences come back as they went in', () => {
  it.each([
    'He ran and saw her.',
    'The girl came and saw him.',
    'The boy ran to the house and saw him.',
    'Was it a good house?',
    'Is it good?',
    'He knows that you ran.',
    'You ran and I saw you.',
    'He is sure that you ran.',
    'He said that it was good.',
    'You saw it.',
    'I ran and saw it.',
    'The king has the good house to give to the girl.',
    'The boy saw her and the king saw him.',
    'It was good that you came.',
  ])('%s', (s) => {
    for (const mode of ['new', 'both'] as const) expect(back(s, mode), mode).toBe(s);
  });
});

it('tells "it was you" from "it was in you"', () => { expect(back('Was it you?', 'new')).toBe('Was it you?'); });

describe('which answer is taken', () => {
  const j = (words: number, roles: number) => ({ words, roles } as Judged);
  it('takes the one that says every word', () => {
    expect(better(j(0, 3), j(2, 1))).toBe(true);
    expect(better(j(0, 3), j(0, 1))).toBe(false);
    expect(better(j(1, 3), j(2, 1))).toBe(false);
  });
});

describe('number words', () => {
  const N = madeUp((l) => { for (const [x, g] of [['duin', 'two'], ['vidu', 'twenty-two'], ['trik', 'thirty'], ['hund', 'three hundred']]) l.words.push(word(x, x, 'a', g, { classId: 'adj1' } as never)); });
  it.each([
    ['Two ran.', 'Two ran.'], ['Twenty-two ran.', 'Twenty-two ran.'], ['Thirty came to the house.', 'Thirty came to the house.'], ['I saw three hundred.', 'I saw three hundred.'], ['I saw twenty-two.', 'I saw twenty-two.'],
    ['Twenty-two houses are good.', 'The twenty-two houses are good.'], ['Two houses are good.', 'The two houses are good.'],
    ['The houses are twenty-two.', 'The houses are twenty-two.'], ['The boys are two and good.', 'The boys are two and good.'],
  ])('%s', (s, said) => {
    for (const mode of ['new', 'both'] as const) {
      const b = lab(N, mode, english).englishToConlang(s);
      expect([b.readBack, b.missing], mode).toEqual([said, []]);
    }
  });
});
