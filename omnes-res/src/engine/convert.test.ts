import { describe, it, expect } from 'vitest';
import { inserter } from './inserter.fixture';
import { convertInfixes, infixPositionsUsed, inflect, previewConversion, spell } from './index';

const L = inserter();
const form = (lang: typeof L, id: string, b: Record<string, string>) => spell(inflect(lang, lang.words.find((w) => w.id === id)!, b).ipa, lang.orthography);

describe('infixes to suffixes', () => {
  it('finds the infixes the grammar uses', () => {
    expect(infixPositionsUsed(L)).toEqual({ beforeLastV: 56 });
    expect(infixPositionsUsed(L, 'verb')).toEqual({});
  });
  it('moves the same endings to the end of the word, leaving the language itself alone', () => {
    const before = JSON.stringify(L);
    const c = convertInfixes(L, { positions: ['beforeLastV'] });
    expect(c.rules).toHaveLength(56);
    expect(c.rules[0]).toEqual({ where: 'Noun: 1st declension › case + number', affix: '{X}n', position: 'beforeLastV' });
    expect(JSON.stringify(L)).toBe(before);
    const M = { ...L, grammar: c.grammar };
    expect([form(L, 'brun', { case: 'acc', number: 'sg' }), form(M, 'brun', { case: 'acc', number: 'sg' })]).toEqual(['brasun', 'brunas']);
    expect(form(M, 'brun', { case: 'nom', number: 'sg' })).toBe(form(L, 'brun', { case: 'nom', number: 'sg' }));
    expect(c.grammar.classes.flatMap((k) => k.slots.flatMap((s) => s.rules)).some((r) => r.op.type === 'infix')).toBe(false);
  });
  it('can do one part of speech only, and lists hand-typed forms', () => {
    const N = inserter();
    N.words.find((w) => w.id === 'gron')!.overrides = { 'case=acc|gender=m|number=sg': 'gruson' };
    const c = convertInfixes(N, { posId: 'noun' });
    const adjInfixes = c.grammar.classes.filter((k) => k.posId === 'adj').flatMap((k) => k.slots.flatMap((s) => s.rules)).filter((r) => r.op.type === 'infix');
    expect(adjInfixes.length).toBeGreaterThan(0);
    expect(c.handForms).toEqual([]);
    expect(convertInfixes(N, { posId: 'adj' }).handForms).toEqual([{ wordId: 'gron', count: 1 }]);
  });
  it('previews the changed forms with a few sample words', () => {
    const p = previewConversion(L, convertInfixes(L), { perPos: 2, formsPerWord: 4 });
    expect(p.changes.length).toBeGreaterThan(50);
    expect(p.samples.map((s) => s.wordId)).toEqual(['brun', 'tulpe', 'gron']);
    expect(p.samples[0].forms).toHaveLength(4);
  });
});
