import { describe, it, expect } from 'vitest';
import { alphabetOf, collationKey, compareKeys, defaultAlphabet } from './index';
import type { Orthography } from './types';

const ortho = (spellings: string[], alphabet?: Orthography['alphabet']): Orthography => ({ entries: spellings.map((s, i) => ({ ipa: 'x' + i, spelling: s })), alphabet });
const sorted = (o: Orthography, words: string[]) => [...words].sort((a, b) => compareKeys(collationKey(a, o), collationKey(b, o)));

describe('alphabet order', () => {
  const o = ortho(['a', 'ā', 'b', 'k', 's', 'sh', 't', 'au', 'u']);
  it('starts from the spelling list, with long vowels under their short vowel', () => {
    expect(defaultAlphabet(o)).toEqual([
      { letter: 'a' }, { letter: 'ā', sortsWith: 'a' }, { letter: 'b' }, { letter: 'k' }, { letter: 's' }, { letter: 'sh' }, { letter: 't' }, { letter: 'au' }, { letter: 'u' },
    ]);
  });
  it('counts sh and au as one letter each', () => {
    // sh comes after s, so "sha" follows every "s…" word; au comes after t
    expect(sorted(o, ['sha', 'su', 'sa', 'ta', 'au', 'ub'])).toEqual(['sa', 'su', 'sha', 'ta', 'au', 'ub']);
  });
  it('sorts ā with a, then a before ā when words otherwise tie', () => {
    expect(sorted(o, ['bāt', 'bab', 'bat', 'bak'])).toEqual(['bab', 'bak', 'bat', 'bāt']);
  });
  it('lets ā have its own place once moved out of a', () => {
    const own = ortho(['a', 'ā', 'b', 't'], [{ letter: 'a' }, { letter: 'b' }, { letter: 'ā' }, { letter: 't' }]);
    expect(sorted(own, ['āt', 'bt', 'at'])).toEqual(['at', 'bt', 'āt']);
  });
  it('follows the author’s order and puts unplaced letters after the listed ones', () => {
    const own = ortho(['a', 'b', 'k', 'z'], [{ letter: 'k' }, { letter: 'a' }]);
    expect(alphabetOf(own).map((l) => l.letter)).toEqual(['k', 'a']);
    expect(sorted(own, ['ba', 'ak', 'ka', 'za', 'qa'])).toEqual(['ka', 'ak', 'ba', 'za', 'qa']);
  });
  it('sorts a marked letter that isn’t in the spelling list with its plain letter', () => {
    expect(sorted(o, ['bu', 'bá', 'ba'])).toEqual(['ba', 'bá', 'bu']);
  });
});
