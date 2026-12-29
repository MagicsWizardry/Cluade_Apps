/**
 * What the new way has to say about the English of a reading. `renderEnglish` still puts the sentence together; where it had
 * to guess from the ties between words, it now asks here first, and the answer comes from the tree
 * (the places are listed in tools/hook.mjs).
 */
import { formEnglish, isCopula, linkingOf, plainEnglish, primaryGloss, pronounPos, resolveSyntax, sentenceContext, valueMeansAll, wordKind, type CheckedClause, type CheckResult, type EnglishClauseReading, type LanguageDoc, type Word, type Wording } from '../engine';
import type { Rel } from '../grammar/tree';
import { isNumber } from '../numbers';
import { LOOKS } from './chart';
import { treeOf } from './read';
import type { Read, Reading } from './settle';

interface Place { rel: Rel; read: Read; head?: Read }
const placesOf = new WeakMap<Reading, Map<number, Place>>();
/** where each token is in the tree of an answer */
function places(tree: Reading): Map<number, Place> {
  let m = placesOf.get(tree);
  if (!m) {
    const all = (m = new Map<number, Place>());
    const go = (n: Read, head?: Read) => { if (n.at !== undefined && !all.has(n.at)) all.set(n.at, { rel: n.rel, read: n, head }); for (const k of n.kids) go(k, n); };
    for (const c of tree.clauses) go(c);
    placesOf.set(tree, m);
  }
  return m;
}

/** the answer being worded */
let now: { r: CheckResult; tree?: Reading; plain: string[] } | undefined;
function start(_lang: LanguageDoc, r: CheckResult): () => void {
  const was = now;
  now = { r, tree: treeOf.get(r), plain: [] };
  return () => { now = was; };
}
function placeOf(token: number): Place | undefined {
  const p = now?.tree && places(now.tree).get(token);
  return p && p.read.c?.word?.id === now!.r.tokens[token]?.wordId ? p : undefined;
}

/** "All the little stars were there", not "The stars were all and little"; "The twenty-two houses are good", not "The houses are twenty-two and good". */
function describes(lang: LanguageDoc, adjective: number, noun: number): boolean {
  if (!now) return false;
  const at = placeOf(adjective), { tokens, links } = now.r;
  // (where the tree has nothing else said of it, as "This is the driest thing I know", the old way finds something)
  if (at?.rel === 'describes' && at.head?.at === noun) {
    const over = now.tree!.clauses.find((c) => c.kids.some((k) => k === at.head));
    if (!over || over.kids.some((k) => k !== at.head && !['adverb', 'called'].includes(k.rel))) return true;
  }
  // how many goes with the noun, where something else is said of it
  const { byId } = sentenceContext(lang);
  const counts = (i: number) => { const w = byId.get(tokens[i].wordId ?? ''); return !!w && isNumber(primaryGloss(w).trim()); };
  // ("two and good": both are said of it)
  if (!counts(adjective) || links.some((l) => l.type === 'and' && (l.from === adjective || l.to === adjective)) || [adjective - 1, adjective + 1].some((i) => tokens[i]?.role === 'joiner')) return false;
  return links.some((l) => l.from !== adjective && l.to === noun && l.type === 'modifier' && tokens[l.from].kind === 'adjective' && !counts(l.from));
}

/** "The boy looked good", not "The good boy looked". */
function said(lang: LanguageDoc, r: CheckResult): number[] {
  const { byId } = sentenceContext(lang), pronouns = new Set(pronounPos(lang).map((p) => p.id));
  return r.tokens.flatMap((t, i) => {
    const at = t.kind === 'adjective' ? placeOf(i) : undefined, verb = at?.head?.c?.word;
    // (with a verb that doesn't say how somebody is, only away from its noun: "the leaves grew two", but "a sudden joy came")
    const by = at?.head?.kids.find((k) => k.rel === 'subject'), who = by?.c?.pointing || (by?.c?.word && pronouns.has(by.c.word.posId)) ? undefined : by?.at;
    const near = !at || at.read.kids.some((k) => k.rel === 'joined') || (who !== undefined && Math.abs(who - i) === 1);
    return at?.rel === 'predicate' && verb && (linkingOf(verb) === 'subject' || verb.meanings.some((m) => LOOKS.test(m.gloss.trim())) || !near) && !verb.participleOf && at.head!.rel === 'main' && !isCopula(byId.get(verb.id) ?? verb) && !at.read.c!.word.participleOf ? [i] : [];
  });
}

