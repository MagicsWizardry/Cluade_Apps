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
  v('dank', 'to thank', { valency: 'transitive' });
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
    'I thank you.',
    // "never" doesn't make "could" into "can"
    'He could never see the king.',
  ])('%s', (s) => expect(back(s)).toBe(s));

  it('"thank you" is "I thank you"', () => expect(back('Thank you.')).toBe('I thank you.'));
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

describe('phrases with "like", "as" and "unlike"', () => {
  const T = lab(madeUp((l) => {
    const small = l.words.find((w) => w.lemma === 'tes')!;
    [['like', 'as'], ['unlike']].forEach((glosses, k) => l.words.push({ ...structuredClone(small), id: `q${k}`, lemma: ['quas', 'zil'][k], meanings: glosses.map((gloss) => ({ gloss })) } as never));
  }), 'both', english);
  const say = (s: string, choices = {}) => T.renderEnglish(T.checkSentence(s, choices));
  it('beside "is", the describing word is what is said, wherever it stands', () => {
    for (const s of ['Kor bono tir quas rit.', 'Kor tir quas bono rit.', 'Kor bono rit tir quas.']) expect(say(s), s).toBe('The boy is as good as the girl.');
  });
  it('goes with its noun when it is picked, or typed that way', () => {
    expect(say('Kor bono tir quas rit.', { [-2]: 1000 })).toBe('The good boy is like the girl.');
    for (const s of ['The good boy is like the girl.', 'The boy is as good as the girl.', 'The good boy is as good as the girl.', 'The good boy is like the good girl.']) expect(T.englishToConlang(s).readBack).toBe(s);
  });
  it.each([
    ['Kor, tir zil, gerat.', 'The boy ran unlike the girl.'],
    ['Kor, mon quas, gerat.', 'The boy ran like the king.'],
    ['Kor gerat, tir zil, werusu mon puat.', 'The boy ran unlike the girl whom the king saw.'],
    ['Kor, tir zil, werusu mon puat, gerat.', 'The boy ran unlike the girl whom the king saw.'],
    ['Kor bono, tir zil, werusu mon puat, gerat.', 'The good boy ran unlike the girl whom the king saw.'],
  ])('between commas: %s', (s, english) => { expect(say(s)).toBe(english); expect(T.checkSentence(s).issues).toEqual([]); });
});

describe('who does what, where one form is "me" and "you"', () => {
  const T = lab(madeUp((l) => {
    const v = (x: string, gloss: string) => l.words.push(word(x, x, 'v', gloss, { classId: 'c1', valency: 'transitive', complement: { type: 'accInf' } } as never));
    v('lask', 'to let'); v('ved', 'to want');
  }), 'both', english);
  it.each(['Let me see the king.', 'You let me see the king.', 'Let me help you.', 'I let you help me.', 'He wants you to help me.', 'He wants me to help you.', 'He saw me and you.', 'The king could not let the boy see the girl.'])('%s', (s) => expect(T.englishToConlang(s).readBack).toBe(s));
  it('leaves a form alone that was picked by hand', () => {
    const { text } = T.englishToConlang('Let me help you.');
    const mine = T.checkSentence(text).tokens[0].alternatives![0].reading;
    expect(T.settleWithEnglish(text, 'Let me help you.', { [-1]: mine })[-1]).toBe(mine);
  });
});

