/**
 * What the new way has to say about the English of a reading. `renderEnglish` still puts the sentence together; where it had
 * to guess from the ties between words, it now asks here first, and the answer comes from the tree
 * (asks.ts says what is asked).
 */
import { checkSentence, compareEnglish, coordinates, formEnglish, glossText, isCopula, leftOutWords, linkingOf, plainEnglish, primaryGloss, pronounPos, renderEnglish, resolveSyntax, sentenceContext, settleWithEnglishOld, valueMeansAll, wordKind, type CheckedClause, type CheckResult, type EnglishClauseReading, type LanguageDoc, type Word, type Wording } from '../engine';
import type { Rel } from '../grammar/tree';
import { isNumber } from '../numbers';
import { dictionaryOf } from '../english/read';
import { LOOKS } from './chart';
import { otherPick, treeOf } from './read';
import { inOrder, type Read, type Reading } from './settle';
import { isMany, isOccasion } from './words';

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

const PERSON = /^(i|me|you|he|him|she|her|it|we|us|they|them)$/;
/**
 * "Let me help you", where one form is "me" and "you": the words alone can't tell it from "let you help me". So where the
 * persons come out otherwise than typed, the other forms are tried, and the one that reads most like what was typed is taken.
 */
function persons(lang: LanguageDoc, text: string, english: string, mine: Record<number, number>, settled: Record<number, number>): Record<number, number> | undefined {
  const wordsIn = (x: string): string[] => plainEnglish(x).toLowerCase().match(/[a-z']+/g) ?? [], persons = (ws: string[]) => ws.filter((x) => PERSON.test(x));
  const typed = wordsIn(english), wanted = persons(typed);
  if (!wanted.length) return undefined;
  const say = (choices: Record<number, number>) => { const r = checkSentence(lang, text, choices); return { r, ws: wordsIn(renderEnglish(lang, r)) }; };
  const now = say(settled);
  // ("wants to help you in me" has them all, but nobody typed "in")
  const asTyped = (ws: string[]) => persons(ws).join() === wanted.join() && !ws.some((x) => /^(in|to|of|from|with|by|that)$/.test(x) && !typed.includes(x));
  if (asTyped(now.ws)) return undefined;
  // (where more than that is wrong, it isn't the persons)
  const longer = (ws: string[]) => ws.filter((x) => x.length > 3 && !PERSON.test(x));
  if (longer(typed).filter((x) => !now.ws.includes(x)).length > 1 + longer(typed).length * 0.15) return undefined;
  const prons = new Set(pronounPos(lang).map((p) => p.id)), { byId } = sentenceContext(lang);
  const cases = new Set(Object.values(resolveSyntax(lang).roleMarking).flatMap((m) => Object.keys(m ?? {})));
  const open = glossText(lang, text).flatMap((t, i) => {
    // (an owner is "my", not "me")
    if (!t.text || mine[-(i + 1)] !== undefined || now.r.tokens[i].role === 'possessor') return [];
    // (one for each person and case that was typed; the form may be read as another word now, "and" for "you")
    const seen = new Set<string>();
    const each = t.readings.flatMap((e, k) => {
      if (!prons.has(byId.get(e.wordId)?.posId ?? '')) return [];
      const b = e.bundle ?? {}, forms = [formEnglish(lang, e.wordId, b), formEnglish(lang, e.wordId, b, true)].map((x) => x.toLowerCase());
      const key = `${forms.join()} ${Object.entries(b).filter(([c]) => cases.has(c)).map(([, v]) => v).join()}`;
      return forms.some((x) => wanted.includes(x)) && !seen.has(key) ? (seen.add(key), [{ k, forms }]) : [];
    });
    return each.length ? [{ key: -(i + 1), readings: each }] : [];
  }).slice(0, 5);
  let tries: { choices: Record<number, number>; said: string[][] }[] = [{ choices: settled, said: [] }];
  for (const o of open) tries = tries.flatMap((c) => o.readings.map((x) => ({ choices: { ...c.choices, [o.key]: x.k }, said: [...c.said, x.forms] })));
  // (nobody more often than typed: with one "me" and one "you", not "you" twice)
  tries = tries.filter((t) => t.said.every((forms) => t.said.filter((x) => x.join() === forms.join()).length <= wanted.filter((x) => forms.includes(x)).length));
  // (first those with the persons in the order they were typed)
  const inTurn = (t: (typeof tries)[number]) => { let at = 0; for (const forms of t.said) { const k = wanted.findIndex((x, i) => i >= at && forms.includes(x)); if (k < 0) return 1; at = k + 1; } return 0; };
  tries.sort((a, b) => inTurn(a) - inTurn(b));
  const like = (ws: string[]) => 2 * inOrder(persons(ws), wanted) - persons(ws).length + inOrder(ws, typed) * 0.1 - ws.length * 0.05;
  let best = { choices: settled, much: like(now.ws) };
  for (const { choices } of tries.slice(0, 5)) {
    if (open.every((o) => now.r.tokens[-o.key - 1].reading === choices[o.key])) continue;
    const { ws } = say(choices), much = like(ws); if (much > best.much + 1e-6) best = { choices, much }; if (asTyped(ws)) break; }
  return best.choices === settled ? undefined : best.choices;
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
  if (w && t.role === 'joiner' && means(w, 'like') && means(w, 'as')) {
    const now = joins(lang, r, token), at = (x: string) => w.meanings.findIndex((m) => m.gloss.trim().toLowerCase() === x);
    return ['like', 'as'].map((x) => ({ said: x, text: `${x} …`, pick: (t.reading ?? 0) + 1000 * at(x), chosen: x === now }));
  }
  if (!w || t.role !== 'adposition' || !means(w, 'like') || !means(w, 'as')) return undefined;
  const c = r.clauses.find((x) => x.toks.includes(token));
  if (c?.toks.some((k) => { const v = byId.get(r.tokens[k].wordId ?? ''); return r.tokens[k].role === 'verb' && !!v && isCopula(v); }) && c.toks.some((k) => r.tokens[k].kind === 'adjective' && !asGood(lang, r, k)?.[1].chosen && r.links.some((l) => l.from === k && (l.type === 'modifier' || l.type === 'complement')))) return undefined;
  const noun = r.links.find((l) => l.to === token && l.type === 'adposition');
  const n = noun && r.tokens[noun.from];
  const the = (k: CheckResult['tokens'][number] | undefined) => { const x = k?.wordId ? formEnglish(lang, k.wordId, k.bundle ?? {}, true) : '…'; return `${k?.kind === 'noun' && !/^[A-Z]/.test(x) ? 'the ' : ''}${x}`; };
  const say = (said: string, sense: number, before = '') => ({ said, text: `${before}${said} ${the(n)}`, pick: (t.reading ?? 0) + 1000 * sense, chosen: (t.sense ?? 0) === sense });
  return [say('like', 0), say('as', 2), ...(beside !== undefined || t.sense === 1 ? [say('like', 1, beside !== undefined ? `${the(r.tokens[beside])} ` : '')] : [])];
}
/**
 * "Ran like the god runs": a joining word that means "like" or "as" is said as its first meaning, or as the one picked. The
 * pick is the number of the meaning; 2 on a word that has only one of the two is the other, when the typed English says it.
 */
function joins(lang: LanguageDoc, r: CheckResult, token: number): string | undefined {
  const t = r.tokens[token], w = sentenceContext(lang).byId.get(t?.wordId ?? '');
  // ("ut" may be "so that" here: then there's nothing to choose)
  const here = t?.gloss?.trim().toLowerCase() ?? '';
  if (!w || t.role !== 'joiner' || !LIKE.test(here)) return undefined;
  if (!t.sense) return here;
  const m = w.meanings[t.sense]?.gloss.trim() ?? '';
  if (LIKE.test(m)) return m.toLowerCase();
  return t.sense !== 2 || means(w, 'like') === means(w, 'as') ? undefined : means(w, 'like') ? 'as' : 'like';
}
/** … and the typed English says which */
function joinsAs(lang: LanguageDoc, text: string, english: string, settled: Record<number, number>): Record<number, number> | undefined {
  const said = /\blike\b/i.test(english) ? (/\bas\b/i.test(english) ? undefined : 'like') : /\bas\b/i.test(english) ? 'as' : undefined;
  if (!said) return undefined;
  const r = checkSentence(lang, text, settled), out = { ...settled };
  for (const c of r.clauses) {
    const t = c.joiner === undefined ? undefined : r.tokens[c.joiner], w = t && sentenceContext(lang).byId.get(t.wordId ?? '');
    if (!t || !w || t.sense || c.joiner === undefined) continue;
    const now = joins(lang, r, c.joiner);
    if (!now || now === said) continue;
    const k = w.meanings.findIndex((m) => m.gloss.trim().toLowerCase() === said);
    out[-(c.joiner + 1)] = (t.reading ?? 0) + 1000 * (k < 0 ? 2 : k);
  }
  return Object.keys(out).some((k) => out[Number(k)] !== settled[Number(k)]) ? out : undefined;
}
/** "Boy good girl like is": "is as good as the girl", or "the good boy is like the girl" (its pick: 1000). */
export function asGood(lang: LanguageDoc, r: CheckResult, token: number): { text: string; pick: number; chosen: boolean }[] | undefined {
  const { byId } = sentenceContext(lang), word = (k: number) => byId.get(r.tokens[k]?.wordId ?? ''), t = r.tokens[token], w = word(token), n = word(token - 1);
  if (!w || !n || t.kind !== 'adjective' || w.participleOf || r.tokens[token - 1].kind !== 'noun' || r.tokens[token - 1].role !== 'subject' || resolveSyntax(lang).adjective !== 'after') return undefined;
  const c = r.clauses.find((x) => x.toks.includes(token));
  if (!c?.toks.some((k) => r.tokens[k].role === 'verb' && !!word(k) && isCopula(word(k)!))) return undefined;
  const like = c.toks.find((k) => r.tokens[k].role === 'adposition' && word(k)?.meanings.some((m) => LIKE.test(m.gloss.trim())));
  // (another describing word is what's said: "the good boy is as good as the girl")
  if (like === undefined || c.toks.some((k) => k !== token && r.tokens[k].kind === 'adjective' && !r.links.some((l) => l.from === k && l.type === 'modifier' && l.to !== token - 1))) return undefined;
  const x = primaryGloss(w).trim(), pick = t.reading ?? 0;
  return [{ text: `as ${x} as …`, pick, chosen: !t.sense }, { text: `the ${x} ${primaryGloss(n).trim()}`, pick: pick + 1000, chosen: !!t.sense }];
}
/** "The good boy is like the girl" was typed */
function goodOne(lang: LanguageDoc, r: CheckResult, token: number, english: string): boolean {
  const { byId } = sentenceContext(lang), says = (k: number) => new Set(byId.get(r.tokens[k].wordId!)!.meanings.map((m) => m.gloss.trim().toLowerCase()));
  const ws = plainEnglish(english).toLowerCase().match(/[a-z']+/g) ?? [], good = says(token), boy = says(token - 1);
  return ws.some((x, i) => good.has(x) && boy.has(ws[i + 1])) && !ws.some((x, i) => x === 'as' && good.has(ws[i + 1]) && ws[i + 2] === 'as');
}
/** "Like the god running through the house": the place is said with the participle. */
function ofParticiple(lang: LanguageDoc, r: CheckResult, token: number): boolean {
  const { byId } = sentenceContext(lang);
  return r.links.some((l) => l.from === token && !!byId.get(r.tokens[l.to]?.wordId ?? '')?.participleOf && r.links.some((x) => x.from === l.to && x.type === 'modifier' && r.tokens[x.to].kind === 'noun'));
}
/** "Ran down from the house", "took the sword away from the king": such a word stands by its verb, or after what it's done to. */
function nearVerb(lang: LanguageDoc, r: CheckResult, token: number, verb: number, after: string[]): number | undefined {
  const w = sentenceContext(lang).byId.get(r.tokens[token].wordId ?? '');
  // "sings as well as the girl"
  if (w && verb >= 0 && /^(well|badly|fast|hard|often|long|far|\w{3,}ly)$/i.test(primaryGloss(w).trim()) && !/^(only|early|nearly|hardly|really|finally|suddenly|probably|certainly|daily|mostly|partly|scarcely|recently|usually)$/i.test(primaryGloss(w).trim())) {
    // ("well like the girl" is hardly ever meant: where the word can be "as", it's "as well as")
    const well = /^well$/i.test(primaryGloss(w).trim()), { byId } = sentenceContext(lang);
    const as = r.links.some((l) => {
      if (l.type !== 'adposition' || !r.clauses.some((c) => c.toks.includes(l.to) && c.toks.includes(token))) return false;
      const either = likeOrAs(lang, r, l.to), small = byId.get(r.tokens[l.to].wordId ?? '');
      return either ? either.some((x) => x.said === 'as' && (well || x.chosen)) : !!small && /^as$/i.test(primaryGloss(small).trim());
    });
    const k = as ? after.findIndex((x) => /^(as (?!well\b)|like )/.test(x)) : -1;
    if (k >= 0) { after[k] = `as ${primaryGloss(w).trim()} ${after[k].replace(/^like /, 'as ')}`; return -1; }
  }
  if (!w || !/^(down|up|away|back|out)$/i.test(primaryGloss(w).trim())) return undefined;
  // ("up and down" stays together)
  if ([token - 1, token + 1].some((k) => r.tokens[k]?.role === 'joiner' || (r.tokens[k]?.wordId && coordinates(sentenceContext(lang).byId.get(r.tokens[k].wordId!)!)))) return undefined;
  if (verb < 0) return 0;
  const here = r.links.filter((l) => l.to === verb && !l.shared);
  // "wants to run down from the house"
  const inf = here.find((l) => l.type === 'complement' && r.tokens[l.from].kind === 'verb'), done = inf && sentenceContext(lang).byId.get(r.tokens[inf.from].wordId ?? '');
  if (done && !here.some((l) => l.type === 'object') && !r.links.some((l) => l.to === inf!.from && l.type === 'object')) {
    const does = `to ${primaryGloss(done).trim().replace(/^to /, '').split(' ')[0]}`, k = after.findIndex((x) => x === does || x.startsWith(`${does} `));
    if (k >= 0) { after[k] = `${does} ${primaryGloss(w).trim()}${after[k].slice(does.length)}`; return -1; }
  }
  const others = here.some((l) => ['indirect', 'complement', 'headless'].includes(l.type) && r.tokens[l.from].kind !== 'adposition' || (l.type === 'object' && r.tokens[l.from].kind === 'verb'));
  if (others) return undefined;
  if (!here.some((l) => l.type === 'object')) return 0;
  return after.length > 1 && !/, | (who|whom|which|that|whose) /.test(after[0]) ? 1 : undefined;
}
/** "many times": how often, not how long */
function often(lang: LanguageDoc, r: CheckResult, token: number): boolean {
  const { byId } = sentenceContext(lang), word = (k: number) => byId.get(r.tokens[k].wordId ?? ''), w = word(token);
  return !!w && isOccasion(w) && r.links.some((l) => { const x = l.to === token && l.type === 'modifier' ? word(l.from) : undefined; return !!x && (isMany(x) || isNumber(primaryGloss(x).trim())); });
}
function adverbOf(lang: LanguageDoc, r: CheckResult, infinitive: number): number | undefined {
  const { byId } = sentenceContext(lang);
  const k = placeOf(infinitive)?.read.kids.filter((x) => x.rel === 'adverb' && x.at !== undefined && !x.kids.length) ?? [];
  const w = k.length === 1 ? byId.get(r.tokens[k[0].at!]?.wordId ?? '') : undefined;
  return w && /^(down|up|away|back|out|off)$/i.test(primaryGloss(w).trim()) ? k[0].at : undefined;
}
function howLong(typed: string, read: string): boolean {
  const x = /\bfor ((?:many|several|few|some|[a-z-]+) [a-z]+s)\b/i.exec(read)?.[1];
  return !!x && new RegExp(`(?<!\\bfor )\\b${x}\\b`, 'i').test(typed);
}
const suchAs = (w: Word): boolean => /^such as$/i.test(primaryGloss(w).trim());
const lets = (w: Word): boolean => /^(to )?(let|make|see|hear|watch)$/i.test(primaryGloss(w).trim());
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
function finish(lang: LanguageDoc, text: string): string {
  let s = text;
  for (const x of now?.plain ?? []) s = s.replace(s.includes(`, ${x},`) ? `, ${x},` : `, ${x}`, () => ` ${x.replace(/^having been /, '')}`);
  // "sang for not the king but the girl"
  s = s.replace(new RegExp(`\\b(${SMALL}) not ((?:(?!\\bbut\\b)[^,.;:])+?) but (?!(?:${SMALL})\\b)`, 'g'), (_x, p: string, a: string) => `not ${p} ${a} but ${p} `);
  // "ran like the god runs"
  if (now?.r.clauses.some((c) => c.joiner !== undefined && (now!.r.tokens[c.joiner]?.role === 'joiner' && joins(lang, now!.r, c.joiner) === 'like'))) s = s.replace(/, like (?=(the|a|an|I|you|he|she|it|we|they|my|your|his|her|our|their)\b)/, ' like ');
  // "is good, unlike the girl"
  s = s.replace(/\b((?:am|is|are|was|were)(?: not)? (?!not\b|the\b|an?\b)[a-z-]+) unlike /g, '$1, unlike ');
  s = s.replace(/ , (?=such as )/g, ', ').replace(/ ,(?= |[.!?;:,])/g, ',').replace(/,(?=[.!?;:,])/g, '');
  // "That which the king wants is."
  const main = now?.tree?.clauses.filter((c) => c.rel === 'main') ?? [];
  if (main.length === 1 && main[0].c?.word && isCopula(main[0].c.word) && main[0].kids.length === 1 && main[0].kids[0].rel === 'subject') {
    s = s.replace(/^(That|This|It) (?:which|that) (.+) (is|was)( not)?([.!?])$/, (_x, it: string, rest: string, be: string, not: string | undefined, end: string) => `${it} ${be}${not ?? ''} what ${rest}${end}`);
  }
  return s;
}

const OWNER: Record<string, string> = { me: 'my', i: 'my', you: 'your', he: 'his', him: 'his', she: 'her', her: 'her', it: 'its', we: 'our', us: 'our', they: 'their', them: 'their' };
/** "Let me see your house", where one form is "your" and "its": the one that was typed, where there's one owner on both sides. */
function owners(lang: LanguageDoc, text: string, english: string, settled: Record<number, number>): Record<number, number> | undefined {
  const typed = (plainEnglish(english).toLowerCase().match(/[a-z']+/g) ?? []).filter((x) => /^(my|your|his|her|its|our|their)$/.test(x));
  if (typed.length !== 1) return undefined;
  const r = checkSentence(lang, text, settled), prons = new Set(pronounPos(lang).map((p) => p.id)), { byId } = sentenceContext(lang);
  const said = r.tokens.flatMap((t, i) => (t.role === 'possessor' && prons.has(byId.get(t.wordId ?? '')?.posId ?? '') ? [i] : []));
  if (said.length !== 1 || settled[-(said[0] + 1)] !== undefined) return undefined;
  const t = r.tokens[said[0]], whose = (id: string, b: Record<string, string> = {}) => OWNER[formEnglish(lang, id, b, true).toLowerCase()];
  if (whose(t.wordId!, t.bundle) === typed[0]) return undefined;
  const fit = (t.alternatives ?? []).filter((a) => a.wordId === t.wordId && whose(a.wordId, a.bundle) === typed[0]);
  return fit.length ? { ...settled, [-(said[0] + 1)]: fit[0].reading } : undefined;
}
/** Whether the text has a word for each of these English ones (small words, said by a form as often as not, aside). */
function canSay(lang: LanguageDoc, text: string, lost: string[]): boolean {
  const { by } = dictionaryOf(lang), there = new Set(glossText(lang, text).flatMap((t) => t.readings.map((x) => x.wordId.split('~')[0])));
  return lost.flatMap((x) => x.toLowerCase().split(' ')).every((x) => {
    if (/^(am|is|are|was|were|be|been|being|has|have|had|having|do|does|did|will|would|shall|should|can|could|may|might|must|let|so|as|like|one|that)$/.test(x)) return true;
    const own = (by.get(x) ?? []).filter((p) => p.lex.wordId && /^(noun|verb|adj)$/.test(p.lex.kind));
    return !own.length || own.some((p) => there.has(p.lex.wordId!.split('~')[0]));
  });
}
/** Of the old reading and the new one, the one that says what was typed: "You are no one", not "You are in no one". */
function eitherWay(lang: LanguageDoc, text: string, english: string, mine: Record<number, number>, settled: Record<number, number>): Record<number, number> | undefined {
  if (Object.keys(settled).some((k) => Number(k) >= 0)) return undefined;
  const r = checkSentence(lang, text, settled), other = otherPick(r);
  if (!other) return undefined;
  const wordsIn = (x: string): string[] => plainEnglish(x).toLowerCase().match(/[a-z']+/g) ?? [], typed = wordsIn(english);
  // how many words are lost or new, and how many stand elsewhere
  const off = (choices: Record<number, number>, read = checkSentence(lang, text, choices)): [number, number, string[]] => {
    const said = renderEnglish(lang, read), d = compareEnglish(english, said), ws = wordsIn(said);
    return [d.lost.length + d.changed.length + d.added.length + leftOutWords(lang, read, said).length, Math.max(typed.length, ws.length) - inOrder(typed, ws), d.lost];
  };
  const now = off(settled, r);
  if (!now[0] && !now[1]) return undefined;
  // a word that no form of the text can mean isn't found by reading it another way
  if (now[0] && !canSay(lang, text, now[2])) return undefined;
  const fits = (x: [number, number, string[]]) => !x[0] && (now[0] > 0 || x[1] < now[1]);
  const same: Record<number, number> = { ...settled, 0: other.pick }, x = off(same, other.read());
  if (fits(x)) return same;
  // (read with the words picked for this one: once more with its own)
  const own = settleWithEnglishOld(lang, text, english, { ...mine, 0: other.pick });
  return Object.keys({ ...own, ...same }).some((k) => own[Number(k)] !== same[Number(k)]) && fits(off(own)) ? own : undefined;
}
/** what the typed English still says of the words: who does what, and "like" or "as" */
function who(lang: LanguageDoc, text: string, english: string, mine: Record<number, number>, settled: Record<number, number>): Record<number, number> | undefined {
  const o = owners(lang, text, english, settled) ?? settled, a = persons(lang, text, english, mine, o) ?? (o === settled ? undefined : o), b = joinsAs(lang, text, english, a ?? settled) ?? a;
  return eitherWay(lang, text, english, mine, b ?? settled) ?? b;
}

export const WORDING: Wording = { start, describes, said, counts: isNumber, beside, asksWould, keepsTime, plainPast, sameVerb, fits, likeOrAs, saysAs, alike, asGood, goodOne, ofParticiple, nearVerb, suchAs, lets, joins, who, placeLast: () => true, howOften: often, adverbOf, howLong, finish };
