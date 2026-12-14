import { describe, it, expect } from 'vitest';
import { fixture } from './round6.fixture';
import { checkSentence, generatePairs, inflect, searchDictionary, spell } from './index';

const L = fixture();
const form = (id: string, b: Record<string, string>) => spell(inflect(L, L.words.find((w) => w.id === id)!, b).ipa, L.orthography);
const errors = (r: ReturnType<typeof checkSentence>) => r.issues.filter((i) => i.severity === 'error');
const warnings = (r: ReturnType<typeof checkSentence>) => r.issues.filter((i) => i.severity !== 'note');

describe('round 6 fixture', () => {
  it('makes the forms the tests use', () => {
    const v = (id: string, mood: string, tense = 'prs') => form(id, { mood, voice: 'act', tense, person: '3', number: 'sg' });
    expect([v('lar', 'ind'), v('lar', 'sbj'), v('lar', 'ind', 'pst'), v('lar', 'sbj', 'pst'), v('lar', 'inf')]).toEqual(['lart', 'larit', 'larat', 'larait', 'larre']);
    expect([form('k', { case: 'nom', number: 'sg', gender: 'm' }), form('k', { case: 'acc', number: 'sg', gender: 'f' })]).toEqual(['ko', 'kam']);
  });
});

describe('glosses name each tag once', () => {
  it('drops tags an earlier piece already showed', () => {
    const r = checkSentence(L, 'pater larit.');
    expect(r.tokens[1].gloss).toBe('praise-SBJV-3');
    expect(checkSentence(L, 'pater lart.').tokens[1].gloss).toBe('praise-IND.3');
  });
});

describe('clitics', () => {
  it('splits -ke off and joins two subjects with it', () => {
    const r = checkSentence(L, 'pater materke lart.');
    expect(r.tokens.map((t) => t.text)).toEqual(['pater', 'mater', 'ke', 'lart']);
    expect(r.tokens[2].gloss).toBe('=and');
    expect(r.tokens[2].role).toBe('joiner');
    expect(r.links).toContainEqual({ from: 1, to: 0, type: 'and' });
    expect(r.links).toContainEqual({ from: 1, to: 3, type: 'subject' });
    expect(r.issues.some((i) => /Two subjects/.test(i.message))).toBe(false);
  });
  it('starts a new clause with the word -ke is written on', () => {
    const r = checkSentence(L, 'pater materm lart materke paterm temt.');
    expect(errors(r)).toEqual([]);
    expect(r.links).toContainEqual({ from: 3, to: 6, type: 'subject' });
    expect(r.links).toContainEqual({ from: 5, to: 6, type: 'object' });
  });
  it('reads -ne as the question marker', () => {
    const r = checkSentence(L, 'paterne lart?');
    expect(r.tokens.map((t) => t.gloss)).toEqual(['father', '=Q', 'praise-IND.3']);
    expect(errors(r)).toEqual([]);
  });
});

describe('postpositions', () => {
  it('link only to a noun in a case they take', () => {
    const ok = checkSentence(L, 'pater materm per lart.');
    expect(warnings(ok)).toEqual([]);
    expect(ok.links).toContainEqual({ from: 1, to: 2, type: 'adposition' });
    const none = checkSentence(L, 'pater per lart.');
    expect(none.issues.some((i) => /“per” has no noun in the accusative before it/.test(i.message))).toBe(true);
    expect(none.links).toContainEqual({ from: 0, to: 2, type: 'subject' });
  });
  it('warn on the wrong side of their noun', () => {
    const r = checkSentence(L, 'pater per materm lart.');
    expect(r.issues.find((i) => i.kind === 'order')?.message).toMatch(/postpositions come after their noun: put “per” after “materm”/);
    expect(r.links).toContainEqual({ from: 2, to: 1, type: 'adposition' });
    expect(r.links).toContainEqual({ from: 0, to: 3, type: 'subject' });
    expect(r.links.some((l) => l.from === 0 && l.type === 'adposition')).toBe(false);
  });
});

describe('clauses joined by "and"', () => {
  it('share the subject and object', () => {
    const r = checkSentence(L, 'pater materm lart et temt.');
    expect(errors(r)).toEqual([]);
    expect(r.links).toContainEqual({ from: 1, to: 4, type: 'object', shared: true });
    expect(r.links).toContainEqual({ from: 0, to: 4, type: 'subject', shared: true });
  });
});

