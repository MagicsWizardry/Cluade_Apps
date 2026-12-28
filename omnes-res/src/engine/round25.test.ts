import { describe, expect, it } from 'vitest';
import { bigTeles, word } from './telesbig.fixture';
import { latinCases } from './reallangs.fixture';
import { checkPassage, checkSentence, englishToConlang, pickReading, renderEnglish } from './index';

/** the stand-in language, with "rire" (through) written like "to be", and a few more words */
function lang() {
  const T = bigTeles();
  const post = T.words.find((w) => w.lemma === 'tru')!;
  T.words.push({ ...post, id: 'tru2', lemma: 'rire' });
  T.words.push(word('anna', 'anna', 'n', 'Anna', { classId: 'n1', fixed: { gender: 'f' }, kinds: ['person'] } as never));
  T.words.push(word('dag', 'dag', 'n', 'day', { classId: 'n1', fixed: { gender: 'm' }, kinds: ['time'] } as never));
  T.words.push(word('mult', 'mult', 'a', 'many', { classId: 'adj1' } as never));
  T.words.push(word('kom', 'kom', 'v', 'begin', { classId: 'c1', complement: { type: 'infinitive' } } as never));
  return T;
}
const L = lang();
const read = (s: string) => checkPassage(L, s, '').map((x) => x.rendered).join(' ');
const alone = (s: string) => renderEnglish(L, checkSentence(L, s));

describe('readings chosen by what the paragraph says', () => {
  it.each([
    ['E mon rio. Es lars.', 'I am a king. Praise me.'],
    ['E gerao. Tir es put.', 'I ran. The girl sees me.'],
    ['E gerao. Kor torat. Tir es put.', 'I ran. The boy came. The girl sees me.'],
    // a later sentence settles an earlier one
    ['Tir es put. E kor rio.', 'The girl sees me. I am a boy.'],
    ['Tir es put. Kor torat. E gerao.', 'The girl sees me. The boy came. I ran.'],
    // inside one sentence
    ['E gerao ato tir es put.', 'I ran and the girl sees me.'],
    // in quotations
    ['“E mon rio,” kor dikt. “Es lars!”', '“I am a king,” the boy says. “Praise me!”'],
    ['“E gerao,” kor dikt. “Tir es put.”', '“I ran,” the boy says. “The girl sees me.”'],
    // the one just named does it, not an "it" nobody mentioned
    ['Kor torat. Es lart.', 'The boy came. He praises you.'],
    ['E gerao. Kor torat. Es lart.', 'I ran. The boy came. He praises me.'],
  ])('%s', (s, e) => expect(read(s)).toBe(e));

  it.each([
    // somebody spoken to stays "you"
    ['Kaks. Tir es lart.', 'Sing. The girl praises you.'],
    ['Kaks. E gerao. Tir es put.', 'Sing. I ran. The girl sees you.'],
    // a thing just named is "it", also with "I" nearby
    ['Mur bon rit. Tir es put.', 'The wall is good. The girl sees it.'],
    ['Mur bon rit. Es lars.', 'The wall is good. Praise it.'],
    ['E murm puo. Tir es lart.', 'I see the wall. The girl praises it.'],
    // "it" that can be the wall stays the one who does it
    ['Mur bon rit. Es bon rit.', 'The wall is good. It is good.'],
    // nothing to go by: as before
    ['Kor gerat. Tir es put.', 'The boy ran. The girl sees you.'],
    ['Tir es put.', 'The girl sees you.'],
    ['Es lart.', 'It praises.'],
    // too far on, and in another paragraph
    ['Tir es put. Kor torat. Mon gerat. E gerao.', 'The girl sees you. The boy came. The king ran. I ran.'],
    ['E gerao.\nTir es put.', 'I ran. The girl sees you.'],
    // the "I" of a quotation isn't who tells the story
    ['“E mon rio,” kor dikt. Tir es put.', '“I am a king,” the boy says. The girl sees you.'],
    ['E gerao. E es puo.', 'I ran. I see you.'],
    ['Mater domm put. Kaks. Es lart.', 'The mother sees the house. Sing. It praises.'],
  ])('unchanged: %s', (s, e) => expect(read(s)).toBe(e));

  it('a command with nothing around it is about me', () => {
    expect(alone('Es lars.')).toBe('Praise me.');
    const b = englishToConlang(L, 'Praise me.');
    expect([b.text, b.readBack]).toEqual(['Es lars.', 'Praise me.']);
  });

  it('the author’s pick wins over the paragraph, for a word and for a clause', () => {
    const p = checkPassage(L, 'E gerao. Tir es put.', '');
    const you = p[1].result.tokens[1].alternatives!.find((a) => Object.values(a.bundle).includes('2'))!;
    expect(checkPassage(L, 'E gerao. Tir es put.', '', { 'Tir es put.': pickReading(undefined, -2, you.reading) })[1].rendered).toBe('The girl sees you.');
    const q = checkPassage(L, 'Kor torat. Es lart.', '')[1].result.ambiguities[0];
    const said = q.options.map((_, k) => checkPassage(L, 'Kor torat. Es lart.', '', { 'Es lart.': { [q.clause]: k } })[1].rendered);
    expect(said[0]).toBe('It praises.');
    expect(said[q.chosen]).toMatch(/praises (you|me)\.$/);
  });

  it('its own English beside the text wins over the paragraph', () => {
    expect(checkPassage(L, 'E gerao. Tir es put.', 'I ran. The girl sees you.')[1].rendered).toBe('The girl sees you.');
  });
});

