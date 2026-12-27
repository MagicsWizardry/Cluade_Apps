import { describe, it, expect } from 'vitest';
import { liveLike } from './teleslive.fixture';
import { german, latinCases } from './reallangs.fixture';
import { checkEnglish, checkSentence, englishToConlang, renderEnglish } from './index';
import { bundleKey } from './morphology';
import type { LanguageDoc, Word } from './types';

const read = (L: LanguageDoc, s: string) => renderEnglish(L, checkSentence(L, s));
const issues = (L: LanguageDoc, s: string) => checkSentence(L, s).issues.filter((i) => i.severity !== 'note').map((i) => i.message);
const build = (L: LanguageDoc, s: string) => englishToConlang(L, s);
const word = (id: string, lemma: string, posId: string, gloss: string, extra: Partial<Word> = {}) =>
  ({ id, lemma, posId, meanings: [{ gloss }], tags: [], overrides: {}, stems: {}, origin: { type: 'root' }, created: 0, updated: 0, ...extra }) as Word;

/** A Teles-like language with "nor" (leste), an "and" said after its noun (es, a clitic) and a neuter noun (hus, hut). */
function teles() {
  const L = liveLike();
  const part = L.grammar.partsOfSpeech.find((p) => p.name === 'Particle')!.id;
  L.grammar.partsOfSpeech.push({ id: 'cl', name: 'Clitics', abbr: 'cl', categoryIds: [] });
  L.words.push(word('leste', 'leste', part, 'nor'), word('es_and', 'es', 'cl', 'and'), word('hus', 'hus', 'n', 'hut', { classId: 'n1', fixed: { gender: 'n' }, kinds: ['place'] }));
  L.grammar.syntax!.connectorWordIds = [...(L.grammar.syntax!.connectorWordIds ?? []), 'leste', 'es_and'];
  return L;
}
/** Built as given, nothing missing, and read back as typed (or as given). */
const both = (L: LanguageDoc, english: string, text: string, back = english) => {
  const r = build(L, english);
  expect([r.text, r.readBack, r.missing]).toEqual([text, back, []]);
};

