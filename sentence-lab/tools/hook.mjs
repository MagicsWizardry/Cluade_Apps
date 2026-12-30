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
/**
 * Places in `renderEnglish` where the old engine guesses what the tree knows: each asks `englishWording` first
 * (src/reading/wording.ts). `$` is the line as it stands.
 */
const ASKS = [
  // an adjective that is said of its noun, or goes with it
  ['      if (mw && !mw.participleOf && !isPronoun(mw) && !isArticle(syn, mw) && !attributive ', '      if (englishWording.describes?.(lang, m.from, l.from)) continue;\n$'],
  ['  const asPredicate = new Set<number>();\n', '$  for (const i of englishWording.said?.(lang, r) ?? []) asPredicate.add(i);\n'],
  // "two ran", not "the two ran"
  ['    if (/^(one|two|three|four|five|six|seven|eight|nine|ten|both)$/i.test(g)) return g;', '    if (englishWording.counts?.(g)) return g;\n$'],
  // "the house built by the king"
  ['      else if (/\\s/.test(text) || more) after.push(said);', '      else if (/\\s/.test(text) || more) after.push(englishWording.beside?.(lang, l.from, said) ?? said);'],
  // "knew who would come"
  ["    const wouldF = (embedded && cl.kind !== 'relative' && cl.kind !== 'quote')", "    const wouldF = (embedded && cl.kind !== 'relative' && cl.kind !== 'quote' && !englishWording.asksWould?.(lang, cl))"],
  ["      if (!c.kind || c.kind === 'quote') return true;", '      if (englishWording.asksWould?.(lang, c)) return true;\n$'],
  // the typed English settles a form: "I know that you are good", where "es" is "I" and "you"
  ['    if (fit.length === 1) out[-(i + 1)] = fit[0].reading;', '    if (fit.length > 1) fit = englishWording.fits?.(lang, r, i, fit, english) ?? fit;\n$'],
  // "could never see", where "never" makes "has seen" of other verbs
  ['    if (!sense && r.clauses.some((c) => c.toks.includes(i)', '    if (!sense && !englishWording.keepsTime?.(lang, i) && r.clauses.some((c) => c.toks.includes(i)'],
  // one word for "like" and "as": which one is said, offered, meant by the typed English, and no mistake in the check
  ["  const adpositionText = (i: number, passive: boolean): string => {\n    const pg = cleanGloss(toks[i].gloss);", "  const adpositionText = (i: number, passive: boolean): string => {\n    const pg = englishWording.likeOrAs?.(lang, r, i)?.find((x) => x.chosen)?.said ?? cleanGloss(toks[i].gloss);"],
  ["  if (!w || !t.text) return [];\n  const l = r.links.find((x) => x.from === i && !x.shared);", "  if (!w || !t.text) return [];\n  const either = englishWording.likeOrAs?.(lang, r, i, placeOf(lang, r, i)?.noun) ?? englishWording.asGood?.(lang, r, i);\n  if (either) return either;\n  const l = r.links.find((x) => x.from === i && !x.shared);"],
  ["      if (ss.length === 2) return;\n    }\n", "$    if (englishWording.likeOrAs?.(lang, r, i)) { if (englishWording.saysAs?.(english)) out[-(i + 1)] = ss[1].pick; return; }\n    if (englishWording.asGood?.(lang, r, i)) { if (englishWording.goodOne?.(lang, r, i, english)) out[-(i + 1)] = ss[1].pick; return; }\n"],
  ["(t.sense ?? 0) >= placeOf(lang, r, k)!.sense ?", "(t.sense ?? 0) >= placeOf(lang, r, k)!.sense && !(t.role === 'adposition' && t.sense === 2) ?"],
  ["        if (en.rel !== rn.rel && !(rn.rel === 'other' || en.rel === 'of' || rn.rel === 'of')) {", "        if (en.rel !== rn.rel && !(rn.rel === 'other' || en.rel === 'of' || rn.rel === 'of') && !englishWording.alike?.(lang, r, rn.tok, en.rel, rn.rel, english)) {"],
  // "like the god running through the house": said with the participle, not with the verb too
  ["      if (toks[i].role !== 'adposition') continue;\n      used.add(i);\n", "      if (toks[i].role !== 'adposition' || englishWording.ofParticiple?.(lang, r, i)) continue;\n      used.add(i);\n"],
  // "ran down from the house": where to, next to the verb
  ['        list.push(g);\n        lastAdv = {', '        const near = list === tail ? englishWording.nearVerb?.(lang, r, i, verbTok, tail) : undefined;\n        if (near !== undefined) { if (near >= 0) tail.splice(near, 0, g); continue; }\n$'],
  ['        out.push(advText(i));\n', '        if (englishWording.nearVerb?.(lang, r, i, -1, []) !== undefined) { out.unshift(advText(i)); continue; }\n$'],
  // a relative word that is "such as": "the boy, such as the king sees, ran"
  ["    if (w.special === 'relative') return relativeWord(i, asObject);", "    if (w.special === 'relative') return englishWording.suchAs?.(w) ? 'such as' : relativeWord(i, asObject);"],
  ["      core = relIsSubject ? [relFront, ...vp.words, ...tail] : [relFront, subject, ...vp.words, ...tail];\n", "$      if (relFront === 'such as') core = [',', ...core, ','];\n"],
  // "the houses of the good": people, or things
  ["(['subject', 'object', 'indirect'].includes(toks[i].role ?? '') || r.links", "(['subject', 'object', 'indirect', 'possessor'].includes(toks[i].role ?? '') || r.links"],
  // "ran like the god runs", with a joining word that is "as"
  ["that(cleanGloss(toks[k!].gloss)))).join(' ');", "that(englishWording.joins?.(lang, r, k!) ?? cleanGloss(toks[k!].gloss)))).join(' ');"],
  // "could not let the boy see it", not "let that the boy sees it"
  ['      if (s0 && !(w && TO_VERB(w))) {\n        const plural', "      if (s0 && w && englishWording.lets?.(w)) out.push(np(s0.from, true), ...infText(inner, false));\n      else if (s0 && !(w && TO_VERB(w))) {\n        const plural"],
  // "never saw", where the form is "has seen" too: the plain one has a pick of its own, and the typed English picks it
  ["  return list!.map((m, k) => {\n", "  const senses = list!.map((m, k) => {\n"],
  ["    return { text, pick: (t.reading ?? 0) + 1000 * k, chosen: (t.sense ?? 0) === k };\n  });\n", "$  return (verb && !need && englishWording.plainPast?.(lang, r, i, senses)) || senses;\n"],
  ["      const v = all.find((c) => c.verb?.wordIds.includes(t.wordId!))?.verb?.features;", "      const v = (englishWording.sameVerb?.(r, i, all, E) ?? all.find((c) => c.verb?.wordIds.includes(t.wordId!)))?.verb?.features;"],
  ["      if (best > 0) out[-(i + 1)] = ss[best].pick;", "      if (best > 0 || (!ss[best].chosen && ss[best].pick >= 1000)) out[-(i + 1)] = ss[best].pick;"],
];
const WITH = 'export function renderWith(';
const SETTLES = 'export function settleWithEnglish(';
const INSIDE = ['function lexicon(', 'function featuresFromEnglish(', 'const LEFT_TIRED = ', 'function fillLeftOut(', 'function gapNotesFor(', 'function nounNumber(', 'const AUX = ', 'const PREPS = ', 'const PRON: ', 'const TO_VERB = '];

