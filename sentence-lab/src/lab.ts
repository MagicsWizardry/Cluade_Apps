/**
 * The old engine's functions with the new reader in them: same inputs, same kind of answers.
 *
 *   old   as version 1.22.0 of Omnes Res
 *   new   the new reader alone, whether or not it did better
 *   both  the old answer, unless the new one is better (what stage 1 is meant to be used as)
 */
import { buildPassage, checkPassage, englishToConlang, renderEnglish, checkSentence, withBuilder, type LanguageDoc } from './engine';
import { buildBoth, buildNew, buildOld, type Both, type Built } from './english/choose';
import type { English } from './english/model';

export type Mode = 'old' | 'new' | 'both';

/** A copy for each mode: the old engine keeps what it worked out by language, and would hand one mode the other's answers. */
const copies = new WeakMap<LanguageDoc, Map<string, LanguageDoc>>();
export function copyFor(lang: LanguageDoc, name: string): LanguageDoc {
  let m = copies.get(lang);
  if (!m) copies.set(lang, (m = new Map()));
  let c = m.get(name);
  if (!c) m.set(name, (c = structuredClone(lang)));
  return c;
}

const details = new WeakMap<Built, Both>();
/** How an answer of mode `both` was chosen. */
export const chosenFrom = (built: Built): Both | undefined => details.get(built);

function builder(mode: Mode, english: English, always: boolean): Parameters<typeof withBuilder>[0] {
  if (mode === 'old') return undefined;
  if (mode === 'new') return (l, s, before) => buildNew(l, s, english, before);
  return (l, s, before) => {
    const b = buildBoth(l, copyFor(l, 'reader'), s, english, before, always);
    const built = (b.pick === 'new' ? b.new! : b.old).built;
    details.set(built, b);
    return built;
  };
}

/** The old engine's own functions, with English read this way. `always`: also ask the new reader when the old answer is right. */
export function lab(lang: LanguageDoc, mode: Mode, english: English, always = false) {
  const l = copyFor(lang, `${mode}${always}`);
  const how = builder(mode, english, always);
  const run = <R>(f: () => R): R => withBuilder(how, f);
  return {
    englishToConlang: (s: string, before?: string) => run(() => englishToConlang(l, s, before)),
    buildPassage: (s: string) => run(() => buildPassage(l, s)),
    // reading the language is stage 2: the same in every mode
    checkSentence: (s: string, choices?: Record<number, number>) => checkSentence(l, s, choices),
    checkPassage: (body: string, translation = '', picks?: Parameters<typeof checkPassage>[3]) => checkPassage(l, body, translation, picks),
    renderEnglish: (...a: Parameters<typeof renderEnglish> extends [unknown, ...infer R] ? R : never) => renderEnglish(l, ...a),
  };
}
export { buildOld };
