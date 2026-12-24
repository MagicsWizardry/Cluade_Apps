import { describe, it, expect } from 'vitest';
import { fixture } from './pronouns.fixture';
import { fixture as round6 } from './round6.fixture';
import { alreadyInDictionary, checkSentence, englishToConlang, generatePairs, renderEnglish } from './index';
import { englishIng, englishPast, englishPastParticiple, englishPlural, englishThird } from './englishforms';

const L = fixture();
const en = (s: string, ch: Record<number, number> = {}) => renderEnglish(L, checkSentence(L, s, ch));

describe('pronouns, Teles → English', () => {
  const cases: [string, string][] = [
    ['kor materm erus put.', 'The boy sees this mother.'],
    ['kor domm pesus put.', 'The boy sees his own house.'],
    ['areno gert.', 'Those run.'],
    ['ereno gert.', 'These run.'],
    ['mater opus lart.', 'The mother praises herself.'],
    ['kor opus lart.', 'The boy praises himself.'],
    ['kor, werop dom bona rit, gert.', 'The boy whose house is good runs.'],
    ['kor, werod mater kakt, gert.', 'The boy to whom the mother sings runs.'],
    ['kor, werot ti mater astt, gert.', 'The boy with whom the mother walks runs.'],
    ['dom, wereb kor gert, rit bona.', 'The house in which the boy runs is good.'],
    ['dom, werus kor lart, bona rit.', 'The house which the boy praises is good.'],
    ['eipo, wero gert, materm put.', 'Someone who runs sees the mother.'],
    ['kor, wero gert le, materm put.', 'The boy who does not run sees the mother.'],
    ['kor, wero gert ato astt, materm put.', 'The boy who runs and walks sees the mother.'],
    ['kor materm, werus pater, wero gert, lart, put.', 'The boy sees the mother whom the father who runs praises.'],
    ['ero ato aro gert.', 'This and that run.'],
    ['kor kerpt, openus mater put.', 'The boy asks whom the mother sees.'],
    ['kor kerpt openus mater put.', 'The boy asks whom the mother sees.'],
  ];
  for (const [s, want] of cases) it(s, () => expect(en(s)).toBe(want));
  it('a pronoun beside an agreeing noun is its modifier, with no "two objects"', () => {
    expect(checkSentence(L, 'kor materm erus put.').issues).toEqual([]);
  });
  it('a relative word at the start of its clause is no unusual order, and "whose" no misplaced possessor', () => {
    expect(checkSentence(L, 'dom, werus kor lart, bona rit.').issues.some((i) => i.kind === 'order')).toBe(false);
    expect(checkSentence(L, 'kor, werop dom bona rit, gert.').issues).toEqual([]);
  });
});

describe('questions', () => {
  it('read as questions', () => {
    expect(en('mater gert?')).toBe('Does the mother run?');
    expect(en('openo gert?')).toBe('Who runs?');
    expect(en('openus kor put?')).toBe('Whom does the boy see?');
    expect(checkSentence(L, 'openus kor put?').issues.some((i) => i.kind === 'order')).toBe(false);
  });
  it('inside quotes too', () => {
    expect(en('“Mater gert?” kor put.')).toBe('“Does the mother run?” the boy sees.');
  });
});

describe('English → Teles', () => {
  const cases: [string, string][] = [
    ['This runs.', 'Ero gert.'],
    ['These run.', 'Ereno gert.'],
    ['I see that.', 'E arus puo.'],
    ['This mother runs.', 'Mater ero gert.'],
    ['The mother who runs sees the boy.', 'Mater, wero gert, korm put.'],
    ['The boy sees the mother who runs.', 'Kor materm, wero gert, put.'],
    ['The boy whose house is good runs.', 'Kor, werop dom bona rit, gert.'],
    ['The boy with whom the mother walks runs.', 'Kor, werot ti mater astt, gert.'],
    ['Who runs?', 'Openo gert?'],
    ['Whom does the boy see?', 'Openus kor put?'],
    ['The boy sees his own house.', 'Kor domm pesus put.'],
    ['The mother praises herself.', 'Mater opus lart.'],
    ['Someone runs.', 'Eipo gert.'],
    ['I sing to the mother.', 'E materd kako.'],
  ];
  for (const [e, want] of cases)
    it(e, () => {
      const t = englishToConlang(L, e);
      expect(t).toMatchObject({ text: want, missing: [] });
      // and it reads back as it was said
      expect(en(t.text)).toBe(e);
    });
  it('"to her" and "sing her the book" use the dative', () => {
    expect(englishToConlang(L, 'I sing to her.').gloss).toMatch(/DAT/);
    expect(englishToConlang(L, 'I sing her the book.').gloss).toMatch(/DAT.*book-ACC/);
    expect(englishToConlang(L, 'The mother sings the boy the book.').text).toBe('Mater kord libm kakt.');
  });
  it('no English word vanishes: what isn’t used is listed', () => {
    expect(englishToConlang(L, 'The boy sees the zebra.').missing).toEqual(['zebra']);
    expect(englishToConlang(L, 'The boy quickly sees the mother.').missing).toEqual(['quickly']);
    // a language without the word for "self" lists "himself"
    const N = fixture();
    N.words = N.words.filter((w) => w.id !== 'op');
    expect(englishToConlang(N, 'The boy praises himself.').missing).toContain('himself');
  });
});

