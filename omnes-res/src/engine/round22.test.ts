import { describe, it, expect } from 'vitest';
import { bigTeles, word } from './telesbig.fixture';
import { latinCases } from './reallangs.fixture';
import { buildPassage, checkPassage, checkSentence, englishToConlang, glossText, passageReadings, pickReading, renderEnglish, sentenceSpans } from './index';
import type { LanguageDoc } from './types';

const T = bigTeles();
const read = (s: string, L: LanguageDoc = T) => renderEnglish(L, checkSentence(L, s));
const problems = (s: string, L: LanguageDoc = T) => checkSentence(L, s).issues.filter((i) => i.severity !== 'note').map((i) => i.message);
/** Reads as given, with nothing marked. */
const reads = (s: string, english: string, L: LanguageDoc = T) => expect([read(s, L), problems(s, L)]).toEqual([english, []]);
/** Sentences one after another. */
const text = (s: string) => checkPassage(T, s, '').map((p) => p.rendered).join(' ');
/** Built as given, nothing missing, and read back as typed (or as given). */
const both = (english: string, conlang: string, back = english) => {
  const r = englishToConlang(T, english);
  expect([r.text, r.readBack, r.missing]).toEqual([conlang, back, []]);
};

describe('1.17.0', () => {
  it('2. a verb left out is the one beside it, before or after', () => {
    reads('Kor tolarm put, mon gorunm.', 'The boy sees the city, the king the mountain.');
    reads('Kor tolarm, mon gorunm put.', 'The boy sees the city, the king the mountain.');
    reads('Kor domm stu gert, mon gorunm stu.', 'The boy runs to the house, the king to the mountain.');
    reads('Kor domm stu, mon gorunm stu gert.', 'The boy runs to the house, the king to the mountain.');
    reads('Kor bono rit, tir bona.', 'The boy is good, the girl good.');
    reads('Kor gerre tart, mon kakre.', 'The boy can run, the king sing.');
    reads('Kor gert, fer mon le.', 'The boy runs but the king does not.');
    reads('Kor tolarm put, fer mon gorunm le.', 'The boy sees the city but the king does not see the mountain.');
  });
  it('2. and is left out from English, or said again when it has to be', () => {
    both('The boy sees the city, the king the mountain.', 'Kor tolarm put, mon gorunm.');
    both('The boy runs to the house and the girl to the mountain.', 'Kor domm stu gert, ato tir gorunm stu.');
    both('The boy is good and the girl great.', 'Kor bono rit, ato tir maga.');
    both('The boy can run, the girl sing.', 'Kor gerre tart, tir kakre.');
    both('The boy wants to see the city, the girl the house.', 'Kor tolarm pure vest, tir domm.');
    both('The boy runs but the girl does not.', 'Kor gert, fer tir le.');
    both('The boy sees the girl, the king the city and the mountain.', 'Kor tirm put, mon tolarm ato gorunm.');
  });
  it('2. a list, a stray noun and a sentence with its own verb stay as they are', () => {
    both('The king sees the enemies, the cities, the mountains.', 'Mon vosesm ato tolaresm ato gorunesm put.', 'The king sees the enemies and the cities and the mountains.');
    both('The boy sees the girl and the man.', 'Kor tirm ato manm put.');
    expect(problems('Kor gert, mon.')).toHaveLength(1);
    reads('Kor, mon gert.', 'Boy, the king runs.');
    reads('Kor tolarm put, mon gert.', 'The boy sees the city, the king runs.');
  });
  it('2. the verb that is left out is no word of the sentence', () => {
    const r = checkSentence(T, 'Kor tolarm put, mon gorunm.');
    const ghost = r.tokens.findIndex((t) => t.repeats !== undefined);
    expect(r.tokens[ghost]).toMatchObject({ text: '', repeats: 2 });
    expect(ghost).toBe(5);
    expect(r.links.filter((l) => l.to === ghost).map((l) => [r.tokens[l.from].text, l.type]).sort()).toEqual([['gorunm', 'object'], ['mon', 'subject']]);
  });
  it('3. a dropped "he" or "she" is the one of the sentence before', () => {
    expect(text('Mon gert. Kakt.')).toBe('The king runs. He sings.');
    expect(text('Mater gert. Kakabit.')).toBe('The mother runs. She would sing.');
    // another person, or a new paragraph
    expect(text('Mon gert. Kakabio.')).toBe('The king runs. I would sing.');
    expect(text('Mon gert.\nKakt.')).not.toContain('He sings');
  });
  it('4. a thing is "it", whatever its gender', () => {
    expect(text('Gorun gert. Is kakt.')).toBe('The mountain runs. It sings.');
    expect(text('Tolar bona rit. As kakt.')).toBe('The city is good. It sings.');
    expect(text('Mon gert. Is kakt.')).toBe('The king runs. He sings.');
    expect(text('Mon gorunm put. Is kakt.')).toBe('The king sees the mountain. He sings.');
    reads('Is kakt.', 'He sings.');
    both('The mountain is great and it is good.', 'Gorun mago rit, ato is bono rit.');
    expect(buildPassage(T, 'The mountain is great. It is good. The boy sees it.').map((b) => b.built.text)).toEqual(['Gorun mago rit.', 'Is bono rit.', 'Kor is put.']);
  });
  it('5. a thing can stand', () => {
    reads('Gorun stat.', 'The mountain stands.');
  });
  it('7. "to be" and its participle, with words between', () => {
    reads('Tolar rit mone tenita.', 'The city is held by the king.');
    reads('Tolar rit tenita.', 'The city is held.');
  });
  it('9. and 12. two halves of an order or a report', () => {
    both('The king ordered the soldiers to stand and the envoys to run.', 'Mon drokesm stare ato leoresm gerre iubat.');
    both('The envoy said that the enemies came and the king fled.', 'Leor vosesm torre ato monm fugre dikat.');
  });
  it('10. "hasten", "begin" and "dare" take an infinitive without a setting', () => {
    const L = bigTeles();
    L.words.push(word('haz', 'haz', 'v', 'hasten', { classId: 'c1', valency: 'intransitive' } as never));
    reads('Kor domm pure hazt.', 'The boy hastens to see the house.', L);
  });
  it('11. "with the sword" goes with "kill"', () => {
    reads('Mon vosesm skele nekre vest.', 'The king wants to kill the enemies by the sword.');
    reads('Mon skele vosesm nekre vest.', 'The king wants to kill the enemies by the sword.');
  });
  it('12. "If the boy had come, I would have sung."', () => {
    both('If the boy had come, I would have sung.', 'Sid kor toravit, e kakavio.');
  });
  it('the real languages too', () => {
    const L = latinCases();
    reads('Puer puellam videt, rex puerum.', 'The boy sees the girl, the king the boy.', L);
  });
});

