import { describe, expect, it } from 'vitest';
import { word } from '../telesbig.fixture';
import { englishFrom } from './english/load-node';
import { lab } from './lab';
import { madeUp } from './lang.fixture';

const english = englishFrom(new URL('../../../public/assets', import.meta.url).pathname);
const F = madeUp((l) => {
  const v = (x: string, gloss: string, more: object = {}) => l.words.push(word(x, x, 'v', gloss, { classId: 'c1', valency: 'transitive', ...more } as never));
  const n = (x: string, gloss: string) => l.words.push(word(x, x, 'n', gloss, { classId: 'n1', fixed: { gender: 'm' } } as never));
  const small = l.words.find((w) => w.lemma === 'dar')!;
  v('lask', 'to let', { complement: { type: 'accInf' } });
  v('dek', 'to do');
  v('plas', 'to put');
  n('tim', 'time'); n('viar', 'way'); n('hat', 'hat');
  l.words.push({ ...small, id: 'dun', lemma: 'dun', meanings: [{ gloss: 'down' }] }, { ...small, id: 'nemo', lemma: 'nemo', posId: l.words.find((w) => w.lemma === 'kor')!.posId, classId: undefined, meanings: [{ gloss: 'no one' }] } as never);
});
const L = lab(F, 'both', english);

describe('a small word that was read as something else', () => {
  it.each([
    'You are no one.', 'I am no one.',
    'Let me see your house.', 'Let me see you.', 'Let me help you.',
    'The boy saw the girl many times.', 'The king saw the boy do this many times.', 'The boy did this many times.',
    'He wants to be a king in this house.',
    'She was the first to put down her hat.', 'The boy wants to put it down.',
    'He was sure that the girl could sing.',
    'The king knew the way to run.',
  ])('%s', (s) => { const b = L.englishToConlang(s); expect([b.readBack, b.missing, b.text], b.text).toEqual([s, [], b.text]); });
  // (how long is said with the object's case: "for" wasn't typed, and is no difference)
  it('"ran many days" is "for many days"', () => { const b = L.englishToConlang('The boy ran many days.'); expect([b.readBack, b.missing, b.differences]).toEqual(['The boy ran for many days.', [], undefined]); });
});

describe('with nothing typed beside it', () => {
  const read = (typed: string) => L.renderEnglish(L.checkSentence(L.englishToConlang(typed).text));
  it.each(['You are no one.', 'I am no one.', 'Let me see you.', 'Let me help you.', 'He was sure that the girl could sing.', 'The king knew the way to run.', 'The king saw the boy do this many times.', 'She was the first to put down her hat.'])('%s', (s) => expect(read(s)).toBe(s));
  it('"let me" comes first, "let you" can be picked', () => {
    const { text } = L.englishToConlang('Let me see the house.'), r = L.checkSentence(text);
    expect(L.renderEnglish(r)).toBe('Let me see the house.');
    expect(r.tokens[0].alternatives!.map((a) => L.renderEnglish(L.checkSentence(text, { [-1]: a.reading })))).toContain('Let you see the house.');
  });
});

describe('of the old reading and the new one, the typed English chooses', () => {
  const M = lab(madeUp(), 'both', english), text = 'Is hint domm put.', typed = 'It sees the house behind him.';
  const said = (choices: Record<number, number>) => M.renderEnglish(M.checkSentence(text, choices));
  it('takes the other one where that says what was typed', () => {
    expect(said({})).not.toBe(typed);
    expect(said(M.settleWithEnglish(text, typed))).toBe(typed);
  });
  it('leaves a pick made by hand', () => {
    const [mine] = [0, 1, 2].filter((k) => said({ 0: k }) !== typed);
    expect(M.settleWithEnglish(text, typed, { 0: mine })[0]).toBe(mine);
  });
});
