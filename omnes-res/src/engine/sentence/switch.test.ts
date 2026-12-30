import { afterEach, describe, expect, it } from 'vitest';
import {
  buildClause, buildPassage, checkCorpusText, checkPassage, checkSentence, corpusLines, englishSenses, englishToConlang, grammarHash, mergeLanguages, migrate, renderEnglish, setEnglish, trainingExport,
  type LanguageDoc, type Text,
} from '../index';
import { englishFrom } from './english/load-node';
import { word } from '../telesbig.fixture';
import { madeUp } from './lang.fixture';

const english = englishFrom(new URL('../../../public/assets', import.meta.url).pathname);
const T = madeUp((l) => l.words.push(word('vento', 'vento', 'a', 'twenty-two', { classId: 'adj1' } as never)));
const old = (l: LanguageDoc): LanguageDoc => ({ ...l, sentenceReading: 'old' });
/** an English sentence only the new way gets right */
const HARD = 'The house of the good is good.';
const text = (body: string, translation = ''): Text => ({ id: 't', title: 'T', body, translation, updated: 1 });
afterEach(() => setEnglish(undefined));

describe('the setting “Sentence reading”', () => {
  it('is New unless the language says Old, and waits for the English part', () => {
    const before = englishToConlang(T, HARD);
    expect(before.readBack).not.toBe(HARD);
    setEnglish(english);
    expect(englishToConlang(T, HARD).readBack).toBe(HARD);
    expect(buildPassage(T, HARD)[0].built.readBack).toBe(HARD);
    expect(englishToConlang(old(T), HARD)).toEqual(before);
    expect(buildPassage(old(T), HARD)[0].built).toEqual(before);
  });
  it('loads the English part when a sentence first needs it, and only then', () => {
    let asked = 0;
    setEnglish(() => { asked++; return english; });
    checkSentence(old(T), 'Kor tirm put.');
    expect(asked).toBe(0);
    expect(englishToConlang(T, HARD).readBack).toBe(HARD);
    checkSentence(T, 'Kor tirm put.');
    expect(asked).toBe(1);
  });
  it('answers the old way when the English part is missing', () => {
    const before = englishToConlang(T, HARD);
    setEnglish(() => undefined);
    expect(englishToConlang(T, HARD)).toEqual(before);
  });
  it('does not mix the two up on one language, there and back', () => {
    const first = checkPassage(T, 'Kor tirm put. Tir gert.', '');
    setEnglish(english);
    const news = checkPassage(T, 'Kor tirm put. Tir gert.', '');
    setEnglish(undefined);
    expect(checkPassage(T, 'Kor tirm put. Tir gert.', '')).toEqual(first);
    expect(news.map((s) => s.rendered)).toEqual(first.map((s) => s.rendered));
  });
  it('is saved with the language, but is not part of its grammar', () => {
    expect(grammarHash(old(T))).toBe(grammarHash(T));
    expect(migrate(JSON.parse(JSON.stringify(old(T)))).sentenceReading).toBe('old');
    expect(mergeLanguages(T, old(T), { ...T, name: 'Other' }).doc).toMatchObject({ sentenceReading: 'old', name: 'Other' });
    // back to New on one side, and something else changed on the other
    expect(mergeLanguages(old(T), T, { ...old(T), name: 'Other' }).doc.sentenceReading).toBeUndefined();
  });
  it('leaves approved lines and picks as they are', () => {
    const body = 'Kor tirm put. Tir gert.', translation = 'The boy sees the girl. The girl runs.';
    const t: Text = { ...text(body, translation), status: 'approved', approved: { at: 1, lines: corpusLines(T, text(body, translation)), grammarHash: grammarHash(T) } };
    const saved = structuredClone(t);
    setEnglish(english);
    for (const l of [T, old(T), T]) {
      expect(checkCorpusText(l, t)).toMatchObject({ staleLines: [] });
      expect(corpusLines(l, t).map((x) => x.gloss)).toEqual(t.approved!.lines.map((x) => x.gloss));
    }
    expect(t).toEqual(saved);
    // a pick made by hand holds in both
    const r = checkSentence(T, 'Kor tirm put.');
    r.tokens.forEach((_, i) => {
      for (const s of englishSenses(old(T), checkSentence(old(T), 'Kor tirm put.'), i)) {
        const picks = { [-(i + 1)]: s.pick };
        expect(renderEnglish(T, checkSentence(T, 'Kor tirm put.', picks))).toBe(renderEnglish(old(T), checkSentence(old(T), 'Kor tirm put.', picks)));
      }
    });
  });
  it('is the same for the training files', () => {
    const l = { ...T, texts: [text('Kor tirm put.', 'The boy sees the girl.')] };
    const was = trainingExport(l);
    setEnglish(english);
    expect(trainingExport(l)).toEqual(was);
  });
  it('leaves building from chosen words as it was', () => {
    const spec = { verb: { wordId: T.words.find((w) => w.lemma === 'pu')!.id }, subject: { wordId: T.words.find((w) => w.lemma === 'kor')!.id } };
    const was = buildClause(T, spec);
    setEnglish(english);
    expect(buildClause(T, spec)).toEqual(was);
  });
  // (was in round28.test.ts, where the old way lists "houses" too, though there is a word for it and it could be said)
  it('says the houses when only their number has no word', () => {
    setEnglish(english);
    expect(englishToConlang(T, 'The boy saw twenty-three girls and three houses.').missing.sort()).toEqual(['three', 'twenty-three']);
  });
});
