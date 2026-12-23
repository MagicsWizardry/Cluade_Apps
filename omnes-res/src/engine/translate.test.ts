import { describe, it, expect } from 'vitest';
import { fixture } from './translate.fixture';
import { checkEnglish, checkSentence, englishToConlang, englishVerb, inflect, intentionKey, readEnglish, renderEnglish, spell, verbFeatures } from './index';

const L = fixture();
const f = (id: string, b: Record<string, string>) => spell(inflect(L, L.words.find((w) => w.id === id)!, b).ipa, L.orthography);
const V = (id: string, tense: string, number = 'sg') => f(id, { mood: 'ind', voice: 'act', tense, person: '3', number });
const people = f('pipl', { case: 'nom', number: 'pl' });
const inBuilding = f('vek', { case: 'loc', number: 'sg' });
const toBuilding = f('vek', { case: 'acc', number: 'sg' });
const walking = `${people} ${inBuilding} ${V('ast', 'ipf', 'pl')}.`;
const messages = (s: string, e: string) => checkEnglish(L, checkSentence(L, s), e).map((i) => i.message);

describe('conlang → English', () => {
  it('reads the imperfect as “was/were -ing” and the locative as “in”', () => {
    expect(walking).toBe('piples vekbon astobt.');
    const r = checkSentence(L, walking);
    expect(r.issues.filter((i) => i.severity !== 'note')).toEqual([]);
    expect(r.links).toContainEqual({ from: 1, to: 2, type: 'oblique' });
    expect(renderEnglish(L, r)).toBe('The people were walking in the building.');
  });
  it('reads the accusative after a verb of no object as “to”', () => {
    const r = checkSentence(L, `${people} ${toBuilding} ${V('ast', 'prs', 'pl')}.`);
    expect(r.issues.some((i) => /taking no object/.test(i.message))).toBe(false);
    expect(renderEnglish(L, r)).toBe('The people walk to the building.');
  });
  it('uses the author’s own preposition for a case', () => {
    const M = fixture();
    M.grammar.categories.find((c) => c.id === 'case')!.values.find((v) => v.id === 'loc')!.english = { prep: 'inside' };
    expect(renderEnglish(M, checkSentence(M, walking))).toBe('The people were walking inside the building.');
  });
  it('uses the author’s own meaning for a tense', () => {
    const M = fixture();
    M.grammar.categories.find((c) => c.id === 'tense')!.values.find((v) => v.id === 'ipf')!.english = { means: 'past' };
    expect(renderEnglish(M, checkSentence(M, walking))).toBe('The people walked in the building.');
  });
  it('renders subject, object and past tense', () => {
    expect(renderEnglish(L, checkSentence(L, `pater materm ${V('lar', 'pst')}.`))).toBe('The father praised the mother.');
  });
});

describe('irregular English', () => {
  const perfect = { tense: 'present', aspect: 'perfect', mood: 'indicative', voice: 'active', person: 3, plural: false } as const;
  it('uses the built-in table', () => {
    expect(englishVerb('sing', perfect).words.join(' ')).toBe('has sung');
    expect(englishVerb('sing', { ...perfect, tense: 'past', aspect: 'simple' }).words.join(' ')).toBe('sang');
    expect(englishVerb('walk', { ...perfect, tense: 'past', aspect: 'progressive', plural: true }).words.join(' ')).toBe('were walking');
  });
  it('lets a word set its own forms', () => {
    const w = { ...L.words.find((x) => x.id === 'kan')!, english: { past: 'chanted', pastParticiple: 'chanted' } };
    expect(englishVerb('sing', perfect, w).words.join(' ')).toBe('has chanted');
  });
  it('reads irregular English back to the dictionary word', () => {
    const [c] = readEnglish(L, 'The mother has sung.');
    expect(c.verb?.wordIds).toContain('kan');
    expect(c.verb?.features.aspect).toBe('perfect');
  });
  it('knows what the fixture tenses mean', () => {
    expect(verbFeatures(L, { tense: 'ipf', mood: 'ind', voice: 'act' })).toMatchObject({ tense: 'past', aspect: 'progressive' });
  });
});

describe('English intention check', () => {
  it('passes English that means the same, whatever the wording', () => {
    expect(messages(walking, 'People were walking in the building.')).toEqual([]);
    expect(messages(walking, 'the people were walking in the building')).toEqual([]);
    expect(messages(walking, 'In the building, people were walking.')).toEqual([]);
  });
  it('names a different place relation', () => {
    expect(messages(walking, 'People were walking to the building.')).toEqual(['Your English says “to the building”, but “vekbon” is locative (“in”).']);
  });
  it('names a different tense', () => {
    expect(messages(walking, 'People are walking in the building.')[0]).toMatch(/present.*past/);
  });
  it('tells walked, was walking and has walked apart', () => {
    expect(messages(walking, 'People walked in the building.')).toEqual(['Your English is not ongoing (“walked”), but “astobt” is imperfect (“were walking”).']);
    expect(messages(walking, 'People have walked in the building.')[0]).toMatch(/Your English is perfect \(“have walked”\), but “astobt” is imperfect/);
    const perfect = `${people} ${inBuilding} ${V('ast', 'prf', 'pl')}.`;
    expect(renderEnglish(L, checkSentence(L, perfect))).toBe('The people have walked in the building.');
    expect(messages(perfect, 'People have walked in the building.')).toEqual([]);
    expect(messages(perfect, 'People were walking in the building.').join(' ')).toMatch(/perfect \(“have walked”\)/);
  });
  it('leaves walked vs was walking alone in a language with one plain past', () => {
    const M = fixture();
    const t = M.grammar.categories.find((c) => c.id === 'tense')!;
    t.values = t.values.filter((v) => v.id !== 'ipf');
    const s = `pater materm ${V('lar', 'pst')}.`;
    expect(checkEnglish(M, checkSentence(M, s), 'The father was praising the mother.')).toEqual([]);
  });
  it('names a different word, role and number', () => {
    const s = `pater materm ${V('lar', 'pst')}.`;
    expect(messages(s, 'The father feared the mother.')[0]).toMatch(/“feared”.*means “praise”/);
    expect(messages(s, 'The mother praised the father.')).toHaveLength(2);
    expect(messages(s, 'The fathers praised the mother.')[0]).toMatch(/plural.*singular/);
  });
  it('skips English it cannot read', () => {
    expect(messages(walking, 'Zorbly flimmed.')).toEqual([]);
  });
  it('keys an override to both sides', () => {
    const k = intentionKey(walking, 'People were walking to the building.', 'rel:1');
    expect(k).not.toBe(intentionKey(walking, 'People walked to the building.', 'rel:1'));
  });
});

describe('English → conlang', () => {
  it('builds the sentence from plain English', () => {
    expect(englishToConlang(L, 'People were walking in the building.').text).toBe('Piples vekbon astobt.');
    expect(englishToConlang(L, 'The father praised the mother.').text).toBe('Pater materm larat.');
    expect(englishToConlang(L, 'The people walk to the house.').text).toBe('Piples domm astt.');
  });
  it('names the English words it has no word for', () => {
    expect(englishToConlang(L, 'The dragon praised the mother.').missing).toContain('dragon');
  });
});