/** "the house built by the king", where no comma sets it off: "having been built" says no more. (Put in at the end: the old engine finds the words again by their text.) */
function beside(_lang: LanguageDoc, participle: number, text: string): string {
  if (now && placeOf(participle)?.rel === 'describes' && /^having been \p{L}+ /u.test(text)) now.plain.push(text);
  return text;
}

/** "Knew who would come": in a language that asks inside another clause with a form of its own, the same form may only mark that. */
function asksWould(lang: LanguageDoc, c: CheckedClause): boolean {
  return c.kind === 'question' && c.parent !== undefined && !lang.words.some((w) => w.complement?.type === 'question' && Object.keys(w.complement.needs ?? {}).length);
}

const MODAL = /^(to )?(can|be able to|must|may|should|ought to|have to)$/i;
/** "He could never see her", not "can never": a verb like "can" has no "has seen" to say. */
function keepsTime(lang: LanguageDoc, verb: number): boolean {
  const w = sentenceContext(lang).byId.get(now?.r.tokens[verb]?.wordId ?? '');
  return !!w && MODAL.test(primaryGloss(w).trim());
}

/**
 * A form that is "saw" and "has seen" reads "has seen" beside these words. The plain one gets a number past the last meaning,
 * which the old engine reads as the first: 0 can't say it, that is also "nothing picked".
 */
function plainPast(lang: LanguageDoc, r: CheckResult, verb: number, senses: { text: string; pick: number; chosen: boolean }[]): typeof senses | undefined {
  const { byId } = sentenceContext(lang), t = r.tokens[verb], w = byId.get(t.wordId ?? '');
  const lists = Object.entries(t.bundle ?? {}).flatMap(([cid, vid]) => { const c = lang.grammar.categories.find((x) => x.id === cid); return c ? [valueMeansAll(c, vid)] : []; });
  const perfect = lists.map((x) => x.indexOf('perfect')).find((k) => k > 0), past = Math.max(...lists.map((x) => x.length));
  if (perfect === undefined || !senses[perfect] || !w || MODAL.test(primaryGloss(w).trim())) return undefined;
  if (!r.clauses.some((c) => c.toks.includes(verb) && c.toks.some((k) => { const x = byId.get(r.tokens[k].wordId ?? ''); return !!x && /^(already|just|never|ever|yet)$/i.test(primaryGloss(x).trim()); }))) return undefined;
  return senses.map((x, k) => (k === 0 ? { ...x, pick: (t.reading ?? 0) + 1000 * past, chosen: (t.sense ?? 0) >= past } : k === perfect ? { ...x, chosen: !t.sense || t.sense === k } : x));
}

/** "He never saw the king, but he has never seen the girl": the second "see" is the second one typed. */
function sameVerb(r: CheckResult, verb: number, all: EnglishClauseReading[], main: EnglishClauseReading[]): EnglishClauseReading | undefined {
  const id = r.tokens[verb].wordId!;
  const here = r.tokens.flatMap((t, i) => (t.role === 'verb' && t.wordId === id ? [i] : [])), typed = all.filter((c) => c.verb?.wordIds.includes(id));
  return all.length === main.length && here.length === typed.length ? typed[here.indexOf(verb)] : undefined;
}

