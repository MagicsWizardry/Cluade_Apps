import { describe, it, expect } from 'vitest';
import { buildClause, checkSentence, generatePairs, grammarSummary, guessSyntax, inflect, sampleLanguage, spell } from './index';
import type { LanguageDoc, Meaning, Word } from './types';

/** Velisi plus a preposition "pa" (through + ACC, by means of + GEN), a joining word "si"
 * (so that + future, as + present; tense stands in for mood), "ma" = than, and comparative adjectives. */
function fixture(): LanguageDoc {
  const L = sampleLanguage('p');
  const word = (id: string, lemma: string, meanings: Meaning[]): Word => ({ id, lemma, posId: 'part', meanings, tags: [], overrides: {}, stems: {}, origin: { type: 'root' }, created: 0, updated: 0 });
  L.words.push(
    word('w_pa', 'pa', [{ gloss: 'through', governs: { case: 'acc' } }, { gloss: 'by means of', governs: { case: 'gen' } }]),
    word('w_si', 'si', [{ gloss: 'so that', clauseNeeds: { tense: ['fut'] } }, { gloss: 'as', clauseNeeds: { tense: ['prs'] } }]),
    word('w_ma', 'ma', [{ gloss: 'than' }]),
    word('w_ko', 'ko', [{ gloss: 'so that', clauseNeeds: { tense: ['fut'] } }]),
  );
  const g = L.grammar;
  g.categories.push({ id: 'degree', name: 'Degree', values: [{ id: 'pos', name: 'positive', abbr: 'POS' }, { id: 'cmp', name: 'comparative', abbr: 'CMP' }] });
  g.partsOfSpeech.find((p) => p.id === 'adj')!.categoryIds = ['degree'];
  g.classes.push({ id: 'cls_adj', name: 'Adjectives', posId: 'adj', stems: [], boundaryRules: [], slots: [{ id: 's', name: 'degree', rules: [{ id: 'r', when: { degree: ['cmp'] }, op: { type: 'suffix', affix: 'ra' } }] }] });
  L.words.find((w) => w.id === 'w_lumi')!.classId = 'cls_adj';
  g.syntax = { ...guessSyntax(L), adposition: 'pre', connectorWordIds: ['w_ve', 'w_si', 'w_ko'], comparison: { degree: { degree: 'cmp' }, marking: 'word', wordId: 'w_ma' } };
  return L;
}

const L = fixture();
const W = (id: string) => L.words.find((w) => w.id === id)!;
const f = (lang: LanguageDoc, id: string, b: Record<string, string>) => spell(inflect(lang, lang.words.find((w) => w.id === id)!, b).ipa, lang.orthography);
const n = (id: string, c: string) => f(L, id, { case: c, number: 'sg' });
const v = (tense: string) => f(L, 'w_amun', { tense, person: 'p3' });
const errors = (r: ReturnType<typeof checkSentence>) => r.issues.filter((i) => i.severity === 'error');

describe('prepositions with case', () => {
  it('links the noun after it and glosses the meaning its case picks', () => {
    const acc = checkSentence(L, `${n('w_hen', 'nom')} pa ${n('w_talo', 'acc')} ${v('prs')}.`);
    expect(errors(acc)).toEqual([]);
    expect(acc.links).toContainEqual({ from: 2, to: 1, type: 'adposition' });
    expect(acc.tokens[1].gloss).toBe('through');
    expect(acc.tokens[2].role).toBe('complement');
    const gen = checkSentence(L, `${n('w_hen', 'nom')} pa ${n('w_talo', 'gen')} ${v('prs')}.`);
    expect(errors(gen)).toEqual([]);
    expect(gen.tokens[1].gloss).toBe('by.means.of');
  });
  it('flags a case it does not take, with the fix', () => {
    const r = checkSentence(L, `${n('w_hen', 'nom')} pa ${n('w_talo', 'nom')} ${v('prs')}.`);
    const e = errors(r);
    expect(e).toHaveLength(1);
    expect(e[0].message).toMatch(/“pa” takes the accusative or the genitive/);
    expect(e[0].suggestion).toBe(n('w_talo', 'acc'));
    // and the noun isn't read as a second subject
    expect(r.issues.some((i) => /Two subjects/.test(i.message))).toBe(false);
  });
  it('warns when it has no noun, and works as a postposition', () => {
    expect(checkSentence(L, `${n('w_hen', 'nom')} ${v('prs')} pa.`).issues.some((i) => /has no noun.* after it/.test(i.message))).toBe(true);
    const P = structuredClone(L);
    P.grammar.syntax!.adposition = 'post';
    const r = checkSentence(P, `${n('w_hen', 'nom')} ${n('w_talo', 'acc')} pa ${v('prs')}.`);
    expect(errors(r)).toEqual([]);
    expect(r.links).toContainEqual({ from: 1, to: 2, type: 'adposition' });
  });
  it('the builder makes the phrase in the right case', () => {
    const b = buildClause(L, { subject: { wordId: 'w_hen' }, verb: { wordId: 'w_amun' }, adpositional: [{ wordId: 'w_pa', meaning: 1, noun: { wordId: 'w_talo' } }] });
    expect(b.errors).toEqual([]);
    expect(b.text).toContain(`pa ${n('w_talo', 'gen')}`);
    expect(b.gloss).toContain('by.means.of');
    expect(errors(checkSentence(L, b.text))).toEqual([]);
  });
});

