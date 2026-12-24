import { describe, it, expect } from 'vitest';
import { fixture as teles } from './teles.fixture';
import { fixture as latin } from './latin.fixture';
import { fixture as round6 } from './round6.fixture';
import { checkSentence, englishToConlang, generatePairs, renderEnglish } from './index';

const T = teles();
const en = (L: ReturnType<typeof teles>, s: string) => renderEnglish(L, checkSentence(L, s));

/** round6 with a future tense (-ur), for the infinitive's three tenses */
function sayLang() {
  const L = round6();
  L.grammar.categories.find((c) => c.id === 'tense')!.values.push({ id: 'fut', name: 'Future', abbr: 'FUT' } as never);
  for (const c of L.grammar.classes.filter((c) => c.posId === 'v')) c.slots[0].rules.push({ id: 'tf', when: { tense: ['fut'] }, op: { type: 'suffix', affix: 'ur' } } as never);
  return L;
}

describe('practice sentences', () => {
  for (const [name, make] of [['Latin-like', latin], ['Teles-like', teles]] as const) {
    it(`${name}: 400 check clean, no gloss as a noun, "to be" never left bare`, () => {
      const L = make();
      const pairs = generatePairs(L, { count: 400, seed: 11 } as never);
      expect(pairs.length).toBeGreaterThan(300);
      expect(pairs.filter((p) => checkSentence(L, p.conlang).issues.some((i) => i.severity === 'error'))).toEqual([]);
      expect(pairs.filter((p) => /pronoun/i.test(p.english))).toEqual([]);
      expect(pairs.filter((p) => /\b(am|is|are|was|were|be|been)[.!?”]/.test(p.english))).toEqual([]);
      // no participles of "rain", "come" or "be" used as adjectives
      expect(pairs.filter((p) => /\b(rained|come|being) (mother|father|stone|book|city|boy)/.test(p.english))).toEqual([]);
    }, 120000);
  }
  it('use real pronouns, agreeing with the verb', () => {
    const pairs = generatePairs(T, { count: 400, seed: 11 } as never);
    const withPron = pairs.filter((p) => /\b(I|me|she|her|him|he|we|us|they|them)\b/.test(p.english.replace(/^“/, '')));
    expect(withPron.length).toBeGreaterThan(10);
    for (const p of withPron.slice(0, 20)) expect(checkSentence(T, p.conlang.replace(/[“”]/g, '')).issues.filter((i) => i.severity === 'error')).toEqual([]);
  }, 120000);
  it('follow the tense’s own “In English”: the future perfect is “will have …”', () => {
    const L = teles();
    L.grammar.categories.find((c) => c.id === 'tense')!.values.push({ id: 'fpr', name: 'Future perfect', abbr: 'FPER', english: { means: 'futurePerfect' } } as never);
    for (const c of L.grammar.classes.filter((c) => c.posId === 'v')) c.slots.push({ id: 'fp', name: 'fp', rules: [{ id: 'fp', when: { tense: ['fpr'] }, op: { type: 'suffix', affix: 'ran' } }] } as never);
    const fp = generatePairs(L, { count: 300, seed: 4 } as never).filter((p) => /ran\b/.test(p.conlang) && !/ /.test(p.conlang.split(/ran\b/)[0].slice(-1)));
    expect(fp.length).toBeGreaterThan(0);
    for (const p of fp) expect(p.english).toMatch(/\bwill (not )?(\S+ )*?have\b/i);
    expect(en(L, 'kor loktran.')).toBe('The boy will have spoken.');
  });
  it('“to be” after a subject left to the verb takes an adjective, and reads back', () => {
    expect(en(T, 'bono rio.')).toBe('I am good.');
  });
});

describe('infinitives after “say” and “want”', () => {
  const L = sayLang();
  it('read with their own tense, told from the main verb', () => {
    expect(en(L, 'pater materm larre dikt.')).toBe('The father says that the mother praises.');
    expect(en(L, 'pater materm larare dikt.')).toBe('The father says that the mother praised.');
    expect(en(L, 'pater materm larurre dikt.')).toBe('The father says that the mother will praise.');
    expect(en(L, 'pater materm larre dikat.')).toBe('The father said that the mother praised.');
    expect(en(L, 'pater materm larare dikat.')).toBe('The father said that the mother had praised.');
    expect(en(L, 'pater materm larurre dikat.')).toBe('The father said that the mother would praise.');
  });
  it('are built from English, with or without “that”', () => {
    expect(englishToConlang(L, 'The father says that the mother praises.')).toMatchObject({ text: 'Pater materm larre dikt.', missing: [] });
    expect(englishToConlang(L, 'The father says the mother praises.').text).toBe('Pater materm larre dikt.');
    expect(englishToConlang(L, 'The father said that the mother had praised.').text).toBe('Pater materm larare dikat.');
    expect(englishToConlang(L, 'The father said that the mother would praise.').text).toBe('Pater materm larurre dikat.');
    expect(englishToConlang(L, 'The father wants to praise.')).toMatchObject({ text: 'Pater larre wolt.', missing: [] });
    expect(englishToConlang(L, 'The father wants to praise the mother.').text).toBe('Pater materm larre wolt.');
  });
  it('leave plain sentences as they were', () => {
    expect(englishToConlang(L, 'The father praises the mother.').text).toBe('Pater materm lart.');
  });
});

describe('direct speech', () => {
  it('the quotation is what is said, and keeps its marks', () => {
    const r = checkSentence(T, '“Kor lart,” is put.');
    expect(r.clauses[0].kind).toBe('quote');
    expect(r.issues.some((i) => i.token === 4 && /usually takes an object/.test(i.message))).toBe(false);
    expect(renderEnglish(T, r)).toBe('“The boy praises,” he sees.');
    expect(en(T, '"Kor lart," mater put.')).toBe('"The boy praises," the mother sees.');
    expect(en(T, 'Mater put: “Kor lart.”')).toBe('The mother sees, “The boy praises.”');
  });
  it('is built from English with the marks as typed, and no capital after the quote', () => {
    expect(englishToConlang(T, '“The boy praises the mother,” he saw.').text).toBe('“Kor materm lart,” is puat.');
    expect(englishToConlang(T, '"The boy praises the mother," the mother saw.').text).toBe('"Kor materm lart," mater puat.');
    expect(englishToConlang(T, 'The mother saw: “The boy praises the father.”').text).toBe('Mater puat, “Kor paterm lart.”');
  });
  it('“say” still takes a plain object', () => {
    expect(en(T, 'mater korm put.')).toBe('The mother sees the boy.');
  });
});

describe('a lone pronoun with the verb', () => {
  it('is read as the subject, with the object reading offered second', () => {
    const N = teles();
    N.grammar.syntax = { ...N.grammar.syntax!, negation: { particleWordId: 'le', position: 'after-verb' } };
    const r = checkSentence(N, 'is lart le.');
    expect(renderEnglish(N, r)).toBe('He does not praise.');
    expect(r.ambiguities[0].options.map((o) => o.summary)).toEqual([expect.stringMatching(/is = subject/), expect.stringMatching(/is = object/)]);
    expect(renderEnglish(N, checkSentence(N, 'is lart le.', { 0: 1 }))).toBe('It does not praise him.');
    expect(en(T, 'kor is lart.')).toBe('The boy praises him.');
  });
});
