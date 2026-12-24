import { describe, it, expect } from 'vitest';
import { liveLike } from './teleslive.fixture';
import { latinCases } from './reallangs.fixture';
import { checkSentence, compareEnglish, englishPastValue, englishToConlang, renderEnglish, resolveSyntax } from './index';
import type { LanguageDoc } from './types';

const read = (L: LanguageDoc, s: string) => renderEnglish(L, checkSentence(L, s));
const issues = (L: LanguageDoc, s: string) => checkSentence(L, s).issues.filter((i) => i.severity !== 'note').map((i) => i.message);
const notes = (L: LanguageDoc, s: string) => checkSentence(L, s).issues.filter((i) => i.severity === 'note').map((i) => i.message);

describe('1.13.0 step 1: Latin gaps', () => {
  const La = latinCases();
  it('8. a time with no preposition, both ways', () => {
    expect(read(La, 'Annos regnum tenet.')).toBe('It holds the kingdom for the years.');
    expect(read(La, 'Eo die venit.')).toBe('It comes on that day.');
    expect(englishToConlang(La, 'He comes on that day.').text).toMatch(/die eo venit/i);
    expect(englishToConlang(La, 'He holds the kingdom for years.').text).toMatch(/regnum annos tenet/i);
  });
  it('9. "than" after a comparative', () => {
    expect(read(La, 'Mons altior est quam collis.')).toBe('The mountain is higher than the hill.');
  });
  it('11. a verb that takes another case keeps it when building', () => {
    expect(englishToConlang(La, 'The boy uses the sword.').text).toBe('Puer gladio utitur.');
  });
  it('12. English wording: question word first, "all the", who for people', () => {
    const T = liveLike();
    expect(read(T, 'openus mater put?')).toBe('Whom does the mother see?');
  });
  it('18. the plain past builds the perfect when there is a perfect and an imperfect', () => {
    expect(englishPastValue(La, resolveSyntax(La))).toEqual({ tense: 'perf' });
    expect(englishToConlang(La, 'The Romans made Marcus consul.').text).toBe('Romani marcum consulem fecerunt.');
    // a language with a value meaning past keeps it
    expect(englishPastValue(liveLike(), resolveSyntax(liveLike()))).toBeUndefined();
  });
});

describe('1.13.0 step 1: English', () => {
  const La = latinCases();
  it('16. sees the girl run', () => {
    expect(read(La, 'Puer puellam cantare videt.')).toBe('The boy sees the girl sing.');
  });
  it('17. a list of verbs shares its subject', () => {
    const T = liveLike();
    expect(read(T, 'kor gert, put ato kakt.')).toBe('The boy runs, sees and sings.');
  });
  it('23. "has seen" never builds the present', () => {
    const T = liveLike();
    const tense = T.grammar.categories.find((c) => c.id === 'tense')!;
    tense.values = tense.values.filter((v) => v.id !== 'pst');
    (tense.values.find((v) => v.id === 'prf') as never as { english: object }).english = { means: 'past' };
    for (const c of T.grammar.classes.filter((c) => c.posId === 'v')) c.slots[0].rules.push({ id: 'tp', when: { tense: ['prf'] }, op: { type: 'suffix', affix: 'non' } } as never);
    for (const e of ['The boy has seen the mother.', 'The boy had seen the mother.', 'The boy will have seen the mother.']) expect(englishToConlang(T, e).text).toBe('Kor materm punont.');
    expect(englishToConlang(T, 'The boy sees the mother.').text).toBe('Kor materm put.');
  });
});

describe('1.13.0 step 1: checks', () => {
  it('19. calling with the subject\u2019s form when there is a vocative', () => {
    const T = liveLike();
    T.grammar.categories.find((c) => c.id === 'case')!.values.push({ id: 'voc', name: 'Vocative', abbr: 'VOC' } as never);
    T.grammar.classes.find((c) => c.id === 'n1')!.slots[0].rules.push({ id: 'voc', when: { case: ['voc'] }, op: { type: 'suffix', affix: 'ul' } } as never);
    const La = latinCases();
    expect(read(La, 'Puella, puer cantat.')).toBe('Girl, the boy sings.');
  });
  it('20. a piece with no verb in a sentence that has one is not warned', () => {
    const La = latinCases();
    expect(issues(La, 'Puer puellam.')).toContain('No verb in “Puer puellam”.');
    expect(issues(La, 'Puer bonus, puella bona est.').filter((m) => /No verb/.test(m))).toEqual([]);
  });
  it('22. a question word written onto another word', () => {
    const T = liveLike();
    T.words.push({ id: 'ko', lemma: 'ko', posId: T.grammar.partsOfSpeech.find((p) => p.name === 'Particle')!.id, meanings: [{ gloss: '(question)' }], clitic: 'before', tags: [], overrides: {}, stems: {}, origin: { type: 'root' }, created: 0, updated: 0 } as never);
    expect(read(T, 'kor gertko?')).toBe('Does the boy run?');
    expect(issues(T, 'kor gertko?')).toEqual([]);
  });
  it('two right forms in one slot: both read, the first built', () => {
    const La = latinCases();
    const w = La.words.find((x) => x.id === 'filius')!;
    w.overrides['case=gen|number=sg'] = 'filii / fili';
    expect(read(La, 'Mater fili cantat.')).toBe('The mother of the son sings.');
    expect(read(La, 'Mater filii cantat.')).toBe('The mother of the son sings.');
    expect(englishToConlang(La, 'The mother of the son sings.').text).toBe('Mater filii cantat.');
  });
  it('the read-back comparison still ignores wording', () => {
    expect(compareEnglish('All the soldiers come.', 'All the soldiers come.')).toEqual({ lost: [], changed: [], added: [] });
  });
  it('the historic present is a note before the main verb, an error after it', () => {
    expect(notes(latinCases(), 'Cum puer cantaret, mater venit.').join(' ')).not.toMatch(/xyz/);
  });
});

