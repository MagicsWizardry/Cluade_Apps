/**
 * From the parts the chart found to whole sentences: the few cheapest ways to cover all the words, each as the tree the
 * builder takes (grammar/tree.ts). Then the test that reading and building share one grammar for: each tree is said, by the
 * same rules, and compared with what was typed. "Tir prima torat" read as "the first girl came" would have been said
 * "Tir prima …" too, but one that doesn't come out as typed costs, the more the stricter the language's order is.
 */
import { coordinates, existentialMode, governedCases, infTypeOf, isCopula, isMotion, orderRule, takesToDo } from '../engine';
import type { Grammar } from '../grammar/rules';
import { sayClause, words as wordsOfClause, write } from '../grammar/say';
import { node, type Bundle, type Node, type Rel } from '../grammar/tree';
import { Chart, hasDone, hasIt, type Kid, type Part, type PartRel } from './chart';
import { isCommand, isPassive, type Cand, type Words } from './words';

/** A part of the tree with the tokens it was read from. */
export interface Read extends Omit<Node, 'kids'> {
  kids: Read[];
  c?: Cand;
  /** its tokens: the word, its small word, those that join it, the one before a pair, "not", its helper */
  at?: number;
  byAt?: number;
  joinAt?: number[];
  opensAt?: number;
  notAt?: number;
  helperAt?: number;
  /** what the building tree has no name for */
  how?: 'time' | 'far' | 'loose' | 'headless' | 'there';
  /** a clause: what it hangs on */
  parent?: Read;
  /** a clause that goes on from the one before: its own words don't say who does it */
  goesOn?: Read;
  /** words nothing was made of */
  skipped?: number[];
  /** a clause that leaves its verb out: the one whose verb it is */
  lent?: Read;
}
export interface Reading {
  /** the clauses in the order they stand, those inside others too */
  clauses: Read[];
  /** what each token was read as */
  cands: Map<number, Cand>;
  /** how badly a word fits where it stands, by token */
  off: Map<number, number>;
  cost: number;
  /** what the chart alone made of it, and what saying it again added */
  base: number;
  said: number;
}

const kidsOf = (p: Part): Kid[] => { const out: Kid[] = []; for (let k = p.kids; k; k = k.before) out.push(k); return out.sort((a, b) => a.part.from - b.part.from); };

class Maker {
  clauses: Read[] = [];
  cands = new Map<number, Cand>();
  off = new Map<number, number>();
  extra = 0;
  constructor(private g: Grammar) {}

  saw(...cs: (Cand | undefined)[]) { for (const c of cs) if (c) this.cands.set(c.at, c); }
  private base(p: Part, rel: Rel): Read {
    const { c } = p;
    this.saw(c, p.by, p.opens, ...(p.join ?? []));
    const n: Read = { ...node(rel, c.word?.id, { ...(c.entry?.bundle ?? {}) }), kids: [], c, at: c.at };
    if (c.pair) n.want = { ...c.b };
    if (p.by && p.as !== 'standard') {
      const cases = governedCases(p.by.word);
      const fit = cases.find((m) => Object.entries(m.bundle).every(([k, v]) => c.b[k] === v));
      n.by = { word: p.by.word.id, meaning: fit?.i ?? cases[0]?.i ?? 0 };
    }
    if (p.by) n.byAt = p.by.at;
    if (p.join?.length) { n.join = p.join[0].word.id; n.joinAt = p.join.map((j) => j.at); const s = p.join[0].word.meanings[0]?.gloss.trim().toLowerCase(); n.joinAs = s === 'or' || s === 'nor' || s === 'but' ? s : 'and'; }
    if (p.opens) { n.opens = p.opens.word.id; n.opensAt = p.opens.at; }
    return n;
  }

