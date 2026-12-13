import { describe, it, expect } from 'vitest';
import {
  sampleLanguage, inventory, segment, applyRulesToString, toNotation, parseRule, spell, read, syllabify,
  validate, generateWords, seededRng, inflect, paradigm, lemmaContext, effectiveLemma, glossText, glossLines,
  searchDictionary, snapshotForms, diffSnapshots, pronounce, deriveDaughter, textToGlyphs, strokeToPolygons,
} from './index';
import type { Word } from './types';

const L = sampleLanguage('p1');
const inv = inventory(L);
const word = (id: string) => L.words.find((w) => w.id === id)!;
const form = (id: string, b: Record<string, string>) => inflect(L, word(id), b).ipa;

describe('segmentation and spelling', () => {
  it('segments affricates greedily', () => {
    expect(segment('tʃata', inv)).toEqual(['tʃ', 'a', 't', 'a']);
    expect(segment('aːt', inv)).toEqual(['aː', 't']);
  });
  it('spells and reads', () => {
    expect(spell('miratʃin', L.orthography)).toBe('mirachin');
    expect(read('Mirachin', L.orthography).ipa).toBe('miratʃin');
    expect(read('ngasha', L.orthography).ipa).toBe('ŋaʃa');
  });
});

describe('sound change rules', () => {
  const ap = (r: string, w: string) => applyRulesToString([r], w, L, inv).segs.join('');
  it('basic environments', () => {
    expect(ap('t > tʃ / _i', 'tati')).toBe('tatʃi');
    expect(ap('k > h / V_V', 'kaka')).toBe('kaha');
    expect(ap('o > u / _#', 'talo')).toBe('talu');
    expect(ap('∅ > e / #_s', 'suna')).toBe('esuna');
    expect(ap('V > ∅ / _#', 'suna')).toBe('sun');
  });
  it('sets correspond', () => {
    expect(ap('{p,t,k} > {b,d,g} / V_V', 'apatako')).toBe('abadago');
  });
  it('exceptions', () => {
    expect(ap('s > h ! _t', 'sast')).toBe('hast');
  });
  it('plain English', () => {
    expect(toNotation('t becomes tʃ before i', L)).toBe('t > tʃ / _i');
    expect(toNotation('k becomes nothing at the end', L)).toBe('k > ∅ / _#');
    expect(toNotation('p becomes b between vowels', L)).toBe('p > b / V_V');
    expect(toNotation('s becomes h at the start unless before k', L)).toBe('s > h / #_ ! _k');
    expect(ap('t becomes tʃ before i', 'tati')).toBe('tatʃi');
  });
  it('reports errors', () => {
    const r = parseRule('t > d / Q_', L, inv);
    expect(r.ok).toBe(false);
  });
  it('skips morpheme boundaries transparently', () => {
    expect(applyRulesToString(['t > tʃ / _i'], 'mirat+i', L, inv).segs.join('')).toBe('miratʃ+i');
  });
});

describe('phonotactics', () => {
  it('syllabifies with maximal onsets', () => {
    expect(syllabify(segment('talo', inv), L)!.map((s) => s.join(''))).toEqual(['ta', 'lo']);
    expect(syllabify(segment('mirat', inv), L)!.map((s) => s.join(''))).toEqual(['mi', 'rat']);
  });
  it('validates', () => {
    expect(validate('talo', L)).toEqual([]);
    expect(validate('ŋata', L).some((i) => i.kind === 'forbidden')).toBe(true);
    expect(validate('tzla', L).some((i) => i.kind === 'unknown-sound')).toBe(true);
    expect(validate('tkta', L).some((i) => i.kind === 'syllable')).toBe(true);
  });
  it('pronounces with stress', () => {
    expect(pronounce('talo', L).text).toBe('ˈta.lo');
  });
  it('generates valid words deterministically', () => {
    const ws = generateWords(L, { count: 40, rng: seededRng(7) });
    expect(ws.length).toBe(40);
    for (const w of ws) expect(validate(w, L)).toEqual([]);
    const verbs = generateWords(L, { count: 20, rng: seededRng(3), profile: L.grammar.partsOfSpeech[1].generator });
    for (const v of verbs) expect(/[aeiou]$/.test(v)).toBe(false);
  });
});

