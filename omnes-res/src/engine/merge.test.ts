import { describe, it, expect } from 'vitest';
import { fixture } from './latin.fixture';
import { describeConflicts, mergeLanguages } from './merge';
import type { LanguageDoc } from './types';

const clone = (x: LanguageDoc) => JSON.parse(JSON.stringify(x)) as LanguageDoc;

describe('merging two edited copies of a language', () => {
  const base = fixture();
  it('keeps a word added on each side, and edits to different words', () => {
    const mine = clone(base);
    const theirs = clone(base);
    mine.words.push({ ...mine.words[0], id: 'new1', lemma: 'nova', meanings: [{ gloss: 'new' }] });
    theirs.words.push({ ...theirs.words[0], id: 'new2', lemma: 'alia', meanings: [{ gloss: 'other' }] });
    mine.words[1].meanings = [{ gloss: 'changed here' }];
    theirs.words[2].meanings = [{ gloss: 'changed there' }];
    const r = mergeLanguages(base, mine, theirs);
    expect(r.conflicts).toEqual([]);
    const ids = r.doc.words.map((w) => w.id);
    expect(ids).toContain('new1');
    expect(ids).toContain('new2');
    expect(r.doc.words[1].meanings[0].gloss).toBe('changed here');
    expect(r.doc.words[2].meanings[0].gloss).toBe('changed there');
  });
  it('merges different fields of the same word, and takes the later edit time', () => {
    const mine = clone(base);
    const theirs = clone(base);
    mine.words[0].meanings = [{ gloss: 'mine' }];
    mine.words[0].updated = 5;
    theirs.words[0].tags = ['t1'];
    theirs.words[0].updated = 9;
    const r = mergeLanguages(base, mine, theirs);
    expect(r.conflicts).toEqual([]);
    expect(r.doc.words[0]).toMatchObject({ meanings: [{ gloss: 'mine' }], tags: ['t1'], updated: 9 });
  });
  it('reports the same thing changed on both sides, and keeps the preferred side', () => {
    const mine = clone(base);
    const theirs = clone(base);
    mine.words[0].meanings = [{ gloss: 'mine' }];
    theirs.words[0].meanings = [{ gloss: 'theirs' }];
    const r = mergeLanguages(base, mine, theirs, 'theirs');
    expect(r.conflicts).toEqual([{ path: 'words', id: base.words[0].id, label: base.words[0].lemma }]);
    expect(r.doc.words[0].meanings[0].gloss).toBe('theirs');
    expect(describeConflicts(r.conflicts)).toBe(`“${base.words[0].lemma}”`);
  });
  it('follows a deletion on one side when the other side left the word alone', () => {
    const mine = clone(base);
    const theirs = clone(base);
    const gone = theirs.words.splice(0, 1)[0];
    const r = mergeLanguages(base, mine, theirs);
    expect(r.doc.words.some((w) => w.id === gone.id)).toBe(false);
  });
  it('keeps everything from both sides when there is no common copy', () => {
    const mine = clone(base);
    const theirs = clone(base);
    mine.words.push({ ...mine.words[0], id: 'a1', lemma: 'a' });
    theirs.words.splice(0, 1);
    const r = mergeLanguages(undefined, mine, theirs);
    expect(r.doc.words.length).toBe(base.words.length + 1);
  });
  it('merges grammar settings value by value', () => {
    const mine = clone(base);
    const theirs = clone(base);
    mine.grammar.syntax = { ...mine.grammar.syntax!, wordOrder: 'SVO' };
    theirs.grammar.syntax = { ...theirs.grammar.syntax!, adjective: 'before' };
    const r = mergeLanguages(base, mine, theirs);
    expect(r.doc.grammar.syntax).toMatchObject({ wordOrder: 'SVO', adjective: 'before' });
  });
});
