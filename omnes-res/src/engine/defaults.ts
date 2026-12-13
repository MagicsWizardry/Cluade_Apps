import { uid } from './core';
import type { LanguageDoc, Word, Operation } from './types';
import { SCHEMA_VERSION } from './types';

export function emptyLanguage(projectId: string, name: string): LanguageDoc {
  const ph = ['p', 't', 'k', 'm', 'n', 's', 'l', 'j', 'w', 'a', 'e', 'i', 'o', 'u'];
  return {
    schemaVersion: SCHEMA_VERSION,
    id: uid('lang_'),
    projectId,
    name,
    description: '',
    phonology: {
      phonemes: ph.map((ipa) => ({ ipa, weight: 1 })),
      groups: [
        { id: uid('g_'), symbol: 'C', name: 'Consonants', members: [], natural: 'consonant' },
        { id: uid('g_'), symbol: 'V', name: 'Vowels', members: [], natural: 'vowel' },
      ],
    },
    phonotactics: {
      patterns: [
        { id: uid('sp_'), pattern: 'CV', weight: 4, position: 'any' },
        { id: uid('sp_'), pattern: 'CVC', weight: 1, position: 'any' },
        { id: uid('sp_'), pattern: 'V', weight: 1, position: 'initial' },
      ],
      syllableWeights: [2, 4, 2, 1],
      optionalChance: 0.5,
      forbidden: [],
      stress: 'penult',
    },
    orthography: { entries: ph.map((ipa) => ({ ipa, spelling: ipa === 'j' ? 'y' : ipa })) },
    grammar: {
      categories: [],
      partsOfSpeech: [
        { id: uid('pos_'), name: 'Noun', abbr: 'n', categoryIds: [] },
        { id: uid('pos_'), name: 'Verb', abbr: 'v', categoryIds: [] },
        { id: uid('pos_'), name: 'Adjective', abbr: 'adj', categoryIds: [] },
        { id: uid('pos_'), name: 'Adverb', abbr: 'adv', categoryIds: [] },
        { id: uid('pos_'), name: 'Particle', abbr: 'part', categoryIds: [] },
      ],
      classes: [],
      sandhi: [],
      derivations: [],
      compounds: [],
    },
    words: [],
    tags: [],
    scripts: [],
    texts: [],
    soundChanges: [],
    generatorLocked: [],
  };
}

const op = (type: Operation['type'], affix?: string): Operation => ({ type, affix });

