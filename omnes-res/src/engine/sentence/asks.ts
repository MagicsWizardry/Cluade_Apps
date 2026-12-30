/** What the old engine asks the sentence tree (wording.ts answers). Only types: translate.ts and syntax.ts import it. */
import type { CheckedClause, CheckResult } from '../syntax';
import type { EnglishClauseReading } from '../translate';
import type { LanguageDoc, Word } from '../types';

/** What `renderEnglish` asks before it guesses. Nothing given: as the old engine does it. */
export interface Wording {
  /** the answer that's being worded; gives back what to call when it's done */
  start?: (lang: LanguageDoc, r: CheckResult) => () => void;
  /** whether an adjective goes with its noun, where the old engine would say it of the noun */
  describes?: (lang: LanguageDoc, adjective: number, noun: number) => boolean;
  /** adjectives said of the subject by another verb than "to be": "looked good" */
  said?: (lang: LanguageDoc, r: CheckResult) => number[];
  /** whether it says how many: "two ran", not "the two ran" */
  counts?: (gloss: string) => boolean;
  /** a participle after its noun, with what goes with it */
  beside?: (lang: LanguageDoc, participle: number, said: string) => string;
  /** whether the form for "would" means that in this question inside another clause: "knew who would come" */
  asksWould?: (lang: LanguageDoc, c: CheckedClause) => boolean;
  /** of the forms a word can be, those the typed English still has room for */
  fits?: (lang: LanguageDoc, r: CheckResult, token: number, fit: { text: string; reading: number }[], english: string) => { text: string; reading: number }[];
  /** a small word that means "like" and "as": both, with which one it is here; and with the noun `beside`, when it could go with that */
  likeOrAs?: (lang: LanguageDoc, r: CheckResult, token: number, beside?: number) => { said: string; text: string; pick: number; chosen: boolean }[] | undefined;
  /** the typed English says "as", not "like" */
  saysAs?: (english: string) => boolean;
  /** "like" typed and "as" read, or the other way round, are no difference */
  alike?: (lang: LanguageDoc, r: CheckResult, noun: number, typed: string, read: string, english: string) => boolean;
  /** what a verb form can mean beside "never", with a pick of its own for the plain one ("never saw", not "has never seen") */
  plainPast?: (lang: LanguageDoc, r: CheckResult, verb: number, senses: { text: string; pick: number; chosen: boolean }[]) => { text: string; pick: number; chosen: boolean }[] | undefined;
  /** the typed clause of a verb that is there more than once */
  sameVerb?: (r: CheckResult, verb: number, all: EnglishClauseReading[], main: EnglishClauseReading[]) => EnglishClauseReading | undefined;
  /** "is as good as the girl" and "the good boy is like the girl": the two readings of a describing word after its noun, to pick from */
  asGood?: (lang: LanguageDoc, r: CheckResult, token: number) => { text: string; pick: number; chosen: boolean }[] | undefined;
  /** the typed English has it with the noun: "the good boy" */
  goodOne?: (lang: LanguageDoc, r: CheckResult, token: number, english: string) => boolean;
  /** a small word whose phrase is said with a participle: "the god running through the house" */
  ofParticiple?: (lang: LanguageDoc, r: CheckResult, token: number) => boolean;
  /** "ran down from the house": the place of "down" in what follows the verb (`verb` −1: an infinitive's); −1: put there already */
  nearVerb?: (lang: LanguageDoc, r: CheckResult, token: number, verb: number, after: string[]) => number | undefined;
  /** a relative word that is "such as" */
  suchAs?: (w: Word) => boolean;
  /** a verb with somebody and what they do, without "to": "let him run" */
  lets?: (w: Word) => boolean;
  /** what a joining word for "like" or "as" is said as */
  joins?: (lang: LanguageDoc, r: CheckResult, token: number) => string | undefined;
  /** the typed English as it was read before */
  typed?: (lang: LanguageDoc, key: string, read: () => EnglishClauseReading[]) => EnglishClauseReading[];
  /** who does what to whom, where one form is several persons: the picks that read most like the typed English. `mine`: those made by hand */
  who?: (lang: LanguageDoc, text: string, english: string, mine: Record<number, number>, settled: Record<number, number>) => Record<number, number> | undefined;
  /** beside an infinitive "to be": where it is comes after what it is; and a time stands with its own infinitive */
  placeLast?: (lang: LanguageDoc, r: CheckResult, infinitive: number) => boolean;
  /** "many times", not "for many times" */
  howOften?: (lang: LanguageDoc, r: CheckResult, token: number) => boolean;
  /** "down", "away" that goes with this infinitive */
  adverbOf?: (lang: LanguageDoc, r: CheckResult, infinitive: number) => number | undefined;
  /** "ran many days" typed and "ran for many days" read are no difference */
  howLong?: (typed: string, read: string) => boolean;
  /** a verb that keeps its time beside "never" */
  keepsTime?: (lang: LanguageDoc, verb: number) => boolean;
  /** the whole sentence */
  finish?: (lang: LanguageDoc, text: string) => string;
}
