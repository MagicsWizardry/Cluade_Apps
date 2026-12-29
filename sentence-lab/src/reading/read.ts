/**
 * Reads a sentence of the language, in place of the old `checkSentence`: same inputs, same kind of answer.
 *
 *   new    always the new reading
 *   both   the old answer, unless the new reading is clearly better; the other one is in the menu
 */
import { checkSentenceOld, chooseReadings, describeParse, glossText, leftOutWords, renderEnglish, type CheckResult, type LanguageDoc, type NearReadings, type SaidAround } from '../engine';
import { grammarOf, type Grammar } from '../grammar/rules';
import { answerOf, partsOf, shapeOf, tiesOf, type Quote } from './answer';
import { readingsOf, type Reading } from './settle';
import { wordsOf, type Words } from './words';

export interface Seen { lang: LanguageDoc; g: Grammar; w: Words; quotes: Quote[]; all: Reading[]; old: CheckResult; choices: Record<number, number> }

/** Everything the new reader makes of a text, the best first. `choices`: only the words picked by hand (−1 and down). */
export function see(lang: LanguageDoc, text: string, choices: Record<number, number>, old = checkSentenceOld(lang, text, choices)): Seen {
  const g = grammarOf(lang), toks = glossText(lang, text);
  const quotes = quotesOf(old);
  const w = wordsOf(g, toks, choices);
  // what's between quotation marks is read by itself, and so is what's around it
  const spans = quotes.length ? [new Set(toks.flatMap((t, i) => (t.text && !quotes.some((q) => q.toks.has(i)) ? [i] : []))), ...quotes.map((q) => q.toks)].filter((s) => s.size) : [undefined];
  const each = spans.map((only) => {
    const last = only ? toks[Math.max(...only)]?.trail ?? '' : '';
    return readingsOf(g, only ? wordsOf(g, toks, choices, only) : w, only ? /\?/.test(last) : !!old.question, only ? /!/.test(last) : !!old.exclaim);
  });
  if (each.some((x) => !x.length)) return { lang, g, w, quotes, all: [], old, choices };
  const join = (rs: Reading[]): Reading => (rs.length === 1 ? rs[0] : {
    clauses: rs.flatMap((r) => r.clauses), cands: new Map(rs.flatMap((r) => [...r.cands])),
    cost: sum(rs.map((r) => r.cost)), base: sum(rs.map((r) => r.base)), said: sum(rs.map((r) => r.said)),
  });
  const best = each.map((x) => x[0]);
  const all = [join(best), ...each.flatMap((x, k) => x.slice(1).map((r) => join(best.map((b, m) => (m === k ? r : b)))))].sort((a, b) => a.cost - b.cost);
  return { lang, g, w, quotes, all, old, choices };
}
const sum = (x: number[]) => x.reduce((a, b) => a + b, 0);
function quotesOf(old: CheckResult): Quote[] {
  const out: Quote[] = [];
  for (const c of old.clauses) if (c.span !== undefined && c.marks) {
    const q = (out[c.span] ??= { toks: new Set(), marks: c.marks });
    for (const t of [...c.toks, c.joiner, c.lead]) if (t !== undefined && old.tokens[t].text) q.toks.add(t);
  }
  const real = out.filter(Boolean);
  // (joining words inside a quotation are in no clause)
  for (const q of real) for (let t = Math.min(...q.toks); t < Math.max(...q.toks); t++) if (old.tokens[t].text) q.toks.add(t);
  return real;
}

/** how much worse than the best a reading may be for what's said around it to choose it (as in the old checker: one warning) */
const NEAR = 1, NEAR_MANY = 8;

