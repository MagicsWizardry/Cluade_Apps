import { describe, it, expect } from 'vitest';
import { liveLike } from './teleslive.fixture';
import { fixture as pronouns } from './pronouns.fixture';
import { latinCases, latin, russian } from './reallangs.fixture';
import { checkSentence, compareEnglish, englishToConlang, generatePairs, linkingOf, renderEnglish } from './index';
import type { LanguageDoc } from './types';

const read = (L: LanguageDoc, s: string) => renderEnglish(L, checkSentence(L, s));
const issues = (L: LanguageDoc, s: string) => checkSentence(L, s).issues.map((i) => i.message);

/** The Teles-like language with "or", "nor" and "but" among its joining words. */
function teles(): LanguageDoc {
  const L = liveLike();
  const part = L.grammar.partsOfSpeech.find((p) => p.name === 'Particle')!.id;
  L.grammar.syntax!.connectorWordIds = [...(L.grammar.syntax!.connectorWordIds ?? []), 'ste', 'leste', 'ser'];
  for (const [id, g] of [['ste', 'or'], ['leste', 'nor'], ['ser', 'but']])
    L.words.push({ id, lemma: id, posId: part, meanings: [{ gloss: g }], tags: [], overrides: {}, stems: {}, origin: { type: 'root' }, created: 0, updated: 0 } as never);
  return L;
}

describe('1.12.0 A1: reading back and comparing', () => {
  it('only wording differences are not flagged', () => {
    expect(compareEnglish('The boy sees the mother.', 'The boy sees the mother.')).toEqual({ lost: [], changed: [], added: [] });
    expect(compareEnglish("Let's run!", 'Let us run!')).toEqual({ lost: [], changed: [], added: [] });
    expect(compareEnglish('The mother that runs sees a boy.', 'The mother who runs sees the boy.')).toEqual({ lost: [], changed: [], added: [] });
    expect(compareEnglish('The boy gives the girl the book.', 'The boy gives the book to the girl.')).toEqual({ lost: [], changed: [], added: [] });
    expect(compareEnglish('There is no boy.', 'There is not a boy.')).toEqual({ lost: [], changed: [], added: [] });
  });
  it('lost and changed words are', () => {
    expect(compareEnglish('When the boy runs, the mother sings.', 'The boy runs, the mother sings.').lost).toEqual(['when']);
    expect(compareEnglish('The boy sees the mother.', 'The boy saw the mother.').changed).toEqual([['sees', 'saw']]);
  });
  it('every translation carries what it lost', () => {
    const t = englishToConlang(pronouns(), 'When the boy runs, the mother sings.');
    expect(t.differences?.lost).toEqual(['when']);
    expect(englishToConlang(pronouns(), 'The boy sees the mother.').differences).toBeUndefined();
  });
});