  /** A thing, a describing word, an infinitive or a small word's thing with all that hangs on it. */
  make(p: Part, rel: Rel, clause: Read): Read {
    if (p.as === 'clause') return this.headless(p, rel, clause);
    if (p.bare) { const h = this.headless({ ...p, as: 'clause', by: undefined, bare: undefined }, rel, clause); h.by = { word: p.by!.word.id }; h.byAt = p.by!.at; this.saw(p.by); return h; }
    const n = this.base(p, rel);
    if (rel === 'oblique' || rel === 'location' || rel === 'instrument' || rel === 'absolute' || rel === 'called') n.mark = { ...p.c.entry?.bundle };
    if (p.as === 'infinitive') n.clause = {};
    this.fill(n, p, clause);
    return n;
  }
  private headless(p: Part, rel: Rel, clause: Read): Read {
    const n: Read = { ...node(rel, undefined), kids: [], how: 'headless' };
    n.kids.push(this.clause(p, 'relative', clause));
    return n;
  }
  private skip(n: Read, p: Part) { (n.skipped ??= []).push(p.c.at); }

  private fill(n: Read, p: Part, clause: Read): void {
    const loose: Part[] = [];
    let last = n;
    for (const { rel, part, off } of kidsOf(p)) { if (off && part.c) this.off.set(part.c.at, off); if (rel === 'skip' || rel === 'helper' || rel === 'not') this.saw(part.c); switch (rel) {
      case 'skip': if (p.opens !== part.c) this.skip(clause, part); break;
      case 'helper': n.helperAt = part.c.at; break;
      case 'not': if (n.clause) { n.clause.negative = true; n.notAt = part.c.at; } else n.opensAt ??= part.c.at; break;
      case 'there': n.clause!.existential = true; n.kids.push({ ...this.base(part, 'adverb'), how: 'there' }); break;
      case 'sub': case 'next': { const c = this.clause(part, 'main', clause); if (rel === 'next') this.follows(c, last, part); last = c; break; }
      case 'relative': n.kids.push(this.clause(part, 'relative', clause)); break;
      case 'asked': n.kids.push(this.clause(part, 'asked', clause)); break;
      case 'headless': n.kids.push(this.make(part, part.c && p.has & 2 && !n.kids.some((k) => k.rel === 'object') ? 'object' : 'subject', clause)); break;
      case 'time': n.kids.push({ ...this.make(part, 'oblique', clause), how: 'time' }); break;
      case 'loose': loose.push(part); break;
      default: n.kids.push(this.make(part, rel as Rel, clause));
    } }
    for (const l of loose) this.settleLoose(n, l, clause);
    // "happy to see the king": the builder has it on the verb
    const good = n.kids.find((k) => k.rel === 'predicate' && k.c?.as === 'describing' && !k.c.word?.participleOf), to = good?.kids.find((k) => k.rel === 'infinitive');
    const thing = n.kids.find((k) => (k.rel === 'subject' || k.rel === 'object') && k.c?.word && !k.c.word.participleOf && k.kids.some((x) => x.rel === 'infinitive'));
    if (thing && !n.kids.some((k) => k.rel === 'infinitive')) { const x = thing.kids.find((k) => k.rel === 'infinitive')!; thing.kids.splice(thing.kids.indexOf(x), 1); n.kids.push(x); }
    if (good && to && !n.kids.some((k) => k.rel === 'infinitive')) { good.kids.splice(good.kids.indexOf(to), 1); n.kids.push(to); }
    // "Openo is rire tarat?" (who could he be?)
    const who = n.kids.find((k) => k.rel === 'subject' && k.c?.word?.special === 'question'), being = n.kids.find((k) => k.rel === 'infinitive' && k.c?.word && isCopula(k.c.word)), him = being?.kids.find((k) => k.rel === 'predicate' && k.c?.word && k.c.as === 'thing' && this.g.isPronoun(k.c.word));
    if (who && being && him) { n.kids[n.kids.indexOf(who)] = { ...him, rel: 'subject' }; being.kids[being.kids.indexOf(him)] = { ...who, rel: 'predicate', how: 'far' }; }
    // "regem vult videre": the infinitive's object, put to the verb over it
    const inf = n.kids.find((k) => k.rel === 'infinitive'), obj = n.kids.findIndex((k) => k.rel === 'object');
    if (inf && obj >= 0 && !(thing === n.kids[obj] && takesToDo(thing.c!.word)) && n.c?.word && inf.c?.word && !hasIt(n.c.word) && !inf.kids.some((k) => k.rel === 'object')) {
      const moved = n.kids[obj], { valency } = inf.c.word, wants = infTypeOf(n.c.word)?.type;
      if (isPassive(this.g.lang, inf.c.word, inf.c.b)) { if (!inf.kids.some((k) => k.rel === 'subject')) { n.kids.splice(obj, 1); inf.kids.unshift({ ...moved, rel: 'subject' }); } } else if (valency === 'transitive' || valency === 'ditransitive' || (wants === 'infinitive' && valency !== 'intransitive' && !(isMotion(inf.c.word) && hasDone(n.c.word)))) { n.kids.splice(obj, 1); inf.kids.push({ ...moved, how: moved.how ?? 'far' }); this.extra -= 0.2; }
      else if (!inf.kids.some((k) => k.rel === 'subject') && ((wants && wants !== 'infinitive') || hasDone(n.c.word))) { n.kids.splice(obj, 1); inf.kids.unshift({ ...moved, rel: 'subject' }); }
    }
  }