describe('clause rules', () => {
  it('a joining word wants a mood; the meaning that fits is glossed', () => {
    const ok = checkSentence(L, `${n('w_hen', 'nom')} ${v('prs')} si ${n('w_talo', 'nom')} ${v('fut')}.`);
    expect(errors(ok)).toEqual([]);
    expect(ok.tokens[2].gloss).toBe('so.that');
    expect(ok.tokens[2].role).toBe('joiner');
    expect(ok.links).toContainEqual({ from: 4, to: 2, type: 'clause' });
    expect(checkSentence(L, `${n('w_hen', 'nom')} ${v('prs')} si ${n('w_talo', 'nom')} ${v('prs')}.`).tokens[2].gloss).toBe('as');
    // (present and past are spelled alike in Velisi, so "ko" with one rule shows the error)
    const bad = checkSentence(L, `${n('w_hen', 'nom')} ${v('prs')} ko ${n('w_talo', 'nom')} ${v('prs')}.`);
    const e = errors(bad);
    expect(e).toHaveLength(1);
    expect(e[0].message).toMatch(/“ko” takes the future\./);
    expect(e[0].token).toBe(4);
    expect(e[0].suggestion).toBe(v('fut'));
  });
  it('a joining word with no rule allows any mood', () => {
    expect(errors(checkSentence(L, `${n('w_hen', 'nom')} ${v('prs')} ve ${n('w_talo', 'nom')} ${v('pst')}.`))).toEqual([]);
  });
  it('joining words at the end of their clause', () => {
    const E = structuredClone(L);
    E.grammar.syntax!.joinerPosition = 'end';
    const bad = checkSentence(E, `${n('w_talo', 'nom')} ${v('prs')} ko, ${n('w_hen', 'nom')} ${v('prs')}.`);
    expect(errors(bad).map((i) => i.token)).toEqual([1]);
    expect(errors(checkSentence(E, `${n('w_talo', 'nom')} ${v('fut')} ko, ${n('w_hen', 'nom')} ${v('prs')}.`))).toEqual([]);
  });
  it('generated sentences follow the rules', () => {
    const ps = generatePairs(L, { count: 40, seed: 2, compoundChance: 1, connectorWordIds: ['w_si', 'w_ko'] }).filter((p) => / (si|ko) /.test(p.conlang));
    expect(ps.length).toBeGreaterThan(5);
    for (const p of ps) expect(checkSentence(L, p.conlang).issues.filter((i) => /takes the/.test(i.message))).toEqual([]);
    expect(ps.some((p) => / (so that|as) /.test(p.english))).toBe(true);
  });
});

describe('the standard of comparison', () => {
  const cmp = f(L, 'w_lumi', { degree: 'cmp' });
  it('with a word: same case as the thing compared', () => {
    const ok = checkSentence(L, `${n('w_hen', 'nom')} ${cmp} ma ${n('w_talo', 'nom')} ${v('prs')}.`);
    expect(errors(ok)).toEqual([]);
    expect(ok.links).toContainEqual({ from: 3, to: 1, type: 'comparison' });
    expect(ok.tokens[3].role).toBe('standard');
    const bad = checkSentence(L, `${n('w_hen', 'nom')} ${cmp} ma ${n('w_talo', 'acc')} ${v('prs')}.`);
    expect(errors(bad)[0]?.message).toMatch(/same case as “hen”: the nominative/);
    expect(errors(bad)[0]?.suggestion).toBe(n('w_talo', 'nom'));
  });
  it('with a word and a fixed case', () => {
    const C = structuredClone(L);
    C.grammar.syntax!.comparison!.case = { case: 'gen' };
    const bad = checkSentence(C, `${n('w_hen', 'nom')} ${cmp} ma ${n('w_talo', 'nom')} ${v('prs')}.`);
    expect(errors(bad)[0]?.message).toMatch(/the noun is in the genitive/);
  });
  it('with a case: the noun in that case is the standard when something is comparative', () => {
    const C = structuredClone(L);
    C.grammar.syntax!.comparison = { degree: { degree: 'cmp' }, marking: 'case', case: { case: 'gen' } };
    const r = checkSentence(C, `${n('w_hen', 'nom')} ${cmp} ${n('w_talo', 'gen')} ${v('prs')}.`);
    expect(errors(r)).toEqual([]);
    expect(r.tokens[2].role).toBe('standard');
    // without a comparative it's an ordinary possessor
    expect(checkSentence(C, `${n('w_talo', 'gen')} ${n('w_hen', 'nom')} ${v('prs')}.`).tokens[0].role).toBe('possessor');
  });
  it('the AI summary describes all three', () => {
    const s = grammarSummary(L);
    expect(s).toMatch(/pa \(through \+ accusative; by means of \+ genitive\)/);
    expect(s).toMatch(/si \(so that: future; as: present\)/);
    expect(s).toMatch(/Comparison: comparative \+ “ma” \(than\) \+ a noun in the same case/);
  });
});
