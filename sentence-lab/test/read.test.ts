import { describe, expect, it } from 'vitest';
import { checkPassage, checkSentence, checkSentenceOld, leftOutWords, renderEnglish, withSentences, type CheckResult, type LanguageDoc } from '../src/engine';
import { readBoth, readNew, settle } from '../src/reading/read';
import { madeUp } from './lang';

const T = madeUp();
const how = { new: readNew, both: readBoth };
const read = (s: string, mode: keyof typeof how = 'both', l: LanguageDoc = T, picks: Record<number, number> = {}) => withSentences({ read: how[mode], settle: (l2, _t, r, c, said) => settle(l2, r, c, said) }, () => checkSentence(l, s, picks));
const english = (s: string, mode: keyof typeof how = 'both', l = T) => { const r = read(s, mode, l); return renderEnglish(l, r); };
const links = (r: CheckResult) => r.links.map((l) => `${r.tokens[l.from]?.text} ${r.tokens[l.to]?.text} ${l.type}`);

describe('reading the language', () => {
  it('reads what the old way read, with the same answer', () => {
    for (const s of ['Kor tirm put.', 'Kor torat, ato tir gerat.', 'Tir kosto gerat ato monm puat.', 'Kor bono rit.', 'Mon domp torat.']) {
      const old = checkSentenceOld(T, s);
      for (const mode of ['new', 'both'] as const) {
        const r = read(s, mode);
        expect(english(s, mode), s).toBe(renderEnglish(T, old));
        expect(links(r).sort(), s).toEqual(links(old).sort());
        expect(r.issues.map((x) => x.message), s).toEqual(old.issues.map((x) => x.message));
      }
    }
  });
  it('reads "to be" with something said of "it"', () => {
    expect(renderEnglish(T, checkSentenceOld(T, 'Es dag rit.'))).toBe('The day is in you.');
    expect(english('Es dag rit.')).toBe('It is a day.');
  });
  it('gives a verb left out to the clause beside it', () => {
    for (const mode of ['new', 'both'] as const) expect(english('Kor domm stu gerat, tir tolarm stu.', mode)).toBe('The boy ran to the house, the girl to the city.');
  });
  it('keeps speech, callers and pairs as they stand', () => {
    for (const mode of ['new', 'both'] as const) for (const [s, e] of [
      ['“Mon gert,” kor dikat.', '“The king runs,” the boy said.'], ['Kor, gers!', 'Boy, run!'], ['Rit domeb kor.', 'There is a boy in the house.'],
      ['Wero tort, bono rit.', 'He who comes is good.'], ['Kor leste gert leste kakt.', 'The boy neither runs nor sings.'], ['Kor gert, fer mon le.', 'The boy runs but the king does not.'],
    ]) expect(english(s, mode), s).toBe(e);
  });
  it('follows the language’s own order', () => {
    const L = madeUp((l) => { l.grammar.syntax!.wordOrder = 'VSO'; });
    expect(english('Put kor tirm.', 'new', L)).toBe('The boy sees the girl.');
    expect(read('Put kor tirm.', 'new', L).issues.filter((x) => x.kind === 'order')).toEqual([]);
  });
});

describe('a wrong sentence', () => {
  it('is still read, and warned about', () => {
    for (const mode of ['new', 'both'] as const) {
      const r = read('Kor tirm puant.', mode);
      expect(links(r)).toEqual(expect.arrayContaining(['Kor puant subject', 'tirm puant object']));
      expect(r.issues.map((x) => x.message).join()).toMatch(/agree with its subject in number/);
    }
  });
  it('keeps its unknown words, listed', () => {
    for (const mode of ['new', 'both'] as const) expect(read('Dagos kor monm put.', mode).issues.map((x) => x.kind)).toContain('unknown-word');
  });
  it('gives an answer for anything', () => {
    for (const s of ['', '?', 'put put put', 'ato', 'Kor, kor, kor kor.', 'xx yy zz', '“Kor”']) for (const mode of ['new', 'both'] as const) expect(read(s, mode).tokens.length, s).toBe(checkSentenceOld(T, s).tokens.length);
  });
});

describe('the menu', () => {
  const s = 'Es dag rit.';
  it('has the old options first, under their old numbers, then the new one', () => {
    const old = checkSentenceOld(T, s).ambiguities[0], both = read(s).ambiguities[0];
    expect(both.options.slice(0, old.options.length)).toEqual(old.options);
    expect(both.chosen).toBe(old.options.length);
  });
  it('gives a pick saved earlier what it always meant', () => {
    checkSentenceOld(T, s).ambiguities[0].options.forEach((_, k) => expect(links(read(s, 'both', T, { 0: k }))).toEqual(links(checkSentenceOld(T, s, { 0: k }))));
    const mine = read(s).ambiguities[0].chosen;
    expect(links(read(s, 'both', T, { 0: mine }))).toEqual(links(read(s)));
  });
  it('lets a word picked by hand win', () => {
    const r = read(s), at = 0;
    const other = r.tokens[at].alternatives?.[0]?.reading ?? 1;
    for (const mode of ['new', 'both'] as const) expect(read(s, mode, T, { [-(at + 1)]: other }).tokens[at].reading).toBe(other);
  });
});

it('never takes a reading that English would lose words of', () => {
  for (const s of ['Es dag rit.', 'Kor domm stu gerat, tir tolarm stu.', 'Mon tirm puat, ato korm.']) {
    const lost = (r: CheckResult) => leftOutWords(T, r, renderEnglish(T, r)).length;
    expect(lost(read(s))).toBeLessThanOrEqual(lost(checkSentenceOld(T, s)));
  }
});
it('reads a whole text, with what is said around a sentence', () => {
  withSentences({ read: readBoth, settle: (l, _t, r, c, said) => settle(l, r, c, said) }, () => {
    expect(checkPassage(T, 'Kor torat. Es dag rit.', '').map((x) => x.rendered)).toEqual(['The boy came.', 'It is a day.']);
  });
});
