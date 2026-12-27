import { describe, it, expect } from 'vitest';
import { fixture } from './teles.fixture';
import { fixture as plainFixture } from './latin.fixture';
import { alternativeEnglish, checkSentence, corpusLines, settleWithEnglish, englishComparative, englishToConlang, generatePairs, renderEnglish, resolveSyntax } from './index';

const L = fixture();
const en = (s: string, ch: Record<number, number> = {}) => renderEnglish(L, checkSentence(L, s, ch));
const msgs = (s: string) => checkSentence(L, s).issues.map((i) => i.message);

describe('pronouns', () => {
  it('count as nouns when their part of speech says pronoun', () => {
    expect(resolveSyntax(L).posMap.noun).toEqual(['n', 'ppro']);
  });
  it('are checked: roles and agreement', () => {
    expect(msgs('e es puo.')).toEqual([]);
    expect(msgs('e e puo.')).toContainEqual(expect.stringMatching(/Two subjects/));
    expect(checkSentence(L, 'e es put.').issues.some((i) => /agree/.test(i.message))).toBe(true);
  });
  it('read as I, me, he, she …', () => {
    // ("es" = me, you or it: "you", unless a thing was just mentioned)
    expect(en('kor es put.')).toBe('The boy sees you.');
    expect(en('is es put.')).toBe('He sees you.');
    expect(en('e korm puo.')).toBe('I see the boy.');
  });
  it('are built from English, and never dropped', () => {
    expect(englishToConlang(L, 'The boy sees me.')).toMatchObject({ text: 'Kor es put.', missing: [] });
    expect(englishToConlang(L, 'The boy sees her.').text).toBe('Kor as put.');
    expect(englishToConlang(L, 'I see the boy.').text).toBe('E korm puo.');
    // a language with no pronoun word says so
    expect(englishToConlang(plainFixture(), 'The father praises me.').missing).toContain('me');
  });
});

describe('words that are a joiner and something else', () => {
  it('are read the way that fits: “sid” as “to the power”, not “if”', () => {
    const r = checkSentence(L, 'kor sid materm lart.');
    expect(r.clauses).toHaveLength(1);
    expect(r.tokens[1].gloss).toBe('power-DAT');
    expect(renderEnglish(L, r)).toBe('The boy praises the mother to the power.');
  });
  it('still join clauses where they should, and are glossed as the joiner', () => {
    const r = checkSentence(L, 'sid kor lart, mater lart.');
    expect(r.clauses).toHaveLength(2);
    expect(r.tokens[0].gloss).toBe('if');
    expect(renderEnglish(L, r)).toBe('If the boy praises, the mother praises.');
  });
});

describe('saying when a word could mean something else', () => {
  it('lists the other meanings in English, and keeps the author’s pick', () => {
    const r = checkSentence(L, 'kor es put.');
    expect(alternativeEnglish(L, r, 1).map((a) => a.text)).toEqual(expect.arrayContaining(['me', 'it']));
    expect(alternativeEnglish(L, r, 1).map((a) => a.text)).not.toContain('you');
    const me = alternativeEnglish(L, r, 1).find((a) => a.text === 'me')!;
    expect(en('kor es put.', { [-2]: me.reading })).toBe('The boy sees me.');
  });
});

describe('fixes from the Teles test', () => {
  const H = fixture();
  H.words.push({ id: 'dom', lemma: 'dom', posId: 'n', classId: 'n1', fixed: { gender: 'f' }, meanings: [{ gloss: 'house' }], tags: [], overrides: {}, stems: {}, origin: { type: 'root' }, created: 0, updated: 0 } as never);
  it('she, her and it take their own gender, even when a person is called “First”', () => {
    const F = fixture();
    const person = F.grammar.categories.find((c) => c.id === 'person')!;
    person.values.forEach((v, i) => Object.assign(v, { name: ['First', 'Second', 'Third'][i], abbr: ['First', 'Second', 'Third'][i] }));
    for (const P of [L, F]) {
      expect(englishToConlang(P, 'She sees the mother.').text).toBe('As materm put.');
      expect(englishToConlang(P, 'The boy praises her.').text).toBe('Kor as lart.');
      expect(englishToConlang(P, 'It sees the mother.').text).toBe('Es materm put.');
      expect(englishToConlang(P, 'He sees the mother.').text).toBe('Is materm put.');
    }
  });
  it('my and his: the pronoun as owner, a word of its own if there is one, else missing', () => {
    expect(englishToConlang(H, 'My house is good.')).toMatchObject({ text: 'Dom ep bona rit.', missing: [] });
    expect(englishToConlang(H, 'The mother sees his house.')).toMatchObject({ text: 'Mater domm isp put.', missing: [] });
    expect(renderEnglish(H, checkSentence(H, 'kor domm isp put.'))).toBe('The boy sees his house.');
    expect(renderEnglish(H, checkSentence(H, 'kor domm ep put.'))).toBe('The boy sees my house.');
    const W = fixture();
    W.words.push(...H.words.filter((w) => w.id === 'dom'), { id: 'mi', lemma: 'mi', posId: 'a', classId: 'adj1', meanings: [{ gloss: 'my' }], tags: [], overrides: {}, stems: {}, origin: { type: 'root' }, created: 0, updated: 0 } as never);
    expect(englishToConlang(W, 'My house is good.').text).toMatch(/^Dom mia bona rit\.$|^Mia dom bona rit\.$/);
    const N = fixture();
    N.words.push(...H.words.filter((w) => w.id === 'dom'));
    N.grammar.syntax = { ...N.grammar.syntax!, roleMarking: { ...N.grammar.syntax!.roleMarking, possessor: undefined } } as never;
    expect(englishToConlang(N, 'My house is good.').missing).toContain('my');
  });
  it('“you are good”: be takes no object', () => {
    expect(en('es bono ri.')).toBe('You are good.');
    expect(checkSentence(L, 'es bona rit.').tokens[0].role).toBe('subject');
    expect(englishToConlang(L, 'You are good.').text).toBe('Es bono ri.');
  });
  it('commands are built with the command form, spoken to “you”', () => {
    expect(englishToConlang(L, 'Praise!').text).toBe('Lars!');
    expect(englishToConlang(L, 'Praise the mother!').text).toBe('Materm lars!');
    const N = fixture();
    N.grammar.syntax = { ...N.grammar.syntax!, negation: { particleWordId: 'le', commandWordId: 'ler', commandPosition: 'after-verb' } };
    expect(englishToConlang(N, 'Do not praise!').text).toBe('Lars ler!');
    expect(englishToConlang(N, 'The boy does not praise.').text).toBe('Kor le lart.');
  });
});