describe('"through" and "to be" written alike', () => {
  it.each([
    ['Kor is monm rire dikt.', 'The boy says that he is a king.'],
    ['Kor domm rire gerat.', 'The boy ran through the house.'],
  ])('%s', (s, e) => expect(alone(s)).toBe(e));
});

describe('what got worse', () => {
  it.each([
    ['With his friend he ran to the house and sang.', 'He ran with his friend to the house and sang.'],
    ['In the house the boy began to sing.', 'The boy began in the house to sing.'],
    ['The house is good but with a friend he could run.', 'The house is good but he could run with the friend.'],
    ['When she ran through the river Anna sang.', 'When she ran through the river, Anna sang.'],
    ['When she saw the river the boy sang.', 'When she saw the river, the boy sang.'],
    ['I never have a house in the city.', 'I never have the house in the city.'],
    ['He came with both the girl and the boy.', 'He came with both the girl and the boy.'],
    ['He came to both the house and the river.', 'He came to both the house and the river.'],
    ['He came with the girl and the boy.', 'He came with the girl and the boy.'],
    ['For many days the boy ran.', 'The boy ran for many days.'],
    // still a clause about the noun
    ['The house the boy saw is good.', 'The house which the boy saw is good.'],
    ['I see the house the boy loves.', 'I see the house which the boy loves.'],
  ])('%s', (s, back) => {
    const r = englishToConlang(L, s);
    expect(r.readBack).toBe(back);
    expect(r.missing).toEqual([]);
  });

  it.each([
    ['Is ato tire ti ato kore ti torat.', 'He came both with the girl and with the boy.'],
    ['Is tire ti ato kore ti torat.', 'He came with the girl and with the boy.'],
    ['Is domeb ato mure tes gerat.', 'He ran in the house and under the wall.'],
  ])('%s', (s, e) => expect(alone(s)).toBe(e));

  it('a noun with no word for it doesn’t give its preposition away', () => {
    const r = englishToConlang(L, 'When she ran through the gate the boy sang.');
    expect(r.readBack).toBe('When she ran, the boy sang.');
    expect(r.missing).toEqual(['gate']);
  });
});