describe('inflection', () => {
  it('suffix slots with stem conditions', () => {
    expect(form('w_talo', { number: 'pl', case: 'nom' })).toBe('talor');
    expect(form('w_talo', { number: 'pl', case: 'acc' })).toBe('taloren');
    expect(form('w_talo', { number: 'sg', case: 'acc' })).toBe('talon');
    expect(form('w_mirat', { number: 'pl', case: 'acc' })).toBe('miratʃin');
    expect(form('w_mirat', { number: 'sg', case: 'gen' })).toBe('miratʃa');
  });
  it('prefix with boundary deletion and overrides', () => {
    expect(form('w_ken', { tense: 'pst', person: 'p1' })).toBe('ekenm');
    expect(form('w_amun', { tense: 'pst', person: 'p1' })).toBe('amunm');
    const r = inflect(L, word('w_ken'), { tense: 'pst', person: 'p3' });
    expect(r.ipa).toBe('kaŋ');
    expect(r.overridden).toBe(true);
    expect(r.regular).toBe('eken');
  });
  it('morphemes for glossing', () => {
    const r = inflect(L, word('w_mirat'), { number: 'pl', case: 'acc' });
    expect(r.morphemes.map((m) => m.segs.join(''))).toEqual(['miratʃ', 'i', 'n']);
    expect(r.morphemes.map((m) => m.gloss)).toEqual(['river', 'PL', 'ACC']);
  });
  it('full paradigm', () => {
    expect(paradigm(L, word('w_talo')).length).toBe(6);
    expect(paradigm(L, word('w_lumi')).length).toBe(0);
  });
  it('derived and compound lemmas follow their sources', () => {
    const ctx = lemmaContext(L);
    expect(effectiveLemma(word('w_amunol'), ctx)).toBe('amunol');
    expect(effectiveLemma(word('w_sunatalo'), ctx)).toBe('sunatalo');
    const L2 = structuredClone(L);
    L2.words.find((w: Word) => w.id === 'w_amun')!.lemma = 'amir';
    expect(effectiveLemma(L2.words.find((w: Word) => w.id === 'w_amunol')!, lemmaContext(L2))).toBe('amirol');
  });
  it('rule change preview', () => {
    const before = snapshotForms(L);
    const L2 = structuredClone(L);
    L2.grammar.classes[0].slots[1].rules[0].op.affix = 'm';
    const changes = diffSnapshots(before, snapshotForms(L2));
    expect(changes.some((c) => c.wordId === 'w_talo' && c.after === 'talom')).toBe(true);
    expect(changes.every((c) => c.key.includes('case=acc'))).toBe(true);
  });
});

describe('glossing and search', () => {
  it('glosses a sentence', () => {
    const toks = glossText(L, 'Amunol mirachin ken. Blorp');
    const w = toks.filter((t) => t.text);
    expect(w[0].readings[0].wordId).toBe('w_amunol');
    expect(w[1].readings[0].key).toBe('case=acc|number=pl');
    const lines = glossLines(L, w[1], w[1].readings[0], word('w_mirat'));
    expect(lines.morphs).toBe('mirach-i-n');
    expect(lines.gloss).toBe('river-PL-ACC');
    expect(w[3].readings.length).toBe(0);
  });
  it('searches both directions', () => {
    expect(searchDictionary(L, { query: 'river', direction: 'both' })[0].entry.word.id).toBe('w_mirat');
    expect(searchDictionary(L, { query: 'tal', direction: 'conlang' })[0].entry.word.id).toBe('w_talo');
    expect(searchDictionary(L, { query: 'taloren', direction: 'conlang', includeForms: true })[0].entry.word.id).toBe('w_talo');
    expect(searchDictionary(L, { query: '', direction: 'both', tagIds: ['tag_north'] }).length).toBe(1);
  });
});

describe('scripts and phase 2', () => {
  it('maps syllabary glyphs', () => {
    const script = { id: 's', name: 's', kind: 'syllabary' as const, direction: 'ltr' as const, source: 'sound' as const, spaceWidth: 300,
      glyphs: ['ta', 'lo', 't', 'a'].map((k, i) => ({ id: 'g' + i, key: k, strokes: [], paths: [], advance: 800, combining: false })) };
    const t = textToGlyphs('talo', script, L);
    expect(t.map((x) => (x.kind === 'glyph' ? x.glyph.key : '?'))).toEqual(['ta', 'lo']);
  });
  it('stroke outlines', () => {
    expect(strokeToPolygons({ points: [[0, 0], [100, 0]], width: 40 }).length).toBe(3);
  });
  it('derives a daughter language with history', () => {
    const d = deriveDaughter(L, L.soundChanges[0], 'Low Velisi');
    const talo = d.words.find((w) => w.origin.type === 'inherited' && w.origin.parentWordId === 'w_talo')!;
    expect(talo.lemma).toBe('talu');
    expect(talo.origin.type === 'inherited' && talo.origin.history.length).toBe(1);
  });
});
