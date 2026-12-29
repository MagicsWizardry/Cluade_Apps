import { describe, expect, it } from 'vitest';
import { readEnglishOld, englishToConlang } from '../src/engine';
import { readBest } from '../src/english/best';
import { buildBoth, buildNew, buildOld, right } from '../src/english/choose';
import { englishFrom } from '../src/english/load-node';
import { compareRoles, parseEnglish, rolesOf, sayRole } from '../src/english/roles';
import { tokenize } from '../src/english/tokenize';
import { lab } from '../src/lab';
// @ts-expect-error plain JavaScript
import { hookReader } from '../tools/hook.mjs';
import { madeUp } from './lang';

const english = englishFrom(new URL('../model', import.meta.url).pathname);
const T = madeUp();
const T2 = madeUp();
const news = (s: string, l = T2) => { const b = buildNew(l, s, english); return [b.text, b.readBack, b.missing]; };

describe('the parser', () => {
  it('cuts English up as it was taught to', () => {
    expect(tokenize("The boy's house isn't good, is it?").map((t) => t.text)).toEqual(['The', 'boy', "'s", 'house', 'is', "n't", 'good', ',', 'is', 'it', '?']);
  });
  it('says what each word is and what it hangs on', () => {
    const p = parseEnglish(english, 'The old king gave the boy a sword.');
    const of = (w: string) => { const x = p.find((y) => y.text === w)!; return [x.tag, x.dep, p[x.head].text]; };
    expect(of('king')).toEqual(['NN', 'nsubj', 'gave']);
    expect(of('boy')).toEqual(['NN', 'dative', 'gave']);
    expect(of('sword')).toEqual(['NN', 'dobj', 'gave']);
  });
  it('gives the same answer twice', () => expect(parseEnglish(english, 'The boy ran home.')).toEqual(parseEnglish(english, 'The boy ran home.')));
});

describe('sentences the old reader got wrong', () => {
  it.each([
    ['The boy was sure he saw the king.', 'The boy was sure that he saw the king.'],
    ['Fear took the boy.', 'The fear took the boy.'],
    ['The boy walked in.', 'The boy walked in.'],
    ['The boy stood there watching.', 'Watching, the boy stood there.'],
    ['As the boy ran the house behind him fell.', 'The house fell behind him, as the boy ran.'],
  ])('%s', (s, back) => {
    expect(news(s).slice(1)).toEqual([back, []]);
    expect(buildOld(T, s).differences).toBeDefined();
    expect(buildBoth(T, T2, s, english).pick).toBe('new');
  });
  it('the ones it got right stay as they were', () => {
    for (const s of ['The boy saw the house the girl loved.', 'The boy has great power.', 'The poor boy came.', 'The boy sees the girl.', 'If the boy came, the girl would sing.']) {
      const b = buildBoth(T, T2, s, english, undefined, true);
      expect([s, right(b.old), b.pick]).toEqual([s, true, 'old']);
      expect(news(s)[0]).toBe(b.old.built.text);
    }
  });
});

