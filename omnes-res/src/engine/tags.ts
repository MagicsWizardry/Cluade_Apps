/** Tags that keep a word out of translation: it is still read and glossed, but never picked by its meaning. */
import type { LanguageDoc, Word } from './types';

/** Whether a word has a tag marked "Don't use when translating" (an archaic or poetic double, say). */
export function notForTranslation(lang: Pick<LanguageDoc, 'tags'>, w: Pick<Word, 'tags'>): boolean {
  if (!w.tags?.length || !lang.tags?.some((t) => t.noTranslate)) return false;
  return w.tags.some((id) => lang.tags.find((t) => t.id === id)?.noTranslate);
}

/** The same words, the ones usable for translation first (otherwise in their own order). */
export function usableFirst<T extends Pick<Word, 'tags'>>(lang: Pick<LanguageDoc, 'tags'>, words: T[]): T[] {
  if (!lang.tags?.some((t) => t.noTranslate)) return words;
  return [...words.filter((w) => !notForTranslation(lang, w)), ...words.filter((w) => notForTranslation(lang, w))];
}
