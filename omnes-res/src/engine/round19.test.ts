import { describe, it, expect } from 'vitest';
import { liveLike } from './teleslive.fixture';
import { english, englishDo, german, latinCases } from './reallangs.fixture';
import { fixture as latinSmall } from './latin.fixture';
import { checkSentence, englishToConlang, helperFormFor, renderEnglish } from './index';
import type { LanguageDoc, Word } from './types';

const read = (L: LanguageDoc, s: string) => renderEnglish(L, checkSentence(L, s));
const issues = (L: LanguageDoc, s: string) => checkSentence(L, s).issues.filter((i) => i.severity !== 'note').map((i) => i.message);
const word = (id: string, lemma: string, posId: string, gloss: string, extra: Partial<Word> = {}) =>
  ({ id, lemma, posId, meanings: [{ gloss }], tags: [], overrides: {}, stems: {}, origin: { type: 'root' }, created: 0, updated: 0, ...extra }) as Word;

/** A Teles-like language with "nor" (leste), a joined "and" (es) and two adverbs. */
function teles() {
  const L = liveLike();
  const part = L.grammar.partsOfSpeech.find((p) => p.name === 'Particle')!.id;
  const adv = L.grammar.partsOfSpeech.find((p) => p.name === 'Adverb')!.id;
  L.words.push(word('leste', 'leste', part, 'nor'), word('es_and', 'es', part, 'and'), word('kost', 'kost', adv, 'quickly'), word('mol', 'mol', adv, 'well'));
  L.grammar.syntax!.connectorWordIds = [...(L.grammar.syntax!.connectorWordIds ?? []), 'leste', 'es_and'];
  return L;
}

describe('1.14.0', () => {
  it('1. both … and, neither … nor, for nouns and verbs, both ways', { timeout: 20000 }, () => {
    const T = teles();
    expect(read(T, 'ato kor ato mater gert.')).toBe('Both the boy and the mother run.');
    expect(read(T, 'kor es mater es gert.')).toBe('Both the boy and the mother run.');
    expect(read(T, 'leste kor leste mater gert.')).toBe('Neither the boy nor the mother runs.');
    expect(read(T, 'kor leste gert leste kakt.')).toBe('The boy neither runs nor sings.');
    expect(read(T, 'kor gert ato kakt.')).toBe('The boy runs and sings.');
    expect(englishToConlang(T, 'Both the boy and the mother run.').text).toBe('Ato kor ato mater gert.');
    expect(englishToConlang(T, 'The boy neither runs nor sings.').text).toBe('Kor leste gert leste kakt.');
    expect(englishToConlang(T, 'The boy both runs and sings.').text).toBe('Kor ato gert ato kakt.');
  });
  it('2. subject pronouns left out when the setting says so (never by default)', () => {
    const T = teles();
    expect(englishToConlang(T, 'I sing.').text).toBe('E kako.');
    T.grammar.syntax!.subjectPronouns = 'verbShows';
    expect(englishToConlang(T, 'I sing.').text).toBe('Kako.');
    expect(englishToConlang(T, 'You see the boy.').text).toBe('Korm pu.');
    // joined to another, it stays
    expect(englishToConlang(T, 'He and I run.').text).toMatch(/^Is ato e /);
  });
  it('3. "and" between two adverbs, both ways', () => {
    const T = teles();
    expect(read(T, 'kor kost es mol gert.')).toBe('The boy runs quickly and well.');
    expect(englishToConlang(T, 'The boy runs quickly and well.').text).toBe('Kor kost ato mol gert.');
  });
  it('4. a reading with a verb comes first', () => {
    const T = teles();
    T.words.push(word('lartp', 'lart', 'pron', 'that one'));
    expect(read(T, 'mater korm lart.')).toBe('The mother praises the boy.');
  });
  it('5. a "Don\'t use when translating" word leaves a gap (in round12 too)', () => {
    const M = latinSmall();
    M.tags = [...(M.tags ?? []), { id: 'arch', name: 'Archaic', noTranslate: true } as never];
    M.words.find((w) => w.id === 'es')!.tags = ['arch'];
    const t = englishToConlang(M, 'The mother is.');
    expect(t.missing).toContain('be');
    expect(t.notes?.[0]).toMatch(/“es” means “be”, but it’s tagged Archaic, so it’s left out\./);
  });
  it('6. "my friend": the pronoun is the owner, in a language with no cases', () => {
    const E = english();
    const i = E.words.find((w) => /^I$/.test(w.meanings[0]?.gloss ?? ''));
    if (!i) return;
    expect(read(E, 'my boy sees the girl.')).toMatch(/^My boy sees the girl\.$/);
  });
  it('7. adjective endings set by the article, both ways', () => {
    const G = german();
    expect(read(G, 'Der alte Mann sieht das Kind.')).toBe('The old man sees the child.');
    expect(issues(G, 'Der alter Mann kommt.')).toEqual(['After “der” the adjective takes the weak form.']);
    expect(issues(G, 'Ein alter Mann kommt.')).toEqual([]);
    expect(englishToConlang(G, 'The old man sees the child.').text).toBe('Der alte Mann sieht das Kind.');
    expect(englishToConlang(G, 'An old man comes.').text).toBe('Ein alter Mann kommt.');
  });
  it('8. the helper each verb takes where two make the same forms', () => {
    const L = latinSmall();
    const v = L.grammar.partsOfSpeech.find((p) => p.helperForms?.length)!;
    v.helperForms!.push({ ...v.helperForms![0], id: 'hf2', name: 'other helper' });
    const w = L.words.find((x) => x.posId === v.id)!;
    const b = { voice: 'pas', tense: 'prf' };
    expect(helperFormFor(L, w, b)?.id).toBe('hf');
    expect(helperFormFor(L, { ...w, helperIds: ['hf2'] }, b)?.id).toBe('hf2');
  });
  it('9. capitals: a part of speech always written with one, building; reading minds neither', () => {
    const G = german();
    expect(englishToConlang(G, 'The man sees the child.').text).toBe('Der Mann sieht das Kind.');
    expect(read(G, 'der mann sieht das kind.')).toBe('The man sees the child.');
  });
  it('10. "Die Kinder schläft": a warning, without changing the reading or calling a dative wrong', () => {
    const G = german();
    expect(issues(G, 'Die Kinder schläft.')).toEqual(['If “Kinder” is the subject, the verb should be plural.']);
    expect(issues(G, 'Die Kinder schlafen.')).toEqual([]);
    // Latin drops the subject: "Annos regnum tenet" has no such warning
    expect(issues(latinCases(), 'Annos regnum tenet.')).toEqual([]);
  });
  it('11. "Das ist das Haus": That is the house, both ways', () => {
    const G = german();
    expect(read(G, 'Das ist das Haus.')).toBe('That is the house.');
    expect(englishToConlang(G, 'That is the house.').text).toBe('Das ist das Haus.');
    expect(englishToConlang(G, 'The man is the child.').text).toBe('Der Mann ist das Kind.');
    expect(read(englishDo(), 'The boy sees the girl.')).toBe('The boy sees the girl.');
  });
});