describe('English word forms', () => {
  const verbs: [string, string, string, string, string][] = [
    ['submit', 'submitted', 'submitted', 'submitting', 'submits'],
    ['admit', 'admitted', 'admitted', 'admitting', 'admits'],
    ['begin', 'began', 'begun', 'beginning', 'begins'],
    ['forget', 'forgot', 'forgotten', 'forgetting', 'forgets'],
    ['beat', 'beat', 'beaten', 'beating', 'beats'],
    ['stick', 'stuck', 'stuck', 'sticking', 'sticks'],
    ['flee', 'fled', 'fled', 'fleeing', 'flees'],
    ['shrink', 'shrank', 'shrunk', 'shrinking', 'shrinks'],
    ['radio', 'radioed', 'radioed', 'radioing', 'radios'],
    ['visit', 'visited', 'visited', 'visiting', 'visits'],
    ['open', 'opened', 'opened', 'opening', 'opens'],
    ['offer', 'offered', 'offered', 'offering', 'offers'],
    ['prefer', 'preferred', 'preferred', 'preferring', 'prefers'],
    ['occur', 'occurred', 'occurred', 'occurring', 'occurs'],
    ['panic', 'panicked', 'panicked', 'panicking', 'panics'],
    ['stop', 'stopped', 'stopped', 'stopping', 'stops'],
    ['play', 'played', 'played', 'playing', 'plays'],
    ['cry', 'cried', 'cried', 'crying', 'cries'],
    ['die', 'died', 'died', 'dying', 'dies'],
    ['quiz', 'quizzed', 'quizzed', 'quizzing', 'quizzes'],
    ['quit', 'quit', 'quit', 'quitting', 'quits'],
    ['equip', 'equipped', 'equipped', 'equipping', 'equips'],
    ['vomit', 'vomited', 'vomited', 'vomiting', 'vomits'],
    ['limit', 'limited', 'limited', 'limiting', 'limits'],
    ['control', 'controlled', 'controlled', 'controlling', 'controls'],
    ['spread', 'spread', 'spread', 'spreading', 'spreads'],
    ['put', 'put', 'put', 'putting', 'puts'],
    ['echo', 'echoed', 'echoed', 'echoing', 'echoes'],
    ['go', 'went', 'gone', 'going', 'goes'],
    ['see', 'saw', 'seen', 'seeing', 'sees'],
    ['fix', 'fixed', 'fixed', 'fixing', 'fixes'],
  ];
  for (const [v, past, pp, ing, third] of verbs)
    it(v, () => expect([englishPast(v), englishPastParticiple(v), englishIng(v), englishThird(v)]).toEqual([past, pp, ing, third]));
  it('plurals', () => {
    const ns: [string, string][] = [['hero', 'heroes'], ['shelf', 'shelves'], ['crisis', 'crises'], ['fisherman', 'fishermen'], ['series', 'series'], ['human', 'humans'], ['photo', 'photos'], ['roof', 'roofs'], ['quiz', 'quizzes'], ['city', 'cities'], ['box', 'boxes'], ['child', 'children']];
    expect(ns.map(([n]) => englishPlural(n))).toEqual(ns.map(([, p]) => p));
  });
  it('a past that looks like the base is read by its subject, with a note where it can’t be', () => {
    const T = fixture();
    T.words.push({ id: 'cut', lemma: 'kat', posId: 'v', classId: 'c1', valency: 'transitive', meanings: [{ gloss: 'cut' }], tags: [], overrides: {}, stems: {}, origin: { type: 'root' }, created: 0, updated: 0 } as never);
    T.words.push({ id: 'sub', lemma: 'sub', posId: 'v', classId: 'c1', valency: 'transitive', meanings: [{ gloss: 'submit' }], tags: [], overrides: {}, stems: {}, origin: { type: 'root' }, created: 0, updated: 0 } as never);
    expect(englishToConlang(T, 'The boy cut the mother.').text).toBe('Kor materm katat.');
    expect(englishToConlang(T, 'The boy submitted the mother.').text).toBe('Kor materm subat.');
    expect(englishToConlang(T, 'I cut the mother.').notes).toEqual(['“cut” could be present or past; read as present.']);
  });
});

