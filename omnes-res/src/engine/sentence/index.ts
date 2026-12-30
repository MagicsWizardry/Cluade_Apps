/**
 * Sentences read and built the new way: the app's own functions, with the same inputs and the same kind of answers.
 * Each language says which way it is read (`sentenceReading`; nothing said: new). Until the English parser's model is
 * loaded (`setEnglish`), and with the setting on Old, they answer as they always did.
 *
 * `../index.ts` exports these in place of the ones in translate.ts, syntax.ts, checktext.ts, corpus.ts and training.ts.
 * `buildClause` and the sentence generator aren't among them: they stay as they were.
 */
import * as checktext from '../checktext';
import * as corpus from '../corpus';
import * as syntax from '../syntax';
import * as training from '../training';
import * as translate from '../translate';
import type { LanguageDoc } from '../types';
import type { English } from './english/model';
import { inMode } from './lab';

let english: English | undefined;
let load: (() => English | undefined) | undefined;
/** The parser to read English with; as a function, it's loaded when a sentence first needs it. */
export function setEnglish(e: English | (() => English | undefined) | undefined): void {
  english = typeof e === 'function' ? undefined : e;
  load = typeof e === 'function' ? e : undefined;
}
const ready = (): English | undefined => {
  if (!english && load) { const f = load; load = undefined; english = f(); }
  return english;
};

/** Whether this language's sentences are to be read the new way. */
export const readsNew = (lang: LanguageDoc): boolean => lang.sentenceReading !== 'old';

const either = <A extends unknown[], R>(f: (lang: LanguageDoc, ...a: A) => R) => (lang: LanguageDoc, ...a: A): R => {
  const e = readsNew(lang) ? ready() : undefined;
  if (!e) return f(lang, ...a);
  const { l, run } = inMode(lang, 'both', e);
  return run(() => f(l, ...a));
};

export const checkSentence = either(syntax.checkSentence);
export const checkText = either(checktext.checkText);
export const checkPassage = either(checktext.checkPassage);
export const buildPassage = either(checktext.buildPassage);
export const englishToConlang = either(translate.englishToConlang);
export const renderEnglish = either(translate.renderEnglish);
export const settleWithEnglish = either(translate.settleWithEnglish);
export const checkEnglish = either(translate.checkEnglish);
export const leftOutWords = either(translate.leftOutWords);
export const alternativeEnglish = either(translate.alternativeEnglish);
export const englishSenses = either(translate.englishSenses);
export const corpusLines = either(corpus.corpusLines);
export const checkCorpusText = either(corpus.checkCorpusText);
export const trainingExport = either(training.trainingExport);
