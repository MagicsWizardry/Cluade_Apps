/** Everything taken from the existing engine, in one place. Nothing here is copied: change it there, and it changes here. */
import * as translate from '../../omnes-res/src/engine/translate';
import * as syntax from '../../omnes-res/src/engine/syntax';
import type { EnglishClauseReading, VerbFeatures } from '../../omnes-res/src/engine/translate';
import type { LanguageDoc } from '../../omnes-res/src/engine/types';
import type { ResolvedSyntax } from '../../omnes-res/src/engine/syntax';

export type { LanguageDoc, Word, ID, Category } from '../../omnes-res/src/engine/types';
export type { EnglishClauseReading, EnglishNoun, EnglishInfinitive, EnglishParticipial, EnglishDifferences, VerbFeatures } from '../../omnes-res/src/engine/translate';
export { englishToConlang, compareEnglish, englishPastValue, verbFeatures, renderEnglish, settleWithEnglish, plainEnglish } from '../../omnes-res/src/engine/translate';
export { checkSentence, type CheckResult, type ResolvedSyntax, type BuiltWord, type BuiltClause, type ClauseSpec, type PhraseSpec, type InfinitiveSpec, type ParticipialSpec } from '../../omnes-res/src/engine/syntax';
export {
  bareWould, bareWouldHave, bundleWants, completeBundle, existentialMode, governedCases, hortativeForm, infinitiveBundle, isArticle, numberPerson, passiveAgent, spellWord, unrealForms,
} from '../../omnes-res/src/engine/syntax';
export { absoluteCase, resolveSyntax, wordKind, isCopula, linkingOf, knowsWhat, asksHow, isTimeWord, pronounPos, SEES_DOING, SAYS, takesQuestion } from '../../omnes-res/src/engine/syntax';
export { checkPassage, buildPassage, sentenceSpans, type PassageSentence } from '../../omnes-res/src/engine/checktext';
export { caseMayMean, casePreps, genderOf, valueMeans, valueMeansAll } from '../../omnes-res/src/engine/casemeaning';
export { migrate } from '../../omnes-res/src/engine/defaults';
export { notForTranslation, usableFirst } from '../../omnes-res/src/engine/tags';
export { bundleLabel, effectiveLemma, fixedValues, helperCell, helperFormFor, inflect, initialChangeFor, posCategories, reduceBundle, sentenceContext, participleDef, posBundles, primaryGloss } from '../../omnes-res/src/engine/morphology';
export { glossLines } from '../../omnes-res/src/engine/gloss';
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
export const { englishLexicon, featuresFromEnglish, englishReader, LEFT_TIRED, fillLeftOut, gapNotesFor, nounNumber, AUX, PREPS, PRON } = hooked;
/** How the reader in use reads it. */
export const readEnglish = (lang: LanguageDoc, english: string): EnglishClauseReading[] => hooked.readEnglish(lang, english);

/** What it adds to syntax.ts. */
type BuildClause = typeof syntax.buildClause;
export const { clauseBuilder, buildClauseOld } = syntax as unknown as { clauseBuilder: { build?: BuildClause }; buildClauseOld: BuildClause };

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