describe('where the words of a clause go', () => {
  const having = (joining: boolean, other = false) => lab(madeUp((l) => {
    const like = (lemma: string, id: string, gloss: string, change: object = {}) => l.words.push({ ...structuredClone(l.words.find((w) => w.lemma === lemma)!), id, meanings: [{ gloss }], ...change } as never);
    like('tes', 'q', 'like', { lemma: 'quas' });
    like('kosto', 'down', 'down', { lemma: 'nider' });
    like('kosto', 'up', 'up', { lemma: 'oba' });
    const place = l.grammar.syntax!.roleMarking!.location!, [cat] = Object.keys(place);
    like('tes', 'at', 'at', { lemma: 'busot', meanings: [{ gloss: 'at', governs: { [cat]: place[cat] } }] });
    const relative = l.words.find((w) => w.special === 'relative')!;
    l.words.push({ ...structuredClone(relative), id: 'such', lemma: 'wok', meanings: [{ gloss: 'such as' }] });
    like('kosto', 'well', 'well', { lemma: 'mol' });
    like('tes', 'un', 'unlike', { lemma: 'zil' });
    if (!other) { l.words = l.words.filter((w) => w.lemma !== 'dum'); l.grammar.syntax!.connectorWordIds = l.grammar.syntax!.connectorWordIds!.filter((x) => x !== 'dum'); }
    if (joining) { like('kand', 'like2', 'like', { lemma: 'quas' }); l.grammar.syntax!.connectorWordIds!.push('like2'); }
  }), 'both', english);
  const T = having(true), none = having(false);
  it.each([
    'The boy ran down to the house of the king.',
    'The boy wants to run down to the house.',
    'The boy praised the girl like the king running through the forest.',
    'The boy ran like the king.',
    'The boy ran like the king runs.',
  ])('%s', (s) => { const b = T.englishToConlang(s); expect(b.readBack).toBe(s); expect(b.missing).toEqual([]); expect(T.checkSentence(b.text).issues).toEqual([]); });
  it('says "like the king", and lists the verb, with no joining word for it', () => {
    const b = none.englishToConlang('The boy ran like the king runs.');
    expect([b.readBack, b.missing]).toEqual(['The boy ran like the king.', ['runs']]);
  });
it('takes the joining word "as" for "like" where there is only that, and says "like" when it was typed', () => {
    const A = having(false, true), b = A.englishToConlang('The boy ran like the king runs.');
    expect(b.readBack).toBe('The boy ran like the king runs.');
    expect(A.englishToConlang('The boy ran as the king runs.').text).toBe(b.text);
    expect(A.renderEnglish(A.checkSentence(b.text))).toBe('The boy ran, as the king runs.');
  });
  it.each([
    'The boy sees the houses of the good.',
    'The house of the good is good.',
    'The boy is good, unlike the girl.',
    'The good boy is unlike the girl.',
  ])('%s', (s) => { const b = T.englishToConlang(s); expect([b.readBack, b.missing]).toEqual([s, []]); expect(T.checkSentence(b.text).issues.filter((x) => x.severity !== 'note')).toEqual([]); });
  it('"as well as" beside a verb, like "as good as"', () => {
    const b = none.englishToConlang('The boy runs well.');
    expect(b.missing).toEqual([]);
    const A = lab(madeUp((l) => { l.words.find((w) => w.lemma === 'tes')!.meanings = [{ gloss: 'like' }, { gloss: 'as' }]; l.words.push({ ...structuredClone(l.words.find((w) => w.lemma === 'kosto')!), id: 'well', lemma: 'mol', meanings: [{ gloss: 'well' }] }); }), 'both', english);
    const c = A.englishToConlang('The boy runs as well as the girl.');
    expect([c.readBack, c.missing]).toEqual(['The boy runs as well as the girl.', []]);
    expect(A.renderEnglish(A.checkSentence(c.text))).toBe('The boy runs as well as the girl.');
  });
  it('"up and down" stays together', () => expect(T.englishToConlang('The boy ran up and down.').readBack).toBe('The boy ran up and down.'));
  it('"at this house" is one place, also with "is"', () => expect(T.englishToConlang('The boy was at this house.').readBack).toBe('The boy was at this house.'));
  it('"such as" stays "such as"', () => {
    const { text } = T.englishToConlang('The boy whom the king saw ran.');
    expect(T.renderEnglish(T.checkSentence(text.replace('wer', 'wok')))).toBe('The boy, such as the king saw, ran.');
  });
});