/** "I know that you are good": the "I" is said already, so the other form is "you". */
function fits(lang: LanguageDoc, r: CheckResult, token: number, fit: { text: string; reading: number }[], english: string): { text: string; reading: number }[] {
  const typed = plainEnglish(english).toLowerCase().match(/[a-z']+/g) ?? [];
  const others = r.tokens.flatMap((t, i) => (i !== token && t.wordId && t.role !== 'verb' ? [formEnglish(lang, t.wordId, t.bundle ?? {}, t.role === 'object' || t.role === 'indirect').toLowerCase()] : []));
  const count = (all: string[], x: string) => all.filter((y) => y === x).length;
  const left = fit.filter((x) => count(typed, x.text.toLowerCase()) > count(others, x.text.toLowerCase()));
  return left.length ? left : fit;
}

const LIKE = /^(like|as)$/i;
const means = (w: Word, x: string) => w.meanings.some((m) => m.gloss.trim().toLowerCase() === x);
/**
 * "Sings like the good man", where one word is "like" and "as": "like" unless it's picked, or the typed English says "as".
 * The numbers of a pick: 0 "like", 2 "as"; 1 is taken, it has always put the phrase with the noun before it.
 * Not beside "is good": there "as good as" says it.
 */
function likeOrAs(lang: LanguageDoc, r: CheckResult, token: number, beside?: number): { said: string; text: string; pick: number; chosen: boolean }[] | undefined {
  const { byId } = sentenceContext(lang), t = r.tokens[token], w = byId.get(t.wordId ?? '');
  if (!w || t.role !== 'adposition' || !means(w, 'like') || !means(w, 'as')) return undefined;
  const c = r.clauses.find((x) => x.toks.includes(token));
  if (c?.toks.some((k) => { const v = byId.get(r.tokens[k].wordId ?? ''); return r.tokens[k].role === 'verb' && !!v && isCopula(v); }) && c.toks.some((k) => r.tokens[k].kind === 'adjective' && r.links.some((l) => l.from === k && (l.type === 'modifier' || l.type === 'complement')))) return undefined;
  const noun = r.links.find((l) => l.to === token && l.type === 'adposition');
  const n = noun && r.tokens[noun.from];
  const the = (k: CheckResult['tokens'][number] | undefined) => { const x = k?.wordId ? formEnglish(lang, k.wordId, k.bundle ?? {}, true) : '…'; return `${k?.kind === 'noun' && !/^[A-Z]/.test(x) ? 'the ' : ''}${x}`; };
  const say = (said: string, sense: number, before = '') => ({ said, text: `${before}${said} ${the(n)}`, pick: (t.reading ?? 0) + 1000 * sense, chosen: (t.sense ?? 0) === sense });
  return [say('like', 0), say('as', 2), ...(beside !== undefined || t.sense === 1 ? [say('like', 1, beside !== undefined ? `${the(r.tokens[beside])} ` : '')] : [])];
}
const saysAs = (english: string) => /\bas\b/i.test(english) && !/\blike\b/i.test(english);
/** "Like a good man", read as "as a good man": the same, when the word means both, the language has one word for the two, or it's "as good as". */
function alike(lang: LanguageDoc, r: CheckResult, noun: number, typed: string, read: string, english: string): boolean {
  if (!LIKE.test(typed) || !LIKE.test(read)) return false;
  const { byId } = sentenceContext(lang), small = r.links.find((l) => l.from === noun && l.type === 'adposition');
  const w = small && byId.get(r.tokens[small.to].wordId ?? ''), syn = resolveSyntax(lang);
  return (!!w && means(w, typed.toLowerCase())) || /\bas \S+( \S+)? as\b/i.test(english)
    || !lang.words.some((x) => x !== w && x.id !== w?.id && means(x, typed.toLowerCase()) && !['verb', 'noun', 'adjective'].includes(wordKind(syn, x)));
}

const SMALL = 'for|to|with|in|on|at|from|by|of|about|through|under|over|after|before|without|against|into';
/** What is better said in another order, once the sentence is there. */
function finish(_lang: LanguageDoc, text: string): string {
  let s = text;
  for (const x of now?.plain ?? []) s = s.replace(s.includes(`, ${x},`) ? `, ${x},` : `, ${x}`, () => ` ${x.replace(/^having been /, '')}`);
  // "sang for not the king but the girl"
  s = s.replace(new RegExp(`\\b(${SMALL}) not ((?:(?!\\bbut\\b)[^,.;:])+?) but (?!(?:${SMALL})\\b)`, 'g'), (_x, p: string, a: string) => `not ${p} ${a} but ${p} `);
  // "That which the king wants is."
  const main = now?.tree?.clauses.filter((c) => c.rel === 'main') ?? [];
  if (main.length === 1 && main[0].c?.word && isCopula(main[0].c.word) && main[0].kids.length === 1 && main[0].kids[0].rel === 'subject') {
    s = s.replace(/^(That|This|It) (?:which|that) (.+) (is|was)( not)?([.!?])$/, (_x, it: string, rest: string, be: string, not: string | undefined, end: string) => `${it} ${be}${not ?? ''} what ${rest}${end}`);
  }
  return s;
}

export const WORDING: Wording = { start, describes, said, counts: isNumber, beside, asksWould, keepsTime, plainPast, sameVerb, fits, likeOrAs, saysAs, alike, finish };