describe('verb frames', () => {
  it('accusative + infinitive', () => {
    const r = checkSentence(L, 'pater materm larre dikt.');
    expect(warnings(r)).toEqual([]);
    expect(r.links).toEqual(expect.arrayContaining([
      { from: 1, to: 2, type: 'subject' },
      { from: 2, to: 3, type: 'complement' },
      { from: 0, to: 3, type: 'subject' },
    ]));
    const bad = checkSentence(L, 'pater mater larre dikt.');
    expect(errors(bad)[0].message).toMatch(/After “say”, the subject of the infinitive is in the accusative/);
    expect(errors(bad)[0].suggestion).toBe('materm');
  });
  it('infinitive complement takes the object', () => {
    const r = checkSentence(L, 'pater materm larre wolt.');
    expect(warnings(r)).toEqual([]);
    expect(r.links).toEqual(expect.arrayContaining([{ from: 2, to: 3, type: 'complement' }, { from: 1, to: 2, type: 'object' }]));
  });
  it('indirect question in the subjunctive', () => {
    const r = checkSentence(L, 'pater rogt ubi mater kurit.');
    expect(errors(r)).toEqual([]);
    expect(r.links).toContainEqual({ from: 4, to: 1, type: 'complement' });
    const bad = checkSentence(L, 'pater rogt ubi mater kurt.');
    expect(errors(bad)[0].message).toMatch(/A question after “ask” takes the subjunctive/);
    expect(errors(bad)[0].suggestion).toBe('kurit');
  });
});

describe('relative clauses', () => {
  it('find their noun by gender and number, and take case from their own clause', () => {
    const r = checkSentence(L, 'mater henm kam pater lart temt.');
    expect(errors(r)).toEqual([]);
    expect(r.links).toEqual(expect.arrayContaining([
      { from: 2, to: 0, type: 'relative' },
      { from: 2, to: 4, type: 'object' },
      { from: 3, to: 4, type: 'subject' },
      { from: 0, to: 5, type: 'subject' },
      { from: 1, to: 5, type: 'object' },
    ]));
  });
  it('flag a pronoun that agrees with no noun', () => {
    const r = checkSentence(L, 'mater kom pater lart kurt.');
    const e = errors(r);
    expect(e[0].message).toMatch(/“kom” refers to “mater”, so it agrees with it in gender/);
    expect(e[0].suggestion).toBe('kam');
  });
  it('a comma closes the relative clause', () => {
    const r = checkSentence(L, 'mater, kam pater lart, kurt.');
    expect(errors(r)).toEqual([]);
    expect(r.links).toContainEqual({ from: 0, to: 4, type: 'subject' });
  });
});

describe('tense pairs', () => {
  it('sequence of tenses for subjunctive clauses', () => {
    expect(errors(checkSentence(L, 'pater lart ut mater kurit.'))).toEqual([]);
    const bad = checkSentence(L, 'pater larat ut mater kurit.');
    expect(errors(bad)[0].message).toMatch(/After a main verb in the past, this clause uses the past/);
    expect(errors(bad)[0].suggestion).toBe('kurait');
  });
  it('a joining word with its own pairs (if)', () => {
    expect(errors(checkSentence(L, 'si mater kurat, pater lart.'))).toEqual([]);
    const bad = checkSentence(L, 'si mater kurt, pater lart.');
    expect(errors(bad)[0].message).toMatch(/a “si” clause uses the past/);
  });
});

describe('English search', () => {
  it('finds the base word of inflected English', () => {
    expect(searchDictionary(L, { query: 'people', direction: 'english' })[0].entry.word.id).toBe('pipl');
    expect(searchDictionary(L, { query: 'mothers', direction: 'english' })[0].entry.word.id).toBe('mater');
    expect(searchDictionary(L, { query: 'praised', direction: 'english' })[0].entry.word.id).toBe('lar');
  });
});

describe('generated sentences', () => {
  it('write the clitic "and" onto the first word of the joined clause, and read back cleanly', () => {
    const pairs = generatePairs(L, { count: 60, seed: 5, compoundChance: 1, connectorWordIds: ['ke'] });
    const joined = pairs.filter((p) => /\S+ke\b/.test(p.conlang) && / and /.test(p.english));
    expect(joined.length).toBeGreaterThan(0);
    for (const p of joined) {
      expect(p.gloss).toMatch(/=and/);
      expect(errors(checkSentence(L, p.conlang))).toEqual([]);
    }
  });
  it('keep the sequence of tenses after "ut"', () => {
    const pairs = generatePairs(L, { count: 80, seed: 2, compoundChance: 1, connectorWordIds: ['ut'] });
    const sub = pairs.filter((p) => / ut /.test(p.conlang));
    expect(sub.length).toBeGreaterThan(0);
    for (const p of sub) expect(errors(checkSentence(L, p.conlang)).filter((e) => /main verb/.test(e.message))).toEqual([]);
  });
});