/** The answer for one of the readings. */
function answer(s: Seen, r: Reading): CheckResult {
  const out = answerOf(s.g, s.w, r, s.all, s.old, s.choices, s.quotes);
  const n = s.w.toks.length, mine = partsOf(s.g, r, n), near: NearReadings[] = [];
  const others = s.all.filter((x) => x.cost <= s.all[0].cost + NEAR).map((x) => ({ x, parts: partsOf(s.g, x, n) })).filter((x) => x.parts.length === mine.length && x.parts.every((p, k) => p.toks.join() === mine[k].toks.join()));
  mine.forEach((p, k) => {
    if (p.toks.some((t) => s.choices[-(t + 1)] !== undefined)) return;
    const list = new Map<string, NearReadings['list'][number]>();
    for (const { x, parts } of others) {
      const shape = shapeOf(s.g, x, n, k);
      if (!list.has(shape)) list.set(shape, { shape, score: x.cost, words: parts[k].toks.filter((t) => t < n).map((t) => { const c = x.cands.get(t); return { tok: t, wordId: c?.word?.id ?? '', bundle: c?.b ?? {}, role: parts[k].roles.get(t) }; }) });
    }
    const all = [...list.values()].slice(0, NEAR_MANY), chosen = all.findIndex((x) => x.shape === shapeOf(s.g, r, n, k));
    if (all.length > 1 && chosen >= 0) near.push({ clause: k, chosen, list: all });
  });
  if (near.length) out.near = near;
  seen.set(out, s);
  return out;
}
/** what an answer was made from, to choose again when more is known */
const seen = new WeakMap<CheckResult, Seen>();

/** The answer with its open words chosen by what is said around it (the old engine's context.ts does the choosing). */
export function settle(lang: LanguageDoc, r: CheckResult, choices: Record<number, number>, said: SaidAround): CheckResult | undefined {
  const s = seen.get(r);
  if (!s) return undefined;
  const n = s.w.toks.length;
  const out = chooseReadings(lang, r, said, choices, (wanted) => answer(s, s.all.find((x) => [...wanted].every(([k, shape]) => k < partsOf(s.g, x, n).length && shapeOf(s.g, x, n, k) === shape)) ?? s.all[0]));
  seen.set(out, s);
  return out;
}

const wordPicks = (choices: Record<number, number>) => Object.fromEntries(Object.entries(choices).filter(([k]) => Number(k) < 0));
const WEIGHT = { error: 3, warning: 1, note: 0.25 };

/** `new`: the new reading, whatever the old one is. A clause's pick is the number of a reading. */
export function readNew(lang: LanguageDoc, text: string, choices: Record<number, number> = {}): CheckResult {
  const s = see(lang, text, wordPicks(choices));
  if (!s.all.length) return s.old;
  const menu = menuOf(s);
  const pick = Object.entries(choices).find(([k]) => Number(k) >= 0)?.[1];
  const r = menu[pick ?? 0] ?? menu[0];
  const out = settle(lang, answer(s, r), choices, {})!;
  if (menu.length < 2) return out;
  const full = { ...out, ambiguities: [{ clause: 0, options: menu.map((x) => ({ summary: describe(s, x) })), chosen: menu.indexOf(r) }] };
  seen.set(full, s);
  return full;
}
/** the readings that tie the words in other ways, for the menu */
function menuOf(s: Seen): Reading[] {
  const shapes = new Set<string>(), out: Reading[] = [];
  for (const r of s.all) {
    if (r.cost > s.all[0].cost + 0.35 || out.length > 5) break;
    const k = describe(s, r);
    if (!shapes.has(k)) { shapes.add(k); out.push(r); }
  }
  return out;
}
/** "kor = subject, tirm = object (boy-NOM girl-ACC see)" */
function describe(s: Seen, r: Reading): string {
  const parts = partsOf(s.g, r, s.w.toks.length);
  const ch = [...r.cands].sort((a, b) => a[0] - b[0]).filter(([, c]) => c.entry).map(([tok, c]) => ({ tok, entry: c.entry, word: s.g.word(c.entry.wordId)!, kind: s.g.kind(c.word), bundle: c.entry.bundle ?? {} }));
  return describeParse(s.lang, s.w.toks, { ch, roles: new Map(parts.flatMap((p) => [...p.roles])), links: parts.flatMap((p) => p.links), issues: [], score: 0, hard: 0, meanings: new Map() });
}

