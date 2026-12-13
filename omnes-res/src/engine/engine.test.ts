import { describe, it, expect } from 'vitest';
import {
  markKey, bundleKey,
  bestBase, findGaps, coreCoverage, SWADESH_207, LEIPZIG_JAKARTA_100,
  sampleLanguage, inventory, segment, applyRulesToString, toNotation, parseRule, spell, read, syllabify,
  validate, generateWords, seededRng, inflect, paradigm, lemmaContext, effectiveLemma, glossText, glossLines,
  searchDictionary, snapshotForms, diffSnapshots, pronounce, deriveDaughter, textToGlyphs, strokeToPolygons,
  previewSet, syncDaughter, ancestry, reflexes, familyTree, buildClause, checkSentence, guessSyntax,
  generatePairs, exportPairs, corpusLines, englishClause, englishNP, pluralize,
  checkText, knownWords, splitSentences, bundleLabel, grammarSummary,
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

describe('daughter languages', () => {
  const set = L.soundChanges[0];
  it('previews a set across the lexicon', () => {
    const p = previewSet(L, set);
    expect(p.rows.length).toBe(L.words.length);
    expect(p.rows.find((r) => r.word.id === 'w_talo')!.after).toBe('talu');
    expect(p.changed).toBeGreaterThan(0);
    expect(p.ruleHits.get('o > u / _#')).toBeGreaterThan(0);
    expect(previewSet(L, { rules: [{ id: 'q', rule: 'k > x', enabled: true }] }).newSounds).toContain('x');
  });
  it('syncs: unedited words follow, edited words are kept, new words are added', () => {
    const d = deriveDaughter(L, set, 'Low Velisi');
    const parent = structuredClone(L);
    parent.words.find((w) => w.id === 'w_talo')!.lemma = 'tali';
    parent.words.push({ ...structuredClone(parent.words[0]), id: 'w_new', lemma: 'moko', lemmaAuto: false, origin: { type: 'root' } });
    const amun = d.words.find((w) => w.origin.type === 'inherited' && w.origin.parentWordId === 'w_amun')!;
    amun.lemma = 'amon'; // hand edit
    parent.words.find((w) => w.id === 'w_amun')!.lemma = 'amuno';
    const r = syncDaughter(parent, d, set);
    const by = (pid: string) => r.doc.words.find((w) => w.origin.type === 'inherited' && w.origin.parentWordId === pid)!;
    expect(by('w_talo').lemma).toBe('tali');
    expect(by('w_new').lemma).toBe('mohu');
    expect(by('w_amun').lemma).toBe('amon');
    expect(r.counts.add).toBe(1);
    expect(r.counts.kept).toBe(1);
    expect(r.counts.update).toBeGreaterThanOrEqual(1);
  });
  it('follows ancestry and reflexes across generations', () => {
    const d1 = deriveDaughter(L, set, 'Middle');
    const set2 = { id: 'x', name: 'x', rules: [{ id: 'r', rule: 'u > o / _#', enabled: true }] };
    const d2 = deriveDaughter(d1, set2, 'Modern');
    const docs = new Map([L, d1, d2].map((d) => [d.id, d]));
    const w2 = d2.words.find((w) => w.lemma === 'talo')!;
    const chain = ancestry(docs, d2, w2);
    expect(chain.map((g) => g.word.lemma)).toEqual(['talo', 'talu', 'talo']);
    const rx = reflexes(docs, L, word('w_talo'));
    expect(rx.map((r) => [r.lang.name, r.depth])).toEqual([['Middle', 1], ['Modern', 2]]);
    const tree = familyTree([...docs.values()].map((d) => ({ id: d.id, name: d.name, parentId: d.parentId })));
    expect(tree.length).toBe(1);
    expect(tree[0].children[0].children[0].name).toBe('Modern');
  });
});

describe('syntax', () => {
  it('guesses settings from the grammar', () => {
    const s = guessSyntax(L);
    expect(s.roleMarking.object).toEqual({ case: 'acc' });
    expect(s.verbAgreesWith).toEqual(['person']);
  });
  it('builds a clause in order with case and agreement', () => {
    const b = buildClause(L, { subject: { wordId: 'w_amunol' }, object: { wordId: 'w_mirat', bundle: { number: 'pl' } }, verb: { wordId: 'w_ken' } });
    expect(b.text).toBe('Amunol mirachin ken.');
    expect(b.gloss).toBe('singer river-PL-ACC see');
  });
  it('checks order, agreement and unknown words', () => {
    expect(checkSentence(L, 'Amunol mirachin ken.').issues).toEqual([]);
    expect(checkSentence(L, 'Mirachin amunol ken.').issues[0].message).toMatch(/SOV/);
    const agr = checkSentence(L, 'Amunol mirachin kenm.');
    expect(agr.ok).toBe(false);
    expect(agr.issues[0].suggestion).toBe('ken');
    expect(checkSentence(L, 'Amunol blorvi ken.').issues[0].message).toMatch(/blorvi/);
    expect(checkSentence(L, 'Talor lumi ve sunatalo.').ok).toBe(true);
  });
});

describe('sentence pairs and corpus', () => {
  it('writes plain English', () => {
    expect(pluralize('wolf')).toBe('wolves');
    expect(pluralize('city')).toBe('cities');
    const s = englishNP('singer', {});
    expect(englishClause({ subject: s, verb: 'see', tense: 'present', object: 'the rivers', mood: 'statement' })).toBe('the singer sees the rivers');
    expect(englishClause({ subject: s, verb: 'sing', tense: 'past', mood: 'question' })).toBe('did the singer sing');
    expect(englishClause({ subject: s, verb: 'see', tense: 'future', negative: true, mood: 'statement' })).toBe('the singer will not see');
  });
  it('generates correct, varied, deduplicated pairs', () => {
    const ps = generatePairs(L, { count: 300, seed: 7 });
    expect(ps.length).toBeGreaterThan(200);
    expect(new Set(ps.map((p) => p.conlang)).size).toBe(ps.length);
    expect(new Set(ps.map((p) => p.type)).size).toBeGreaterThanOrEqual(4);
    expect(ps.some((p) => /lumi lumi/.test(p.conlang))).toBe(false);
    for (const p of ps.slice(0, 80)) expect(checkSentence(L, p.conlang.replace(/[“”]/g, '')).ok).toBe(true);
    expect(generatePairs(L, { count: 20, seed: 7 }).map((p) => p.conlang)).toEqual(ps.slice(0, 20).map((p) => p.conlang));
  });
  it('aligns texts and exports JSONL', () => {
    const lines = corpusLines(L, L.texts[0]);
    expect(lines.length).toBe(2);
    expect(lines[0].gloss).toBe('singer river-PL-ACC see');
    const out = exportPairs(L, generatePairs(L, { count: 4 }), { format: 'jsonl-chat' }).trim().split('\n');
    expect(out.length).toBe(4);
    expect(JSON.parse(out[0]).messages[2].role).toBe('assistant');
  });
});

describe('vocabulary gaps', () => {
  it('folds English forms to the dictionary form', () => {
    const cases: [string, string][] = [['rivers', 'river'], ['walked', 'walk'], ['loved', 'love'], ['went', 'go'], ['better', 'good'], ['biggest', 'big'], ["singers'", 'singer'], ["Arwen's", 'arwen'], ['wolves', 'wolf'], ['cities', 'city'], ['running', 'run'], ['making', 'make'], ['seen', 'see'], ['dies', 'die']];
    for (const [w, b] of cases) expect(bestBase(w)).toBe(b);
  });
  it('lists missing words with names and common words marked', () => {
    const r = findGaps(L, 'The singers walked to the old house by the rivers. Arwen saw the bright sun and the moons. The dogs were running toward Arwen\'s house.');
    const by = new Map(r.words.map((w) => [w.base, w]));
    expect(by.has('singer')).toBe(false);
    expect(by.has('river')).toBe(false);
    expect(by.get('Arwen')!.count).toBe(2);
    expect(by.get('dog')!.forms).toEqual(['dogs']);
    expect(by.get('Arwen')!.isName).toBe(true);
    expect(by.get('the')!.isFunction).toBe(true);
    expect(by.get('the')!.pos).toBe('');
    expect(by.get('run')!.pos).toBe('verb');
    expect(by.get('old')!.pos).toBe('adjective');
    expect(by.get('moon')!.pos).toBe('noun');
    const ignored = { ...L, vocab: { ignored: ['dog'], sources: [] } };
    expect(findGaps(ignored, 'the dogs').words.some((w) => w.base === 'dog')).toBe(false);
  });
  it('measures core list coverage', () => {
    expect(SWADESH_207.length).toBe(207);
    expect(LEIPZIG_JAKARTA_100.length).toBe(100);
    const cov = coreCoverage(L, SWADESH_207).filter((c) => c.covered).map((c) => c.item.english);
    expect(cov).toContain('river');
    expect(cov).not.toContain('seed');
  });
});

describe('word meanings', () => {
  const M = structuredClone(L);
  const w = (id: string) => M.words.find((x) => x.id === id)!;
  w('w_amunol').kinds = ['person'];
  w('w_mirat').kinds = ['place'];
  w('w_ken').subjectKinds = ['agent'];
  const odd = buildClause(M, { subject: { wordId: 'w_mirat' }, object: { wordId: 'w_amunol' }, verb: { wordId: 'w_ken' } }).text;
  it('flags a subject that does not suit the verb', () => {
    const r = checkSentence(M, odd);
    const flag = r.issues.find((i) => i.meaning);
    expect(flag?.message).toMatch(/things that can act/);
    expect(flag?.severity).toBe('warning');
    expect(checkSentence(M, 'Amunol mirachin ken.').issues).toEqual([]);
  });
  it('remembers the author accepting or rejecting it', () => {
    const key = markKey('w_ken', 'subject', 'w_mirat');
    expect(checkSentence({ ...M, meaningMarks: { [key]: 'ok' } }, odd).issues.some((i) => i.meaning)).toBe(false);
    const wrong = checkSentence({ ...M, meaningMarks: { [key]: 'wrong' } }, odd).issues.find((i) => i.meaning);
    expect(wrong?.severity).toBe('error');
  });
  it('generates only sensible subjects', () => {
    const ps = generatePairs(M, { count: 200, seed: 3 });
    expect(ps.length).toBeGreaterThan(50);
    for (const p of ps) expect(checkSentence(M, p.conlang.replace(/[“”]/g, '')).issues.filter((i) => i.meaning)).toEqual([]);
  });
});

describe('case-driven checking', () => {
  // Velisi with adjectives that agree in number and case, like Latin.
  const C = structuredClone(L);
  C.grammar.partsOfSpeech.find((p) => p.id === 'adj')!.categoryIds = ['number', 'case'];
  C.grammar.classes.push({ ...structuredClone(C.grammar.classes.find((c) => c.posId === 'noun')!), id: 'adjc', posId: 'adj', name: 'Adjectives' });
  C.words.find((w) => w.id === 'w_lumi')!.classId = 'adjc';
  C.grammar.syntax = guessSyntax(C);
  const ctx = lemmaContext(C);
  const form = (id: string, b: Record<string, string>) => spell(inflect(C, ctx.byId.get(id)!, b, ctx).ipa, C.orthography);
  const rivers = form('w_mirat', { number: 'pl', case: 'acc' });
  const bright = form('w_lumi', { number: 'pl', case: 'acc' });
  const roles = (r: ReturnType<typeof checkSentence>) => r.tokens.map((t) => t.role).join(' ');

  it('links a split adjective to the noun it agrees with', () => {
    const r = checkSentence(C, `Amunol ${rivers} ken ${bright}.`);
    expect(r.issues).toEqual([]);
    expect(r.links).toContainEqual({ from: 3, to: 1, type: 'modifier' });
    expect(roles(r)).toBe('subject object verb modifier');
  });
  it('reads roles from case in any order, with strictness settings', () => {
    const s = `${rivers[0].toUpperCase() + rivers.slice(1)} amunol ken.`;
    expect(roles(checkSentence(C, s))).toBe('object subject verb');
    expect(checkSentence(C, s).issues[0].severity).toBe('warning');
    const U = { ...C, grammar: { ...C.grammar, syntax: { ...C.grammar.syntax!, orderStrength: { clause: { strength: 'usually' as const } } } } };
    expect(checkSentence(U, s).issues.map((i) => i.severity)).toEqual(['note']);
    expect(checkSentence(U, s).ok).toBe(true);
  });
  it('links a genitive to its owner', () => {
    const b = buildClause(C, { subject: { wordId: 'w_talo', possessor: { wordId: 'w_amunol' } }, verb: { wordId: 'w_amun' } });
    const r = checkSentence(C, b.text);
    expect(r.links).toContainEqual({ from: 0, to: 1, type: 'possessor' });
    expect(r.issues).toEqual([]);
  });
  it('uses a verb’s own case frame', () => {
    const F = structuredClone(C);
    F.words.find((w) => w.id === 'w_ken')!.caseFrame = { object: { case: 'gen' } };
    const wrong = checkSentence(F, `Amunol ${rivers} ken.`);
    expect(wrong.ok).toBe(false);
    expect(wrong.issues[0].message).toMatch(/genitive/);
    const fixed = wrong.issues[0].suggestion!;
    const r = checkSentence(F, `Amunol ${fixed} ken.`);
    expect(r.issues).toEqual([]);
    expect(roles(r)).toBe('subject object verb');
  });
  it('offers a choice when a sentence can be read two ways, and keeps it', () => {
    const A = structuredClone(C);
    for (const id of ['w_talo', 'w_hen']) {
      const w = A.words.find((x) => x.id === id)!;
      w.overrides[bundleKey({ number: 'sg', case: 'acc' })] = w.lemma;
    }
    A.grammar.syntax!.orderStrength = { clause: { strength: 'usually' } };
    const r = checkSentence(A, 'Talo hen ken.');
    expect(r.ambiguities[0].options.length).toBe(2);
    expect(roles(r)).toBe('subject object verb');
    expect(roles(checkSentence(A, 'Talo hen ken.', { 0: 1 }))).toBe('object subject verb');
    A.grammar.syntax!.orderStrength = { clause: { strength: 'always' } };
    expect(checkSentence(A, 'Talo hen ken.').ambiguities).toEqual([]);
  });
  it('generates freer orders as often as the settings say', () => {
    const G = structuredClone(C);
    G.grammar.syntax!.orderStrength = { clause: { strength: 'usually', share: 0.7 } };
    const ps = generatePairs(G, { count: 300, seed: 11, typeWeights: { narration: 1 } });
    const checked = ps.map((p) => checkSentence(G, p.conlang.replace(/[“”]/g, '')));
    expect(checked.every((r) => r.ok)).toBe(true);
    const withBoth = checked.filter((r) => r.tokens.some((t) => t.role === 'subject') && r.tokens.some((t) => t.role === 'object'));
    const usual = withBoth.filter((r) => !r.issues.some((i) => /Unusual order/.test(i.message)));
    expect(withBoth.length).toBeGreaterThan(40);
    const share = usual.length / withBoth.length;
    expect(share).toBeGreaterThan(0.55);
    expect(share).toBeLessThan(0.9);
  });
  it('keeps a genitive with its owner even when the verb takes a genitive object', () => {
    const F = structuredClone(C);
    F.words.find((w) => w.id === 'w_ken')!.caseFrame = { object: { case: 'gen' } };
    const r = checkSentence(F, `Amunolsha talo ${rivers} ken.`);
    expect(r.links).toContainEqual({ from: 0, to: 1, type: 'possessor' });
    expect(r.issues[0].message).toMatch(/genitive/);
  });
});

describe('checking running text', () => {
  const t = '  “Amunol mirachin kenm,” 😀 she said. Mirachin amunol ken!\nBlorp talo amun';
  const at = (a: number, b: number) => t.slice(a, b);
  it('splits sentences with offsets into the original text', () => {
    const s = splitSentences(t);
    expect(s.map((x) => x.text)).toEqual(['“Amunol mirachin kenm,” 😀 she said.', 'Mirachin amunol ken!', 'Blorp talo amun']);
    for (const x of s) expect(at(x.start, x.end)).toBe(x.text);
  });
  it('places problems on the right characters, emoji and curly quotes included', () => {
    const [a, b, c] = checkText(L, t);
    const kenm = a.problems.find((p) => at(p.start, p.end) === 'kenm')!;
    expect(kenm.kind).toBe('grammar');
    expect(kenm.suggestion).toBe('ken');
    expect(a.problems.filter((p) => p.kind === 'unknown-word').map((p) => at(p.start, p.end))).toEqual(['she', 'said']);
    expect(b.problems.some((p) => p.kind === 'order' && p.start === b.start && p.end === b.end)).toBe(true);
    expect(c.problems.find((p) => p.kind === 'unknown-word') && at(c.problems[0].start, c.problems[0].end)).toBe('Blorp');
  });
  it('knows words in any case and form', () => {
    const k = knownWords(L, ['Mirachin', 'ken', 'blorp', 'TALO']);
    expect(k.map((x) => x.known)).toEqual([true, true, false, true]);
    expect(k[0].lemmas.length).toBeGreaterThan(0);
  });
});

describe('forms that do not exist', () => {
  // Velisi verbs: no future in the first person, and the past exists only in the third person.
  const G = structuredClone(L);
  G.grammar.partsOfSpeech.find((p) => p.id === 'verb')!.gaps = [
    { id: 'g1', when: { tense: ['fut'], person: ['p1'] } },
    { id: 'g2', when: { tense: ['pst'] }, only: { person: ['p3'] } },
  ];
  const ken = G.words.find((w) => w.id === 'w_amun')!;
  it('removes them from tables with a reason', () => {
    const cells = paradigm(G, ken);
    const gone = cells.filter((c) => c.form.missing).map((c) => c.key).sort();
    expect(gone).toEqual(['person=p1|tense=fut', 'person=p1|tense=pst', 'person=p2|tense=pst']);
    expect(inflect(G, ken, { tense: 'fut', person: 'p1' }).gap).toBe('Verbs have no future first person form.');
    expect(inflect(G, ken, { tense: 'pst', person: 'p2' }).gap).toBe('Verbs have no past second person form.');
    expect(inflect(G, ken, { tense: 'pst', person: 'p3' }).missing).toBe(false);
  });
  it('a word can still have one as an exception', () => {
    const w = { ...ken, overrides: { 'person=p1|tense=fut': 'amuniko' } };
    expect(inflect(G, w, { tense: 'fut', person: 'p1' })).toMatchObject({ ipa: 'amuniko', missing: false });
  });
  it('the checker recognises and flags them; the builder refuses them', () => {
    const futFirst = inflect(L, ken, { tense: 'fut', person: 'p1' }).ipa; // the form the rules would make
    const written = spell(futFirst, G.orthography);
    const r = checkSentence(G, `Amunol ${written}.`);
    expect(r.issues.some((i) => i.message.includes('no future first person form'))).toBe(true);
    const b = buildClause(G, { verb: { wordId: ken.id, bundle: { tense: 'fut', person: 'p1' } } });
    expect(b.errors.join(' ')).toMatch(/no future first person form/);
    // generated sentences never use them
    for (const p of generatePairs(G, { count: 200, seed: 3 })) expect(p.conlang).not.toContain(written);
  });
});

describe('values that switch off other categories', () => {
  // Pretend the Velisi future has no person (like an infinitive has no person or number).
  const G = structuredClone(L);
  const verb = G.grammar.partsOfSpeech.find((p) => p.id === 'verb')!;
  verb.switchOffs = [{ id: 's1', when: { tense: ['fut'] }, off: ['person'] }];
  const ken = G.words.find((w) => w.id === 'w_amun')!;
  it('gives one form, keyed and glossed without the switched-off category', () => {
    const cells = paradigm(G, ken);
    const fut = cells.filter((c) => c.bundle.tense === 'fut');
    expect(fut.map((c) => c.key)).toEqual(['tense=fut']);
    expect(cells.length).toBe(paradigm(L, ken).length - 2);
    const any = inflect(G, ken, { tense: 'fut', person: 'p1' });
    expect(any.ipa).toBe(inflect(G, ken, { tense: 'fut' }).ipa);
    expect(any.morphemes.map((m) => m.gloss).join('-')).not.toMatch(/\b[123]\b|1SG|3SG|\.1|\.3/);
    expect(bundleLabel(G, fut[0].bundle)).toBe(bundleLabel(G, { tense: 'fut' }));
  });
  it('uses an irregular form typed earlier under one of the old cells', () => {
    const w = { ...ken, overrides: { 'person=p3|tense=fut': 'amunisa' } };
    expect(inflect(G, w, { tense: 'fut' })).toMatchObject({ ipa: 'amunisa', overridden: true });
    // a gap workaround ("future only in 3rd person") no longer removes it
    const G2 = structuredClone(G);
    G2.grammar.partsOfSpeech.find((p) => p.id === 'verb')!.gaps = [{ id: 'g', when: { tense: ['fut'] }, only: { person: ['p3'] } }];
    expect(inflect(G2, ken, { tense: 'fut' }).missing).toBe(false);
  });
  it('the checker expects no agreement, and the summary says so', () => {
    const fut = spell(inflect(G, ken, { tense: 'fut' }).ipa, G.orthography);
    const r = checkSentence(G, `Amunol ${fut}.`);
    expect(r.issues.filter((i) => /agree/.test(i.message))).toEqual([]);
    expect(grammarSummary(G)).toMatch(/future form has no person/);
    const b = buildClause(G, { verb: { wordId: ken.id, bundle: { tense: 'fut', person: 'p1' } } });
    expect(b.errors).toEqual([]);
  });
});