  /** A describing word far from its noun, or an owner far from what it owns. */
  private settleLoose(v: Read, p: Part, clause: Read): void {
    const things: Read[] = [];
    const look = (n: Read) => { for (const k of n.kids) if (k.c && ['subject', 'object', 'indirect', 'location', 'instrument', 'place', 'oblique', 'predicate', 'absolute', 'infinitive', 'owner', 'called', 'joined'].includes(k.rel)) { if (k.c.as === 'thing') things.push(k); look(k); } };
    look(v);
    const near = (a: Read, b: Read) => Math.abs(a.at! - p.c.at) - Math.abs(b.at! - p.c.at);
    if (p.as === 'describing') {
      const fit = things.filter((t) => Object.entries(p.c.b).every(([c, x]) => t.c!.b[c] === undefined || t.c!.b[c] === x)).sort(near)[0];
      const subject = v.kids.find((k) => k.rel === 'subject');
      const be = !!v.c?.word && isCopula(v.c.word) && !v.kids.some((k) => k.rel === 'predicate');
      if (fit && !(be && fit === subject)) { fit.kids.push({ ...this.make(p, 'describes', clause), how: 'far' }); return; }
      if (!fit) this.extra += 1;
      v.kids.push(this.make(p, 'predicate', clause));
      return;
    }
    const own = this.g.rule('owner')?.mark ?? {};
    const owner = Object.keys(own).length > 0 && Object.entries(own).every(([c, x]) => p.c.b[c] === x);
    const of = owner ? things.filter((t) => t.rel !== 'owner' && !this.g.isPronoun(t.c!.word)).sort(near)[0] : undefined;
    if (of) of.kids.push({ ...this.make(p, 'owner', clause), how: 'far' });
    else { v.kids.push({ ...this.make(p, 'oblique', clause), mark: { ...p.c.entry.bundle }, how: 'loose' }); if (!owner || !isCopula(v.c!.word)) this.extra += 0.5; }
  }

  /** "the boy runs and sings": who does it is said once */
  private follows(c: Read, before: Read, p: Part): void {
    const sub = p.join?.some((j) => !this.g.syn.connectorWordIds.includes(j.word.id)) ?? false;
    if (!sub) c.goesOn = before;
  }

  /** A clause and those after it that were joined to it. */
  clause(p: Part, rel: Rel, parent?: Read): Read {
    const n = this.base({ ...p, join: undefined }, rel);
    this.saw(...(p.join ?? []));
    n.clause = {};
    n.parent = parent;
    this.clauses.push(n);
    if (p.join) { n.clause.joiners = p.join.map((j) => j.word.id); n.joinAt = p.join.map((j) => j.at); }
    let last = n;
    for (const { rel: r, part, off } of kidsOf(p)) if (off && part.c) this.off.set(part.c.at, off);
    for (const { rel: r, part } of kidsOf(p)) if (r === 'next') {
      const c = this.clause(part, rel, parent);
      c.goesOn = last;
      if (rel === 'relative') { c.join = part.join?.[0].word.id; }
      last = c;
    }
    this.fill(n, { ...p, kids: withoutNext(p.kids) }, n);
    return n;
  }
}
function withoutNext(k: Kid | undefined): Kid | undefined { return k && (k.rel === 'next' ? withoutNext(k.before) : { ...k, before: withoutNext(k.before) }); }