describe('the reader alone', () => {
  it.each([
    ['The boy who saw the girl ran.', 'Kor, wero tirm puat, gerat.'],
    ['When she saw the river the boy sang.', 'Kand as rivm puat, kor kakat.'],
    ['The king ordered the soldiers to stand and the envoys to run.', 'Mon drokesm stare ato leoresm gerre iubat.'],
    ['Neither the boy who sings nor the girl runs.', 'Leste kor, wero kakt, leste tir gert.'],
    ['I see the house of the boy and the mother.', 'E domm korp ato materp puo.'],
    ['The boy has more swords than the king has.', 'Kor skelesm multomshi mon kwam habt.'],
    ['The boy runs quickly and well.', 'Kor kosto ato mol gert.'],
    ['The boy sees the girl, the king the city and the mountain.', 'Kor tirm put, mon tolarm ato gorunm.'],
    ['The boy, the mother and the father run.', 'Kor ato mater ato pater gernt.'],
    ['The girl sings.', 'Tir kakt.'],
  ])('%s', (s, text) => expect(news(s).slice(0, 3)).toEqual([text, expect.any(String), []]));

  it('names what it can\'t say', () => {
    expect(news('The boy sees the zebra.')[2]).toEqual(['zebra']);
    expect(news('The boy came from under the house.')[2]).toEqual(['from']);
    expect(news('No, the boy ran.')[2]).toEqual(['no']);
    expect(news('The boy sees the girl because.')[2]).toContain('because');
  });
  it('every word is used, said or listed', () => {
    for (const s of ['The boy ran and the girl sang when the king came.', 'Perhaps the boy, who sang, ran to the old zorp quickly.', 'The house and in the river the king and sees.']) {
      const r = readBest(T2, s, english);
      const heard = JSON.stringify(r.clauses).toLowerCase();
      // (an adverb is there by its word's id only)
      const has = (w: string) => heard.includes(w) || T2.words.some((x) => x.meanings.some((m) => m.gloss === w) && r.clauses.some((c) => c.adverbs?.includes(x.id)));
      for (const w of s.toLowerCase().match(/[a-z]+/g)!) if (!/^(the|and|who|to)$/.test(w)) expect([s, w, has(w) || r.left.includes(w)]).toEqual([s, w, true]);
    }
  });
  it('the dictionary has the last word: a verb there is not read as a noun', () => {
    const r = readBest(T2, 'The soldiers flee.', english);
    expect(r.clauses[0].verb?.wordIds).toEqual([T2.words.find((w) => w.lemma === 'fug')!.id]);
  });
  it('goes by the settings: another word order, the same reading', () => {
    const S = madeUp((l) => { l.grammar.syntax!.wordOrder = 'SVO'; });
    expect(news('The boy saw the king.', S)[0]).toBe('Kor puat monm.');
    expect(news('Fear took the boy.', S)[0]).toBe('Fub kapat korm.');
  });
});

describe('who does what', () => {
  const diff = (a: string, b: string) => { const d = compareRoles(rolesOf(parseEnglish(english, a)), rolesOf(parseEnglish(english, b))); return [d.lost.map(sayRole), d.added.map(sayRole)]; };
  it('sees that they changed places, with the same words', () => expect(diff('The boy saw the king.', 'The king saw the boy.')[0].length).toBeGreaterThan(0));
  it('has nothing against another order', () => expect(diff('He gave the book to the girl.', 'He gave the girl the book.')).toEqual([[], []]));
});

describe('beside the old engine', () => {
  it('mode "old" is the old engine, and nothing stays switched', () => {
    const l = lab(T, 'old', english);
    for (const s of ['Fear took the boy.', 'The boy sees the girl.']) expect(l.englishToConlang(s)).toEqual(englishToConlang(madeUp(), s));
    lab(T, 'new', english).englishToConlang('Fear took the boy.');
    expect(englishToConlang(madeUp(), 'Fear took the boy.').text).toBe(l.englishToConlang('Fear took the boy.').text);
    expect(readEnglishOld(T, 'The boy sees the girl.')[0].nouns).toHaveLength(2);
  });
  it('the same kind of answers', () => {
    const both = lab(T, 'both', english), old = lab(T, 'old', english);
    const s = 'The boy sees the girl. Fear took the king.';
    const a = both.buildPassage(s), b = old.buildPassage(s);
    expect(a).toHaveLength(2);
    expect(a.map((x) => Object.keys(x).sort())).toEqual(b.map((x) => Object.keys(x).sort()));
    expect(a[0].built.text).toBe(b[0].built.text);
    expect(a[1].built.text).toBe('Fub monm kapat.');
    expect(both.renderEnglish(both.checkSentence('Kor tirm put.'))).toBe('The boy sees the girl.');
  });
  it('says so when the old engine no longer fits the switch', () => expect(() => hookReader('export function readEnglishAnew(')).toThrow(/hook\.mjs/));
});
