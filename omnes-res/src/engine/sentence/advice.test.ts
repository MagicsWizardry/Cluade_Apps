import { beforeAll, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { checkPassage, englishWordTypes, fittingConstructions, grammarOutline, looksLikeLanguage, setEnglish, type LanguageDoc } from '../index';
import { englishFrom } from './english/load-node';
import { madeUp } from './lang.fixture';

const L = madeUp();
beforeAll(() => setEnglish(englishFrom(join(__dirname, '../../../public/assets'))));
const type = (l: LanguageDoc, s: string, word: string) => { const t = englishWordTypes(l, s).find((x) => x.word === word); return t && `${t.type}${t.does ? `, ${t.does}` : ''}`; };
const ways = (s: string, l = L) => fittingConstructions(l, s);
const way = (s: string, id: string, l = L) => ways(s, l).find((c) => c.id === id);

describe('what each English word is', () => {
  it('says an adjective stands for a noun, and what it owns', () => {
    expect(type(L, 'The king saw the houses of the good.', 'good')).toBe('adjective used as a noun, owns “houses” (“of”)');
    expect(type(L, 'The good king ran.', 'good')).toBe('adjective, describes “king”');
  });
  it('tells a participle, a gerund and an infinitive apart', () => {
    expect(type(L, 'The boy seeing the king ran.', 'seeing')).toBe('participle (-ing), describes “boy”');
    expect(type(L, 'The girl ran by singing.', 'singing')).toBe('verb used as a noun (gerund), after “by”');
    expect(type(L, 'The boy came to see the king.', 'see')).toMatch(/^infinitive, says what for/);
  });
  it('gives the word of the dictionary, or says there is none', () => {
    const t = englishWordTypes(L, 'The boy saw the zebra.');
    expect(t.find((x) => x.word === 'boy')?.entry).toBe('kor');
    expect(t.find((x) => x.word === 'zebra')?.note).toBe('not in the dictionary');
  });
  it('works with the setting on Old too', () => {
    const old = madeUp((l) => void (l.sentenceReading = 'old'));
    expect(type(old, 'The good king ran.', 'king')).toBe('noun, does “ran”');
  });
});

describe('which constructions fit', () => {
  it('finds the participle beside the relative clause, and what they fit', () => {
    const c = way('The boy who sees the king runs.', 'participle')!;
    expect(c.from).toBe('The boy who sees the king');
    expect(way('The boy who sees the king runs.', 'relative')?.example).toBeDefined();
  });
  it('gives only examples that read back as their English, with no warning', () => {
    const all = ['The boy who sees the king runs.', 'When the girl came, the king ran.', 'The girl ran by singing.', 'The girl must praise the king.', 'The house is better than the river.', 'If the boy came, the girl would run.',
      'There is a man in the house.', 'Let’s run!', 'The king was seen by the girl.', 'The boy saw the good.', 'The boy says that the girl runs.', 'She wants to see the king.', 'He asks who came.', 'The boy came to see the king.'].flatMap((s) => ways(s));
    expect(new Set(all.map((c) => c.id))).toEqual(new Set(['relative', 'participle', 'absolute', 'gerund', 'gerundive', 'comparison', 'unreal', 'there', 'lets', 'passive', 'adjNoun', 'accInf', 'infinitive', 'question', 'purpose', 'supine']));
    for (const c of all.filter((x) => x.example)) {
      const [r] = checkPassage(L, c.example!.text, c.example!.english);
      expect(r.result.issues.filter((i) => i.severity !== 'note'), c.example!.text).toEqual([]);
    }
    expect(all.filter((c) => !c.example && !c.form)).toEqual([]);
  });
  it('names the setting when the grammar has no way yet', () => {
    const none = madeUp((l) => {
      for (const p of l.grammar.partsOfSpeech) delete p.participles;
      l.grammar.syntax!.comparison = undefined;
    });
    expect(way('The girl ran by singing.', 'gerund', none)?.setting).toEqual({ needs: 'a gerund', where: 'Grammar → Parts of speech → the verb → Participles (Kind: gerund)' });
    expect(way('The house is better than the river.', 'comparison', none)?.setting?.where).toMatch(/Comparison/);
    expect(grammarOutline(none)).toMatch(/No way yet for: participle.*gerund/);
  });
  it('says nothing of a plain sentence', () => {
    expect(ways('The boy saw the king.')).toEqual([]);
  });
});

it('tells the language from English', () => {
  expect(looksLikeLanguage(L, 'Kor monm puat.')).toBe(true);
  expect(looksLikeLanguage(L, 'The boy saw the king.')).toBe(false);
});