export function hookReader(code) {
  const lost = [...[READ, BUILD, PLAIN, WITH, SETTLES, ...ASKS.map(([x]) => x)].filter((x) => code.split(x).length !== 2), ...INSIDE.filter((x) => !code.includes(`\n${x}`))];
  if (lost.length) throw new Error(`sentence-lab: omnes-res/src/engine/translate.ts no longer has “${lost.join('”, “')}”. See sentence-lab/tools/hook.mjs.`);
  const asked = ASKS.reduce((c, [x, y]) => c.replace(x, () => y.replace('$', () => x)), code).replace(WITH, 'function renderWithOld(').replace(SETTLES, 'function settleWithEnglishOld(');
  return `${asked.replace(READ, 'function readEnglishOld(').replace(BUILD, 'function englishToConlangOld(').replace(PLAIN, PLAIN.replace('Plain', 'PlainOld'))}
export { lexicon as englishLexicon, featuresFromEnglish, LEFT_TIRED, fillLeftOut, gapNotesFor, nounNumber, AUX, PREPS, PRON, TO_VERB, englishToConlangPlainOld };
export const englishWording: {
  start?: (lang: LanguageDoc, r: CheckResult) => () => void;
  describes?: (lang: LanguageDoc, adjective: number, noun: number) => boolean;
  said?: (lang: LanguageDoc, r: CheckResult) => number[];
  counts?: (gloss: string) => boolean;
  beside?: (lang: LanguageDoc, participle: number, said: string) => string;
  asksWould?: (lang: LanguageDoc, c: CheckedClause) => boolean;
  likeOrAs?: (lang: LanguageDoc, r: CheckResult, token: number, beside?: number) => { said: string; text: string; pick: number; chosen: boolean }[] | undefined;
  asGood?: (lang: LanguageDoc, r: CheckResult, token: number) => { text: string; pick: number; chosen: boolean }[] | undefined;
  goodOne?: (lang: LanguageDoc, r: CheckResult, token: number, english: string) => boolean;
  typed?: (lang: LanguageDoc, key: string, read: () => EnglishClauseReading[]) => EnglishClauseReading[];
  ofParticiple?: (lang: LanguageDoc, r: CheckResult, token: number) => boolean;
  nearVerb?: (lang: LanguageDoc, r: CheckResult, token: number, verb: number, after: string[]) => number | undefined;
  suchAs?: (w: Word) => boolean;
  lets?: (w: Word) => boolean;
  joins?: (lang: LanguageDoc, r: CheckResult, token: number) => string | undefined;
  saysAs?: (english: string) => boolean;
  alike?: (lang: LanguageDoc, r: CheckResult, noun: number, typed: string, read: string, english: string) => boolean;
  keepsTime?: (lang: LanguageDoc, verb: number) => boolean;
  plainPast?: (lang: LanguageDoc, r: CheckResult, verb: number, senses: { text: string; pick: number; chosen: boolean }[]) => { text: string; pick: number; chosen: boolean }[] | undefined;
  sameVerb?: (r: CheckResult, verb: number, all: EnglishClauseReading[], main: EnglishClauseReading[]) => EnglishClauseReading | undefined;
  fits?: (lang: LanguageDoc, r: CheckResult, token: number, fit: { text: string; reading: number }[], english: string) => { text: string; reading: number }[];
  finish?: (lang: LanguageDoc, text: string) => string;
  who?: (lang: LanguageDoc, text: string, english: string, mine: Record<number, number>, settled: Record<number, number>) => Record<number, number> | undefined;
} = {};
export function settleWithEnglish(lang: LanguageDoc, text: string, english: string, choices: Record<number, number> = {}, only?: (t: CheckedToken) => boolean): Record<number, number> {
  const settled = settleWithEnglishOld(lang, text, english, choices, only);
  return englishWording.who?.(lang, text, english, choices, settled) ?? settled;
}
export function renderWith(lang: LanguageDoc, r: CheckResult, before?: ReadBefore): { text: string; subject?: SubjectSaid } {
  const end = englishWording.start?.(lang, r);
  try {
    const said = renderWithOld(lang, r, before);
    return englishWording.finish ? { ...said, text: englishWording.finish(lang, said.text) } : said;
  } finally { end?.(); }
}
type Built = ReturnType<typeof englishToConlangOld>;
type Plain = ReturnType<typeof englishToConlangPlainOld>;
export const englishReader: {
  read?: (lang: LanguageDoc, english: string) => EnglishClauseReading[] | undefined;
  build?: (lang: LanguageDoc, english: string, before?: string) => Built;
  say?: (lang: LanguageDoc, english: string, opts: BuildOptions) => Plain | undefined;
  busy: boolean;
} = { busy: false };
export function readEnglish(lang: LanguageDoc, typed: string, afterVerb = false, inRelative = false): EnglishClauseReading[] {
  // (read again to settle the forms and to compare: the builder may have changed what it was given, so each gets a copy)
  const again = englishWording.typed?.(lang, [englishReader.read ? 'new' : 'old', afterVerb, inRelative, typed].join(' '), () => readEnglishAs(lang, typed, afterVerb, inRelative));
  return again ?? readEnglishAs(lang, typed, afterVerb, inRelative);
}
function readEnglishAs(lang: LanguageDoc, typed: string, afterVerb: boolean, inRelative: boolean): EnglishClauseReading[] {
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
// (it made the index of the whole dictionary anew for every word)
const FIXED = '  return reduceBundle(pos, { ...out, ...fixedValues(lang, w) });';
const HELPS = ['function pairHelpers(', 'function evaluate(', 'function initialChangeNotes(', 'function infTypeOf(', 'function describeParse('];

/**
 * The same for `buildClause` and `checkSentence` in syntax.ts: `clauseBuilder.build` and `sentenceReader.read` stand in for them,
 * and `sentenceReader.settle` for `settleReading` (a reading chosen again by what the sentences around it say).
 */
export function hookClause(code) {
  const lost = [...[CLAUSE, CHECK, SETTLE, FIXED].filter((x) => code.split(x).length !== 2), ...HELPS.filter((x) => !code.includes(`\n${x}`))];
  if (lost.length) throw new Error(`sentence-lab: omnes-res/src/engine/syntax.ts no longer has “${lost.join('”, “')}”. See sentence-lab/tools/hook.mjs.`);
  return `${code.replace(FIXED, FIXED.replace('(lang, w)', '(lang, w, sentenceContext(lang))')).replace(CLAUSE, 'export function buildClauseOld(').replace(CHECK, 'export function checkSentenceOld(').replace(SETTLE, 'export function settleReadingOld(')}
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
