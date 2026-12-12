/**
 * Omnes Res data model.
 *
 * Everything sound-related is stored as IPA. Spelling is always derived from
 * the orthography, so changing a spelling rule re-spells every word.
 * Inflected forms are never stored: they are computed from the grammar, and
 * only irregular overrides are saved on the word.
 */

export type ID = string;

export const SCHEMA_VERSION = 1;

// ---------------------------------------------------------------- phonology

export interface Phoneme {
  ipa: string;
  /** Relative frequency used by the word generator (0 = never generated). */
  weight: number;
}

export interface SoundGroup {
  id: ID;
  /** Single capital letter A–Z used in patterns and rules, e.g. C, V, N. */
  symbol: string;
  name: string;
  /** Explicit members (IPA). Ignored when `natural` is set. */
  members: string[];
  /** If set, members are computed from the inventory, e.g. "nasal". */
  natural?: string;
}

export type SyllablePosition = 'any' | 'initial' | 'medial' | 'final';

export interface SyllablePattern {
  id: ID;
  /** e.g. "(C)V(N)" — group symbols, IPA literals, ( ) optional, {a,b} sets */
  pattern: string;
  weight: number;
  position: SyllablePosition;
}

export type StressRule = 'none' | 'initial' | 'second' | 'penult' | 'antepenult' | 'final';

export interface Phonotactics {
  patterns: SyllablePattern[];
  /** Weights for words of 1, 2, 3 … syllables. */
  syllableWeights: number[];
  /** Chance (0–1) that an optional slot is filled when generating. */
  optionalChance: number;
  /** Sequence patterns that are not allowed, e.g. "ji", "CCC", "ŋ#". */
  forbidden: string[];
  stress: StressRule;
}

export interface OrthoEntry {
  ipa: string;
  spelling: string;
}

export interface Orthography {
  /** Order of entries is the alphabetical (collation) order. */
  entries: OrthoEntry[];
}

// ------------------------------------------------------------------ grammar

export interface CategoryValue {
  id: ID;
  name: string;
  /** Leipzig-style gloss abbreviation, e.g. ACC, PL. */
  abbr: string;
}

export interface Category {
  id: ID;
  name: string;
  values: CategoryValue[];
}

export interface GeneratorProfile {
  /** Override of syllable count weights for this part of speech. */
  syllableWeights?: number[];
  /** A sequence pattern every generated word must contain, e.g. "V#". */
  mustMatch?: string;
}

export interface PartOfSpeech {
  id: ID;
  name: string;
  abbr: string;
  categoryIds: ID[];
  generator?: GeneratorProfile;
}

export type OpType =
  | 'none'
  | 'suffix'
  | 'prefix'
  | 'circumfix'
  | 'infix'
  | 'reduplicate'
  | 'change';

export type InfixPosition = 'afterFirstC' | 'beforeFirstV' | 'afterFirstV' | 'beforeLastV';
export type ReduplicatePart = 'firstCV' | 'firstSyllable' | 'whole';

/** One morphological operation. Affix strings are IPA. */
export interface Operation {
  type: OpType;
  affix?: string; // suffix, prefix, infix; circumfix prefix part
  affix2?: string; // circumfix suffix part
  position?: InfixPosition; // infix
  part?: ReduplicatePart; // reduplicate
  side?: 'prefix' | 'suffix'; // reduplicate
  rule?: string; // change: sound-change rule(s), one per line
}

export interface InflectionRule {
  id: ID;
  /** Category → allowed values. Missing categories match anything. */
  when: Record<ID, ID[]>;
  /** Optional sequence pattern the current form must match, e.g. "V#". Prefix with ! to negate. */
  condition?: string;
  /** Start from a named stem instead of the current form's stem. */
  stem?: ID;
  op: Operation;
  /** Overrides the automatic gloss (abbreviations of the matched values). */
  gloss?: string;
}

/** An affix position. Within a slot the first matching rule wins. */
export interface Slot {
  id: ID;
  name: string;
  rules: InflectionRule[];
}

export interface StemDef {
  id: ID;
  name: string;
  /** Default derivation from the lemma (sound-change rules) when a word gives no stem. */
  derive?: string;
}

export interface InflectionClass {
  id: ID;
  name: string;
  posId: ID;
  slots: Slot[];
  stems: StemDef[];
  /** Sound changes applied at morpheme boundaries for this class. */
  boundaryRules: string[];
  notes?: string;
}

export interface DerivationRule {
  id: ID;
  name: string;
  fromPosId: ID;
  toPosId: ID;
  toClassId?: ID;
  op: Operation;
  /** Gloss abbreviation for the derivational morpheme, e.g. AGT. */
  gloss: string;
  /** Meaning template; {} is replaced by the source gloss, e.g. "one who {}s". */
  meaning: string;
}