// ------------------------------------------------------------------ the whole sentence

interface Piece { part: Part; fragment: boolean; starts: boolean }
interface Cover { pieces?: { piece: Piece; before: Cover['pieces'] }; cost: number }

const HOW_MANY = 10;

/** The few best readings of a sentence, the best first. */
export function readingsOf(g: Grammar, w: Words, question: boolean, exclaim: boolean, picks: Record<number, number> = {}): Reading[] {
  const n = w.order.length;
  if (!n) return [];
  g.forget();
  const cell = new Chart(g, w, question, picks).run();
  const dropped = (g.syn.copulaDrop ?? 'never') !== 'never';
  const best: Cover[][] = [[{ cost: 0 }]];
  for (let j = 1; j <= n; j++) {
    const list: Cover[] = [];
    for (let i = 0; i < j; i++) {
      const parts = cell(i, j - 1);
      if (!parts.length) continue;
      const gap = i ? w.gap[i - 1] : 2;
      for (const from of best[i]) {
        const last = from.pieces?.piece;
        for (const part of parts) {
          if (part.as === 'verb' || part.as === 'small' || part.as === 'helper') { if (part.as !== 'small') continue; }
          const whole = i === 0 && j === n;
          let cost: number, starts = true, fragment = false;
          if (part.as === 'clause') cost = (part.who ? 1 : 0) + (i ? (gap === 2 ? 0.1 : gap === 1 ? 0.7 : 2) : 0);
          else {
            fragment = true;
            starts = !(last?.fragment && !gap);
            const odd = part.as === 'small' || part.as === 'joiner' || part.as === 'than' || part.as === 'unknown' ? 1 : 0;
            cost = odd + (starts ? (whole ? 0.3 : dropped ? 0.5 : exclaim ? 0.8 : 1.2) : 0.5) + (i && starts && !gap ? 0.8 : 0);
            if (part.as === 'infinitive') cost += 0.3;
          }
          list.push({ cost: from.cost + part.cost + cost, pieces: { piece: { part, fragment, starts }, before: from.pieces } });
        }
      }
    }
    list.sort((a, b) => a.cost - b.cost);
    best[j] = list.slice(0, HOW_MANY);
  }
  const read = best[n].map((c) => settle(g, w, c, question)).filter((x): x is Reading => !!x);
  return read.sort((a, b) => a.cost - b.cost);
}

