import { describe, it, expect } from 'vitest';
import { applyGuess, guessFromList, markHandSet, autoFillable, suggestionToGuess } from './index';
import type { Word } from './types';

const w = (gloss: string, extra: Partial<Word> = {}): Word => ({ id: 'w', lemma: 'x', posId: 'n', meanings: [{ gloss }], tags: [], overrides: {}, stems: {}, origin: { type: 'root' }, created: 0, updated: 0, ...extra });

describe('categories from the built-in word list', () => {
  it('knows common nouns, also in the plural or with extra words', () => {
    expect(guessFromList(w('mother'), 'noun')).toEqual({ kinds: ['person'] });
    expect(guessFromList(w('rivers'), 'noun')).toEqual({ kinds: ['place'] });
    expect(guessFromList(w('a big house'), 'noun')).toEqual({ kinds: ['place'] });
    expect(guessFromList(w('wolf (animal)'), 'noun')).toEqual({ kinds: ['animal'] });
    expect(guessFromList(w('bread; loaf'), 'noun')).toEqual({ kinds: ['food'] });
    expect(guessFromList(w('zorblat'), 'noun')).toBeUndefined();
  });
  it('knows who does common verbs, what to, and whether they take an object', () => {
    expect(guessFromList(w('to eat'), 'verb')).toEqual({ subjectKinds: ['living'], objectKinds: ['food'], valency: 'transitive' });
    expect(guessFromList(w('walk'), 'verb')).toEqual({ subjectKinds: ['agent'], valency: 'intransitive' });
    expect(guessFromList(w('give'), 'verb')).toEqual({ subjectKinds: ['person'], valency: 'ditransitive' });
    expect(guessFromList(w('shine'), 'verb')).toEqual({ valency: 'intransitive' });
  });
});

describe('filling in fields', () => {
  it('fills empty fields and marks them as automatic', () => {
    const x = w('mother');
    expect(applyGuess(x, { kinds: ['person'] })).toEqual(['kinds']);
    expect(x).toMatchObject({ kinds: ['person'], auto: ['kinds'] });
    // a better guess later replaces an automatic value
    expect(applyGuess(x, { kinds: ['person', 'idea'] })).toEqual(['kinds']);
  });
  it('never overwrites a value set by hand', () => {
    const x = w('mother', { kinds: ['animal'] });
    expect(applyGuess(x, { kinds: ['person'] })).toEqual([]);
    expect(x.kinds).toEqual(['animal']);
    const y = w('mother');
    applyGuess(y, { kinds: ['person'] });
    y.kinds = ['idea'];
    markHandSet(y, 'kinds');
    expect(autoFillable(y, 'kinds')).toBe(false);
    expect(applyGuess(y, { kinds: ['person'] })).toEqual([]);
    expect(y.kinds).toEqual(['idea']);
    expect(y.auto).toBeUndefined();
  });
  it('treats "sometimes" as not set for taking an object', () => {
    const v = w('eat', { posId: 'v', valency: 'either' });
    expect(applyGuess(v, { valency: 'transitive' })).toEqual(['valency']);
  });
});

describe('model answers as word categories', () => {
  it('turns a noun’s kinds and a verb’s requirements into fields', () => {
    expect(suggestionToGuess({ kinds: ['animal'] }, 'noun')).toEqual({ kinds: ['animal'] });
    expect(suggestionToGuess({ kinds: [] }, 'noun')).toEqual({});
    expect(suggestionToGuess({ subject: ['agent'], object: ['food'], takesObject: true }, 'verb')).toEqual({ subjectKinds: ['agent'], objectKinds: ['food'], valency: 'transitive' });
    expect(suggestionToGuess({ subject: ['agent'], object: [], takesObject: false }, 'verb')).toEqual({ subjectKinds: ['agent'], valency: 'intransitive' });
  });
});