describe('a Latin-like language', () => {
  // the fixture's words, some with other meanings
  const La = latinCases();
  const mean = (id: string, gloss: string) => { La.words.find((w) => w.id === id)!.meanings = [{ gloss }]; };
  mean('animal', 'nothing');
  mean('unus', 'all');
  La.words.push(word('ne', 'ne', 'conj', 'so that not'));
  La.grammar.syntax!.connectorWordIds!.push('ne');
  const says = (s: string) => renderEnglish(La, checkSentence(La, s));

  it('the owner’s form after "nothing"', () => expect(says('Puer animal boni videt.')).toBe('The boy sees nothing good.'));
  it('"all the ship", not "all of the ship"', () => expect(says('Una navis cum puella est.')).toBe('All the ship is with the girl.'));
  it('"fears that", "seeks that"', () => {
    mean('dico', 'fear');
    expect(says('Puer dicit ne rex venit.')).toBe('The boy fears that the king comes.');
    expect(checkSentence(La, 'Puer dicit ne rex venit.').issues).toEqual([]);
    mean('dico', 'say');
  });
});

describe('sent back from testing', () => {
  // "through" and "to be" written alike, with "through" first in the dictionary
  const L = bigTeles();
  const through = L.words.find((w) => w.lemma === 'tru')!;
  L.words.unshift({ ...through, id: 'rire', lemma: 'rire' });
  L.words.push(word('dot', 'dot', 'conj', 'for'));
  L.grammar.syntax!.connectorWordIds!.push('dot');
  L.grammar.categories.find((c) => c.id === 'case')!.values.find((v) => v.id === 'dat')!.english = { prep: 'to; for' };
  L.words.find((w) => w.meanings[0].gloss === 'sing')!.valency = 'transitive';
  const reads = (s: string) => renderEnglish(L, checkSentence(L, s));
  const builds = (s: string) => { const b = englishToConlang(L, s); return [b.text, b.missing]; };

  it.each([
    ['Kor is monm rire dikt.', 'The boy says that he is a king.'],
    ['Kor tirm monm rire dikat.', 'The boy said that the girl was a king.'],
    ['Kor monm rire vest.', 'The boy wants to be a king.'],
    ['Kor mon rire vest.', 'The boy wants to be a king.'],
    ['Kor tirm bonam rire dikt.', 'The boy says that the girl is good.'],
    ['Kor domm rire gert.', 'The boy runs through the house.'],
    ['Kor domm rire gerre vest.', 'The boy wants to run through the house.'],
    ['Kor tirm domm rire put.', 'The boy sees the girl through the house.'],
    ['Dom bona rit, fer es torre tarat.', 'The house is good but it could come.'],
    ['Dom bona rit, fer es pure tarat.', 'The house is good but could see you.'],
  ])('%s', (s, english) => expect(reads(s)).toBe(english));

  it.each([
    ['For the girl he sang.', 'Is tird kakat.', []],
    ['For the girl the boy sang.', 'Kor tird kakat.', []],
    ['For many days the boy ran.', 'Kor gerat.', ['many', 'days']],
    ['For the boy ran, and the girl sang.', 'Dot kor gerat, ato tir kakat.', []],
    ['The house is good but in the house the boy sings.', 'Dom bona rit, fer kor domeb kakt.', []],
    ['The house is good and under the house the boy sings.', 'Dom bona rit, ato kor dome tes kakt.', []],
  ])('%s', (s, text, missing) => expect(builds(s)).toEqual([text, missing]));

  it('the second half gets what the first got', () => {
    const all = (s: string) => checkPassage(L, s, '').map((p) => p.rendered).join(' ');
    expect(all('Kor gerat. Es mort ato es lart.')).toBe('The boy ran. He loves you and he praises you.');
    expect(all('Kor gerat. Es lart.')).toBe('The boy ran. He praises you.');
    expect(all('Es mort ato es lart.')).toBe('It loves and it praises.');
  });
});
