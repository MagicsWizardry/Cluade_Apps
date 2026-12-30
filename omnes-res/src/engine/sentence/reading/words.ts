/** The words of a typed sentence, each with everything it can be: the first step of reading the language. */
import {
  bundleWants, coordinates, fixedValues, glossText, infinitiveBundle, isCopula, pairHelpers, valueMeans,
  type Choice, type FormEntry, type GlossToken, type ID, type LanguageDoc, type Word,
} from '../engine';
import type { Grammar } from '../grammar/rules';
import type { Bundle } from '../grammar/tree';

/**
 * What a word can stand as: a thing, a describing word, a verb with its person, an infinitive, a small word with its
 * case, an adverb, a joining word, "not", "than", a helper ("est" of "amata est"), or a word nothing is known of.
 */
export type Stands = 'thing' | 'describing' | 'verb' | 'infinitive' | 'small' | 'adverb' | 'joiner' | 'not' | 'than' | 'helper' | 'unknown';

export interface Cand {
  /** its token, and its number among all candidates */
  at: number;
  id: number;
  as: Stands;
  word: Word;
  entry: FormEntry;
  /** its values, those of the word itself among them */
  b: Bundle;
  /** how unlikely it is by itself */
  cost: number;
  /** a verb said in two words: the token of its helper; what the old engine calls the two together */
  helper?: number;
  pair?: Choice;
  /** a describing word standing for a thing: "the others", "many" */
  alone?: boolean;
  /** the same word in other forms that can stand here just as well: another tense, or gender */
  also?: Cand[];
  /** a pronoun with no person, that can describe a noun: "this" */
  pointing?: boolean;
}

/** what stands between two words */
export type Gap = 0 | 1 | 2; // nothing, a comma, the end of a thought

export interface Words {
  toks: GlossToken[];
  /** the tokens in the order they're read: "puella-que" as "que puella" */
  order: number[];
  /** the candidates at each place of `order` */
  at: Cand[][];
  /** the gap after each place of `order` */
  gap: Gap[];
  /** the token of a word that only makes the sentence a question */
  asks?: number;
}

const MANY = /^(one|two|three|four|five|six|seven|eight|nine|ten|some|any|many|few|several|each|every|all|none|no|most|more|both|half|part|other|another|which|who|first|second|third|last)$/i;
export const isMany = (w: Word) => w.meanings.some((m) => MANY.test(m.gloss.trim()));
/** "time", as in "many times" */
export const isOccasion = (w: Word) => w.meanings.some((m) => /^time$/i.test(m.gloss.trim()));
/** "someone", "nothing": it stands by itself, and never describes a noun */
export const isBody = (w: Word) => w.meanings.length > 0 && w.meanings.every((m) => /^(some|any|every|no)( ?one|body|thing)$/i.test(m.gloss.trim()));
/** a pronoun's or a verb's person is its own; without one it can describe a noun */
const personOf = (lang: LanguageDoc) => new Set(lang.grammar.categories.filter((c) => c.values.some((v) => /^[123]/.test(v.abbr) || /^(first|second|third)/i.test(v.name))).map((c) => c.id));

export const isPassive = (lang: LanguageDoc, w: Word, b: Bundle) => !w.deponent && Object.entries(b).some(([c, x]) => { const cat = lang.grammar.categories.find((y) => y.id === c); return !!cat && valueMeans(cat, x) === 'passive'; });

const ORDERS = /^(to )?(let|order|command|tell|force|compel|allow|permit|forbid|urge|say|think|believe|know|hope|suppose)$/i;
/**
 * `picks`: the readings chosen by hand, −(token + 1) → its number. `only`: just these tokens (one side of quotation marks).
 */
