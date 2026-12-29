/**
 * The old engine's functions with the new reader and builder in them: same inputs, same kind of answers.
 *
 *   old      as version 1.22.0 of Omnes Res
 *   reader   the new English reader with the old builder
 *   builder  the old English reader with the new builder
 *   new      the new reader and the new builder, whether or not they did better
 *   both     the old answer, unless the one of `new` is better (what this is meant to be used as)
 */
import { buildClauseOld, buildPassage, checkPassage, englishToConlang, renderEnglish, checkSentence, withBuilder, type ClauseSpec, type LanguageDoc } from './engine';
import { buildBoth, buildOld, buildWith, type Both, type Built } from './english/choose';
import type { English } from './english/model';
import { buildClause } from './grammar/from-spec';

export type Mode = 'old' | 'reader' | 'builder' | 'new' | 'both';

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
  if (mode !== 'both') return (l, s, before) => buildWith({ reader: mode === 'builder' ? 'old' : 'new', builder: mode === 'reader' ? 'old' : 'new' }, l, s, english, before);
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
    buildClause: (spec: ClauseSpec) => (mode === 'old' || mode === 'reader' ? buildClauseOld : buildClause)(l, spec),
    // reading the language is the next part of stage 2: the same in every mode
    checkSentence: (s: string, choices?: Record<number, number>) => checkSentence(l, s, choices),
    checkPassage: (body: string, translation = '', picks?: Parameters<typeof checkPassage>[3]) => checkPassage(l, body, translation, picks),
    renderEnglish: (...a: Parameters<typeof renderEnglish> extends [unknown, ...infer R] ? R : never) => renderEnglish(l, ...a),
  };
}
export { buildOld };
