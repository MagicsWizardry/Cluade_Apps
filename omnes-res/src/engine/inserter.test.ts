// An "inserter" language: endings go in before the stem's last vowel, led by a
// gendered vowel ({X}); a noun's gender is fixed by its base vowel (the last vowel
// of the dictionary form, {V}); the declension is picked by syllable count.
import { describe, it, expect } from 'vitest';
import {
  inflect, paradigm, spell, read, fixedInfo, wordClass, checkSentence, glossText, completeBundle, type Bundle,
} from './index';
import { inserter, CASES, CASE_ABBR } from './inserter.fixture';

const L = inserter();
const word = (id: string) => L.words.find((x) => x.id === id)!;
const form = (id: string, b: Bundle) => {
  const r = inflect(L, word(id), b);
  expect(r.errors).toEqual([]);
  const s = spell(r.ipa, L.orthography);
  return s[0].toUpperCase() + s.slice(1);
};
const table = (id: string) =>
  Object.fromEntries(CASES.map((c) => [CASE_ABBR[c], `${form(id, { case: c, number: 'sg' })} / ${form(id, { case: c, number: 'pl' })}`]));

describe('inserter declensions', () => {
  it('finds the base vowel and the gender from it', () => {
    expect(fixedInfo(L, word('brun'))).toEqual([{ categoryId: 'gender', valueId: 'f', source: 'key', vowel: 'u' }]);
    expect(fixedInfo(L, word('tulpe'))[0]).toMatchObject({ valueId: 'n', vowel: 'e' });
    // au is one vowel, so Kirau's base vowel is au (masculine), not u (feminine).
    expect(fixedInfo(L, word('kirau'))[0]).toMatchObject({ valueId: 'm', vowel: 'au' });
  });

  it('picks the declension by syllable count', () => {
    expect(wordClass(L, word('brun'))?.id).toBe('d1');
    expect(wordClass(L, word('tulpe'))?.id).toBe('d2');
    expect(wordClass(L, word('kirau'))?.id).toBe('d2'); // ki-rau: au counts once
    expect(wordClass(L, word('morasen'))?.id).toBe('d3');
    expect(wordClass(L, { ...word('morasen'), classId: 'd1' })?.id).toBe('d1'); // a word's own class wins
  });

  it('declines Brun (feminine, 1st) as written', () => {
    expect(table('brun')).toEqual({
      NOM: 'Bran / Branun', ACC: 'Brasun / Brastun', GEN: 'Brapun / Braplun', ABL: 'Bramun / Bramyun',
      DAT: 'Bradun / Bradyun', INS: 'Bratun / Bratzun', LOC: 'Brabun / Brabrun', VOC: 'Brun / Brukun',
    });
  });

  it('declines Tulpe (neuter, 2nd) as written', () => {
    expect(table('tulpe')).toEqual({
      NOM: 'Tulpae / Tulpaene', ACC: 'Tulpaese / Tulpaeste', GEN: 'Tulpaepe / Tulpaeple', ABL: 'Tulpaeme / Tulpaemye',
      DAT: 'Tulpaede / Tulpaedye', INS: 'Tulpaete / Tulpaetze', LOC: 'Tulpaebe / Tulpaebre', VOC: 'Tulpe / Tulpeke',
    });
  });

  it('has 16 forms per noun, each carrying its gender', () => {
    const p = paradigm(L, word('brun'));
    expect(p).toHaveLength(16);
    expect(p.every((c) => c.bundle.gender === 'f' && !c.key.includes('gender'))).toBe(true);
  });

  it('lets a word override its gender, which also changes the gendered vowel', () => {
    const masc = { ...word('brun'), fixed: { gender: 'm' } };
    expect(fixedInfo(L, masc)[0]).toMatchObject({ valueId: 'm', source: 'word' });
    expect(spell(inflect(L, masc, { case: 'acc', number: 'sg' }).ipa, L.orthography)).toBe('brisun');
    // The base vowel stays the dictionary form's: vocative plural is still Brukun.
    expect(spell(inflect(L, masc, { case: 'voc', number: 'pl' }).ipa, L.orthography)).toBe('brukun');
  });

  it('reports a missing gendered vowel instead of guessing', () => {
    const noGender = { ...word('brun'), lemma: read('Brn', L.orthography).ipa };
    expect(inflect(L, noGender, { case: 'acc', number: 'sg' }).errors.length).toBeGreaterThan(0);
  });

  it('adjectives take the gender of their noun', () => {
    expect(completeBundle(L, word('brun'), { case: 'nom', number: 'sg' }).gender).toBe('f');
    expect(form('gron', { gender: 'f', case: 'acc', number: 'sg' })).toBe('Grason');
    expect(form('gron', { gender: 'n', case: 'nom', number: 'sg' })).toBe('Gren');
  });

  it('reads the forms back and checks adjective agreement', () => {
    const t = glossText(L, 'Brasun Tulpaeste');
    expect(t.map((x) => x.readings[0]?.bundle)).toEqual([
      { gender: 'f', case: 'acc', number: 'sg' },
      { gender: 'n', case: 'acc', number: 'pl' },
    ]);
    const bad = checkSentence(L, 'Bran Grin vel.').issues.find((i) => /adjective should agree/.test(i.message));
    expect(bad?.suggestion).toBe('gran');
    expect(checkSentence(L, 'Bran Gran vel.').issues.some((i) => /adjective should agree/.test(i.message))).toBe(false);
  });
});