export function wordsOf(g: Grammar, toks: GlossToken[], picks: Record<number, number>, only?: Set<number>): Words {
  const { lang, syn, ctx } = g;
  const persons = personOf(lang);
  const inf = infinitiveBundle(lang, syn);
  const isInf = (b: Bundle) => !!inf && Object.entries(inf).every(([c, v]) => b[c] === v);
  const joining = new Set(syn.connectorWordIds);
  const nots = new Set([syn.negation?.particleWordId, syn.negation?.commandWordId].filter(Boolean));
  const than = syn.comparison?.marking === 'word' ? syn.comparison.wordId : undefined;
  const of = new Map<number, Cand[]>();
  let asks: number | undefined;
  const real = toks.flatMap((t, i) => (t.text && (!only || only.has(i)) ? [i] : [])), firstAt = real[0], lastAt = real[real.length - 1];
  const asked = /\?/.test(toks[lastAt]?.trail ?? '');
  // ("let", "order", with nothing else to be done)
  const orders = real.some((i) => toks[i].readings.some((e) => g.word(e.wordId)?.meanings.some((m) => ORDERS.test(m.gloss.trim()))))
    && !real.some((i) => toks[i].readings.some((e) => { const x = g.word(e.wordId); return !!x && g.kind(x) === 'verb' && !isCopula(x) && isInf(e.bundle ?? {}); }));
  toks.forEach((t, at) => {
    if (!t.text || (only && !only.has(at))) return;
    const list: Cand[] = [];
    of.set(at, list);
    const seen = new Set<string>();
    const add = (as: Stands, word: Word, entry: FormEntry, cost = 0, more: Partial<Cand> = {}) => {
      const b = { ...fixedValues(lang, word, ctx), ...(entry.bundle ?? {}) };
      const key = `${as}|${word.id}|${more.alone ? 1 : 0}|${Object.entries(b).sort().join(';')}`;
      if (seen.has(key)) return;
      seen.add(key);
      list.push({ at, id: 0, as, word, entry, b, cost, ...more });
    };
    const pick = picks[-(at + 1)];
    const readings = pick === undefined ? t.readings : [t.readings[pick % 1000]].filter(Boolean);
    readings.forEach((e, k) => {
      const w = g.word(e.wordId);
      if (!w) return;
      // (a word that asks may be another too: it asks only where the language puts it, in a question)
      if (w.id === syn.question?.particleWordId && !joining.has(w.id) && (readings.length === 1 || (asked && (w.clitic || at === (syn.question?.position === 'start' ? firstAt : lastAt))))) { asks = at; return; }
      // (the first of a word's readings is the likelier one, by a hair; a form that doesn't exist is a mistake)
      const cost = Math.min(k, 8) * 0.004 + (e.gap ? 3 : 0);
      if (nots.has(w.id)) return add('not', w, e, cost);
      if (w.id === than) add('than', w, e, cost);
      if (joining.has(w.id)) add('joiner', w, e, cost);
      const kind = g.kind(w);
      if (kind === 'verb') add(isInf(e.bundle ?? {}) ? 'infinitive' : 'verb', w, e, cost);
      else if (kind === 'noun') {
        add('thing', w, e, cost);
        if (g.isPronoun(w) && w.special !== 'relative' && !Object.keys(e.bundle ?? {}).some((c) => persons.has(c)) && !isBody(w) && (Object.keys(e.bundle ?? {}).length > (w.special ? 1 : 0) || w.meanings.some((m) => /^(this|that|these|those|my|your|his|her|its|our|their|every|each)$/i.test(m.gloss.trim())))) add('describing', w, e, cost, { pointing: true });
      } else if (kind === 'adjective') {
        add('describing', w, e, cost);
        if (!g.isArticle(w)) add('thing', w, e, cost + (isMany(w) ? 0.15 : w.participleOf ? 0.8 : 0.5), { alone: true });
      } else if (kind === 'adposition') add('small', w, e, cost);
      else if (!joining.has(w.id) && w.id !== than) add('adverb', w, e, cost);
      else if (joining.has(w.id) && w.meanings.some((m) => /^(then|so|also|too|as well|yet|only|why|where|how|when)$/i.test(m.gloss.trim()))) add('adverb', w, e, cost + 0.2);
      // ("like" may be a joining word: "sicut", "wie")
      if (kind !== 'adposition' && kind !== 'verb' && kind !== 'noun' && w.meanings.some((m) => /^(like|as)$/i.test(m.gloss.trim())) && syn.adposition !== 'none') add('small', w, e, cost + 0.1);
    });
    // ("sid" is "if" before it's "power")
    const joins = list.find((c) => c.as === 'joiner');
    if (joins) for (const c of list) if (c.as === 'thing' || c.as === 'describing') c.cost += coordinates(joins.word) ? 0.06 : 0.35;
    // ("to be" that looks like a word for a place, beside somebody, or with "let" and "order": who that is, more often than where)
    if (list.some((c) => c.as === 'infinitive' && isCopula(c.word)) && (orders || [at - 1, at + 1].some((n) => toks[n]?.readings.some((e) => g.word(e.wordId)?.kinds?.includes('person'))))) for (const c of list) if (c.as === 'small') c.cost += 0.35;
    of.set(at, alike(list));
    if (!list.length && asks !== at) of.get(at)!.push({ at, id: 0, as: 'unknown', word: undefined as unknown as Word, entry: undefined as unknown as FormEntry, b: {}, cost: 0 });
  });

  // one form that is "than" and "how" (the Latin "quam"): "than" after a word that compares
  const degree = Object.entries(syn.comparison?.degree ?? {});
  const comparing = (c: Cand) => !!c.word && ((degree.length > 0 && degree.every(([x, v]) => c.b[x] === v)) || c.word.adverbOf?.degree === 'comparative' || c.word.meanings.some((m) => /^(more|less)$/i.test(m.gloss.trim())));
  for (const [at, list] of of) if (list.some((c) => c.as === 'than') && [...of].some(([x, l]) => x < at && l.some(comparing))) for (const c of list) if (c.as !== 'than' && c.word?.meanings.some((m) => /^how$/i.test(m.gloss.trim()))) c.cost += 0.7;

  // "this" beside a noun it agrees with describes it: "this man", "this old man"
  const alongside = (a: Bundle, b: Bundle) => (!Object.keys(a).length || Object.keys(a).some((c) => b[c] !== undefined)) && Object.keys(a).every((c) => b[c] === undefined || a[c] === b[c]);
  // ("that is a pull": with "to be" it may as well be what's spoken of)
  const be = [...of.values()].some((l) => l.some((c) => c.as === 'verb' && isCopula(c.word)));
  for (const [at, list] of of) {
    const points = list.filter((c) => c.pointing);
    if (!points.length) continue;
    const beside: Cand[] = [];
    const found = [1, -1].some((d) => {
      for (let t = at + d; Math.abs(t - at) < 3; t += d) {
        const next = of.get(t);
        if (!next || /[,;:.!?]/.test(toks[Math.min(t, t - d)].trail)) return false;
        const nouns = next.filter((n) => n.as === 'thing' && !n.alone && !g.isPronoun(n.word));
        if (points.some((p) => nouns.some((n) => alongside(p.b, n.b)))) { beside.push(...nouns); return true; }
        if (!next.some((n) => n.as === 'describing')) return false;
      }
      return false;
    });
    if (found) for (const c of list) if (c.as === 'thing') c.cost += be && beside.some((n) => alongside(c.b, n.b)) ? 0 : 0.5;
  }

  /**
   * Forms that make no difference to what a word can be to another are one: "es" is "you" in every gender, and a verb the
   * same in two tenses is that verb. The first of them stands for all.
   */
  function alike(list: Cand[]): Cand[] {
    let out = list;
    for (const cat of lang.grammar.categories) {
      const tense = cat.values.some((v) => valueMeans(cat, v.id) === 'past' || valueMeans(cat, v.id) === 'present');
      const gender = /gender/i.test(`${cat.id} ${cat.name}`);
      if (!tense && !gender) continue;
      const groups = new Map<string, Cand[]>();
      for (const c of out) {
        const k = c.b[cat.id] === undefined || c.word.fixed?.[cat.id] ? `own${groups.size}` : `${c.as}|${c.word.id}|${c.alone ? 1 : 0}|${Object.entries(c.b).filter(([x]) => x !== cat.id).sort().join(';')}`;
        groups.set(k, [...(groups.get(k) ?? []), c]);
      }
      out = [...groups.values()].flatMap((cs) => {
        if (cs.length < 2 || (gender && cs.length < cat.values.length)) return cs;
        const { [cat.id]: _, ...b } = cs[0].b;
        return [{ ...cs[0], b: tense ? cs[0].b : b, also: cs.flatMap((c) => [c, ...(c.also ?? [])]).slice(1) }];
      });
    }
    return out;
  }

  // a participle and its helper, or "does" and a plain verb: together they are one verb
  const helpers = new Set(lang.grammar.partsOfSpeech.flatMap((p) => (p.helperForms ?? []).map((d) => d.helperWordId)));
  const choice = (c: Cand): Choice => ({ tok: c.at, entry: c.entry, word: c.word, kind: c.as === 'describing' ? 'adjective' : 'verb', bundle: c.entry.bundle ?? {} });
  const gerundive = (c: Cand) => c.as === 'describing' && !!c.word.participleOf && lang.grammar.partsOfSpeech.some((p) => p.participles?.some((d) => d.id === c.word.participleOf!.participleId && d.kind === 'gerundive'));
  for (const [ha, hs] of of) for (const h of [...hs]) {
    if (h.as !== 'verb') continue;
    const does = h.word.meanings.some((m) => /^(to )?do$/i.test(m.gloss.trim()));
    const be = isCopula(h.word);
    if (!does && !be && !helpers.has(h.word.id)) continue;
    for (const [pa, ps] of of) {
      if (pa === ha || Math.abs(pa - ha) > 14) continue;
      for (const p of [...ps]) {
        if (p.helper !== undefined || p.alone || !(p.as === 'infinitive' || (p.as === 'describing' && p.word.participleOf && (helpers.has(h.word.id) || gerundive(p))))) continue;
        const [pair] = pairHelpers(lang, ctx, [choice(p), choice(h)]);
        if (!pair) continue;
        const word = pair.verb.word;
        ps.push({ at: pa, id: 0, as: 'verb', word, entry: p.entry, b: { ...fixedValues(lang, word, ctx), ...pair.verb.bundle }, cost: p.cost + h.cost - 0.2 + (pair.wrongHelper ? 3 : 0), helper: ha, pair: pair.verb });
        if (!hs.some((x) => x.as === 'helper' && x.word === h.word)) hs.push({ ...h, as: 'helper', cost: 0 });
      }
    }
  }

  // an enclitic joining word is read before the word it's written onto
  const order: number[] = [];
  toks.forEach((t, i) => {
    if (!t.text || i === asks || !of.has(i)) return;
    if (t.clitic === 'before' && order.length && of.get(i)!.some((c) => c.as === 'joiner' && coordinates(c.word))) order.splice(order.length - 1, 0, i);
    else order.push(i);
  });
  const gapAfter = (i: number): Gap => {
    let trail = '';
    for (let k = i; k < toks.length && (k === i || !toks[k].text || k === asks || toks[k].clitic === 'before'); k++) trail += toks[k].trail;
    return /[;:.!?]/.test(trail) ? 2 : /[,—–()]|\s-\s/.test(trail) ? 1 : 0;
  };
  const gap = order.map((i, k) => (order[k + 1] !== undefined && order[k + 1] < i ? gapAfter(i) : toks[i].clitic === 'before' && order[k + 1] === i - 1 ? 0 : gapAfter(i)));
  let id = 0;
  const at = order.map((i) => of.get(i)!.map((c) => ({ ...c, id: id++ })));
  return { toks, order, at, gap, ...(asks !== undefined ? { asks } : {}) };
}

export const isCommand = (lang: LanguageDoc, b: Bundle) => bundleWants(lang, b, ['imperative']);
export type { ID };
