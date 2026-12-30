export * from './types';
export * from './core';
export * from './ipa';
export * from './rules';
export * from './orthography';
export * from './phonotactics';
export * from './morphology';
export * from './gloss';
export * from './search';
export * from './script';
export * from './diachronic';
export * from './defaults';
export * from './syntax';
export * from './context';
export * from './english';
export * from './corpus';
export * from './vocab';
export * from './meanings';
export * from './checktext';
export * from './layout';
export * from './translate';
export * from './casemeaning';
export * from './training';
export * from './learn';
export * from './autokind';
export * from './convert';
export * from './tags';
export * from './merge';
// (these win over the ones of the same name above: the language's setting says which way a sentence is read)
export {
  alternativeEnglish, buildPassage, checkCorpusText, checkEnglish, checkPassage, checkSentence, checkText, corpusLines, englishSenses, englishToConlang, leftOutWords, readsNew, renderEnglish, setEnglish,
  settleWithEnglish, trainingExport,
  englishWordTypes, fittingConstructions, grammarOutline, looksLikeLanguage, type Construction, type WordType,
} from './sentence';
