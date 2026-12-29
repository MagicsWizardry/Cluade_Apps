import { describe, expect, it } from 'vitest';
import { word } from '../../omnes-res/src/engine/telesbig.fixture';
import { englishFrom } from '../src/english/load-node';
import { lab } from '../src/lab';
import { madeUp } from './lang';

const english = englishFrom(new URL('../model', import.meta.url).pathname);
const W = madeUp((l) => {
  const v = (x: string, gloss: string, more: object = {}) => l.words.push(word(x, x, 'v', gloss, { classId: 'c1', ...more } as never));
  v('spek', 'to look', { valency: 'intransitive' });
  v('lask', 'to let', { valency: 'transitive' });
  v('struk', 'to build', { valency: 'transitive' });
});
const L = lab(W, 'both', english);
const back = (s: string) => L.englishToConlang(s).readBack;

describe('the English comes from the tree', () => {
  it.each([
    // what's said of somebody, and what only goes with the noun
    'The boy looked good.',
    'All the good boys were in the house.',
    'He wants the boy to be good.',
    'Let the boy be good.',
    // what's asked keeps its time
    'The boy knew who would come.',
    'That is what the king wants.',
    // "never" doesn't make "could" into "can"
    'He could never see the king.',
  ])('%s', (s) => expect(back(s)).toBe(s));

  it('lets the typed English say who it is, where one form is several people', () => {
    expect(back('I know that you are the king.')).toBe('I know that you are a king.');
    expect(back('I know that I am the king.')).toBe('I know that I am a king.');
    expect(back('You know that I ran.')).toBe('You know that I ran.');
  });
});

describe('a sentence that fits badly gets a warning', () => {
  const alarms = (s: string) => L.checkSentence(s).issues.filter((x) => x.severity !== 'note');
  it('has none where it fits', () => { expect(alarms('Tir monm put.')).toEqual([]); });
  it('has one where a word is in the wrong form', () => { for (const s of ['E mon put.', 'Mon put tir gerat.']) expect(alarms(s).length, s).toBeGreaterThan(0); });
});

describe('one word for "like" and "as"', () => {
  const having = (...sets: string[][]) => lab(madeUp((l) => {
    const small = l.words.find((w) => w.lemma === 'tes')!;
    sets.forEach((glosses, k) => l.words.push({ ...structuredClone(small), id: `quas${k}`, lemma: ['quas', 'zil'][k], meanings: glosses.map((gloss) => ({ gloss })) } as never));
  }), 'both', english);
  const issues = (T: ReturnType<typeof having>, text: string, typed: string) => T.checkEnglish(T.checkSentence(text), typed).filter((i) => i.code.startsWith('rel:'));
  it('is said as it was typed, and "like" when nothing was typed', () => {
    const T = having(['as', 'like']);
    expect(T.englishToConlang('The boy sings like a good man.').readBack).toBe('The boy sings like the good man.');
    expect(T.englishToConlang('The boy came as a king.').readBack).toBe('The boy came as the king.');
    expect(T.englishToConlang('The boy is as good as the girl.').readBack).toBe('The boy is as good as the girl.');
    expect(T.renderEnglish(T.checkSentence('Kor man bono quas kakt.'))).toBe('The boy sings like the good man.');
  });
  it('can be picked by hand; the pick that puts it with the noun keeps its number', () => {
    const T = having(['as', 'like']);
    const as = (n: number) => T.renderEnglish(T.checkSentence('Kor mon quas torat.', { [-3]: n }));
    expect([0, 1000, 2000].map(as)).toEqual(['The boy came like the king.', 'The boy like the king came.', 'The boy came as the king.']);
  });
  it('is no mistake in the check, unless the language has another word for it', () => {
    for (const T of [having(['as', 'like']), having(['as'])]) {
      expect(issues(T, 'Kor man bono quas kakt.', 'The boy sings like a good man.')).toEqual([]);
      expect(issues(T, 'Kor tir quas bono rit.', 'The boy is as good as the girl.')).toEqual([]);
    }
    expect(issues(having(['as'], ['like']), 'Kor man bono quas kakt.', 'The boy sings like a good man.')).toHaveLength(1);
  });
});

describe('a past that is "saw" and "has seen" too', () => {
  const both = lab(madeUp((l) => {
    const past = l.grammar.categories.flatMap((c) => c.values).find((v) => /^(PST|PAST)$/i.test(v.abbr))!;
    past.english = { means: 'past', also: ['perfect'] };
    // (it has a perfect without a form of its own)
    for (const c of l.grammar.categories) c.values = c.values.filter((v) => v.abbr !== 'PRF');
  }), 'both', english);
  it.each([
    'He never saw the king.', 'He has never seen the king.', 'The boy who never saw the king ran.', 'The king was never seen.',
    'He never saw the king but he has never seen the girl.', 'He has never seen the king but he never saw the girl.',
  ])('%s', (s) => expect(both.englishToConlang(s).readBack).toBe(s));
  it('is "has never seen" with only the language given, and either can be picked', () => {
    const text = both.englishToConlang('He never saw the king.').text;
    const verb = text.replace('.', '').split(' ').indexOf('puat');
    const read = (n?: number) => both.renderEnglish(both.checkSentence(text, n === undefined ? {} : { [-(verb + 1)]: n }));
    expect([undefined, 1000, 2000].map(read)).toEqual(['He has never seen the king.', 'He has never seen the king.', 'He never saw the king.']);
  });
});
