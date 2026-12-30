/** Everything taken from the existing engine, in one place. Nothing here is copied: change it there, and it changes here. */
import * as translate from '../../omnes-res/src/engine/translate';
import * as syntax from '../../omnes-res/src/engine/syntax';
import type * as morphology from '../../omnes-res/src/engine/morphology';
import type { FormEntry } from '../../omnes-res/src/engine/gloss';
import type { EnglishClauseReading, VerbFeatures } from '../../omnes-res/src/engine/translate';
import type { ID, LanguageDoc, Word } from '../../omnes-res/src/engine/types';
import type { ResolvedSyntax } from '../../omnes-res/src/engine/syntax';
import type { Said } from '../../omnes-res/src/engine/context';

export type { LanguageDoc, Word, ID, Category } from '../../omnes-res/src/engine/types';
export type { EnglishClauseReading, EnglishNoun, EnglishInfinitive, EnglishParticipial, EnglishDifferences, VerbFeatures } from '../../omnes-res/src/engine/translate';
export { englishToConlang, compareEnglish, englishPastValue, verbFeatures, renderEnglish, leftOutWords, settleWithEnglish, plainEnglish, formEnglish, checkEnglish } from '../../omnes-res/src/engine/translate';
export { checkSentence, type CheckResult, type ResolvedSyntax, type BuiltWord, type BuiltClause, type ClauseSpec, type PhraseSpec, type InfinitiveSpec, type ParticipialSpec, type CheckedToken, type CheckedClause, type ParseLink, type SentenceIssue, type TokenRole, type NearReadings } from '../../omnes-res/src/engine/syntax';
export {
  bareWould, bareWouldHave, bundleWants, completeBundle, existentialMode, governedCases, hortativeForm, infinitiveBundle, isArticle, numberPerson, passiveAgent, spellWord, unrealForms,
} from '../../omnes-res/src/engine/syntax';
export { absoluteCase, resolveSyntax, wordKind, isCopula, linkingOf, knowsWhat, asksHow, isTimeWord, pronounPos, SEES_DOING, SAYS, takesQuestion, coordinates, deponentIn, isMotion, orderRule, SURE_THAT, takesToDo, ASKS_THAT } from '../../omnes-res/src/engine/syntax';
export { checkPassage, buildPassage, sentenceSpans, type PassageSentence } from '../../omnes-res/src/engine/checktext';
export { caseMayMean, casePreps, genderOf, valueMeans, valueMeansAll } from '../../omnes-res/src/engine/casemeaning';
export { migrate } from '../../omnes-res/src/engine/defaults';
export { notForTranslation, usableFirst } from '../../omnes-res/src/engine/tags';
export { bundleLabel, effectiveLemma, fixedValues, helperCell, helperFormFor, inflect, initialChangeFor, posCategories, reduceBundle, sentenceContext, participleDef, posBundles, primaryGloss } from '../../omnes-res/src/engine/morphology';
export { glossLines, glossText, type FormEntry, type GlossToken } from '../../omnes-res/src/engine/gloss';
export { chooseReadings, type Said as SaidAround } from '../../omnes-res/src/engine/context';
export { spell } from '../../omnes-res/src/engine/orthography';
export { participleWording } from '../../omnes-res/src/engine/english';
export { englishBases } from '../../omnes-res/src/engine/vocab';

/** One English way of saying a word of the dictionary. */
export interface Lex {
  words: string[];
  kind: 'noun' | 'verb' | 'adj' | 'prep' | 'joiner' | 'other';
  wordId?: string;
  form?: 'base' | 'past' | 'pp' | 'ing' | 'third';
  plural?: boolean;
  meaning?: number;
  comparative?: boolean;
  superlative?: boolean;
}

export interface BuildOptions {
  /** the words after a quotation: “…,” said the king */
  tells?: boolean;
  /** the English sentence before */
  before?: string;
  /** say every verb, also one the English leaves out */
  full?: boolean;
  /** set when a verb was left out */
  leftOut?: boolean;
}
export interface Plain { text: string; gloss: string; missing: string[]; notes?: string[] }

