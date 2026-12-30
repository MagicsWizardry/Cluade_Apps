/**
 * The old engine's functions with the new reader and builder in them: same inputs, same kind of answers.
 *
 *   old      as version 1.23.1 of Omnes Res, and with the setting on Old
 *   reader   the new English reader with the old builder (the language read as before)
 *   builder  the old English reader with the new builder (the language read as before)
 *   new      the new readers and the new builder, whether or not they did better
 *   both     the old answer, unless the one of `new` is better (the setting on New)
 */
import { buildClauseOld, buildPassage, checkEnglish, checkPassage, englishToConlang, settleWithEnglish, renderEnglish, checkSentence, withBuilder, withSentences, withWording, type CheckResult, type ClauseSpec, type EnglishClauseReading, type LanguageDoc, type Wording } from './engine';
import { buildBoth, buildOld, buildWith, type Both, type Built } from './english/choose';
import type { English } from './english/model';
import { buildClause } from './grammar/from-spec';
import { WORDING } from './reading/wording';
import { once, readBoth, readNew, settle } from './reading/read';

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

/** (only for answers of the new reader: the old one settles its own) */
const settleNew = (l: LanguageDoc, _text: string, r: CheckResult, choices: Record<number, number>, said: Parameters<typeof settle>[3]) => settle(l, r, choices, said);

/** The typed English, read once by each reader (for one answer: the dictionary may be another next time). */
function typedOnce(): Wording['typed'] {
  const all = new Map<LanguageDoc, Map<string, EnglishClauseReading[]>>();
  return (lang, key, read) => {
    const had = all.get(lang) ?? all.set(lang, new Map()).get(lang)!, kept = had.get(key);
    if (kept) return structuredClone(kept);
    const first = read();
    had.set(key, structuredClone(first));
    return first;
  };
}

/** Runs any function of the engine in this mode, on the copy of the language that goes with it. */
export function inMode(lang: LanguageDoc, mode: Mode, english: English, always = false): { l: LanguageDoc; run: <R>(f: () => R) => R } {
  const how = builder(mode, english, always);
  const sentences = () => (mode === 'new' || mode === 'both' ? { read: once(mode === 'new' ? readNew : readBoth), settle: settleNew } : {});
  return {
    l: copyFor(lang, `${mode}${always}`),
    run: (f) => withBuilder(how, () => withSentences(sentences(), () => withWording(mode === 'new' || mode === 'both' ? { ...WORDING, typed: typedOnce() } : {}, f))),
  };
}

/** The old engine's own functions, with English read this way. `always`: also ask the new reader when the old answer is right. */
export function lab(lang: LanguageDoc, mode: Mode, english: English, always = false) {
  const { l, run } = inMode(lang, mode, english, always);
  return {
    englishToConlang: (s: string, before?: string) => run(() => englishToConlang(l, s, before)),
    buildPassage: (s: string) => run(() => buildPassage(l, s)),
    buildClause: (spec: ClauseSpec) => (mode === 'old' || mode === 'reader' ? buildClauseOld : buildClause)(l, spec),
    checkSentence: (s: string, choices?: Record<number, number>) => run(() => checkSentence(l, s, choices)),
    checkPassage: (body: string, translation = '', picks?: Parameters<typeof checkPassage>[3]) => run(() => checkPassage(l, body, translation, picks)),
    checkEnglish: (r: CheckResult, typed: string) => run(() => checkEnglish(l, r, typed)),
    renderEnglish: (...a: Parameters<typeof renderEnglish> extends [unknown, ...infer R] ? R : never) => run(() => renderEnglish(l, ...a)),
    settleWithEnglish: (text: string, typed: string, choices: Record<number, number> = {}) => run(() => settleWithEnglish(l, text, typed, choices)),
  };
}
export { buildOld };