describe('1.15.0', () => {
  it('1. "this" / "that" and a noun alike in gender, with "to be"', () => {
    const T = teles();
    expect(read(T, 'Aroae hus ep rit.')).toBe('That is my hut.');
    expect(read(T, 'Eroae hus rit.')).toBe('This is a hut.');
    expect(read(T, 'Eroae hus rit?')).toBe('Is this a hut?');
    expect(read(T, 'Eroae hus rit le.')).toBe('This is not a hut.');
    both(T, 'That is my hut.', 'Aroae hus ep rit.');
    // as before: with something said of the noun, or "this" after it, they belong together
    expect(read(T, 'Aroae hus bon rit.')).toBe('That hut is good.');
    expect(read(T, 'Aroae hus urbeb rit.')).toBe('That hut is in the city.');
    expect(read(T, 'Hus eroae rit.')).toBe('This hut is.');
    expect(read(T, 'Ero kor gert.')).toBe('This boy runs.');
    const La = latinCases();
    expect(read(La, 'Ea puella est.')).toBe('That is a girl.');
    expect(read(La, 'Is puer bonus est.')).toBe('That boy is good.');
  });
  it('2. a relative clause with more than one verb', () => {
    const T = teles();
    both(T, 'The boy who neither runs nor sings is good.', 'Kor, wero leste gert leste kakt, bono rit.');
    both(T, 'The boy who runs and sings is good.', 'Kor, wero gert ato kakt, bono rit.');
    both(T, 'The boy who both runs and sings is good.', 'Kor, wero ato gert ato kakt, bono rit.');
    both(T, 'The boy who neither sees the mother nor praises the father is good.', 'Kor, wero leste materm put leste paterm lart, bono rit.');
    both(T, 'I see the boy who neither runs nor sings.', 'E korm, wero leste gert leste kakt, puo.');
    both(T, 'The boy whom I see and praise is good.', 'Kor, werus e puo ato laro, bono rit.');
    both(T, 'The boy who runs sings and walks.', 'Kor, wero gert, kakt, ato astt.');
    both(T, 'The boy who never runs is good.', 'Kor, wero saep gert, bono rit.');
    const La = latinCases();
    both(La, 'The boy who sings and fights is good.', 'Puer, qui cantat et pugnat, bonus est.');
    both(La, 'The boy who neither sings nor fights is good.', 'Puer, qui neque cantat neque pugnat, bonus est.');
  });
  it('3. a list or pair of objects, with a verb after it', () => {
    const T = teles();
    both(T, 'The boy sees both the house and the mother and runs.', 'Kor ato domm ato materm put, ato gert.');
    both(T, 'The boy sees neither the house nor the mother and runs.', 'Kor leste domm leste materm put, ato gert.');
    both(T, 'The boy sees the house and the good mother and runs.', 'Kor domm ato materm bonam put, ato gert.');
    // the noun has a verb of its own: two clauses, as before
    both(T, 'The boy sees the house and the mother runs.', 'Kor domm put, ato mater gert.');
    both(T, 'The boy sees the mother and she runs.', 'Kor materm put, ato as gert.');
    both(latinCases(), 'The boy sees both the girl and the king and sings.', 'Puer et puellam et regem videt, et cantat.');
  });
  it('4. "neither A, B nor C", "either A, B or C"', () => {
    const T = teles();
    both(T, 'Neither the boy, the mother nor the father runs.', 'Leste kor leste mater leste pater gert.', 'Neither the boy nor the mother nor the father runs.');
    both(T, 'The boy sees neither the mother, the father, nor the house.', 'Kor leste materm leste paterm leste domm put.', 'The boy sees neither the mother nor the father nor the house.');
    both(latinCases(), 'Either the boy, the girl or the king sings.', 'Aut puer aut puella aut rex cantat.', 'Either the boy or the girl or the king sings.');
  });
  it('5. two owners', () => {
    const T = teles();
    both(T, 'The house of both the boy and the mother is good.', 'Dom ato korp ato materp bona rit.');
    both(T, 'The house of neither the boy nor the mother is good.', 'Dom leste korp leste materp bona rit.');
    both(T, 'The house of the boy and the mother is good.', 'Dom korp ato materp bona rit.');
    both(T, 'I see the house of the boy and the mother.', 'E domm korp ato materp puo.');
    // a plural verb after one house: the boy's house, and the mother
    expect(build(T, 'The house of the boy and the mother are good.').text).toBe('Dom korp ato mater bona rit.');
    expect(build(T, 'Both the house of the boy and the mother are good.').text).toBe('Ato dom korp ato mater bona rit.');
    both(latinCases(), 'The book of both the boy and the girl is good.', 'Liber et pueri et puellae bonus est.');
  });
  it('6. a pair whose first noun has an adjective', () => {
    const T = teles();
    both(T, 'Both the good boy and the mother who sings run.', 'Ato kor bono ato mater, werou kakt, gert.');
    both(T, 'Neither the good boy nor the mother runs.', 'Leste kor bono leste mater gert.');
    both(T, 'The boy sees both the good mother and the father.', 'Kor ato materm bonam ato paterm put.');
    expect(read(T, 'Ato kor bono gert.')).toBe('And the good boy runs.');
    const La = latinCases();
    expect(read(La, 'Et puer bonus et puella cantant.')).toBe('Both the good boy and the girl sing.');
    expect(read(La, 'Et bonus puer et puella cantant.')).toBe('Both the good boy and the girl sing.');
  });
  it('7. the joining word after each noun but the first', { timeout: 60000 }, () => {
    const T = teles();
    for (const [s, e] of [
      ['Kor mater es pater es gert.', 'The boy and the mother and the father run.'],
      ['Mater korm paterm es domm es put.', 'The mother sees the boy and the father and the house.'],
      ['Kor bono mater es pater es gert.', 'The good boy and the mother and the father run.'],
      ['Kor mater es gert.', 'The boy and the mother run.'],
      // as before
      ['Kor, mater es pater es gert.', 'The boy, the mother and the father run.'],
      ['Kor es mater es gert.', 'Both the boy and the mother run.'],
      ['Kor materm es paterm es put.', 'The boy sees both the mother and the father.'],
      ['Mater es put.', 'The mother sees you.'],
    ]) {
      expect(read(T, s)).toBe(e);
      expect(issues(T, s)).toEqual([]);
    }
    // an "and" that goes before its noun is still wrong there
    expect(issues(T, 'Kor mater ato gert.').length).toBeGreaterThan(0);
  });
  it('8. a relative clause on the noun after "to be"', () => {
    const T = teles();
    both(T, 'That is the boy who runs.', 'Aroae kor, wero gert, rit.', 'That is a boy who runs.');
    both(T, 'That is the boy whom I see.', 'Aroae kor, werus e puo, rit.', 'That is a boy whom I see.');
    both(T, 'That is the boy who neither runs nor sings.', 'Aroae kor, wero leste gert leste kakt, rit.', 'That is a boy who neither runs nor sings.');
    both(german(), 'That is the man who sleeps.', 'Das ist der Mann, der schläft.');
  });
  it('9. "I would sing": the form of unreal "if" sentences, a word for "would", or listed', () => {
    const T = teles();
    both(T, 'I would sing.', 'E kakabio.');
    both(T, 'I would not sing.', 'E kakabio le.');
    both(T, 'Would you sing?', 'Es kakabi?');
    both(T, 'If I ran, I would sing.', 'Sid e gerabio, e kakabio.');
    expect(checkEnglish(T, checkSentence(T, 'E kakabio.'), 'I would sing.')).toEqual([]);
    expect(checkEnglish(T, checkSentence(T, 'E kako.'), 'I would sing.').length).toBeGreaterThan(0);
    // not in a clause that hangs on another
    expect(read(T, 'Kor kerpt openo kakabit.')).toBe('The boy asks who was singing.');
    // no such form set, or none of its own: listed, never dropped in silence
    const off = teles();
    off.grammar.syntax!.unreal = { off: true };
    expect(build(off, 'I would sing.')).toMatchObject({ text: 'E kako.', missing: ['would'] });
    expect(build(german(), 'The man would sleep.').missing).toEqual(['would']);
    expect(build(T, 'I would have sung.').missing).toEqual(['would']);
    const W = teles();
    W.words.push(word('would', 'bi', W.grammar.partsOfSpeech.find((p) => p.name === 'Particle')!.id, 'would'));
    both(W, 'I would sing.', 'E kako bi.');
  });
  it('10. "Who is that?": "who" in the subject form', () => {
    const T = teles();
    both(T, 'Who is that?', 'Openo aroae rit?');
    both(T, 'Who are you?', 'Openo es ri?');
    both(T, 'Who is the good boy?', 'Openo kor bono rit?');
    both(T, 'Who is good?', 'Openo bono rit?');
    both(T, 'Whom do you see?', 'Openus es pu?');
    expect(build(T, 'Who is the boy seeing?').text).toBe('Openus kor put?');
  });
  it('11. "would" next to other things: not, that, can, a relative clause', () => {
    const T = teles();
    // the unreal "if" form says "not" as a statement does; wishes and commands keep their own word
    expect(issues(T, 'E kakabio le.')).toEqual([]);
    expect(issues(T, 'Sid e gerabio le, e kakabio le.')).toEqual([]);
    expect(issues(T, 'Kaks le!')).toContain('Commands and wishes take “ler” for “not”.');
    // on the verb for "can"
    both(T, 'I would be able to run.', 'E gerre tarabio.');
    both(T, 'I would not be able to run.', 'E gerre tarabio le.');
    both(T, 'Would you be able to run?', 'Es gerre tarabi?');
    both(T, 'If I ran, I would be able to sing.', 'Sid e gerabio, e kakre tarabio.');
    both(T, 'I could run.', 'E gerre tarao.');
    const off = teles();
    off.grammar.syntax!.unreal = { off: true };
    expect(build(off, 'I would be able to run.')).toMatchObject({ text: 'E gerre taro.', missing: ['would'] });
    // in a relative clause, unless the verb outside it is past (there it can be the sequence of tenses)
    both(T, 'The boy who would run sings.', 'Kor, wero gerabit, kakt.');
    both(T, 'The boy whom the mother would see runs.', 'Kor, werus mater puabit, gert.');
    both(T, 'I see the boy who would not run.', 'E korm, wero gerabit le, puo.');
    both(T, 'The boy who would run would sing.', 'Kor, wero gerabit, kakabit.');
    both(T, 'The boy who was running sings.', 'Kor, wero gerabt, kakt.');
    expect(read(T, 'Kor, wero gerabit, kakat.')).toBe('The boy who was running sang.');
    // the main verb's helpers after a relative clause are its own
    both(T, 'The boy who runs can sing.', 'Kor, wero gert, kakre tart.');
    both(T, 'The boy who runs does not sing.', 'Kor, wero gert, kakt le.');
    // a clause that becomes an infinitive with no future of its own: listed
    const S = teles();
    S.words = S.words.filter((w) => !w.meanings.some((m) => m.gloss === 'say'));
    S.words.push(word('dik', 'dik', 'v', 'say', { classId: 'c1', valency: 'transitive', complement: { type: 'accInf' } }));
    expect(build(S, 'The boy says that he would sing.')).toMatchObject({ text: 'Kor is kakre dikt.', missing: ['would'] });
    expect(build(S, 'The boy said that he would run.').missing).toEqual(['would']);
    expect(build(S, 'The boy says that he will run.').missing).toEqual(['will']);
    both(S, 'The boy says that he runs.', 'Kor is gerre dikt.');
  });
  it('12. "Is that your house?": "that" is what is asked about', () => {
    const T = teles();
    both(T, 'Is that your house?', 'Aroae dom esp rit?');
    both(T, 'Is that a house?', 'Aroae dom rit?');
    both(T, 'Is that the boy?', 'Aroae kor rit?', 'Is that a boy?');
    both(T, 'Is that not a house?', 'Aroae dom rit le?');
    both(T, 'Is that good?', 'Aroae bon rit?');
    both(T, 'Is this your house?', 'Eroae dom esp rit?');
    both(T, 'Is that house good?', 'Dom arou bona rit?');
    both(T, 'Is that boy your father?', 'Kor aro pater esp rit?');
    both(latinCases(), 'Is that good?', 'Id bonum est?');
  });
  it('13. each clause and each infinitive has its own "not"', () => {
    const T = teles();
    T.words = T.words.filter((w) => !w.meanings.some((m) => m.gloss === 'say'));
    const inf = { classId: 'c1', valency: 'transitive', complement: { type: 'accInf' } } as const;
    T.words.push(word('dik', 'dik', 'v', 'say', inf), word('vol', 'vol', 'v', 'want', inf));
    both(T, 'If the boy did not run, I would not sing.', 'Sid kor gerabit le, e kakabio le.');
    expect(read(T, 'Sid kor gerat le, mater kakt le.')).toBe('If the boy did not run, the mother does not sing.');
    both(T, 'The boy does not run and the mother does not sing.', 'Kor gert le, ato mater kakt le.');
    expect(read(T, 'Kor gert le ato mater kakt.')).toBe('The boy does not run and the mother sings.');
    expect(read(T, 'Kor gert ato mater kakt le.')).toBe('The boy runs and the mother does not sing.');
    both(T, 'The boy who does not run does not sing.', 'Kor, wero gert le, kakt le.');
    // beside the infinitive it is the infinitive's
    both(T, 'The boy says that he does not run.', 'Kor is gerre le dikt.');
    both(T, 'The boy does not say that he runs.', 'Kor is gerre dikt le.');
    both(T, 'The boy does not say that he does not run.', 'Kor is gerre le dikt le.');
    both(T, 'The boy wants not to run.', 'Kor gerre le volt.');
    both(T, 'The boy does not want to run.', 'Kor gerre volt le.');
    // with "can" it is the whole verb's
    both(T, 'I cannot run.', 'E gerre taro le.');
    expect(read(T, 'E gerre le taro.')).toBe('I cannot run.');
    // before the verb, before the infinitive
    const La = latinCases();
    both(La, 'The boy says that the girl does not sing.', 'Puer puellam non cantare dicit.');
    both(La, 'The boy does not say that the girl sings.', 'Puer puellam cantare non dicit.');
  });
  it('14. a tense the infinitive has no form for: the plain infinitive, and listed', () => {
    const La = latinCases();
    const tense = La.grammar.categories.find((c) => c.id === 'tense')!;
    if (!tense.values.some((v) => v.id === 'fut')) tense.values.push({ id: 'fut', name: 'Future', abbr: 'FUT' });
    const come = La.words.find((w) => w.id === 'venio')!;
    come.lemma = 'venio';
    come.overrides = { ...come.overrides, [bundleKey({ mood: 'inf', tense: 'prs', voice: 'act' })]: 'venire' };
    expect(build(La, 'The boy announced that the king would come.')).toMatchObject({ text: 'Puer regem venire nuntiavit.', missing: ['would'] });
    expect(build(La, 'The boy says that the king will come.')).toMatchObject({ text: 'Puer regem venire dicit.', missing: ['will'] });
  });
});
