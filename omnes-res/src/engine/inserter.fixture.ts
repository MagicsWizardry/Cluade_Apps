// Test fixture: an "inserter" language with Matthew's declensions (Brun, Tulpe).
import { emptyLanguage } from './defaults';
import { read } from './orthography';
import type { InflectionClass, InflectionRule, LanguageDoc, Word } from './types';

const VOWELS = ['a', 'e', 'i', 'o', 'u', 'aː', 'eː', 'iː', 'oː', 'uː', 'au', 'ou', 'ai', 'ei', 'æ'];
const CONS = ['b', 'r', 't', 'l', 'p', 's', 'm', 'd', 'k', 'n', 'z', 'j', 'g', 'v'];
const SPELL: Record<string, string> = { aː: 'ā', eː: 'ē', iː: 'ī', oː: 'ō', uː: 'ū', j: 'y' };

export const CASES = ['nom', 'acc', 'gen', 'abl', 'dat', 'ins', 'loc', 'voc'];
export const CASE_ABBR: Record<string, string> = { nom: 'NOM', acc: 'ACC', gen: 'GEN', abl: 'ABL', dat: 'DAT', ins: 'INS', loc: 'LOC', voc: 'VOC' };
// Matthew's table: X = gendered vowel, V = base vowel. Singular nominative replaces the last vowel with X.
const SG: Record<string, string> = { acc: '{X}s', gen: '{X}p', abl: '{X}m', dat: '{X}d', ins: '{X}t', loc: '{X}b' };
const PL: Record<string, string> = { nom: '{X}n', acc: '{X}st', gen: '{X}pl', abl: '{X}mj', dat: '{X}dj', ins: '{X}tz', loc: '{X}br', voc: '{V}k' };

function declension(id: string, name: string, posId: string, m: string, f: string, n: string): InflectionClass {
  const rules: InflectionRule[] = [];
  for (const c of CASES) {
    const sg = c === 'nom' ? { type: 'replaceVowel' as const, vowel: 'last' as const, affix: '{X}' } : c === 'voc' ? { type: 'none' as const } : { type: 'infix' as const, position: 'beforeLastV' as const, affix: SG[c] };
    rules.push({ id: `${id}_${c}_sg`, when: { case: [c], number: ['sg'] }, op: sg });
    rules.push({ id: `${id}_${c}_pl`, when: { case: [c], number: ['pl'] }, op: { type: 'infix', position: 'beforeLastV', affix: PL[c] } });
  }
  return { id, name, posId, slots: [{ id: 'slot', name: 'case + number', rules }], stems: [], boundaryRules: [], gendered: { categoryId: 'gender', vowels: { m, f, n } } };
}

export function inserter(): LanguageDoc {
  const L = emptyLanguage('p', 'Inserter');
  L.phonology.phonemes = [...CONS, ...VOWELS].map((ipa) => ({ ipa, weight: 1 }));
  // "ae" and "æ" are the same vowel; "ae" is listed first so it's how æ is written.
  L.orthography.entries = [...CONS, ...VOWELS].map((ipa) => ({ ipa, spelling: SPELL[ipa] ?? (ipa === 'æ' ? 'ae' : ipa) }));
  L.orthography.entries.push({ ipa: 'æ', spelling: 'æ' });
  const g = L.grammar;
  g.categories = [
    { id: 'gender', name: 'Gender', values: [{ id: 'm', name: 'masculine', abbr: 'M' }, { id: 'f', name: 'feminine', abbr: 'F' }, { id: 'n', name: 'neuter', abbr: 'N' }] },
    { id: 'case', name: 'Case', values: CASES.map((c) => ({ id: c, name: c, abbr: CASE_ABBR[c] })) },
    { id: 'number', name: 'Number', values: [{ id: 'sg', name: 'singular', abbr: 'SG' }, { id: 'pl', name: 'plural', abbr: 'PL' }] },
  ];
  g.partsOfSpeech = [
    {
      id: 'noun', name: 'Noun', abbr: 'n', categoryIds: ['gender', 'case', 'number'],
      fixed: [{ categoryId: 'gender', byBaseVowel: { m: ['i', 'o', 'aː', 'uː', 'au'], f: ['a', 'u', 'eː', 'oː', 'ou'], n: ['e', 'iː', 'æ', 'ai', 'ei'] } }],
      autoClass: ['d1', 'd2', 'd3'],
    },
    { id: 'adj', name: 'Adjective', abbr: 'adj', categoryIds: ['gender', 'case', 'number'] },
    { id: 'verb', name: 'Verb', abbr: 'v', categoryIds: [] },
  ];
  g.classes = [
    declension('d1', '1st declension', 'noun', 'i', 'a', 'e'),
    declension('d2', '2nd declension', 'noun', 'o', 'u', 'æ'),
    declension('d3', '3rd declension', 'noun', 'aː', 'oː', 'iː'),
    declension('a1', 'Adjectives', 'adj', 'i', 'a', 'e'),
  ];
  const w = (id: string, spelling: string, posId: string, gloss: string, extra: Partial<Word> = {}): Word => ({
    id, lemma: read(spelling, L.orthography).ipa, posId, meanings: [{ gloss }], tags: [], overrides: {}, stems: {}, origin: { type: 'root' }, created: 0, updated: 0, ...extra,
  });
  L.words = [
    w('brun', 'Brun', 'noun', 'flower'),
    w('tulpe', 'Tulpe', 'noun', 'tulip'),
    w('kirau', 'Kirau', 'noun', 'hill'),
    w('morasen', 'Morasen', 'noun', 'marsh'),
    w('gron', 'Gron', 'adj', 'green', { classId: 'a1' }),
    w('vel', 'Vel', 'verb', 'grow'),
  ];
  return L;
}

