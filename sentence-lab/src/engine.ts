/** Everything taken from the existing engine, in one place. Nothing here is copied: change it there, and it changes here. */
import * as translate from '../../omnes-res/src/engine/translate';
import type { EnglishClauseReading, VerbFeatures } from '../../omnes-res/src/engine/translate';
import type { LanguageDoc } from '../../omnes-res/src/engine/types';
import type { ResolvedSyntax } from '../../omnes-res/src/engine/syntax';

export type { LanguageDoc, Word, ID } from '../../omnes-res/src/engine/types';
export type { EnglishClauseReading, EnglishNoun, EnglishInfinitive, EnglishParticipial, EnglishDifferences, VerbFeatures } from '../../omnes-res/src/engine/translate';
export { englishToConlang, compareEnglish, verbFeatures, renderEnglish, settleWithEnglish, plainEnglish } from '../../omnes-res/src/engine/translate';
export { checkSentence, type CheckResult } from '../../omnes-res/src/engine/syntax';
export { absoluteCase, resolveSyntax, wordKind, isCopula, linkingOf, knowsWhat, asksHow, isTimeWord, pronounPos, SEES_DOING, SAYS, takesQuestion } from '../../omnes-res/src/engine/syntax';
export { checkPassage, buildPassage, sentenceSpans, type PassageSentence } from '../../omnes-res/src/engine/checktext';
export { genderOf, valueMeans } from '../../omnes-res/src/engine/casemeaning';
export { migrate } from '../../omnes-res/src/engine/defaults';
export { notForTranslation } from '../../omnes-res/src/engine/tags';
export { fixedValues, sentenceContext, participleDef, posBundles, primaryGloss } from '../../omnes-res/src/engine/morphology';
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

/** What tools/hook.mjs adds to translate.ts while it is loaded. */
interface Hooked {
  englishLexicon(lang: LanguageDoc, syn: ResolvedSyntax): Lex[];
  featuresFromEnglish(aux: string[], form: Lex['form']): Partial<VerbFeatures>;
  /** the verbs that take a describing word of their subject: "stood silent" */
  LEFT_TIRED: RegExp;
  readEnglish(lang: LanguageDoc, typed: string): EnglishClauseReading[];
  englishReader: {
    /** reads English in place of the old reader; nothing given back: the old one reads it */
    read?: (lang: LanguageDoc, english: string) => EnglishClauseReading[] | undefined;
    /** stands in for `englishToConlang`, wherever the old engine calls it */
    build?: (lang: LanguageDoc, english: string, before?: string) => ReturnType<typeof translate.englishToConlang>;
    busy: boolean;
  };
}
const hooked = translate as unknown as Hooked;
if (!hooked.englishReader) throw new Error('sentence-lab: the old engine was loaded without tools/hook.mjs.');
export const { englishLexicon, featuresFromEnglish, englishReader, LEFT_TIRED } = hooked;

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
