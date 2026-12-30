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
  /** Sound ↔ spelling. Without an `alphabet`, the order of entries is the alphabetical order. */
  entries: OrthoEntry[];
  /** The author's own alphabet order. Letters not listed sort after the listed ones. */
  alphabet?: AlphabetLetter[];
}

/** One letter of the alphabet order: a single character or a sequence like "sh" that counts as one letter. */
export interface AlphabetLetter {
  letter: string;
  /** Sorts together with this letter (ā with a); words that tie are then ordered by the letters' places. */
  sortsWith?: string;
}

// ------------------------------------------------------------------ grammar

export interface CategoryValue {
  id: ID;
  name: string;
  /** Leipzig-style gloss abbreviation, e.g. ACC, PL. */
  abbr: string;
  /**
   * What it means in English: a case's preposition ("in", "to"; several as "to; for", the usual one first), or a verb
   * form's meaning, with others it can have in `also` ("was running", also "used to run"). Missing: guessed from the name.
   */
  english?: { prep?: string; means?: EnglishMeans; also?: EnglishMeans[] };
}

/** What a verb form means in English. */
export type EnglishMeans =
  | 'none'
  | 'present'
  | 'past'
  | 'future'
  | 'imperfect'
  | 'habitual'
  | 'progressive'
  | 'perfect'
  | 'pluperfect'
  | 'futurePerfect'
  | 'subjunctive'
  | 'conditional'
  | 'imperative'
  | 'infinitive'
  | 'passive'
  | 'active'
  | 'indicative'
  | 'comparative'
  | 'superlative';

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
  /** Always written with a capital (German nouns). */
  capital?: boolean;
  /** Categories (from categoryIds) each word HAS rather than inflects for, e.g. a noun's gender. */
  fixed?: FixedCategory[];
  /** Pick the class by syllable count: [one syllable, two, three or more…]; the last entry covers longer words. */
  autoClass?: ID[];
  /** Combinations of categories that have no form (e.g. no future subjunctive). */
  gaps?: FormGap[];
  /** Values that remove other categories (e.g. mood = infinitive has no person or number). */
  switchOffs?: SwitchOff[];
  /** Where each category goes in the Forms tables. Missing categories are placed automatically. */
  layout?: Record<ID, LayoutPlace>;
  /** Forms tables: add the inflection class to each table's title ("Indicative · Active · 2nd conjugation") */
  layoutClassInTitle?: boolean;
  /** Adjectives: an ending that makes an adverb of each one ("quick" → "quickly"), in the place of the endings that agree
   * with a noun. With a comparative ending set, "more quickly" and "most quickly" are made the same way. */
  adverbs?: { op: Operation };
  /** Verbs: participles, part of each verb and declined like an adjective. */
  participles?: ParticipleDef[];
  /** Forms made of two words: a participle and a helper word (Latin "amatus est"). */
  helperForms?: HelperForm[];
}

/** Forms tables: down the side, across the top, stacked blocks inside a table, or one table each. */
export type LayoutPlace = 'rows' | 'cols' | 'blocks' | 'tables';

/**
 * A participle of every verb (e.g. the present active participle): the verb's dictionary form (or a
 * named stem) with a marker, then declined with an adjective class. {X} in the marker is the
 * conjugation's vowel, {V} the verb's base vowel.
 */
/** A form made of a participle and a helper word ("to be"), for the cells it covers. */
export interface HelperForm {
  id: ID;
  name: string;
  /** the cells it makes: category → values (e.g. voice = passive, tense = perfect) */
  when: Record<ID, ID[]>;
  /** the participle (from this part of speech's participles) */
  participleId: ID;
  /** the verb's own infinitive instead of a participle ("wird sehen", "will see") */
  infinitive?: boolean;
  /** the helper word, from the dictionary */
  helperWordId: ID;
  /** the helper's own values that don't come from the cell, e.g. tense = present */
  helperFixed?: Bundle;
}

/** What a verbal form is: a participle, a gerund (verbal noun), a gerundive (verbal adjective) or a supine. */
export type VerbalKind = 'participle' | 'gerund' | 'gerundive' | 'supine';