/** What `renderEnglish` asks before it guesses. Nothing given: as the old engine does it. */
export interface Wording {
  /** the answer that's being worded; gives back what to call when it's done */
  start?: (lang: LanguageDoc, r: syntax.CheckResult) => () => void;
  /** whether an adjective goes with its noun, where the old engine would say it of the noun */
  describes?: (lang: LanguageDoc, adjective: number, noun: number) => boolean;
  /** adjectives said of the subject by another verb than "to be": "looked good" */
  said?: (lang: LanguageDoc, r: syntax.CheckResult) => number[];
  /** whether it says how many: "two ran", not "the two ran" */
  counts?: (gloss: string) => boolean;
  /** a participle after its noun, with what goes with it */
  beside?: (lang: LanguageDoc, participle: number, said: string) => string;
  /** whether the form for "would" means that in this question inside another clause: "knew who would come" */
  asksWould?: (lang: LanguageDoc, c: syntax.CheckedClause) => boolean;
  /** of the forms a word can be, those the typed English still has room for */
  fits?: (lang: LanguageDoc, r: syntax.CheckResult, token: number, fit: { text: string; reading: number }[], english: string) => { text: string; reading: number }[];
  /** a small word that means "like" and "as": both, with which one it is here; and with the noun `beside`, when it could go with that */
  likeOrAs?: (lang: LanguageDoc, r: syntax.CheckResult, token: number, beside?: number) => { said: string; text: string; pick: number; chosen: boolean }[] | undefined;
  /** the typed English says "as", not "like" */
  saysAs?: (english: string) => boolean;
  /** "like" typed and "as" read, or the other way round, are no difference */
  alike?: (lang: LanguageDoc, r: syntax.CheckResult, noun: number, typed: string, read: string, english: string) => boolean;
  /** what a verb form can mean beside "never", with a pick of its own for the plain one ("never saw", not "has never seen") */
  plainPast?: (lang: LanguageDoc, r: syntax.CheckResult, verb: number, senses: { text: string; pick: number; chosen: boolean }[]) => { text: string; pick: number; chosen: boolean }[] | undefined;
  /** the typed clause of a verb that is there more than once */
  sameVerb?: (r: syntax.CheckResult, verb: number, all: EnglishClauseReading[], main: EnglishClauseReading[]) => EnglishClauseReading | undefined;
  /** "is as good as the girl" and "the good boy is like the girl": the two readings of a describing word after its noun, to pick from */
  asGood?: (lang: LanguageDoc, r: syntax.CheckResult, token: number) => { text: string; pick: number; chosen: boolean }[] | undefined;
  /** the typed English has it with the noun: "the good boy" */
  goodOne?: (lang: LanguageDoc, r: syntax.CheckResult, token: number, english: string) => boolean;
  /** a small word whose phrase is said with a participle: "the god running through the house" */
  ofParticiple?: (lang: LanguageDoc, r: syntax.CheckResult, token: number) => boolean;
  /** "ran down from the house": the place of "down" in what follows the verb (`verb` −1: an infinitive's); −1: put there already */
  nearVerb?: (lang: LanguageDoc, r: syntax.CheckResult, token: number, verb: number, after: string[]) => number | undefined;
  /** a relative word that is "such as" */
  suchAs?: (w: Word) => boolean;
  /** a verb with somebody and what they do, without "to": "let him run" */
  lets?: (w: Word) => boolean;
  /** what a joining word for "like" or "as" is said as */
  joins?: (lang: LanguageDoc, r: syntax.CheckResult, token: number) => string | undefined;
  /** the typed English as it was read before */
  typed?: (lang: LanguageDoc, key: string, read: () => EnglishClauseReading[]) => EnglishClauseReading[];
  /** who does what to whom, where one form is several persons: the picks that read most like the typed English. `mine`: those made by hand */
  who?: (lang: LanguageDoc, text: string, english: string, mine: Record<number, number>, settled: Record<number, number>) => Record<number, number> | undefined;
  /** a verb that keeps its time beside "never" */
  keepsTime?: (lang: LanguageDoc, verb: number) => boolean;
  /** the whole sentence */
  finish?: (lang: LanguageDoc, text: string) => string;
}

/** What tools/hook.mjs adds to translate.ts while it is loaded. */
interface Hooked {
  englishLexicon(lang: LanguageDoc, syn: ResolvedSyntax): Lex[];
  featuresFromEnglish(aux: string[], form: Lex['form']): Partial<VerbFeatures>;
  /** the verbs that take a describing word of their subject: "stood silent" */
  LEFT_TIRED: RegExp;
  /** puts back what a clause leaves out of the one beside it */
  fillLeftOut(lang: LanguageDoc, clauses: EnglishClauseReading[]): void;
  gapNotesFor(lang: LanguageDoc, missing: string[]): string[];
  nounNumber(lang: LanguageDoc, b: Record<string, string> | undefined): boolean;
  AUX: Set<string>;
  PREPS: string[];
  PRON: Record<string, unknown>;
  /** "orders the boy to read", not "that the boy reads" */
  TO_VERB(w: Word): boolean;
  englishWording: Wording;
  readEnglish(lang: LanguageDoc, typed: string): EnglishClauseReading[];
  englishReader: {
    /** reads English in place of the old reader; nothing given back: the old one reads it */
    read?: (lang: LanguageDoc, english: string) => EnglishClauseReading[] | undefined;
    /** stands in for `englishToConlang`, wherever the old engine calls it */
    build?: (lang: LanguageDoc, english: string, before?: string) => ReturnType<typeof translate.englishToConlang>;
    /** stands in for `englishToConlangPlain`: one sentence, without its quotation marks; nothing given back: the old one */
    say?: (lang: LanguageDoc, english: string, opts: BuildOptions) => Plain | undefined;
    busy: boolean;
  };
}
const hooked = translate as unknown as Hooked;
if (!hooked.englishReader) throw new Error('sentence-lab: the old engine was loaded without tools/hook.mjs.');
export const { englishLexicon, featuresFromEnglish, englishReader, LEFT_TIRED, fillLeftOut, gapNotesFor, nounNumber, AUX, PREPS, PRON, TO_VERB, englishWording } = hooked;