describe('1.12.0 A2: a sentence check on both sides', () => {
  const L = pronouns();
  it('a clause with no verb is flagged; a dropped subject, a call, a title or a short exclamation is not', () => {
    expect(issues(L, 'kor materm.')).toContain('No verb in “kor materm”.');
    expect(issues(latinCases(), 'Puer puellam.')).toContain('No verb in “Puer puellam”.');
    expect(issues(L, 'gert.')).toEqual([]);
    expect(issues(L, 'kor!')).toEqual([]);
    expect(issues(L, 'Dom')).toEqual([]);
    expect(issues(L, 'kor gert.')).toEqual([]);
  });
  it('English that doesn’t agree, or has no subject, gets a note but is still built', () => {
    expect(englishToConlang(L, 'The boy see the mother.')).toMatchObject({ text: 'Kor materm put.', notes: ['In “The boy see the mother.”, “see” doesn\'t agree with “the boy”; it\'s read as if it did.'] });
    expect(englishToConlang(L, 'The boys sees the mother.').notes?.[0]).toMatch(/doesn't agree/);
    expect(englishToConlang(L, 'Sees the boy.').notes).toEqual(['“Sees the boy.” has no subject; it\'s read as “it …”.']);
    for (const ok of ['The boy and the mother run.', 'I see the boy.', 'You run.', 'The mother is.']) expect(englishToConlang(L, ok).notes).toBeUndefined();
  });
  it('“to be” left out, when the language does that', () => {
    const D = pronouns();
    D.grammar.syntax = { ...D.grammar.syntax!, copulaDrop: 'present' };
    expect(read(D, 'kor bono.')).toBe('The boy is good.');
    expect(issues(D, 'kor bono.')).toEqual([]);
    expect(read(D, 'kor materm.')).toBe('The boy the mother.');
    expect(englishToConlang(D, 'The boy is good.').text).toBe('Kor bono.');
    expect(englishToConlang(D, 'The boy was good.').text).toBe('Kor bono riet.');
    expect(englishToConlang(D, 'The boy is not good.').text).toBe('Kor bono rit le.');
  });
});

describe('1.12.0 A3: nothing goes missing without a word', () => {
  const L = pronouns();
  it('words with no entry are listed', () => {
    expect(englishToConlang(L, 'When the boy runs, the mother sings.').missing).toEqual(['when']);
    expect(englishToConlang(L, 'The boy runs because the mother sings.').missing).toEqual(['because']);
    expect(englishToConlang(L, 'All the boys run.').missing).toEqual(['all']);
  });
  it('an unknown verb still says what is missing', () => {
    expect(englishToConlang(L, 'The boy kicks the mother.')).toMatchObject({ text: '', missing: ['kicks'] });
  });
  it('a list of verbs keeps them all as statements', () => {
    expect(englishToConlang(L, 'The boy runs, sees and sings.').text).toBe('Kor gert, put, ato kakt.');
  });
});

describe('1.12.0 B4: or, neither … nor, not … but', () => {
  const La = latinCases();
  const T = teles();
  it('read by the joining word’s meaning', () => {
    expect(read(La, 'Puer et puella cantant.')).toBe('The boy and the girl sing.');
    expect(read(La, 'Puer aut puella cantat.')).toBe('The boy or the girl sings.');
    expect(read(La, 'Neque puer neque puella cantat.')).toBe('Neither the boy nor the girl sings.');
    expect(read(La, 'Non puer sed puella cantat.')).toBe('Not the boy but the girl sings.');
    expect(read(T, 'kor ste mater gert.')).toBe('The boy or the mother runs.');
    expect(read(T, 'kor leste mater gert.')).toBe('Neither the boy nor the mother runs.');
    expect(read(T, 'kor le ser mater gert.')).toBe('Not the boy but the mother runs.');
  });
  it('built with both nouns and the right word', () => {
    expect(englishToConlang(La, 'The boy or the girl sings.')).toMatchObject({ text: 'Puer aut puella cantat.', missing: [] });
    expect(englishToConlang(La, 'Neither the boy nor the girl sings.')).toMatchObject({ text: 'Neque puer neque puella cantat.', missing: [] });
    expect(englishToConlang(La, 'Not the boy but the girl sings.')).toMatchObject({ text: 'Non puer sed puella cantat.', missing: [] });
    expect(englishToConlang(T, 'The boy or the mother runs.')).toMatchObject({ text: 'Kor ste mater gert.', missing: [] });
    expect(englishToConlang(T, 'Neither the boy nor the mother runs.').readBack).toBe('Neither the boy nor the mother runs.');
  });
  it('a missing word for “or” is listed', () => {
    expect(englishToConlang(pronouns(), 'The boy or the mother runs.').missing).toContain('or');
  });
});

describe('1.12.0 B5: says / thinks that X is good', () => {
  const La = latinCases();
  it('keeps the adjective both ways', () => {
    expect(read(La, 'Mater putat filium bonum esse.')).toBe('The mother thinks that the son is good.');
    expect(englishToConlang(La, 'The mother thinks that the son is good.')).toMatchObject({ text: 'Mater filium bonum esse putat.', missing: [] });
    expect(englishToConlang(La, 'The boy says that the girl is good.')).toMatchObject({ text: 'Puer puellam bonam esse dicit.', missing: [] });
  });
});

describe('1.12.0 B6: a form that fits two cases', () => {
  const La = latinCases();
  it('is read as the case the verb or preposition wants', () => {
    expect(read(La, 'Milites gladiis pugnant.')).toBe('The soldiers fight with the swords.');
    expect(read(La, 'Puer puellae librum dat.')).toBe('The boy gives the book to the girl.');
    expect(read(La, 'Cum amico ambulo.')).toBe('I walk with the friend.');
    expect(issues(La, 'Cum amicum ambulo.')).toContain('“cum” has no noun in the ablative after it.');
  });
});

describe('1.12.0 B7: become, remain, make someone something', () => {
  const La = latinCases();
  it('found from the meaning, with a setting to change it', () => {
    expect(linkingOf(La.words.find((w) => w.id === 'maneo')!)).toBe('subject');
    expect(linkingOf(La.words.find((w) => w.id === 'facio')!)).toBe('object');
    expect(linkingOf({ ...La.words.find((w) => w.id === 'facio')!, linking: 'none' })).toBeUndefined();
  });
  it('take a second noun without a warning', () => {
    expect(read(La, 'Marcus rex manet.')).toBe('Marcus remains a king.');
    expect(issues(La, 'Marcus rex manet.')).toEqual([]);
    expect(read(La, 'Romani Marcum consulem fecerunt.')).toBe('The Romans have made Marcus a consul.');
    expect(issues(La, 'Romani Marcum consulem fecerunt.')).toEqual([]);
    expect(read(La, 'Rex eram.')).toBe('I was a king.');
  });
  it('and are built that way', () => {
    expect(englishToConlang(La, 'Marcus remains king.').text).toBe('Marcus rex manet.');
    expect(englishToConlang(La, 'The Romans made Marcus consul.').text).toMatch(/^Romani marcum consulem /);
    // the plain past builds the perfect when there's a perfect and an imperfect
    expect(englishToConlang(La, 'I was king.').text).toBe('Rex fui.');
  });
});

describe('1.12.0 B8–B10: this / that, lists, relative clauses', () => {
  const La = latinCases();
  it('this / that between a preposition and its noun', () => {
    expect(read(La, 'Ex eo oppido venit.')).toBe('It comes from that town.');
    expect(issues(La, 'Ex eo oppido venit.')).toEqual([]);
  });
  it('a list with commas and no “and”', () => {
    expect(read(La, 'Puellae lingua, institutis, legibus differunt.')).toBe('The girls differ with the language, the customs and the laws.');
    expect(issues(La, 'Puellae lingua, institutis, legibus differunt.')).toEqual([]);
  });
  it('a genitive relative, and one with no noun before it', () => {
    expect(read(La, 'Partes sunt, quarum unam incolunt Belgae.')).toBe('The parts one of which the Belgians inhabit are.');
    expect(read(La, 'Qui cantat, bonus est.')).toBe('He who sings is good.');
    expect(read(La, 'Qui cantant, boni sunt.')).toBe('Those who sing are good.');
    expect(englishToConlang(La, 'He who sings is good.').text).toBe('Qui cantat, bonus est.');
  });
});

describe('1.12.0 B11–B12: clauses inside clauses, words far apart', () => {
  const La = latinCases();
  it('an accusative + infinitive inside a “when” clause', () => {
    expect(read(La, 'Cum puer dicit puellam venire, mater cantat.')).toBe('When the boy says that the girl comes, the mother sings.');
  });
  it('“can” inside a relative clause', () => {
    const T = teles();
    expect(read(T, 'kor, wero gerre tart, bono rit.')).toBe('The boy who can run is good.');
    expect(englishToConlang(T, 'The boy who can run is good.')).toMatchObject({ text: 'Kor, wero gerre tart, bono rit.', missing: [] });
  });
  it('an adjective far from its noun', () => {
    expect(read(La, 'Puellam mater videt bonam.')).toBe('The mother sees the good girl.');
    expect(read(La, 'Eorum bonum regem miles videt.')).toBe('The soldier sees the good king of those.');
  });
});

describe('1.12.0: there is', () => {
  const T = teles();
  it('as a question, and with “no”', () => {
    expect(englishToConlang(T, 'Is there a boy in the house?')).toMatchObject({ text: 'Rit domeb kor?', missing: [], readBack: 'Is there a boy in the house?' });
    expect(englishToConlang(T, 'There is no boy in the house.')).toMatchObject({ text: 'Rit le domeb kor.', missing: [], readBack: 'There is no boy in the house.' });
  });
});

describe('1.12.0: practice sentences and real languages stay clean', () => {
  it('400 Teles-like practice sentences have no errors', () => {
    const L = teles();
    const pairs = generatePairs(L, { count: 400, seed: 5 } as never);
    expect(pairs.filter((p) => checkSentence(L, p.conlang.replace(/[“”]/g, '')).issues.some((i) => i.severity === 'error'))).toEqual([]);
  }, 120000);
  it('the earlier real-language sentences read the same', () => {
    expect(read(latin(), 'Puer puellam videt.')).toBe('The boy sees the girl.');
    expect(read(russian(), 'мальчик видит девочку.')).toBe('The boy sees the girl.');
  });
});

describe('1.12.0, after testing on Teles and real languages', () => {
  /** the Teles-like language with a vocative (-ul) */
  const withVoc = () => {
    const L = teles();
    L.grammar.categories.find((c) => c.id === 'case')!.values.push({ id: 'voc', name: 'Vocative', abbr: 'VOC' } as never);
    L.grammar.classes.find((c) => c.id === 'n1')!.slots[0].rules.push({ id: 'voc', when: { case: ['voc'] }, op: { type: 'suffix', affix: 'ul' } } as never);
    return L;
  };
  const La = latinCases();
  it('1. calling someone before a sentence: no warning, “Boy, …”', () => {
    const V = withVoc();
    expect(read(V, 'korul, mater gert.')).toBe('Boy, the mother runs.');
    expect(issues(V, 'korul, mater gert.')).toEqual([]);
    expect(read(V, 'korul ato materul, geri!')).toMatch(/^Boy and mother, /);
    expect(issues(V, 'korul ato materul, geri!')).toEqual([]);
    expect(read(La, 'Puella, puer cantat.')).toBe('Girl, the boy sings.');
    expect(issues(La, 'Puella, puer cantat.')).toEqual([]);
  });
  it('2. “and” after an adjective keeps one clause', () => {
    const T = teles();
    expect(read(T, 'kor materm bonam ato domm put.')).toBe('The boy sees the good mother and the house.');
    expect(issues(T, 'kor materm bonam ato domm put.')).toEqual([]);
    expect(read(T, 'kor bono ato mater bona gert.')).toBe('The good boy and the good mother run.');
    expect(englishToConlang(T, 'The boy sees the good mother and the house.').readBack).toBe('The boy sees the good mother and the house.');
  });
  it('3. no false “no verb”: a subject cut off, a comparison, a shared verb, a word said twice', () => {
    const T = teles();
    expect(read(T, 'kor, matere laritae, kakt.')).toBe('The mother having been praised, the boy sings.');
    expect(issues(T, 'kor, matere laritae, kakt.')).toEqual([]);
    expect(read(La, 'Mons altior est quam collis.')).toBe('The mountain is higher than the hill.');
    expect(issues(La, 'Mons altior est quam collis.')).toEqual([]);
    expect(issues(La, 'Mater bona est et puer bonus.')).toEqual([]);
    expect(issues(T, 'kor, kor gert.').filter((m) => /No verb/.test(m))).toEqual([]);
  });
  it('4. a comma list needs a plural verb, and takes one', () => {
    expect(read(La, 'Puella, puer cantant.')).toBe('The girl and the boy sing.');
    expect(read(La, 'Puer, puella et mater cantant.')).toBe('The boy, the girl and the mother sing.');
    expect(read(teles(), 'kor, mater ato pater gert.')).toBe('The boy, the mother and the father run.');
  });
  it('5. lists of three from English keep every noun', () => {
    const T = teles();
    expect(englishToConlang(T, 'The boy, the mother and the father run.')).toMatchObject({ text: 'Kor ato mater ato pater gert.', missing: [] });
    expect(englishToConlang(T, 'The boy sees the mother, the father and the house.')).toMatchObject({ text: 'Kor materm ato paterm ato domm put.', missing: [] });
  });
  it('6. an adjective that agrees with a noun goes with it', () => {
    expect(read(La, 'Animalia magna videmus.')).toBe('We see the great animals.');
    expect(read(La, 'Duae naves veniunt.')).toBe('The two ships come.');
    expect(read(La, 'Spes victoriae manet.')).toBe('The hope of the victory remains.');
    expect(read(La, 'Partes sunt, quarum unam incolunt Belgae.')).toBe('The parts one of which the Belgians inhabit are.');
  });
  it('7. “able” isn’t missing when “can” said it', () => {
    const T = teles();
    for (const e of ['The boy will be able to run.', 'The boy is able to run.', 'The boy was able to run.']) expect(englishToConlang(T, e).missing).toEqual(/will/.test(e) ? ['will'] : []);
  });
});