export interface ParticipleDef {
  /** participle (default), gerund, gerundive or supine */
  kind?: VerbalKind;
  /** only these cases exist (gerund: not the nominative; supine: accusative and ablative) */
  cases?: ID[];
  id: ID;
  name: string;
  /** gloss for the marker, e.g. PTCP.PRS.ACT */
  abbr: string;
  /** English: "praising" (active: describes who does it) or "praised" (passive: what it's done to) */
  english: 'ing' | 'ed';
  /** how it's said: plain ("praising" / "praised"), "having …" (having praised / having been praised), "about to …".
   * Unset: perfect participles say "having …", future ones "about to …", the rest plain. */
  wording?: 'plain' | 'having' | 'aboutTo';
  op: Operation;
  /** start from this named stem of the verb's class instead of the dictionary form */
  stem?: ID;
  /** a conjugation that makes it differently: class id → its own marker */
  byClass?: Record<ID, { op: Operation; stem?: ID }>;
  /** the adjective class it's declined with */
  declineAs?: ID;
}

/**
 * When a form has a value listed in `when` (e.g. mood = infinitive), the categories in `off`
 * (e.g. person, number) don't apply to it: it has one form for all of them and no such label.
 */
export interface SwitchOff {
  id: ID;
  when: Record<ID, ID[]>;
  off: ID[];
}

/**
 * Forms that don't exist. A form matching every category in `when` has no form, unless `only` is
 * given: then it exists only with those values (e.g. when mood = imperative, only tense = present).
 */
export interface FormGap {
  id: ID;
  when: Record<ID, ID[]>;
  only?: Record<ID, ID[]>;
}

/** A category that is a fixed property of each word, not a form it changes into. */
export interface FixedCategory {
  categoryId: ID;
  /** value id → base vowels (IPA) that give it. The base vowel is the dictionary form's last vowel. */
  byBaseVowel?: Record<ID, string[]>;
}

export type OpType =
  | 'none'
  | 'suffix'
  | 'prefix'
  | 'circumfix'
  | 'infix'
  | 'reduplicate'
  | 'change'
  | 'replaceVowel';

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
  vowel?: 'last' | 'first'; // replaceVowel: which vowel; affix is what replaces it
}

/** Placeholders an affix may contain: the class's gendered vowel and the word's base vowel. */
export const GENDERED_VOWEL = '{X}';
export const BASE_VOWEL = '{V}';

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
  /** The gendered vowel ({X} in affixes): one vowel (IPA) per value of a category, picked by the word's value. */
  gendered?: { categoryId: ID; vowels: Record<ID, string> };
  /** This class's own base-vowel key for fixed categories, instead of the part of speech's. */
  fixedKeys?: Record<ID, Record<ID, string[]>>;
  /** The class's own vowel ({X} in affixes) when it has no gendered vowels, e.g. a conjugation's vowel. */
  vowel?: string;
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
  /** Phase 2 (AI & corpus): basic syntax, used to build and check sentences. */
  syntax?: Syntax;
  /** Sound changes at the start of a word, set off by the word before it (Welsh "merch" → "y ferch"). */
  initialChanges?: InitialChange[];
}

/** A change to a word's first sound, set off by the word before it, its values, or the word's own values. */
export interface InitialChange {
  id: ID;
  name: string;
  /** the word before is one of these (an article, "ei" = his) */
  afterWordIds?: ID[];
  /** or the word before has these values (category → values, e.g. a feminine singular article) */
  afterValues?: Record<ID, ID[]>;
  /** and this word has these values (e.g. gender = feminine) */
  ownValues?: Record<ID, ID[]>;
  /** only words of these parts of speech (unset: any) */
  posIds?: ID[];
  /** the sounds that change, first match wins (IPA): ["m", "v"], ["p", "b"] */
  changes: [string, string][];
}

/**
 * The standard of comparison ("taller than X"). `degree` is the comparative value (degree →
 * comparative). The standard is marked by a case on the noun, or by a word ("quam") after which
 * the noun takes `case`, or the same case as the thing compared when `case` is unset.
 */
export interface ComparisonRule {
  degree?: Record<ID, ID>;
  marking: 'case' | 'word';
  case?: Record<ID, ID>;
  wordId?: ID;
}