describe('two different words with the same form', () => {
  const B = fixture();
  const n = (id: string, gloss: string, gender: string) => ({ id, lemma: 'bal', posId: 'n', classId: 'n1', fixed: { gender }, meanings: [{ gloss }], tags: [], overrides: {}, stems: {}, origin: { type: 'root' as const }, created: 0, updated: 0 });
  B.words.push(n('bal1', 'stone', 'm') as never, n('bal2', 'queen', 'f') as never);
  it('are both kept, and the other is offered', () => {
    const r = checkSentence(B, 'kor balm put.');
    expect(alternativeEnglish(B, r, 1).map((a) => a.text)).toContain('queen');
  });
  it('are settled by the sentence’s own English', () => {
    const ch = settleWithEnglish(B, 'kor balm put.', 'The boy sees the queen.');
    expect(renderEnglish(B, checkSentence(B, 'kor balm put.', ch))).toBe('The boy sees the queen.');
    expect(settleWithEnglish(B, 'kor es put.', 'The boy sees you.')).toEqual({});
    expect(corpusLines(B, { body: 'Kor balm put.', translation: 'The boy sees the queen.' })[0].wordIds).toContain('bal2');
  });
});

describe('long sentences', () => {
  it('find the best reading among many pronoun forms, quickly', () => {
    const t0 = Date.now();
    const r = checkSentence(L, 'is es materm lart.');
    expect(Date.now() - t0).toBeLessThan(3000);
    expect(r.links).toContainEqual({ from: 0, to: 3, type: 'subject' });
  });
});

describe('“than”', () => {
  it('makes English comparatives', () => {
    expect(['good', 'big', 'happy', 'wise', 'beautiful', 'tall'].map(englishComparative)).toEqual(['better', 'bigger', 'happier', 'wiser', 'more beautiful', 'taller']);
  });
  it('reads and builds “better than”', () => {
    expect(en('kor bonoshi mater kwam rit.')).toBe('The boy is better than the mother.');
    expect(englishToConlang(L, 'The boy is better than the mother.')).toMatchObject({ text: 'Kor bonoshi mater kwam rit.', missing: [] });
  });
});

describe('two words for “not”', () => {
  const N = fixture();
  N.grammar.syntax = { ...N.grammar.syntax!, negation: { particleWordId: 'le', position: 'before-verb', commandWordId: 'ler' } };
  it('picks by the kind of clause', () => {
    expect(englishToConlang(N, 'The mother does not praise the father.').text).toBe('Mater paterm le lart.');
    expect(englishToConlang(N, 'May the mother not praise the father.').text).toBe('Mater paterm ler larit.');
  });
  it('flags the wrong one, and reads both as “not”', () => {
    expect(checkSentence(N, 'mater paterm le larit.').issues).toContainEqual(expect.objectContaining({ message: 'Commands and wishes take “ler” for “not”.', suggestion: 'ler' }));
    expect(checkSentence(N, 'mater paterm ler lart.').issues.some((i) => /commands and wishes; a statement takes “le”/.test(i.message))).toBe(true);
    expect(renderEnglish(N, checkSentence(N, 'mater paterm le lart.'))).toBe('The mother does not praise the father.');
  });
});

describe('plain sentences stay as they were', () => {
  it('generated noun–adjective–verb sentences still check clean', () => {
    const P = plainFixture();
    const pairs = generatePairs(P, { count: 80, seed: 5 } as never);
    const bad = pairs.filter((p) => checkSentence(P, p.conlang).issues.some((i) => i.severity === 'error'));
    expect(bad).toEqual([]);
  });
});
