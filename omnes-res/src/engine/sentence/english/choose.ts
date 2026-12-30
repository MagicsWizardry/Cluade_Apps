/**
 * English → the language, the old way and the new one. The old answer stays unless the new one is better.
 */
import { inOnePiece } from '../numbers';
import { englishToConlang, withReader, withSayer, type EnglishDifferences, type LanguageDoc } from '../engine';
import { buildPlain } from '../grammar/build';
import { readBest } from './best';
import type { English, ParsedWord } from './model';
import { bases, compareRoles, parseEnglish, rolesOf, sayRole, type RoleDifferences } from './roles';

export type Built = ReturnType<typeof englishToConlang>;
export interface Judged {
  built: Built;
  /** English words lost, said differently or added; `Infinity`: nothing was built */
  words: number;
  /** relations lost or added */
  roles: number;
  roleDifferences?: RoleDifferences;
}
export interface Both { old: Judged; new?: Judged; pick: 'old' | 'new' }

/** Which reader and which builder: the old ones are 1.22.0's. */
export interface Way { reader: 'old' | 'new'; builder: 'old' | 'new' }
export const NEW: Way = { reader: 'new', builder: 'new' };

/** What went wrong inside the new reader or builder, by answer: there the old one did it. */
const failures = new WeakMap<Built, string>();
export const failed = (b: Built): string | undefined => failures.get(b);
export const FELL_BACK = 'The new reader stopped on this sentence, so the old one read it.';
export const BUILT_OLD = 'The new builder stopped on this sentence, so the old one built it.';

/** `englishToConlang` with this reader and builder. Where a new one fails, the old one does it, and a note says so. */
export function buildWith(way: Way, lang: LanguageDoc, typed: string, english: English, before?: string): Built {
  let error: string | undefined;
  const notes = new Set<string>();
  const caught = (e: unknown, note: string) => { error ??= (e as Error).stack ?? String(e); notes.add(note); return undefined; };
  const run = (w: Way) => withReader(w.reader === 'new' ? (l, s) => { try { return readBest(l, s, english).clauses; } catch (e) { return caught(e, FELL_BACK); } } : undefined,
    () => withSayer(w.builder === 'new' ? (l, s, o) => { try { return buildPlain(l, s, o); } catch (e) { return caught(e, BUILT_OLD); } } : undefined,
      () => englishToConlang(lang, typed, before)));
  let built: Built;
  // (what the new reader made can also be something the old builder can't take)
  try { built = run(way); } catch (e) { caught(e, FELL_BACK); built = run({ ...way, reader: 'old' }); }
  if (error) { built = { ...built, notes: [...(built.notes ?? []), ...notes] }; failures.set(built, error); }
  return built;
}
export const buildNew = (lang: LanguageDoc, typed: string, english: English, before?: string): Built => buildWith(NEW, lang, typed, english, before);
export const buildOld = (lang: LanguageDoc, typed: string, before?: string): Built => withReader(undefined, () => withSayer(undefined, () => englishToConlang(lang, typed, before)));

const count = (d?: EnglishDifferences) => (d ? d.lost.length + d.changed.length + d.added.length : 0);

/** (who does what is only worked out when somebody asks: it takes another parse) */
export function judge(english: English, typed: string, built: Built, said = () => rolesOf(parseEnglish(english, typed))): Judged {
  if (!built.text || !built.readBack) return { built, words: Infinity, roles: Infinity };
  let kept: RoleDifferences | undefined;
  const d = () => (kept ??= compareRoles(said(), rolesOf(parseEnglish(english, built.readBack!))));
  return {
    built, words: count(built.differences),
    get roles() { return d().lost.length + d().added.length; },
    get roleDifferences() { return d().lost.length || d().added.length ? d() : undefined; },
  };
}
/** the same, of an answer with something changed in it */
const but = (j: Judged, built: Built): Judged => ({ built, words: j.words, get roles() { return j.roles; }, get roleDifferences() { return j.roleDifferences; } });
/** every word said, and nothing added */
export const whole = (j?: Judged): boolean => !!j && j.words === 0;
/** … and everybody does what they did */
export const right = (j?: Judged): boolean => whole(j) && j!.roles === 0;

/** Better by its words or by who does what, and worse by neither; or every word said where the other one loses some. */
export const better = (a: Judged, b: Judged): boolean => (whole(a) && !whole(b)) || a.words <= b.words && a.roles <= b.roles && (a.words < b.words || a.roles < b.roles);

/** The words are all there, and yet it says something else: that is told, not passed over. */
const tellRoles = (j: Judged): Judged => (whole(j) && j.roleDifferences
  ? but(j, { ...j.built, notes: [...(j.built.notes ?? []), `Read back, it may say something else: ${[...j.roleDifferences.lost.map((r) => `“${sayRole(r)}” is gone`), ...j.roleDifferences.added.map((r) => `“${sayRole(r)}” is new`)].join('; ')}.`]  })
  : j);

/** "twenty-two", said by one word: the old builder lists its two halves as missing all the same; and "twenty-three", said by none, in halves. */
function halvesSaid(j: Judged, typed: string): Judged {
  const { built } = j, low = (x: string) => x.toLowerCase();
  const said = (low(typed).match(/[\p{L}]+(?:-[\p{L}]+)+/gu) ?? []).filter((x) => built.readBack && low(built.readBack).includes(x)).flatMap((x) => x.split('-'));
  const missing = inOnePiece(built.missing.filter((m) => !said.includes(m)), typed);
  return missing.join() === built.missing.join() ? j : but(j, { ...built, missing });
}

/**
 * Verbs typed twice, said once and not listed: "ran like the god" for "ran like the god runs". The comparison by words takes
 * "ran" and "runs" for one.
 */
function unlisted(j: Judged, said: ParsedWord[]): number {
  if (!j.built.readBack) return 0;
  const verbs = said.filter((w) => /^V/.test(w.tag) && !/^aux/.test(w.dep) && !AUXILIARY.test(w.text));
  const twice = verbs.filter((w) => verbs.some((x) => x !== w && x.text.toLowerCase() !== w.text.toLowerCase() && sameWord(x.text, w.text)));
  if (!twice.length) return 0;
  const back = j.built.readBack.toLowerCase().match(/[\p{L}']+/gu) ?? [], listed = j.built.missing.join(' ').toLowerCase().split(' ');
  return twice.filter((w) => !listed.some((x) => sameWord(x, w.text)) && back.filter((x) => sameWord(x, w.text)).length < verbs.filter((x) => sameWord(x.text, w.text)).length).length;
}
const AUXILIARY = /^(am|is|are|was|were|be|been|being|has|have|had|do|does|did)$/i;
const sameWord = (a: string, b: string) => { const x = bases(b); return bases(a).some((y) => x.includes(y)); };

/** `always`: build with both, also when nothing is wrong with the old answer */
export function buildBoth(lang: LanguageDoc, langNew: LanguageDoc, typed: string, english: English, before?: string, always = false): Both {
  const words = parseEnglish(english, typed);
  let kept: ReturnType<typeof rolesOf> | undefined;
  const said = () => (kept ??= rolesOf(words));
  const old = halvesSaid(judge(english, typed, buildOld(lang, typed, before), said), typed);
  const quiet = unlisted(old, words);
  if (right(old) && !quiet && !always) return { old, pick: 'old' };
  const plain = judge(english, typed, buildNew(langNew, typed, english, before), said);
  const fresh = tellRoles(plain);
  return { old, new: fresh, pick: better(fresh, old) || (quiet && fresh.words <= old.words + quiet && !unlisted(fresh, words)) ? 'new' : 'old' };
}