/** Phase 2: word order and agreement, enough to assemble and check simple clauses. */
export interface Syntax {
  /** Basic clause order, e.g. 'SOV'. */
  wordOrder: 'SOV' | 'SVO' | 'VSO' | 'VOS' | 'OVS' | 'OSV' | 'free';
  /** Where modifiers go relative to their head noun. */
  adjective: 'before' | 'after';
  genitive: 'before' | 'after';
  adposition: 'pre' | 'post' | 'none';
  /** Which bundle each clause role takes, e.g. object → case=acc. Category id → value id. */
  roleMarking: Partial<Record<ClauseRole, Record<ID, ID>>>;
  /** Categories the verb copies from its subject (agreement), e.g. ['person', 'number']. */
  verbAgreesWith: ID[];
  /** What a noun subject supplies for agreement categories it doesn't carry itself, e.g. person → third. */
  nounAgreement?: Record<ID, ID>;
  /** Which parts of speech play which part in a clause. Guessed from their names when missing. */
  posMap?: { noun?: ID[]; verb?: ID; adjective?: ID; adverb?: ID; particle?: ID; adposition?: ID; article?: ID };
  /** Where a joining word stands in the clause it introduces: first ("cum …", the default) or last. */
  joinerPosition?: 'start' | 'end';
  /** How "than" is marked in comparisons. */
  comparison?: ComparisonRule;
  /** The values adjectives take with no article ("alter Wein": strong). */
  adjectiveNoArticle?: Bundle;
  /** Leave out subject pronouns when building: never (default), when the verb shows who (a person ending), always. */
  subjectPronouns?: 'never' | 'verbShows' | 'always';
  /** Verb second (German): the verb that carries person second in a main clause, the rest of the verb at the end;
   * after a joining word like "that" or "because" all of the verb at the end. */
  verbSecond?: boolean;
  /** The helper verb for "not" and questions ("does not run", "Does he see?"): a word id, or 'none'. Unset: a verb
   * meaning "do", when questions turn round. */
  doSupport?: ID | 'none';
  /** Which form English's plain past ("made") builds: a tense value. Unset: the value meaning past, else the
   * perfect when there is both a perfect and an imperfect (Latin "fecit"). */
  englishPast?: Record<ID, ID>;
  /** "To be" left out: never (default), in the present ("tiri peni" = the boy is good), or always. */
  copulaDrop?: 'never' | 'present' | 'always';
  /** "There is a boy in the house": "to be" first in its clause (beFirst), or not marked (none).
   * Unset: beFirst, unless the usual order starts with the verb. */
  existential?: 'beFirst' | 'none';
  /** Who does it in a passive ("by the boy"): a case, or a word for "by". Unset: a word meaning "by", else the instrumental. */
  passiveAgent?: { case?: Record<ID, ID>; wordId?: ID };
  /** "Let's run!": the verb form, and whether it needs "!". Unset: the present subjunctive, 1st person plural, with "!". */
  hortative?: { verbBundle?: Record<ID, ID>; needsExclaim?: boolean; off?: boolean; /** a word for "let's" before the verb (Russian давай); unset: a word meaning "let's", if any */ wordId?: ID | 'none' };
  /** "If the boy came, I would sing": the verb form of each half. Unset: the imperfect (else past) subjunctive in both. */
  unreal?: { ifBundle?: Record<ID, ID>; mainBundle?: Record<ID, ID>; off?: boolean; /** a word for "would" after the verb (Russian бы); unset: a word meaning "would", if any */ wordId?: ID | 'none' };
  /** "There is a boy": a word for "there" put first (English "there", French "y"); never guessed */
  thereWordId?: ID;
  /** Words that join two clauses ("and", "but", "because"), for the sentence generator. */
  connectorWordIds?: ID[];
  /** How questions and commands are formed: a particle word id, a bundle on the verb, or word order. */
  question?: { particleWordId?: ID; position?: 'start' | 'end'; verbBundle?: Record<ID, ID>; invert?: boolean };
  command?: { verbBundle?: Record<ID, ID>; dropSubject?: boolean };
  /** "not": a word (and where it goes) or a verb form; commands and wishes may have their own word (Latin nē) */
  negation?: { particleWordId?: ID; position?: 'before-verb' | 'after-verb'; verbBundle?: Record<ID, ID>; commandWordId?: ID; commandPosition?: 'before-verb' | 'after-verb' };
  /**
   * How strict each order rule is. always: other orders get a warning. usually: a gentle note,
   * and the generator uses the usual order `share` of the time. free: any order, no message.
   * Missing: 'always' for the clause (or 'free' when wordOrder is 'free'), 'usually' for the rest.
   */
  orderStrength?: Partial<Record<'clause' | 'adjective' | 'genitive', { strength: OrderStrength; share?: number }>>;
  /** Where participles go next to their noun. Missing: where adjectives go. */
  participle?: 'before' | 'after';
  /** Categories an adjective agrees with its noun in. Missing: every category they share. */
  adjectiveAgreesWith?: ID[];
  /** The verb form a verb frame's infinitive uses (e.g. mood → infinitive). Missing: a value named "infinitive". */
  infinitive?: Record<ID, ID>;
  /**
   * Sequence of tenses: which tenses a subordinate clause may use after each tense of its main verb.
   * `when`: only for subordinate verbs with these values (e.g. mood → subjunctive). Joining words with
   * their own tense pairs (conditionals) use those instead.
   */
  sequence?: { tense: ID; when?: Record<ID, ID[]>; pairs: TensePair[] };
  /**
   * Absolute phrases (Latin's ablative absolute): a noun and a participle in this case, standing apart
   * from the clause ("the city having been taken, …"). Missing: on, in the instrumental if there is one.
   */
  absolute?: { enabled: boolean; case: Record<ID, ID>; english?: 'tense' | 'with' };
  /** the case of the person an impersonal verb affects ("licet mihi": dative) */
  impersonalCase?: Record<ID, ID>;
  /** obligation (gerundive + "to be"): the case of who has to do it ("mihi legendum est": dative) */
  obligationAgentCase?: Record<ID, ID>;
  /** Underlines in glossed sentences: by clause role, or by the values of one category (e.g. case). */
  underline?: { mode: 'off' | 'roles' | 'category'; categoryId?: ID; styles?: Record<string, UnderlineStyle> };
}

