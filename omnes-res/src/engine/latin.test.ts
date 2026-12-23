import { describe, it, expect } from 'vitest';
import { fixture } from './latin.fixture';
import { checkEnglish, checkSentence, englishToConlang, lemmaContext, paradigm, renderEnglish, spell } from './index';

const L = fixture();
const ctx = lemmaContext(L);
const cells = (id: string) => paradigm(L, ctx.byId.get(id)!, ctx);
const errors = (s: string) => checkSentence(L, s).issues.filter((i) => i.severity === 'error');
const en = (s: string) => renderEnglish(L, checkSentence(L, s));
const diff = (s: string, e: string) => checkEnglish(L, checkSentence(L, s), e).map((i) => i.message);

describe('helper-verb forms', () => {
  it('show in the forms table as two words, with the other genders', () => {
    const c = cells('lar').find((x) => x.key === 'mood=ind|number=sg|person=3|tense=prf|voice=pas')!;
    expect(spell(c.helper!.ipa, L.orthography)).toBe('ladaro est');
    expect(c.helper!.otherGenders.map((x) => spell(x, L.orthography))).toEqual(['ladara']);
    expect(spell(cells('lar').find((x) => x.key === 'mood=ind|number=pl|person=1|tense=prf|voice=pas')!.helper!.ipa, L.orthography)).toBe('ladaros es');
  });
  it('read as one verb, the helper before or after or a word away', () => {
    for (const s of ['mater ladara est.', 'mater est ladara.', 'ladara mater est.']) {
      const r = checkSentence(L, s);
      expect(r.issues.filter((i) => i.severity !== 'note')).toEqual([]);
      expect(r.links.filter((l) => l.type === 'auxiliary')).toHaveLength(1);
      expect(renderEnglish(L, r)).toBe('The mother has been praised.');
    }
  });
  it('flag a participle that does not agree with the subject', () => {
    expect(errors('mater ladaro est.')).toEqual([expect.objectContaining({ message: 'The participle should agree with the subject in gender.', suggestion: 'ladara' })]);
  });
  it('are built from English and checked against it', () => {
    expect(englishToConlang(L, 'The mother has been praised.').text).toBe('Mater ladara est.');
    expect(diff('mater ladara est.', 'The mother has been praised.')).toEqual([]);
    expect(diff('mater ladara est.', 'The mother praised.')[0]).toMatch(/active.*passive/);
  });
});

describe('deponent verbs', () => {
  it('have passive endings and active meaning', () => {
    expect(en('mater loktur.')).toBe('The mother speaks.');
    expect(diff('mater loktur.', 'The mother speaks.')).toEqual([]);
    expect(diff('mater loktur.', 'The mother is spoken.')).toEqual(['Your English is passive (“is spoken”), but “loktur” is active.']);
    expect(englishToConlang(L, 'The mother speaks.').text).toBe('Mater loktur.');
    expect(en('pater lartur.')).toBe('The father is praised.');
  });
  it('can be deponent in some tenses only', () => {
    const M = fixture();
    M.words.find((w) => w.id === 'lok')!.deponent = { tense: 'tense', values: ['pst'] };
    expect(renderEnglish(M, checkSentence(M, 'mater loktur.'))).toBe('The mother is spoken.');
  });
});

describe('gerund, gerundive and supine', () => {
  it('are made for every verb, only in their cases', () => {
    const ger = cells('lar~ger');
    expect(ger.filter((c) => !c.form.missing).map((c) => spell(c.form.ipa, L.orthography))).toEqual(['larandm', 'larandm', 'larandi', 'larandi', 'larande', 'larande']);
    expect(ger.find((c) => c.key === 'case=nom|number=sg')!.form.gap).toBe('The gerund has no nominative form.');
    expect(cells('spek~sup').filter((c) => !c.form.missing).map((c) => spell(c.form.ipa, L.orthography))).toEqual(['spektum', 'spektum', 'spektue', 'spektue']);
  });
  it('read as English', () => {
    expect(en('pater lart larande.')).toBe('The father praises by praising.');
    expect(en('mater venet spektum.')).toBe('The mother came to watch.');
    expect(checkSentence(L, 'mater venet spektum.').links).toContainEqual({ from: 2, to: 1, type: 'complement' });
  });
});

describe('impersonal verbs', () => {
  it('have only the 3rd person singular and need no subject', () => {
    expect(cells('pluv').every((c) => !c.key.includes('person=') || (c.key.includes('person=3') && c.key.includes('number=sg')))).toBe(true);
    expect(cells('pluv').some((c) => c.key.includes('person=1'))).toBe(false);
    expect(checkSentence(L, 'pluvt.').issues).toEqual([]);
    expect(en('pluvt.')).toBe('It rains.');
    expect(diff('pluvt.', 'It rains.')).toEqual([]);
  });
  it('link the person affected, in its own case', () => {
    const r = checkSentence(L, 'pateri likt.');
    expect(r.issues).toEqual([]);
    expect(r.links).toContainEqual({ from: 0, to: 1, type: 'indirect' });
    expect(renderEnglish(L, r)).toBe('It allows for the father.');
  });
});

describe('obligation', () => {
  it('reads a gerundive with “to be” as “has to”, with the agent in its own case', () => {
    const r = checkSentence(L, 'pateri lib legendo est.');
    expect(r.issues).toEqual([]);
    expect(r.links).toContainEqual({ from: 0, to: 2, type: 'agent' });
    expect(renderEnglish(L, r)).toBe('The father has to read the book.');
    expect(en('urb legenda est.')).toBe('The city has to be read.');
  });
  it('is checked against English for its verb and nouns only', () => {
    expect(diff('pateri lib legendo est.', 'The father has to read the book.')).toEqual([]);
    expect(diff('pateri lib legendo est.', 'The father must read the book.')).toEqual([]);
    expect(diff('pateri lib legendo est.', 'The father has to praise the book.')[0]).toMatch(/means “read”/);
    expect(diff('urb legenda est.', 'The city must be read.')).toEqual([]);
    expect(diff('urb legenda est.', 'The city has to be read.')).toEqual([]);
  });
  it('flags a gerundive that does not agree with what has to be done', () => {
    expect(errors('urb legendo est.')).toEqual([expect.objectContaining({ message: 'The gerundive should agree with the subject in gender.', suggestion: 'legenda' })]);
  });
});