/**
 * `both`. The old answer stays where the two tie the words the same way, or where nothing speaks clearly for the new one.
 * Where the new one is taken, the menu has the old checker's options first, under the numbers they always had, so a pick
 * saved earlier still means the same.
 */
/** Reads each text once. Only for the length of one call: the language mustn't change meanwhile. */
export function once(read: typeof readBoth): typeof readBoth {
  const all = new Map<LanguageDoc, Map<string, CheckResult>>();
  return (lang, text, choices = {}) => {
    const had = all.get(lang) ?? all.set(lang, new Map()).get(lang)!;
    const k = `${JSON.stringify(choices)} ${text}`;
    if (!had.has(k)) had.set(k, read(lang, text, choices));
    return had.get(k)!;
  };
}

export function readBoth(lang: LanguageDoc, text: string, choices: Record<number, number> = {}): CheckResult {
  const old = checkSentenceOld(lang, text, choices);
  // (with a word unknown, there's no telling what's better)
  if (!old.tokens.some((t) => t.text) || old.tokens.some((t) => t.text && !t.readings)) return old;
  const picked = Object.entries(choices).filter(([k]) => Number(k) >= 0);
  const plain = picked.length ? checkSentenceOld(lang, text, wordPicks(choices)) : old;
  const s = see(lang, text, wordPicks(choices), plain);
  const best = s.all[0];
  if (!best || !better(s, best)) return old;
  const options = plain.ambiguities.find((a) => a.clause === 0)?.options ?? [{ summary: 'as before' }];
  if (picked.some(([k, v]) => Number(k) > 0 || v < options.length)) return old;
  const out = settle(lang, answer(s, best), choices, {})!;
  // (the English is still made by the old engine, which can't say all of the new readings: nothing may get lost)
  const lost = (r: CheckResult) => leftOutWords(lang, r, renderEnglish(lang, r)).length;
  if (lost(out) > lost(old)) return old;
  const summary = describe(s, best);
  const ambiguities = [{ clause: 0, options: [...options, { summary: options.some((o) => o.summary === summary) ? `“${renderEnglish(lang, out)}”` : summary }], chosen: options.length }];
  const full = { ...out, ambiguities };
  seen.set(full, s);
  return full;
}

/** Whether the new reading is clearly better than the old answer: it costs little, and the old one has something against it. */
function better(s: Seen, best: Reading): boolean {
  const { old } = s;
  const against = old.issues.reduce((t, x) => t + (x.kind === 'unknown-word' ? 0 : WEIGHT[x.severity]), 0);
  if (!(best.cost < 0.5 || (against >= 0.75 && best.cost < Math.min(2.5, against < 3 ? against + 0.25 : against * 0.5 + 0.25)))) return false;
  const ties = (r: CheckResult) => JSON.stringify([...tiesOf(r)].sort((a, b) => a[0] - b[0]));
  const was = ties(old), mine = answerOf(s.g, s.w, best, [best], old, s.choices, s.quotes);
  if (was === ties(mine)) return false;
  if (against >= 0.3) return true;
  // the old one has nothing against it: where the new list has it too, and hardly behind, it stays
  const at = s.all.find((r) => r !== best && ties(answerOf(s.g, s.w, r, [r], old, s.choices, s.quotes)) === was);
  if (!at) return true;
  // ("that hut is good", "that is a good hut": both are right)
  const points = [...best.cands].some(([t]) => s.w.at[s.w.order.indexOf(t)]?.some((c) => c.pointing) && old.tokens[t].role === 'modifier' && mine.tokens[t].role === 'subject');
  return at.cost - best.cost > (points ? 0.7 : 0.2);
}