export interface CompoundPattern {
  id: ID;
  name: string;
  /** IPA inserted between the parts, e.g. "o". */
  linker: string;
  head: 'first' | 'last';
  resultPosId?: ID;
}

export interface Grammar {
  categories: Category[];
  partsOfSpeech: PartOfSpeech[];
  classes: InflectionClass[];
  /** Language-wide boundary sound changes (sandhi). */
  sandhi: string[];
  derivations: DerivationRule[];
  compounds: CompoundPattern[];
}

// ------------------------------------------------------------------- words

export interface Meaning {
  /** Short gloss used in interlinear glossing, e.g. "house". */
  gloss: string;
  definition?: string;
}

export interface HistoryStep {
  rule: string;
  before: string;
  after: string;
}

export type WordOrigin =
  | { type: 'root' }
  | { type: 'derived'; ruleId: ID; sourceId: ID }
  | { type: 'compound'; patternId: ID; sourceIds: ID[] }
  /** Phase 2: inherited from a parent language through sound changes. */
  | { type: 'inherited'; parentLanguageId: ID; parentWordId: ID; history: HistoryStep[] }
  | { type: 'borrowed'; sourceLanguageId?: ID; sourceWordId?: ID; note?: string };

export interface Word {
  id: ID;
  /** IPA of the dictionary form. For derived/compound words with lemmaAuto, a cache. */
  lemma: string;
  /** Derived/compound/inherited: recompute lemma from its sources. */
  lemmaAuto?: boolean;
  posId: ID;
  classId?: ID;
  meanings: Meaning[];
  tags: ID[];
  /** bundle key → IPA. Empty string marks a form that does not exist. */
  overrides: Record<string, string>;
  /** Named stems (StemDef id → IPA). */
  stems: Record<ID, string>;
  origin: WordOrigin;
  notes?: string;
  /** IDs of user recordings stored on the server. */
  audio?: ID[];
  created: number;
  updated: number;
}

export interface Tag {
  id: ID;
  name: string;
  color: string;
}

// ----------------------------------------------------------------- scripts

export interface Stroke {
  points: [number, number][];
  width: number;
}

export interface Glyph {
  id: ID;
  /** The sound (IPA) or spelling sequence this glyph writes. */
  key: string;
  name?: string;
  strokes: Stroke[];
  /** Imported SVG path data, already in the 1000×1000 glyph box. */
  paths: string[];
  /** Advance width in glyph units (box is 1000 wide). */
  advance: number;
  /** Combining mark (vowel sign, diacritic): drawn over the previous glyph. */
  combining: boolean;
}

export interface Script {
  id: ID;
  name: string;
  kind: 'alphabet' | 'syllabary' | 'abugida' | 'logographic' | 'other';
  direction: 'ltr' | 'rtl';
  /** Glyph keys are matched against the IPA or against the spelling. */
  source: 'sound' | 'spelling';
  glyphs: Glyph[];
  spaceWidth: number;
}

// ------------------------------------------------------------ writing/texts

export interface Text {
  id: ID;
  title: string;
  body: string;
  translation: string;
  /** token index → chosen reading index when ambiguous */
  choices?: Record<number, number>;
  updated: number;
}

// --------------------------------------------- phase 2: diachronics (model)

export interface SoundChangeRule {
  id: ID;
  rule: string;
  note?: string;
  enabled: boolean;
}

export interface SoundChangeSet {
  id: ID;
  name: string;
  rules: SoundChangeRule[];
}

// ----------------------------------------------------------------- language

export interface LanguageDoc {
  schemaVersion: number;
  id: ID;
  projectId: ID;
  name: string;
  autonym?: string;
  description?: string;
  /** Phase 2: the language this one descends from. */
  parentId?: ID;
  branch?: { fromLanguageId: ID; soundChangeSetId?: ID; createdAt: number };
  phonology: { phonemes: Phoneme[]; groups: SoundGroup[] };
  phonotactics: Phonotactics;
  orthography: Orthography;
  grammar: Grammar;
  words: Word[];
  tags: Tag[];
  scripts: Script[];
  texts: Text[];
  soundChanges: SoundChangeSet[];
  /** Generator workbench: locked candidate words (IPA). */
  generatorLocked: string[];
}

export interface Project {
  id: ID;
  name: string;
  description?: string;
  created: number;
  updated: number;
}

export interface LanguageSummary {
  id: ID;
  projectId: ID;
  name: string;
  parentId?: ID;
  wordCount: number;
  version: number;
  updated: number;
}

export type Bundle = Record<ID, ID>;
