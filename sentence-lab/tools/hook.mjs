/**
 * Gives the old engine a switch for its English reader, while it is being loaded. No file of omnes-res/ is changed.
 *
 * `readEnglish` is called inside translate.ts, and `englishToConlang` by context.ts, where nothing outside can reach.
 * So both are renamed on their way in, and new ones of the same name ask `englishReader` first. What the old reader calls
 * itself stays with the old reader.
 *
 * If translate.ts changes so much that this no longer fits, loading stops with an error that says so.
 */
const READ = 'export function readEnglish(';
const BUILD = 'export function englishToConlang(';
const INSIDE = ['function lexicon(', 'function featuresFromEnglish(', 'const LEFT_TIRED = '];

export function hookReader(code) {
  const lost = [...[READ, BUILD].filter((x) => code.split(x).length !== 2), ...INSIDE.filter((x) => !code.includes(`\n${x}`))];
  if (lost.length) throw new Error(`sentence-lab: omnes-res/src/engine/translate.ts no longer has “${lost.join('”, “')}”. See sentence-lab/tools/hook.mjs.`);
  return `${code.replace(READ, 'function readEnglishOld(').replace(BUILD, 'function englishToConlangOld(')}
export { lexicon as englishLexicon, featuresFromEnglish, LEFT_TIRED };
type Built = ReturnType<typeof englishToConlangOld>;
export const englishReader: {
  read?: (lang: LanguageDoc, english: string) => EnglishClauseReading[] | undefined;
  build?: (lang: LanguageDoc, english: string, before?: string) => Built;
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
export function englishToConlang(lang: LanguageDoc, typed: string, before?: string): Built {
  if (!englishReader.build || englishReader.busy) return englishToConlangOld(lang, typed, before);
  englishReader.busy = true;
  try { return englishReader.build(lang, typed, before); } finally { englishReader.busy = false; }
}
`;
}

const TRANSLATE = /omnes-res[\\/]src[\\/]engine[\\/]translate\.ts$/;

/** for Vite and Vitest */
export const vitePlugin = () => ({ name: 'english-reader-switch', enforce: 'pre', transform: (code, id) => (TRANSLATE.test(id.split('?')[0]) ? { code: hookReader(code), map: null } : undefined) });

/** for esbuild */
export const esbuildPlugin = (readFile) => ({
  name: 'english-reader-switch',
  setup: (b) => b.onLoad({ filter: TRANSLATE }, async (a) => ({ contents: hookReader(await readFile(a.path, 'utf8')), loader: 'ts' })),
});