/** Runs something with these choices of wording in `renderEnglish` (none: the old engine's own). */
export function withWording<R>(by: Wording, run: () => R): R {
  const was = { ...englishWording };
  const set = (x: Wording) => { for (const k of Object.keys(englishWording)) delete englishWording[k as keyof Wording]; Object.assign(englishWording, x); };
  set(by);
  try { return run(); } finally { set(was); }
}
/** How the reader in use reads it. */
export const readEnglish = (lang: LanguageDoc, english: string): EnglishClauseReading[] => hooked.readEnglish(lang, english);

/** What it adds to syntax.ts. */
type BuildClause = typeof syntax.buildClause;
type CheckSentence = typeof syntax.checkSentence;
type Ctx = ReturnType<typeof morphology.sentenceContext>;
/** a word in one of its forms, as the old checker takes it */
export interface Choice { tok: number; entry: FormEntry; word: Word; kind: string; bundle: Record<ID, ID> }
/** one clause as the old checker reads it, its forms given */
export interface OldParse { issues: syntax.SentenceIssue[]; roles: Map<number, syntax.TokenRole>; links: syntax.ParseLink[]; score: number; hard: number; meanings: Map<number, number> }
interface HookedSyntax {
  clauseBuilder: { build?: BuildClause };
  buildClauseOld: BuildClause;
  /** stands in for `checkSentence` wherever the old engine calls it; nothing given back: the old one */
  sentenceReader: { read?: (lang: LanguageDoc, text: string, choices: Record<number, number>) => syntax.CheckResult | undefined; settle?: (lang: LanguageDoc, text: string, r: syntax.CheckResult, choices: Record<number, number>, said: Said) => syntax.CheckResult | undefined; busy: boolean };
  describeParse(lang: LanguageDoc, toks: { text: string }[], p: OldParse & { ch: Choice[] }): string;
  checkSentenceOld: CheckSentence;
  /** a participle with its helper, "does" with its verb */
  pairHelpers(lang: LanguageDoc, ctx: Ctx, ch: Choice[]): { verb: Choice; obligation: boolean; wrongHelper?: Word }[];
  evaluate(lang: LanguageDoc, syn: ResolvedSyntax, ctx: Ctx, ch: Choice[], joiner?: { tok: number; word: Word; text: string }, cc?: object): OldParse;
  initialChangeNotes(lang: LanguageDoc, r: syntax.CheckResult): syntax.CheckResult;
  infTypeOf(w: Word): Word['complement'];
}
export const { clauseBuilder, buildClauseOld, sentenceReader, checkSentenceOld, pairHelpers, evaluate, initialChangeNotes, infTypeOf, describeParse } = syntax as unknown as HookedSyntax;

/** Runs something with this in place of the old checker, also where the old engine calls it itself. */
export function withSentences<R>(by: Pick<HookedSyntax['sentenceReader'], 'read' | 'settle'>, run: () => R): R {
  const { read, settle } = sentenceReader;
  sentenceReader.read = by.read;
  sentenceReader.settle = by.settle;
  try { return run(); } finally { Object.assign(sentenceReader, { read, settle }); }
}

/** Runs something with this English reader in place of the old one (none: the old one). */
export function withReader<R>(read: Hooked['englishReader']['read'], run: () => R): R {
  const was = englishReader.read;
  englishReader.read = read;
  try { return run(); } finally { englishReader.read = was; }
}

/** How the old reader reads it. */
export const readEnglishOld = (lang: LanguageDoc, english: string): EnglishClauseReading[] => withReader(undefined, () => hooked.readEnglish(lang, english));

/** Runs something with this in place of `englishToConlang`, also where the old engine calls it itself (`buildPassage`). */
export function withBuilder<R>(build: Hooked['englishReader']['build'], run: () => R): R {
  const was = englishReader.build;
  englishReader.build = build;
  try { return run(); } finally { englishReader.build = was; }
}

/** Runs something with this in place of the old builder: one sentence, without its quotation marks. */
export function withSayer<R>(say: Hooked['englishReader']['say'], run: () => R): R {
  const was = englishReader.say;
  englishReader.say = say;
  try { return run(); } finally { englishReader.say = was; }
}