export type OrderStrength = 'always' | 'usually' | 'free';
/** After a main verb in one of `main`, a subordinate verb uses one of `sub` (values of one tense category). */
export interface TensePair {
  main: ID[];
  sub: ID[];
}
export interface UnderlineStyle {
  line: 'solid' | 'dashed' | 'dotted' | 'double' | 'wavy';
  color?: string;
}

export type ClauseRole = 'subject' | 'object' | 'indirect' | 'possessor' | 'location' | 'instrument';

// ------------------------------------------------------------------- words

export interface Meaning {
  /** Short gloss used in interlinear glossing, e.g. "house". */
  gloss: string;
  definition?: string;
  /** Prepositions: the case (category → value) its noun takes in this meaning, e.g. "through" + accusative. */
  governs?: Record<ID, ID>;
  /** Joining words: what the verb of the clause it introduces needs in this meaning (e.g. mood → subjunctive). */
  clauseNeeds?: Record<ID, ID[]>;
  /** Joining words: tense pairs between the main clause and the clause it introduces ("if" clauses), in place of the sequence of tenses. */
  tensePairs?: { tense: ID; pairs: TensePair[] };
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
  | {
      type: 'inherited';
      parentLanguageId: ID;
      parentWordId: ID;
      history: HistoryStep[];
      /** The form the sound changes produced at the last sync. If the lemma still equals it, the word hasn't been hand-edited and future syncs may update it. */
      evolved?: string;
    }
  | { type: 'borrowed'; sourceLanguageId?: ID; sourceWordId?: ID; note?: string };

export interface Word {
  id: ID;
  /** IPA of the dictionary form. For derived/compound words with lemmaAuto, a cache. */
  lemma: string;
  /** Derived/compound/inherited: recompute lemma from its sources. */
  lemmaAuto?: boolean;
  posId: ID;
  /** Inflection class. Unset with an automatic class on the part of speech = picked by syllable count. */
  classId?: ID;
  /** Fixed categories set by hand (category id → value id), overriding the base-vowel key. */
  fixed?: Record<ID, ID>;
  meanings: Meaning[];
  tags: ID[];
  /** bundle key → IPA. Empty string marks a form that does not exist. */
  overrides: Record<string, string>;
  /** Named stems (StemDef id → IPA). */
  stems: Record<ID, string>;
  origin: WordOrigin;
  /** Only on the participles the app makes from verbs (never stored): which verb and participle. */
  participleOf?: { verbId: ID; participleId: ID };
  /** Only on the adverbs the app makes from adjectives (never stored): which adjective, and in which degree. */
  adverbOf?: { adjectiveId: ID; degree?: 'comparative' | 'superlative' };
  /** passive forms with active meaning; semi-deponent: only in these tense values */
  deponent?: boolean | { tense: ID; values: ID[] };
  /** no subject: only the 3rd person singular ("it rains") */
  impersonal?: boolean;
  /** a verb of motion: a supine after it means purpose ("came to watch") */
  motion?: boolean;
  /** Verbs: whether it takes an object. Used by the sentence builder and generator. */
  valency?: 'intransitive' | 'transitive' | 'ditransitive' | 'either';
  /** Verbs: which case each argument takes, when it differs from the language's usual marking ("help": object = dative). */
  caseFrame?: Partial<Record<'subject' | 'object' | 'indirect', Record<ID, ID>>>;
  /** Verbs: says something of its subject ("remain", "become": Marcus remains king) or of its object ("make", "call":
   * made Marcus consul), so it takes a second noun in the same case. Unset: told from the English meaning. */
  linking?: 'subject' | 'object' | 'none';
  /** Always written with a capital (a name); unset: as its part of speech says. */
  capital?: boolean;
  /** Verbs: the helper forms it takes where two make the same forms ("kommen" → the perfect with "sein"). */
  helperIds?: ID[];
  /** An article: the values adjectives after it take ("der" → weak, "ein" → mixed). */
  adjectiveAfter?: Bundle;
  /** Verbs: a clause it takes as its object: accusative + infinitive ("say", "think"), an indirect question ("ask"), or an infinitive ("want to run"). */
  complement?: VerbComplement;
  /** English forms the built-in irregular table doesn't know ("sing": past "sang", past participle "sung"; "person": plural "people"). */
  english?: { past?: string; pastParticiple?: string; ing?: string; plural?: string };
  /** Written joined to the word before it (an enclitic like -que "and") or after it (a proclitic). */
  clitic?: 'before' | 'after';
  /** A relative pronoun ("who", "which"): starts a clause, agrees with its noun, takes its case from its own clause. Or a question word ("what?") that can start an indirect question. */
  special?: 'relative' | 'question';
  /** Nouns: what kind of thing it is (person, animal, place… or a custom kind id). */
  kinds?: string[];
  /** Category fields filled in automatically (from the English meaning); a field changed by hand leaves this list. */
  auto?: ('kinds' | 'subjectKinds' | 'objectKinds' | 'valency')[];
  /** Verbs: what can do it, and what it can be done to. Kind ids or groups (living, agent). Empty = anything. */
  subjectKinds?: string[];
  objectKinds?: string[];
  notes?: string;
  /** IDs of user recordings stored on the server. */
  audio?: ID[];
  created: number;
  updated: number;
}

export interface VerbComplement {
  type: 'accInf' | 'question' | 'infinitive';
  /** accInf: the case of the infinitive's subject. Missing: the object case. */
  subjectCase?: Record<ID, ID>;
  /** question: what the question clause's verb needs (e.g. mood → subjunctive). */
  needs?: Record<ID, ID[]>;
}

export interface Tag {
  id: ID;
  name: string;
  color: string;
  /** Phase 2: worldbuilding kind, so generated sentences can be steered by topic. */
  kind?: 'general' | 'place' | 'history' | 'belief' | 'people' | 'culture' | 'nature';
  /** words with this tag are never picked by meaning (English → conlang, generated sentences); still read and glossed */
  noTranslate?: boolean;
  description?: string;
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
  /** sentence → (clause index → chosen parse) when the structure is ambiguous */
  parseChoices?: Record<string, Record<number, number>>;
  updated: number;
  /** Phase 2 corpus: draft by default; approved texts become training data. */
  status?: 'draft' | 'approved';
  genre?: SentenceType;
  tagIds?: ID[];
  /** Who wrote it: the author, an AI they then approved, or the sentence generator. */
  source?: 'author' | 'ai' | 'generated';
  /** English check warnings marked as intended: sentence + its English + which difference. */
  intended?: string[];
  /** Frozen at approval so training data doesn't shift when the grammar changes later. */
  approved?: { at: number; lines: CorpusLine[]; grammarHash: string };
}

// ------------------------------------------- phase 2: AI & corpus (model)

export type SentenceType = 'narration' | 'description' | 'dialogue' | 'question' | 'command' | 'other';

/** One aligned line: conlang, English, IPA and Leipzig gloss. */
export interface CorpusLine {
  conlang: string;
  english: string;
  ipa: string;
  gloss: string;
  /** word ids used, for coverage stats and re-checking after grammar changes */
  wordIds: ID[];
}

/** A reusable sentence frame for the pair generator. Slots are filled from the dictionary. */
export interface SentenceTemplate {
  id: ID;
  type: SentenceType;
  /** Clause pieces in logical order; the engine applies Syntax for real word order. */
  slots: TemplateSlot[];
  /** English frame with {slotId} placeholders, inflected by a small English helper (plural, past, 3sg). */
  english: string;
  weight: number;
  /** Restrict to words carrying these tags (e.g. a place or belief) to steer topics. */
  tagIds?: ID[];
}

export interface TemplateSlot {
  id: ID;
  role: ClauseRole | 'verb' | 'modifier' | 'adverb' | 'particle';
  posId: ID;
  /** Fixed bundle values; anything left out is varied by the generator. */
  bundle?: Record<ID, ID>;
  /** Modifier slots attach to another slot. */
  modifies?: ID;
  optional?: boolean;
  /** Pick only words with these tags / this semantic field. */
  tagIds?: ID[];
}

export interface GeneratorSettings {
  count: number;
  seed: number;
  /** relative weights by sentence type */
  typeWeights: Partial<Record<SentenceType, number>>;
  /** target length range in words */
  minWords: number;
  maxWords: number;
  /** probability of joining two clauses ('and', 'because'…) using these connector word ids */
  compoundChance: number;
  connectorWordIds: ID[];
  /** boost words carrying these tags */
  topicTagIds: ID[];
  includeApprovedCorpus: boolean;
  format: 'jsonl-chat' | 'jsonl-pairs' | 'tsv';
}

export interface AiSettings {
  /** Short style notes given to a model, e.g. register, tone, idioms. */
  styleNotes: string;
  /** Example sentences to include in a model's context. */
  exampleTextIds: ID[];
  templates: SentenceTemplate[];
  generator?: GeneratorSettings;
  /** Decides which sentences go to the held-out test file of the training export. */
  trainingSeed?: number;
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
  branch?: {
    fromLanguageId: ID;
    soundChangeSetId?: ID;
    createdAt: number;
    /** Copy of the rules used at the last sync, so a later sync can show what changed. */
    rules?: SoundChangeRule[];
    syncedAt?: number;
  };
  phonology: { phonemes: Phoneme[]; groups: SoundGroup[] };
  phonotactics: Phonotactics;
  orthography: Orthography;
  grammar: Grammar;
  words: Word[];
  tags: Tag[];
  scripts: Script[];
  texts: Text[];
  soundChanges: SoundChangeSet[];
  /** The Overview's "Getting started" card was hidden. */
  hideGettingStarted?: boolean;
  /** Generator workbench: locked candidate words (IPA). */
  generatorLocked: string[];
  /** How sentences are read and built; nothing here: 'new'. Not part of the grammar, so approved lines aren't checked again. */
  sentenceReading?: 'new' | 'old';
  /** Phase 2: settings for AI-assisted writing and training-data generation. */
  ai?: AiSettings;
  /** Vocabulary gap finder: English words the author decided not to need, and saved source texts. */
  /** Extra noun kinds the author added, beside the built-in ones. */
  meaningKinds?: { id: ID; name: string }[];
  /** The author's verdict on a meaning flag ("verb|role|noun" → ok/wrong); it sticks everywhere. */
  meaningMarks?: Record<string, 'ok' | 'wrong'>;
  vocab?: { ignored: string[]; sources: { id: ID; title: string; text: string; added: number }[] };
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