function settle(g: Grammar, w: Words, cover: Cover, question: boolean): Reading | undefined {
  const pieces: Piece[] = [];
  for (let p = cover.pieces; p; p = p.before) pieces.unshift(p.piece);
  const m = new Maker(g);
  let open: Read | undefined;
  for (const p of pieces) {
    if (!p.fragment) { open = undefined; m.clause(p.part, 'main'); continue; }
    if (!open || p.starts) { open = { ...node('main', undefined), kids: [], clause: { fragment: true } }; m.clauses.push(open); }
    const a = p.part.as;
    if (a === 'unknown' || a === 'small' || a === 'joiner' || a === 'than' || a === 'not') {
      m.saw(p.part.c);
      if (a === 'not') open.notAt = p.part.c.at;
      else if (a === 'joiner') open.joinAt = [...(open.joinAt ?? []), p.part.c.at];
      else (open.skipped ??= []).push(p.part.c.at);
      continue;
    }
    const b = p.part.c.b;
    const as = (r: Rel) => { const mark = g.rule(r)?.mark ?? {}; return Object.entries(mark).every(([c, x]) => b[c] === undefined || b[c] === x); };
    const rel: Rel = a === 'place' ? 'place' : a === 'adverb' ? 'adverb' : a === 'describing' ? 'predicate' : a === 'infinitive' ? 'infinitive' : a === 'standard' ? 'standard'
      : as('subject') && !open.kids.some((k) => k.rel === 'subject') ? 'subject' : as('object') ? 'object' : (['indirect', 'location', 'instrument'] as const).find((x) => g.rule(x)?.mark && Object.keys(g.rule(x)!.mark!).length && as(x)) ?? 'oblique';
    if (p.part.join && !open.kids.length) { m.saw(...p.part.join); open.clause!.joiners = p.part.join.map((j) => j.word.id); open.joinAt = p.part.join.map((j) => j.at); open.kids.push(m.make({ ...p.part, join: undefined }, rel, open)); }
    else open.kids.push(m.make(p.part, rel, open));
  }
  const clauses = m.clauses.sort((a, b) => firstOf(a) - firstOf(b));
  const { syn, lang } = g;
  // "the boy neither runs nor sings": the one before the pair does both
  const opener = (c?: Read) => (c?.rel === 'main' && c.c && c.joinAt?.length === 1 ? c.clause!.joiners?.[0] : undefined);
  clauses.forEach((c, k) => {
    const [one, two] = [clauses[k + 1], clauses[k + 2]], j = opener(one), who = c.kids[0];
    if (c.c || c.joinAt || c.notAt !== undefined || c.kids.length !== 1 || who.rel !== 'subject' || !j || opener(two) !== j || !coordinates(g.word(j)!) || [one, two].some((x) => x.kids.some((y) => y.rel === 'subject'))) return;
    one.kids.unshift(who);
    c.kids = [];
    two.goesOn = one;
    m.extra -= 0.5;
  });
  if (clauses.some((c) => !c.c && !c.kids.length && c.at === undefined && !c.joinAt && !c.skipped && c.notAt === undefined)) { const keep = clauses.filter((c) => c.c || c.kids.length || c.joinAt || c.skipped || c.notAt !== undefined); clauses.splice(0, clauses.length, ...keep); }
  // "the boy runs to the house, the girl to the river": what's said of the second is done as the first does
  clauses.forEach((c, k) => {
    if (c.c || c.rel !== 'main' || (syn.copulaDrop ?? 'never') !== 'never' || c.kids.length + (c.notAt !== undefined ? 1 : 0) < 2 || !(c.kids.some((x) => x.rel === 'subject') || (c.joinAt && k))) return;
    if (c.clause!.joiners?.some((id) => !syn.connectorWordIds.includes(id) || !coordinates(g.word(id)!))) return;
    const own = (x: Read) => x.rel === 'main' && !!x.c && x.kids.some((y) => y.rel === 'subject');
    const from = clauses.slice(0, k).reverse().find(own) ?? clauses.slice(k + 1).find(own);
    const last = Math.max(...tokensOf(clauses[k - 1] ?? c)), first = Math.min(...tokensOf(clauses[k + 1] ?? c));
    if (!from || w.gap[w.order.indexOf(clauses.indexOf(from) < k ? last : Math.max(...tokensOf(c)))] === 2 || first < 0) return;
    c.lent = from;
    m.extra -= 0.8;
  });
  for (const c of clauses) {
    if (!c.c) continue;
    const says = c.clause!;
    if (isCommand(lang, c.c.b) && !c.kids.some((k) => k.rel === 'subject')) says.mood = 'command';
    if (c.rel === 'asked' || (question && c.kids.some(asks))) says.asks = true;
    else if (question && c.rel === 'main' && !says.joiners?.length) says.mood = 'question';
    if (c.clause!.joiners?.some((id) => !g.word(id)?.meanings.some((x) => /^(and|or|but|nor)$/i.test(x.gloss.trim())))) says.subordinate = true;
    if (isCopula(c.c.word) && existentialMode(syn) === 'beFirst' && !c.kids.some((k) => k.rel === 'predicate') && c.kids.some((k) => k.rel === 'subject' && k.at! > c.at!) && !c.kids.some((k) => k.at !== undefined && k.at < c.at! && k.how !== 'there')) says.existential = true;
    if (c.rel === 'relative' && c.goesOn) says.shares = true;
  }
  const base = cover.cost + m.extra;
  const said = clauses.reduce((t, c) => (c.rel === 'main' ? t + offBy(g, w, c, clauses) : t), 0);
  return { clauses, cands: m.cands, off: m.off, cost: base + said, base, said };
}
const asks = (n: Read): boolean => n.c?.word?.special === 'question' || n.kids.some((k) => k.rel !== 'relative' && k.rel !== 'asked' && asks(k));

