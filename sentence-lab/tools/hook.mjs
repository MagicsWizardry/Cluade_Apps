/**
 * Gives the old engine a switch for its English reader, while it is being loaded. No file of omnes-res/ is changed.
 *
 * `readEnglish` and `englishToConlangPlain` (one sentence, without its quotation marks) are called inside translate.ts, and
 * `englishToConlang` by context.ts, where nothing outside can reach. So all three are renamed on their way in, and new ones
 * of the same name ask `englishReader` first. What the old reader calls itself stays with the old reader.
 *
 * If translate.ts changes so much that this no longer fits, loading stops with an error that says so.
 */
const READ = 'export function readEnglish(';
const BUILD = 'export function englishToConlang(';
const PLAIN = 'function englishToConlangPlain(lang: LanguageDoc, english: string, opts: BuildOptions): {';
/** where the old engine decides that an adjective is what's said of its noun, and not beside it */
const SAID_OF = '      if (mw && !mw.participleOf && !isPronoun(mw) && !isArticle(syn, mw) && !attributive ';
/** … and what counts for how many: "two ran", not "the two ran" */
const COUNTS = '    if (/^(one|two|three|four|five|six|seven|eight|nine|ten|both)$/i.test(g)) return g;';
const INSIDE = ['function lexicon(', 'function featuresFromEnglish(', 'const LEFT_TIRED = ', 'function fillLeftOut(', 'function gapNotesFor(', 'function nounNumber(', 'const AUX = ', 'const PREPS = ', 'const PRON: '];

export function hookReader(code) {
  const lost = [...[READ, BUILD, PLAIN, SAID_OF, COUNTS].filter((x) => code.split(x).length !== 2), ...INSIDE.filter((x) => !code.includes(`\n${x}`))];
  if (lost.length) throw new Error(`sentence-lab: omnes-res/src/engine/translate.ts no longer has “${lost.join('”, “')}”. See sentence-lab/tools/hook.mjs.`);
  return `${code.replace(READ, 'function readEnglishOld(').replace(BUILD, 'function englishToConlangOld(').replace(PLAIN, PLAIN.replace('Plain', 'PlainOld')).replace(SAID_OF, `      if (englishWording.describes?.(lang, r, m.from, l.from)) continue;\n${SAID_OF}`).replace(COUNTS, `    if (englishWording.counts?.(g)) return g;\n${COUNTS}`)}
export { lexicon as englishLexicon, featuresFromEnglish, LEFT_TIRED, fillLeftOut, gapNotesFor, nounNumber, AUX, PREPS, PRON, englishToConlangPlainOld };
/** whether an adjective goes with its noun, where the old engine would say it of the noun */
export const englishWording: { describes?: (lang: LanguageDoc, r: CheckResult, adjective: number, noun: number) => boolean; counts?: (gloss: string) => boolean } = {};
type Built = ReturnType<typeof englishToConlangOld>;
type Plain = ReturnType<typeof englishToConlangPlainOld>;
export const englishReader: {
  read?: (lang: LanguageDoc, english: string) => EnglishClauseReading[] | undefined;
  build?: (lang: LanguageDoc, english: string, before?: string) => Built;
  say?: (lang: LanguageDoc, english: string, opts: BuildOptions) => Plain | undefined;
  busy: boolean;
} = { busy: false };
export function readEnglish(lang: LanguageDoc, typed: string, afterVerb = false, inRelative = false): EnglishClauseReading[] {
  if (englishReader.read) {
    const r = englishReader.read(lang, typed);
    if (r) return r;
  }
  const was = englishReader.read;
  englishReader.read = undefined;
  try { return readEnglishOld(lang, typed, afterVerb, inRelative); } finally { englishReader.read = was; }
}
function englishToConlangPlain(lang: LanguageDoc, english: string, opts: BuildOptions): Plain {
  return englishReader.say?.(lang, english, opts) ?? englishToConlangPlainOld(lang, english, opts);
}
export function englishToConlang(lang: LanguageDoc, typed: string, before?: string): Built {
  if (!englishReader.build || englishReader.busy) return englishToConlangOld(lang, typed, before);
  englishReader.busy = true;
  try { return englishReader.build(lang, typed, before); } finally { englishReader.busy = false; }
}
`;
}

const CLAUSE = 'export function buildClause(';
const CHECK = 'export function checkSentence(';
const SETTLE = 'export function settleReading(';
const HELPS = ['function pairHelpers(', 'function evaluate(', 'function initialChangeNotes(', 'function infTypeOf(', 'function describeParse('];

/**
 * The same for `buildClause` and `checkSentence` in syntax.ts: `clauseBuilder.build` and `sentenceReader.read` stand in for them,
 * and `sentenceReader.settle` for `settleReading` (a reading chosen again by what the sentences around it say).
 */
export function hookClause(code) {
  const lost = [...[CLAUSE, CHECK, SETTLE].filter((x) => code.split(x).length !== 2), ...HELPS.filter((x) => !code.includes(`\n${x}`))];
  if (lost.length) throw new Error(`sentence-lab: omnes-res/src/engine/syntax.ts no longer has “${lost.join('”, “')}”. See sentence-lab/tools/hook.mjs.`);
  return `${code.replace(CLAUSE, 'export function buildClauseOld(').replace(CHECK, 'export function checkSentenceOld(').replace(SETTLE, 'export function settleReadingOld(')}
export { pairHelpers, evaluate, initialChangeNotes, infTypeOf, describeParse };
export const clauseBuilder: { build?: typeof buildClauseOld } = {};
export function buildClause(lang: LanguageDoc, spec: ClauseSpec): BuiltClause {
  return (clauseBuilder.build ?? buildClauseOld)(lang, spec);
}
export const sentenceReader: {
  read?: (lang: LanguageDoc, text: string, choices: Record<number, number>) => CheckResult | undefined;
  settle?: (lang: LanguageDoc, text: string, r: CheckResult, choices: Record<number, number>, said: Said) => CheckResult | undefined;
  busy: boolean;
} = { busy: false };
export function settleReading(lang: LanguageDoc, text: string, r: CheckResult, choices: Record<number, number>, said: Said, plain?: Set<number>): CheckResult {
  return sentenceReader.settle?.(lang, text, r, choices, said) ?? settleReadingOld(lang, text, r, choices, said, plain);
}
export function checkSentence(lang: LanguageDoc, text: string, choices: Record<number, number> = {}): CheckResult {
  if (!sentenceReader.read || sentenceReader.busy) return checkSentenceOld(lang, text, choices);
  sentenceReader.busy = true;
  try { return sentenceReader.read(lang, text, choices) ?? checkSentenceOld(lang, text, choices); } finally { sentenceReader.busy = false; }
}
`;
}

const TRANSLATE = /omnes-res[\\/]src[\\/]engine[\\/](translate|syntax)\.ts$/;
const hook = (path, code) => (/translate\.ts$/.test(path) ? hookReader : hookClause)(code);

/** for Vite and Vitest */
export const vitePlugin = () => ({ name: 'english-reader-switch', enforce: 'pre', transform: (code, id) => (TRANSLATE.test(id.split('?')[0]) ? { code: hook(id.split('?')[0], code), map: null } : undefined) });

/** for esbuild */
export const esbuildPlugin = (readFile) => ({
  name: 'english-reader-switch',
  setup: (b) => b.onLoad({ filter: TRANSLATE }, async (a) => ({ contents: hook(a.path, await readFile(a.path, 'utf8')), loader: 'ts' })),
});