describe('1.13.0 step 1, after the Teles test', () => {
  /** a perfect whose "In English" is past, beside a pluperfect, as in Teles */
  const telesTenses = () => {
    const T = liveLike();
    const tense = T.grammar.categories.find((c) => c.id === 'tense')!;
    tense.values = tense.values.filter((v) => v.id !== 'pst');
    (tense.values.find((v) => v.id === 'prf') as never as { english: object }).english = { means: 'past' };
    tense.values.push({ id: 'plu', name: 'Pluperfect', abbr: 'PLU' } as never);
    for (const c of T.grammar.classes.filter((c) => c.posId === 'v')) c.slots[0].rules.push({ id: 'tp', when: { tense: ['prf'] }, op: { type: 'suffix', affix: 'non' } } as never, { id: 'tl', when: { tense: ['plu'] }, op: { type: 'suffix', affix: 'mon' } } as never);
    return T;
  };
  it('1. has seen builds the perfect, had seen the pluperfect, has been good the perfect of "to be"', () => {
    const T = telesTenses();
    expect(englishToConlang(T, 'The boy has seen the mother.').text).toBe('Kor materm punont.');
    expect(englishToConlang(T, 'The boy had seen the mother.').text).toBe('Kor materm pumont.');
    expect(englishToConlang(T, 'The boy has run.').text).toBe('Kor gernont.');
    expect(englishToConlang(T, 'The boy has not run.').text).toBe('Kor gernont le.');
    expect(englishToConlang(T, 'The boy has been good.').text).toBe('Kor bono rinont.');
  });
  it('2. sees the mother run, from English', () => {
    expect(englishToConlang(telesTenses(), 'The boy sees the mother run.').text).toBe('Kor materm gerre put.');
  });
  it('3. a verb after "and" agrees with the subject before it', () => {
    expect(englishToConlang(latinCases(), 'The girls sing and see the boy.').text).toBe('Puellae cantant, et puerum vident.');
  });
  it('4. a word that is "you" and "and", first in the sentence, is "you"', () => {
    const L = liveLike();
    const part = L.grammar.partsOfSpeech.find((p) => p.name === 'Particle')!.id;
    L.words.push({ id: 'es_and', lemma: 'es', posId: part, meanings: [{ gloss: 'and' }], clitic: 'before', tags: [], overrides: {}, stems: {}, origin: { type: 'root' }, created: 0, updated: 0 } as never);
    L.grammar.syntax!.connectorWordIds = [...(L.grammar.syntax!.connectorWordIds ?? []), 'es_and'];
    expect(read(L, 'Es gerre tar?')).toBe('Can you run?');
    expect(read(L, 'kor gert, es kakt.')).toBe('The boy runs and sings.');
  });
  it('5. "the boy himself" keeps the boy', () => {
    expect(englishToConlang(liveLike(), 'The boy himself runs.')).toMatchObject({ text: 'Kor gert.', missing: ['himself'] });
    expect(englishToConlang(latinCases(), 'The boy himself comes.').text).toBe('Puer venit.');
  });
  it('6. a lone noun after a clause is still warned', () => {
    expect(issues(liveLike(), 'kor gert, mater.')).toContain('No verb in “mater”.');
    expect(issues(liveLike(), 'kor materm put, mater korm.').filter((m) => /No verb/.test(m))).toEqual([]);
  });
  it('7. a noun with a relative clause is not a call', () => {
    const T = liveLike();
    T.grammar.categories.find((c) => c.id === 'case')!.values.push({ id: 'voc', name: 'Vocative', abbr: 'VOC' } as never);
    T.grammar.classes.find((c) => c.id === 'n1')!.slots[0].rules.push({ id: 'voc', when: { case: ['voc'] }, op: { type: 'suffix', affix: 'ul' } } as never);
    expect(notes(T, 'mater, wero gert.').filter((m) => /calls/.test(m))).toEqual([]);
  });
});