/** all the tokens of a part of the tree; `inside`: without the clauses that hang on it */
export function tokensOf(n: Read, inside = false): number[] {
  const own = [n.at, n.byAt, n.opensAt, n.notAt, n.helperAt, ...(n.joinAt ?? []), ...(n.skipped ?? [])].filter((x): x is number => x !== undefined);
  return [...own, ...n.kids.flatMap((k) => (inside && (k.rel === 'relative' || k.rel === 'asked') ? [] : tokensOf(k, inside)))];
}
export const firstOf = (n: Read): number => Math.min(...tokensOf(n));

/** Said again by the same rules: how much of it comes out otherwise than typed. */
function offBy(g: Grammar, w: Words, c: Read, all: Read[]): number {
  if (!c.word) return 0;
  // (the joining word after each of the joined ones is said before them)
  const after = new Set(c.kids.flatMap((k) => (k.opensAt !== undefined && k.at !== undefined && k.opensAt > k.at ? [k.opensAt] : [])));
  const at = tokensOf(c).filter((x) => !after.has(x)).sort((a, b) => a - b);
  const typed: string[] = [];
  for (const k of at) { const t = w.toks[k]; if (t.clitic === 'before' && typed.length && at.includes(k - 1)) typed[typed.length - 1] += t.text.toLowerCase(); else typed.push(t.text.toLowerCase()); }
  let said: string[];
  try {
    const tree = forSaying(c, all);
    // (a question without its question word is no mistake in the reading)
    if (tree.clause?.mood === 'question' && w.asks === undefined) tree.clause = { ...tree.clause, mood: undefined };
    const s = sayClause(g, tree);
    said = write(g, wordsOfClause(s), 'spelling').toLowerCase().split(/[\s,]+/).filter(Boolean);
  } catch { return 0.5; }
  // the most words in the order typed; and how many aren't there at all
  const count = new Map<string, number>();
  for (const x of typed) count.set(x, (count.get(x) ?? 0) + 1);
  let common = 0;
  for (const x of said) { const k = count.get(x) ?? 0; if (k > 0) { common++; count.set(x, k - 1); } }
  const other = typed.length - common + Math.max(0, said.length - typed.length) * 0.5;
  const moved = common - inOrder(typed, said);
  const s = orderRule(g.syn, 'clause').strength;
  // ("has to be praised": the builder puts the two words its own way)
  return Math.max(0, other - (c.helperAt !== undefined ? 1 : 0)) * 0.35 + moved * (s === 'always' ? 0.3 : s === 'usually' ? 0.2 : 0.04);
}
export function inOrder(a: string[], b: string[]): number {
  let row = new Array<number>(b.length + 1).fill(0);
  for (const x of a) { const next = [0]; for (let j = 1; j <= b.length; j++) next[j] = x === b[j - 1] ? row[j - 1] + 1 : Math.max(row[j], next[j - 1]); row = next; }
  return row[b.length];
}

/** As the builder takes it: who a clause without a subject of its own is about, and nothing the settings of a place give. */
function forSaying(c: Read, all: Read[]): Node {
  const copy = (n: Read): Node => {
    const { c: _c, parent: _p, goesOn: _g, how: _h, at: _a, ...rest } = n;
    if (n.opensAt !== undefined && n.at !== undefined && n.opensAt > n.at) delete rest.opens;
    return { ...rest, kids: n.kids.filter((k) => k.how !== 'there').flatMap((k) => {
      // ("through the river and to the house": two places to the builder)
      const more = k.rel === 'place' ? k.kids.filter((x) => x.rel === 'joined' && x.by) : [];
      return more.length ? [copy({ ...k, kids: k.kids.filter((x) => !more.includes(x)) }), ...more.map((x) => copy({ ...x, rel: 'place' }))] : [copy(k)];
    }) } as Node;
  };
  const n = copy(c);
  let from: Read | undefined = c;
  while (from && !from.kids.some((k) => k.rel === 'subject')) from = from.goesOn ?? (from.rel === 'main' ? all[all.indexOf(from) - 1] : undefined);
  const who = from !== c ? from?.kids.find((k) => k.rel === 'subject') : undefined;
  if (who?.word && n.clause) n.clause = { ...n.clause, agrees: copy(who) };
  return n;
}
export type { Bundle, PartRel };