describe('1.17.0: a text, sentence by sentence', () => {
  it('6. the menus under the gloss and the English are one pick', () => {
    const L = bigTeles();
    L.words.push(word('kor2', 'kor', 'n', 'heart', { classId: 'n1', fixed: { gender: 'm' } } as never));
    const body = 'Mon gert. Kor bono rit.';
    const rows = glossText(L, body);
    const k = rows.findIndex((t) => t.text === 'Kor');
    const at = (picks: Record<string, Record<number, number>>, english = '') => {
      const p = checkPassage(L, body, english, picks);
      return { place: passageReadings(p, rows)[k]!, rendered: p[1].rendered };
    };
    const first = at({});
    const word1 = rows[k].readings[first.place.reading].wordId;
    const other = rows[k].readings.findIndex((r) => r.wordId !== word1 && JSON.stringify(r.bundle) === JSON.stringify(rows[k].readings[first.place.reading].bundle));
    expect(first.place).toMatchObject({ sentence: 1, token: 0 });
    const picked = at({ 'Kor bono rit.': pickReading(undefined, -1, other) });
    expect(picked.place.reading).toBe(other);
    expect([first.rendered, picked.rendered].sort()).toEqual(['The boy is good.', 'The heart is good.']);
    // the translation settles it when nothing is picked, and the pick wins over it
    expect(at({}, 'The king runs. The heart is good.').rendered).toBe('The heart is good.');
    expect(at({ 'Kor bono rit.': { [-1]: rows[k].readings.findIndex((r) => r.wordId === 'kor') } }, 'The king runs. The heart is good.').rendered).toBe('The boy is good.');
  });
  it('6. the latest pick wins', () => {
    expect(pickReading({ [-1]: 2, 0: 1 }, -1, 3)).toEqual({ [-1]: 3 });
    expect(pickReading({ [-1]: 2 }, 0, 1)).toEqual({ [-1]: 2, 0: 1 });
  });
  it('1. typing in one sentence leaves the others alone', () => {
    const a = checkPassage(T, 'Mon gert. Kor ka', '');
    const b = checkPassage(T, 'Mon gert. Kor kakt.', '');
    expect(b[0].result).toBe(a[0].result);
    expect(sentenceSpans('Mon gert. “Kor kakt.”').map((s) => s.text)).toHaveLength(2);
  });
});