describe('quotes with two clauses', () => {
  it('stay one quote', () => {
    const R = round6();
    expect(renderEnglish(R, checkSentence(R, '“Mater lart et pater lart,” mater dikt.'))).toBe('“The mother praises and the father praises,” the mother says.');
  });
});

describe('the repeated-word notice', () => {
  it('finds the word itself and forms of other words', () => {
    expect(alreadyInDictionary(L, 'kor')).toEqual([{ wordId: 'kor', spelling: 'kor', gloss: 'boy' }]);
    expect(alreadyInDictionary(L, 'areno')[0]).toMatchObject({ wordId: 'ar', form: expect.stringMatching(/nominative/) });
    expect(alreadyInDictionary(L, 'kor', 'kor')).toEqual([]);
    expect(alreadyInDictionary(L, 'zzz')).toEqual([]);
  });
});

describe('practice sentences with the new pronouns', () => {
  it('400 check clean, and use this / that, -self and someone', () => {
    const pairs = generatePairs(L, { count: 400, seed: 11 } as never);
    expect(pairs.filter((p) => checkSentence(L, p.conlang.replace(/[“”]/g, '')).issues.some((i) => i.severity === 'error'))).toEqual([]);
    expect(pairs.filter((p) => /\b(this|that|these|those)\b/i.test(p.english)).length).toBeGreaterThan(10);
    expect(pairs.some((p) => /\b(himself|herself|itself|themselves)\b/.test(p.english))).toBe(true);
    expect(pairs.some((p) => /\b(someone|something)\b/i.test(p.english))).toBe(true);
    expect(pairs.filter((p) => /pronoun/i.test(p.english))).toEqual([]);
  }, 120000);
});

describe('fixes after testing on Teles', () => {
  const S = fixture();
  S.words.push({ id: 'dik', lemma: 'dik', posId: 'v', classId: 'c1', valency: 'transitive', complement: { type: 'accInf' }, meanings: [{ gloss: 'say' }], tags: [], overrides: {}, stems: {}, origin: { type: 'root' }, created: 0, updated: 0 } as never);
  const cases: [string, string][] = [
    ['The good boy runs.', 'Kor bono gert.'],
    ['The boy sees the good house.', 'Kor domm bonam put.'],
    ['This good mother runs.', 'Mater ero bona gert.'],
    ['The good mother who runs sees the boy.', 'Mater bona, wero gert, korm put.'],
    ['The mother sees the boy and the father.', 'Mater korm ato paterm put.'],
    ['The boy and the mother run.', 'Kor ato mater gert.'],
    ['This and that run.', 'Ero ato aro gert.'],
    ['The boy says that this mother runs.', 'Kor materm erus gerre dikt.'],
    ['The boy says that that mother runs.', 'Kor materm arus gerre dikt.'],
    ['If the boy runs, the mother sings.', 'Sid kor gert, mater kakt.'],
  ];
  for (const [e, want] of cases)
    it(e, () => {
      const t = englishToConlang(S, e);
      expect(t).toMatchObject({ text: want, missing: [] });
      expect(renderEnglish(S, checkSentence(S, t.text)).replace(/,/g, '')).toBe(e.replace(/,/g, ''));
    });
  it('"This is the good house" keeps "good"', () => {
    expect(englishToConlang(S, 'This is the good house.')).toMatchObject({ text: 'Ero dom bona rit.', missing: [] });
  });
  it('a verb not in the dictionary is listed, not an empty answer with nothing said', () => {
    expect(englishToConlang(S, 'He zorped the mother.')).toMatchObject({ text: '', missing: ['zorped'] });
  });
  it('more English forms', () => {
    expect(['undergo', 'repay', 'overlap', 'reset', 'input', 'output', 'offset', 'up', 'outrun'].map((v) => [englishPast(v), englishPastParticiple(v), englishIng(v)].join('/'))).toEqual([
      'underwent/undergone/undergoing', 'repaid/repaid/repaying', 'overlapped/overlapped/overlapping', 'reset/reset/resetting', 'input/input/inputting',
      'output/output/outputting', 'offset/offset/offsetting', 'upped/upped/upping', 'outran/outrun/outrunning',
    ]);
    expect(englishThird('undergo')).toBe('undergoes');
    expect(['stomach', 'monarch', 'grandchild', 'housewife', 'bookshelf', 'werewolf', 'clothes', 'trousers', 'scissors'].map(englishPlural)).toEqual(['stomachs', 'monarchs', 'grandchildren', 'housewives', 'bookshelves', 'werewolves', 'clothes', 'trousers', 'scissors']);
  });
});