/** A small complete example language showing how the parts connect. */
export function sampleLanguage(projectId: string): LanguageDoc {
  const L = emptyLanguage(projectId, 'Velisi');
  L.autonym = 'velisi';
  L.description = 'Example language: noun cases with a plural that changes by stem, verb tenses, a boundary sound change (t → ch before i), an agent-noun derivation and a compound.';
  const ph = ['p', 't', 'k', 'b', 'd', 'g', 'm', 'n', 'ŋ', 's', 'ʃ', 'h', 'tʃ', 'l', 'r', 'j', 'w', 'v', 'a', 'e', 'i', 'o', 'u'];
  const weights: Record<string, number> = { t: 4, k: 3, n: 4, s: 3, l: 3, r: 3, a: 5, e: 4, i: 4, o: 3, u: 2, ŋ: 1, h: 1, tʃ: 1, g: 1, b: 1 };
  L.phonology.phonemes = ph.map((ipa) => ({ ipa, weight: weights[ipa] ?? 2 }));
  L.phonology.groups.push(
    { id: 'g_nasal', symbol: 'N', name: 'Nasals', members: [], natural: 'nasal' },
    { id: 'g_liq', symbol: 'L', name: 'Liquids', members: [], natural: 'liquid' },
  );
  L.phonotactics.patterns = [
    { id: 'sp1', pattern: 'CV', weight: 6, position: 'any' },
    { id: 'sp2', pattern: 'CV{N,L,s,t}', weight: 2, position: 'any' },
    { id: 'sp3', pattern: 'V', weight: 1, position: 'initial' },
    { id: 'sp4', pattern: 'VN', weight: 1, position: 'initial' },
  ];
  L.phonotactics.forbidden = ['#ŋ', 'ji', 'wu'];
  L.phonotactics.syllableWeights = [1, 4, 3, 1];
  const spell: Record<string, string> = { ʃ: 'sh', tʃ: 'ch', ŋ: 'ng', j: 'y' };
  const order = ['a', 'b', 'tʃ', 'd', 'e', 'g', 'h', 'i', 'k', 'l', 'm', 'n', 'ŋ', 'o', 'p', 'r', 's', 'ʃ', 't', 'u', 'v', 'w', 'j'];
  L.orthography.entries = order.map((ipa) => ({ ipa, spelling: spell[ipa] ?? ipa }));

  const g = L.grammar;
  g.categories = [
    { id: 'number', name: 'Number', values: [{ id: 'sg', name: 'singular', abbr: 'SG' }, { id: 'pl', name: 'plural', abbr: 'PL' }] },
    {
      id: 'case', name: 'Case',
      values: [
        { id: 'nom', name: 'nominative', abbr: 'NOM' },
        { id: 'acc', name: 'accusative', abbr: 'ACC' },
        { id: 'gen', name: 'genitive', abbr: 'GEN' },
      ],
    },
    {
      id: 'tense', name: 'Tense',
      values: [
        { id: 'prs', name: 'present', abbr: 'PRS' },
        { id: 'pst', name: 'past', abbr: 'PST' },
        { id: 'fut', name: 'future', abbr: 'FUT' },
      ],
    },
    {
      id: 'person', name: 'Person',
      values: [
        { id: 'p1', name: 'first person', abbr: '1' },
        { id: 'p2', name: 'second person', abbr: '2' },
        { id: 'p3', name: 'third person', abbr: '3' },
      ],
    },
  ];
  g.partsOfSpeech = [
    { id: 'noun', name: 'Noun', abbr: 'n', categoryIds: ['number', 'case'], generator: { syllableWeights: [1, 4, 2, 0] } },
    { id: 'verb', name: 'Verb', abbr: 'v', categoryIds: ['tense', 'person'], generator: { syllableWeights: [3, 3, 0, 0], mustMatch: 'C#' } },
    { id: 'adj', name: 'Adjective', abbr: 'adj', categoryIds: [], generator: { mustMatch: 'i#' } },
    { id: 'part', name: 'Particle', abbr: 'part', categoryIds: [] },
  ];
  g.classes = [
    {
      id: 'cls_noun', name: 'Nouns', posId: 'noun', stems: [], boundaryRules: [],
      notes: 'Vowel stems take -r in the plural, consonant stems take -i.',
      slots: [
        {
          id: 'slot_num', name: 'Number',
          rules: [
            { id: 'r1', when: { number: ['pl'] }, condition: 'V#', op: op('suffix', 'r') },
            { id: 'r2', when: { number: ['pl'] }, op: op('suffix', 'i') },
          ],
        },
        {
          id: 'slot_case', name: 'Case',
          rules: [
            { id: 'r3', when: { case: ['acc'] }, condition: 'V#', op: op('suffix', 'n') },
            { id: 'r3b', when: { case: ['acc'] }, op: op('suffix', 'en') },
            { id: 'r4', when: { case: ['gen'] }, op: op('suffix', 'ʃa') },
          ],
        },
      ],
    },
    {
      id: 'cls_verb', name: 'Verbs', posId: 'verb', stems: [], boundaryRules: ['e > ∅ / _+V'],
      slots: [
        {
          id: 'slot_tense', name: 'Tense',
          rules: [
            { id: 'r5', when: { tense: ['pst'] }, op: op('prefix', 'e') },
            { id: 'r6', when: { tense: ['fut'] }, op: op('suffix', 'ra') },
          ],
        },
        {
          id: 'slot_person', name: 'Person',
          rules: [
            { id: 'r7', when: { person: ['p1'] }, op: op('suffix', 'm') },
            { id: 'r8', when: { person: ['p2'] }, op: op('suffix', 's') },
          ],
        },
      ],
    },
  ];
  g.sandhi = ['t becomes tʃ before +i'];
  g.derivations = [
    { id: 'der_agent', name: 'Agent noun', fromPosId: 'verb', toPosId: 'noun', toClassId: 'cls_noun', op: op('suffix', 'ol'), gloss: 'AGT', meaning: 'one who {}s' },
  ];
  g.compounds = [{ id: 'cmp_plain', name: 'Simple compound', linker: '', head: 'last', resultPosId: 'noun' }];

  L.tags = [
    { id: 'tag_arch', name: 'archaic', color: '#b4690e' },
    { id: 'tag_formal', name: 'formal', color: '#5b5bd6' },
    { id: 'tag_north', name: 'Northern Reaches', color: '#2f8f5b' },
  ];
  const now = Date.now();
  const w = (id: string, lemma: string, posId: string, gloss: string, extra: Partial<Word> = {}): Word => ({
    id, lemma, posId, classId: posId === 'noun' ? 'cls_noun' : posId === 'verb' ? 'cls_verb' : undefined,
    meanings: [{ gloss }], tags: [], overrides: {}, stems: {}, origin: { type: 'root' }, created: now, updated: now, ...extra,
  });
  L.words = [
    w('w_talo', 'talo', 'noun', 'house', { meanings: [{ gloss: 'house', definition: 'a dwelling; also a family line' }] }),
    w('w_mirat', 'mirat', 'noun', 'river'),
    w('w_suna', 'suna', 'noun', 'sun', { tags: ['tag_formal'] }),
    w('w_hen', 'hen', 'noun', 'stone', { tags: ['tag_north'] }),
    w('w_ken', 'ken', 'verb', 'see', { overrides: { 'person=p3|tense=pst': 'kaŋ' } }),
    w('w_amun', 'amun', 'verb', 'sing'),
    w('w_lumi', 'lumi', 'adj', 'bright'),
    w('w_ve', 've', 'part', 'and', { tags: ['tag_arch'] }),
    w('w_amunol', 'amunol', 'noun', 'singer', { lemmaAuto: true, origin: { type: 'derived', ruleId: 'der_agent', sourceId: 'w_amun' } }),
    w('w_sunatalo', 'sunatalo', 'noun', 'temple', { lemmaAuto: true, origin: { type: 'compound', patternId: 'cmp_plain', sourceIds: ['w_suna', 'w_talo'] }, meanings: [{ gloss: 'temple', definition: 'literally "sun-house"' }] }),
  ];
  L.texts = [{ id: 'txt1', title: 'First sentence', body: 'Amunol mirachin ken. Talor lumi ve sunatalo.', translation: 'The singer sees the rivers. The houses and the temple are bright.', updated: now }];
  L.soundChanges = [
    { id: 'sc1', name: 'Velisi → Low Velisi', rules: [{ id: 'sc1r1', rule: 'k > h / V_V', enabled: true }, { id: 'sc1r2', rule: 'o > u / _#', enabled: true }] },
  ];
  return L;
}

/** Bring older documents up to the current schema. */
export function migrate(doc: LanguageDoc): LanguageDoc {
  const d = { ...doc };
  d.schemaVersion = SCHEMA_VERSION;
  d.tags ??= [];
  d.scripts ??= [];
  d.texts ??= [];
  d.soundChanges ??= [];
  d.generatorLocked ??= [];
  d.grammar = { ...d.grammar, sandhi: d.grammar.sandhi ?? [], derivations: d.grammar.derivations ?? [], compounds: d.grammar.compounds ?? [] };
  d.words = d.words.map((w) => ({ ...w, overrides: w.overrides ?? {}, stems: w.stems ?? {}, tags: w.tags ?? [], origin: w.origin ?? { type: 'root' } }));
  return d;
}
