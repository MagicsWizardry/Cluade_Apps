/**
 * Puts the words of a sentence together, two neighbouring parts at a time, by the language's own rules (grammar/rules.ts):
 * the form a part has says what it can be to the other. Every way that fits is kept with what speaks against it (`cost`,
 * in the old engine's weights: an error 3, a warning 1, a note 0.25), and the few best for each stretch of words go on.
 *
 * A mistake is only dear, never forbidden, so a wrong sentence is still read and can be warned about. What the order of
 * the words says is weighed only roughly here; settle.ts says each finished tree again and compares.
 */
import {
  absoluteCase, numberPerson, asksHow, ASKS_THAT, SAYS, coordinates, deponentIn, governedCases, infTypeOf, isCopula, isTimeWord, knowsWhat, linkingOf, orderRule, SURE_THAT, takesToDo, casePreps, isMotion,
  type Word,
} from '../engine';
import type { Grammar, Rule } from '../grammar/rules';
import type { Bundle, Rel } from '../grammar/tree';
import { isNumber } from '../numbers';
import { isBody, isCommand, isMany, isOccasion, isPassive, type Cand, type Stands, type Words } from './words';

export type As = Stands | 'place' | 'standard' | 'clause';
/** what a part is to the one it was joined to; the ones the building tree has no name for are turned into it in settle.ts */
export type PartRel = Rel | 'helper' | 'not' | 'sub' | 'next' | 'headless' | 'loose' | 'time' | 'skip' | 'there';

/** `off`: how badly it fits there */
export interface Kid { rel: PartRel; part: Part; right: boolean; before?: Kid; off?: number }
export interface Part {
  as: As;
  /** its main word */
  c: Cand;
  /** the small word it goes with; the words that join it to the one before; "both", "neither", "not" before a pair */
  by?: Cand;
  join?: Cand[];
  opens?: Cand;
  kids?: Kid;
  cost: number;
  /** its places in `Words.order` */
  from: number;
  to: number;
  /** what's set off by commas stands at its edge: the comma there is that one's */
  asideL?: boolean;
  asideR?: boolean;
  /** something was put to its left: nothing more goes to its right */
  closed?: boolean;
  /** the relative word in it, still without its noun; a question word is in it */
  who?: Cand;
  asks?: boolean;
  /** what a verb has: how many of each */
  has: number;
  /** "Rufus, her brother, …": the comma that opened wants another after */
  comma?: boolean;
  /** its things are joined: a plural verb, or one agreeing with the nearer */
  many?: 1 | 2;
  /** an infinitive's own pronoun: "that you ran", where the form may be "me" and "it" too */
  doer?: Cand;
  /** the person of the pronoun an infinitive's action is done to */
  whom?: number;
  /** the same of the infinitive a verb has */
  theirs?: Cand;
  /** "from what he saw": a small word with a clause that stands for a thing */
  bare?: boolean;
  key: string;
  /** what it's worth beside others: its cost with what is still missing in it */
  rank?: number;
}

// what a verb has already
const SUBJECT = 1, OBJECT = 2, INDIRECT = 4, SAID = 8, INFINITIVE = 16, OBJ_SAID = 32, HELPER = 64, SAYS_WHAT = 128, SOMETHING = 256, NOT = 512, STANDARD = 1024;
const NEVER = 1e9;
/** the ones kept for each stretch of words, for each kind and main word, and how much worse than the best they may be */
const KEEP = 40, KEEP_EACH = 6, KEEP_WORD = 14, KEEP_FORMS = 10, WORSE = 6;

const ASIDE = new Set<PartRel>(['relative', 'sub', 'asked', 'participial', 'absolute', 'called', 'beside', 'next', 'headless']);
export const LOOKS = /^(to )?(look|go|sound|feel|taste)$/i;
const COMPARES = /^(like|as|than|more|other|same|different|better|worse|less)$/i;
const SHARES = -0.2;
/** small words whose phrase is often set off by commas: "the man, unlike the girl, ran" */
const SET_OFF = /^(like|as|unlike|such as|except( for)?|besides|instead of)$/i;
const setOff = (p: Part) => p.as === 'place' && !!p.by?.word.meanings.some((m) => SET_OFF.test(m.gloss.trim()));
const TAKES_OF = /^(aware|unaware|full|empty|fond|afraid|proud|worthy|unworthy|capable|guilty|innocent|tired|sure|certain|ignorant|mindful|jealous|ashamed)$/i;
const DEGREE = /^(very|so|too|more|most|less|least|quite|rather|as|how|much|far|almost|nearly|even|only|just|not|also|still)$/i;

/** a verb with somebody and what that one does, whatever its settings say: "sees her run" */
export const hasDone = (w: Word) => w.meanings.some((m) => /^(to )?(see|hear|watch|feel|notice|make|let|observe|say|think|know|believe|hope|tell|suppose|want|wish|order|command|ask|allow|force|teach)$/i.test(m.gloss.trim()));

/** "has a house to give": the house is what's had, though it's given too */
export const hasIt = (w: Word) => !infTypeOf(w) && w.meanings.some((m) => /^(to )?have$/i.test(m.gloss.trim()));

export class Chart {
  private cells = new Map<number, Part[]>();
  private roleOf = new Map<string, [Rel, number, Rule | undefined][]>();
  private side: Record<'clause' | 'adjective' | 'genitive', number>;
  private slot = new Map<string, number>();
  private verbSlot: number;
  private cats: string[];
  private free: boolean;
  private adjCats: Set<string> | undefined;
  /** the language marks who does what by case at all */
  private cased: boolean;
  private degree: Bundle | undefined;
  private abs: Bundle | undefined;
  private comes: { [w: string]: ReturnType<typeof infTypeOf> } = {};

  constructor(private g: Grammar, private w: Words, private question: boolean, private picks: Record<number, number> = {}) {
    const { syn, lang } = g;
    const price = { always: 0.8, usually: 0.25, free: 0.03 };
    this.side = { clause: price[orderRule(syn, 'clause').strength], adjective: price[orderRule(syn, 'adjective').strength], genitive: price[orderRule(syn, 'genitive').strength] };
    if (syn.verbSecond) this.side.clause = Math.min(this.side.clause, 0.15);
    const order = g.order();
    ['S', 'V', 'O'].forEach((k) => this.slot.set(k, order.indexOf(k)));
    this.verbSlot = order.indexOf('V');
    this.cats = [...new Set(Object.values(syn.roleMarking).flatMap((m) => Object.keys(m ?? {})))];
    this.free = this.side.clause < 0.1;
    this.adjCats = syn.adjectiveAgreesWith && new Set(syn.adjectiveAgreesWith);
    this.cased = Object.keys(syn.roleMarking.object ?? {}).length > 0;
    this.degree = syn.comparison?.degree;
    this.abs = absoluteCase(lang, syn);
  }

  // ---------------------------------------------------------------- what a form can be

  /** 0: it has the values; a little: it has no such category; undefined: another value */
  private fits(b: Bundle, m: Bundle | undefined): number | undefined {
    let off = 0;
    for (const c in m) { if (b[c] === undefined) off = 0.05; else if (b[c] !== m[c]) return undefined; }
    return off;
  }
  /** what a thing in this form can be to a verb, by the rules */
  private roles(b: Bundle, v: Cand): [Rel, number, Rule | undefined][] {
    const frame = v.word.caseFrame;
    const key = `${this.cats.map((c) => b[c] ?? '').join('|')}·${frame || isMotion(v.word) ? v.word.id : ''}`;
    let r = this.roleOf.get(key);
    if (r) return r;
    this.roleOf.set(key, (r = []));
    for (const rule of this.g.rules) {
      if (rule.by || rule.to === 'noun') continue;
      if (rule.rel === 'subject' || rule.rel === 'object' || rule.rel === 'indirect' || rule.rel === 'location' || rule.rel === 'instrument') {
        const own = (rule.rel === 'object' || rule.rel === 'indirect') && frame?.[rule.rel] && Object.keys(frame[rule.rel]!).length ? frame[rule.rel] : undefined;
        const mark = own ?? rule.mark ?? {};
        // (a role with no marking of its own can only be told by its place, and the lesser ones not at all)
        if (!Object.keys(mark).length && !(rule.rel === 'subject' || rule.rel === 'object' || (rule.rel === 'indirect' && v.word.valency === 'ditransitive'))) continue;
        const f = this.fits(b, mark);
        if (f !== undefined && !r.some((x) => x[0] === rule.rel)) r.push([rule.rel, f + (rule.rel === 'indirect' && !Object.keys(mark).length ? 0.3 : 0), rule]);
      } else if (rule.rel === 'oblique' && this.fits(b, rule.mark) === 0 && !r.some((x) => x[0] === 'oblique')) r.push(['oblique', 0.1, rule]);
    }
    // a case with a role is that before it's "to" or "with"
    if (r.length > 1) r = r.map((x) => (x[0] === 'oblique' ? [x[0], isMotion(v.word) ? 0.3 : 0.6, x[2]] : x));
    if (!r.some((x) => x[0] !== 'oblique') && !r.length) for (const c of this.cats) { const cat = this.g.lang.grammar.categories.find((x) => x.id === c); if (cat && b[c] && casePreps(cat, b[c]).length) r.push(['oblique', 0.1, undefined]); }
    this.roleOf.set(key, r);
    return r;
  }
  /** "three days", "many times": when, how long or how often, with nothing before it to say so */
  private isWhen(k: Part): boolean {
    if (isTimeWord(k.c.word)) return true;
    if (!isOccasion(k.c.word)) return false;
    for (let x = k.kids; x; x = x.before) if (x.rel === 'describes' && (isMany(x.part.c.word) || isNumber(x.part.c.word.meanings[0]?.gloss.trim() ?? ''))) return true;
    return false;
  }
  /** in how many categories a describing word and its noun differ */
  private differ(a: Bundle, n: Bundle, but?: string[]): number {
    let d = 0;
    for (const c in a) if (n[c] !== undefined && a[c] !== n[c] && !but?.includes(c) && (!this.adjCats || this.adjCats.has(c) || this.cats.includes(c))) d++;
    return d;
  }
  private infType(w: Word) { return w.id in this.comes ? this.comes[w.id] : (this.comes[w.id] = infTypeOf(w)); }
  private inf(w: Word): 'infinitive' | 'accInf' | undefined {
    const t = this.infType(w)?.type;
    return t === 'infinitive' || t === 'accInf' ? t : hasDone(w) ? 'accInf' : undefined;
  }
  private compared(p: Part): boolean {
    if (this.degree && Object.keys(this.degree).length && this.fits(p.c.b, this.degree) === 0) return true;
    if (p.c.word.adverbOf?.degree === 'comparative' || p.c.word.meanings.some((m) => COMPARES.test(m.gloss.trim()))) return true;
    for (let k = p.kids; k; k = k.before) if (k.rel === 'describes' && k.part.c.word && this.compared(k.part)) return true;
    return false;
  }

  // ---------------------------------------------------------------- parts

  private key(p: Part): string {
    // (`comma` matters only next to what comes after)
    const j = p.join ? p.join.map((x) => x.word.id).join('+') : '';
    return `${p.as}|${p.c.id}|${p.by?.id ?? ''}|${j}|${p.opens ? 1 : 0}${p.closed ? 1 : 0}${p.asideL ? 1 : 0}${p.asideR ? 1 : 0}${p.comma ? 1 : 0}${p.asks ? 1 : 0}${p.many ?? 0}|${p.who?.id ?? ''}|${p.doer?.id ?? p.theirs?.id ?? ''}${p.whom ?? ''}|${p.has}`;
  }
  private leaf(c: Cand, k: number): Part {
    const p: Part = { as: c.as, c, cost: c.cost, from: k, to: k, has: 0, key: '' };
    if (c.word?.special === 'relative') p.who = c;
    if (c.word && (c.word.special === 'question' || (c.as === 'adverb' && asksHow(this.g.syn, c.word)))) p.asks = true;
    p.key = this.key(p);
    return p;
  }

  /** What still speaks against a verb once it has all it will get. */
  private finish(p: Part): number {
    const { c } = p;
    if (c.helper !== undefined && !(p.has & HELPER)) return NEVER;
    const { word, b } = c;
    let cost = 0;
    const passive = isPassive(this.g.lang, word, b) && !deponentIn(this.g.lang, word, b);
    if (passive) cost += (p.has & OBJECT ? 0.6 : 0) + 0.02;
    else {
      const o = !!(p.has & (OBJECT | SAYS_WHAT | INFINITIVE));
      if ((word.valency === 'transitive' || word.valency === 'ditransitive') && !o) {
        cost += 0.25;
        // ("regnum tenet": what may be its object is hardly its subject)
        if (this.cased) for (let k = p.kids; k; k = k.before) if (k.rel === 'subject' && k.part.as === 'thing' && !this.g.isPronoun(k.part.c.word) && this.w.at[this.w.order.indexOf(k.part.c.at)].some((x) => x.word === k.part.c.word && x.as === 'thing' && this.fits(x.b, this.g.syn.roleMarking.object) === 0)) cost += 0.25;
      }
      if (p.has & OBJECT && p.has & INFINITIVE && this.infType(word)?.type === 'infinitive' && !word.meanings.some((m) => /^(to )?(want|wish|let|make|order|command|ask|beg|allow|permit|teach|tell|see|hear|force|compel|cause|help|advise|persuade|urge|invite|encourage|warn|expect)$/i.test(m.gloss.trim()))) for (let k = p.kids; k; k = k.before) if (k.rel === 'infinitive' && (k.part.c.word.valency === 'intransitive' || k.part.has & OBJECT)) cost += 0.5;
      if (word.valency === 'ditransitive' && !(p.has & INDIRECT)) cost += 0.1;
      if (p.has & OBJ_SAID && !(p.has & OBJECT)) cost += 0.6;
      if (p.has & OBJECT && !(p.has & OBJ_SAID) && linkingOf(word) === 'object') cost += 0.05;
      if (word.valency === 'intransitive' && p.has & OBJECT && !isCopula(word)) cost += isMotion(word) ? 0.25 : 0.5;
    }
    if (p.as === 'verb') {
      if (isCommand(this.g.lang, b)) cost += p.has & SUBJECT ? 0.4 : 0;
      else if (!(p.has & SUBJECT)) cost += word.impersonal ? 0 : this.g.syn.verbAgreesWith.some((x) => b[x] !== undefined) ? 0.45 : 0.6;
    }
    if (isCopula(word)) cost += p.has & OBJECT && !word.caseFrame?.object ? 1 : p.has & (SAID | SOMETHING | OBJECT | INFINITIVE) ? 0 : p.as === 'infinitive' ? 0.45 : 0.2;
    else if (p.has & SAID && linkingOf(word) !== 'subject' && !word.meanings.some((m) => LOOKS.test(m.gloss.trim()))) cost += 0.1;
    // "the boy good the girl like is" (is as good as the girl): what stands after its noun is said of it
    if (isCopula(word) && !(p.has & SAID) && this.g.syn.adjective === 'after' && this.likeSomebody(p)) cost += 0.4;
    // ("says that he is a king" before "says him")
    if (p.has & OBJECT && !(p.has & (SAYS_WHAT | INFINITIVE)) && this.saysSomebody(p)) cost += 0.15;
    if (p.has & STANDARD && !this.hasCompared(p)) cost += 1;
    if (p.doer) {
      // ("es" is "me", "you" and "it": "that it is good", but "that you ran")
      const n = this.person(p.doer), others = this.w.at[this.w.order.indexOf(p.doer.at)].filter((x) => x.as === 'thing' && x.word === p.doer!.word).map((x) => this.person(x));
      if (others.some((x) => x !== n)) cost += isCopula(word) ? (n === 3 ? 0 : n === 2 ? 0.05 : 0.1) : n === 1 ? 0.06 : 0;
    }
    // (nor does anybody help himself without "myself")
    if (p.has & OBJECT && p.has & INFINITIVE) {
      let me: Cand | undefined, whom: number | undefined;
      for (let k = p.kids; k; k = k.before) if (k.rel === 'object' && this.g.isPronoun(k.part.c.word)) me = k.part.c; else if (k.rel === 'infinitive') whom = k.part.whom;
      if (me && whom && whom !== 3 && this.person(me) === whom) cost += 0.25;
    }
    if (p.doer && p.whom && p.whom !== 3 && this.person(p.doer) === p.whom) cost += 0.25;
    // ("I know that I ran" says "I" another way)
    if (p.has & SUBJECT && p.has & INFINITIVE) {
      let mine: number | undefined, doer: Cand | undefined;
      for (let k = p.kids; k; k = k.before) { if (k.rel === 'subject' && this.g.isPronoun(k.part.c.word)) mine = this.person(k.part.c); else if (k.rel === 'infinitive') doer = k.part.doer; }
      if (doer && mine && mine !== 3 && this.person(doer) === mine) cost += 0.3;
    }
    return cost;
  }
  private likeSomebody(p: Part): boolean {
    let like = false, good = false;
    for (let k = p.kids; k; k = k.before) {
      if (k.rel === 'place' && k.part.by?.word.meanings.some((m) => /^(like|as)$/i.test(m.gloss.trim()))) like = true;
      // ("is good, unlike the girl": the comma says it's not that he's unlike her)
      if (k.rel === 'place' && setOff(k.part) && this.w.gap[k.right ? k.part.from - 1 : k.part.to] === 1 && k.right) like = true;
      if (k.rel === 'subject') for (let x = k.part.kids; x; x = x.before) if (x.rel === 'describes' && x.right && !x.part.c.pointing && !x.part.c.word.participleOf && !((this.picks[-(x.part.c.at + 1)] ?? 0) >= 1000)) good = true;
    }
    return like && good;
  }
  private saysSomebody(p: Part): boolean {
    if (!p.c.word.meanings.some((m) => /^(to )?(say|think|believe|hope|suppose|claim|declare)$/i.test(m.gloss.trim()))) return false;
    for (let k = p.kids; k; k = k.before) if (k.rel === 'object' && k.part.as === 'thing' && (k.part.c.word.kinds?.includes('person') || /^(he|she|him|her|I|me|you|we|us|they|them)\b/i.test(k.part.c.word.meanings[0]?.gloss.trim() ?? '') || this.g.isPronoun(k.part.c.word))) return true;
    return false;
  }
  private hasCompared(p: Part): boolean {
    for (let k = p.kids; k; k = k.before) if (k.rel !== 'standard' && k.part.c.word && this.compared(k.part)) return true;
    return false;
  }
  /** A verb with all of its own is a clause. */
  private close(p: Part): Part | undefined {
    const more = this.finish(p);
    if (more >= NEVER) return undefined;
    let front = 0;
    // "who", "which" and what it goes with come first
    if (p.who || (p.asks && !this.question)) {
      let first: Kid | undefined;
      for (let k = p.kids; k; k = k.before) if (k.part.from === p.from) first = k;
      const f = first?.part;
      if (!f || !(p.who ? f.who === p.who : f.asks)) front = this.g.verbLast() && !p.who ? 0.1 : 0.6;
    }
    const q: Part = { ...p, as: 'clause', cost: p.cost + more + front, closed: false, rank: undefined };
    q.key = this.key(q);
    return q;
  }

  /** `head` with `kid` as its `rel`: what the two cost together, and what changes. */
  private put(out: Part[], head: Part, kid: Part, rel: PartRel, right: boolean, cost: number, more: Partial<Part> = {}, has = 0): void {
    if (cost >= NEVER) return;
    const gap = this.w.gap[right ? head.to : kid.to];
    const inner = right ? head.asideR || kid.asideL : kid.asideR || head.asideL;
    const like = rel === 'place' && gap === 1 && setOff(kid), aside = ASIDE.has(rel) || like;
    let at = 0;
    if (gap === 2) at = rel === 'next' ? 0 : rel === 'sub' || rel === 'called' ? 0.5 : 3;
    else if (gap === 1) at = aside || inner ? 0 : rel === 'joined' && !kid.join ? 0.1 : rel === 'joined' ? 0.15 : 0.5;
    else at = !aside ? 0 : rel === 'asked' ? 0 : rel === 'relative' || rel === 'headless' ? 0.12 : rel === 'sub' ? 0.15 : rel === 'next' ? (kid.join ? 0 : 2.5) : rel === 'participial' ? 0.4 : rel === 'absolute' ? 0.05 : rel === 'called' ? 0.8 : 0.5;
    if (gap === 0 && !right && kid.comma) at += 0.25;
    const p: Part = {
      ...head, ...more, kids: { rel, part: kid, right, before: head.kids, off: cost }, cost: head.cost + kid.cost + cost + at, has: head.has | has,
      from: right ? head.from : kid.from, to: right ? kid.to : head.to,
      asideL: right ? head.asideL : aside || kid.asideL, asideR: right ? aside || kid.asideR : head.asideR, closed: !right || head.closed, comma: rel === 'beside' && right && gap === 1 ? true : right ? kid.comma : head.comma,
    };
    p.key = this.key(p);
    p.rank = undefined;
    out.push(p);
  }

  /** the price of standing here, for the subject, the object and the verb: those nearer the verb are there already */
  private place(head: Part, what: 'S' | 'O', right: boolean, first: boolean): number {
    if (first) return 0;
    const mine = this.slot.get(what)!;
    let off = right === mine > this.verbSlot ? 0 : 1;
    // ("tirm kor put": the subject between the object and the verb)
    if (!off) for (let k = head.kids; k; k = k.before) {
      if (k.right !== right) continue;
      const other = k.rel === 'subject' ? this.slot.get('S')! : k.rel === 'object' || k.rel === 'indirect' || k.rel === 'infinitive' ? this.slot.get('O')! : undefined;
      if (other !== undefined && other !== mine && (right ? other > mine : other < mine)) { off = 1; break; }
    }
    return off * this.side.clause * (head.c.helper !== undefined ? 0.2 : 1);
  }

  /** "mon man rit": of two things in the subject's case, what's said of the other is the one the builder puts second */
  private behind(h: Part, right: boolean): number {
    for (let k = h.kids; k; k = k.before) if (k.rel === 'subject' && k.part.as === 'thing') return (right ? k.right : !k.right || this.g.order().indexOf('S') < this.verbSlot) && right === k.right ? (right ? 0 : 0.2) : right ? 0 : 0.2;
    return 0;
  }

  /** Something put to a verb, an infinitive among them. */
  private onVerb(out: Part[], h: Part, k: Part, right: boolean): void {
    const { g } = this, { syn } = g, v = h.c, w = v.word, inf = h.as === 'infinitive';
    const more: Partial<Part> = { ...(k.who && k.as !== 'clause' ? { who: k.who } : {}), ...(k.asks && k.as !== 'clause' ? { asks: true } : {}) };
    // (one "who" to a clause)
    const twice = h.who && k.who && k.as !== 'clause' ? 3 : 0;
    const fronted = !!(k.who || k.asks);
    const be = isCopula(w), link = linkingOf(w);
    if (k.as === 'clause') return this.clauseOnVerb(out, h, k, right);
    if (k.join && k.as !== 'thing') { if (!k.join.every((j) => /^(also|even|only|and|both|either|neither|nor|or|but)$/i.test(j.word.meanings[0]?.gloss.trim() ?? ''))) return; }
    const lone = k.join ? 1 : 0;
    switch (k.as) {
      case 'thing': {
        const sBundle = k.c.b;
        for (const [rel, off] of this.roles(k.c.b, v)) {
          // (nobody is "in you"; and a word with no cases doesn't say "in", so "you are no one")
          let c = off + twice + lone + (rel === 'location' && g.isPronoun(k.c.word) && !k.c.pointing && !k.asks && !k.who ? (isCopula(h.c.word) ? 0.6 : 0.35) : 0)
            + (be && off && isBody(k.c.word) && (rel === 'location' || rel === 'indirect' || rel === 'instrument') ? 0.5 : 0);
          if (inf && rel === 'subject') {
            // "wants to be a king"
            if (be && !(h.has & SAID)) this.put(out, h, k, 'predicate', right, c + 0.05 + (g.isPronoun(k.c.word) ? 0.5 : 0), more, SAID);
            continue;
          }
          if (rel === 'subject') {
            const agree = this.agrees(v, k);
            const place = this.place(h, 'S', right, fronted);
            if (!(h.has & SUBJECT)) this.put(out, h, k, 'subject', right, c + agree + place, more, SUBJECT);
            // "the father is a king": nearer the verb where that comes last
            if ((be || link === 'subject') && !(h.has & SAID)) this.put(out, h, k, 'predicate', right, c + (be ? 0.05 : 0.3) + (fronted || k.asks ? 0 : this.behind(h, right)) + (k.c.word.special === 'question' ? 0 : g.isPronoun(k.c.word) && !isBody(k.c.word) ? 0.4 : 0) + (k.c.alone ? 0.5 : 0), more, SAID);
            if (h.has & SUBJECT && !(be || link === 'subject')) this.put(out, h, k, 'subject', right, c + 1.2, more, SUBJECT);
            // somebody called: "Rufus, run!"
            if (this.w.gap[right ? h.to : k.to] === 1) this.put(out, h, k, 'called', right, c + (g.isPronoun(k.c.word) || k.c.alone ? 1.2 : 0.45), more);
            continue;
          }
          if (rel === 'object') {
            const place = this.place(h, 'O', right, fronted);
            if (inf) {
              // the one who does it, in the object's case; what's done to somebody
              if (!(h.has & SUBJECT)) this.put(out, h, k, 'subject', right, c + (right ? 0.4 : 0) + (takesToDo(k.c.word) || this.isWhen(k) ? 0.4 : 0) + (w.valency === 'intransitive' || be || (isMotion(w) && w.valency !== 'transitive') ? 0 : h.has & (OBJECT | INFINITIVE) ? 0.02 : 0.3), g.isPronoun(k.c.word) && !k.join && !k.many ? { ...more, doer: k.c } : more, SUBJECT);
              if (be && !(h.has & SAID)) this.put(out, h, k, 'predicate', right, c + (h.has & SUBJECT ? 0.6 : 0.05), more, SAID);
            }
            const when = this.isWhen(k) ? 0.4 : 0;
            const toWhom = inf && g.isPronoun(k.c.word) && !k.join && !k.many ? { ...more, whom: this.person(k.c) } : more;
            if (!(h.has & OBJECT)) this.put(out, h, k, 'object', right, c + place + when + (isMotion(w) && inf ? 0.4 : 0) + (h.has & SUBJECT && inf ? 0.3 : 0), toWhom, OBJECT);
            else if (link === 'object' && !(h.has & OBJ_SAID)) this.put(out, h, k, 'objectComplement', right, c + 0.05 + (right ? 0 : 0.06), more, OBJ_SAID);
            if (link === 'object' && !(h.has & (OBJECT | OBJ_SAID)) && !right && !g.isPronoun(k.c.word)) this.put(out, h, k, 'objectComplement', right, c + 0.05, more, OBJ_SAID);
            else if (h.has & OBJECT) this.put(out, h, k, 'object', right, c + 1, more, OBJECT);
            if (when) this.put(out, h, k, 'time', right, c + 0.05, more, SOMETHING);
            continue;
          }
          if (rel === 'indirect' && (this.isWhen(k) || k.c.word.participleOf)) { this.put(out, h, k, 'oblique', right, c + 0.05, more, SOMETHING); c += 0.4; }
          if (rel === 'indirect') { this.put(out, h, k, 'indirect', right, c + (h.has & INDIRECT ? 0.6 : 0) + this.place(h, 'O', right, fronted) * 0.3, inf && g.isPronoun(k.c.word) && !k.join && !k.many ? { ...more, whom: this.person(k.c) } : more, INDIRECT | (be ? SOMETHING : 0)); continue; }
          // (the owner's case goes with a thing first: "the end of the king")
          if (rel === 'oblique' && this.fits(k.c.b, syn.roleMarking.possessor) === 0 && Object.keys(syn.roleMarking.possessor ?? {}).length) { if (!be) this.put(out, h, k, rel, right, c + 0.4, more, SOMETHING); continue; }
          // ("wants to kill them with the sword": it goes with the verb it stands by)
          if (rel === 'oblique' && this.cased && this.fits(k.c.b, syn.roleMarking.object) === 0 && !this.isWhen(k) && !isMotion(w)) c += w.caseFrame?.object ? 1.8 : 0.4;
          // ("the city is held by the king": what's done by or to somebody isn't of "to be"; "the mother having been praised")
          if (rel === 'instrument' && be) c += 0.5;
          else if (rel === 'instrument' && this.abs && this.fits(k.c.b, this.abs) === 0) for (let x = k.kids; x; x = x.before) if (x.rel === 'describes' && x.part.c.word.participleOf) c += 0.5;
          this.put(out, h, k, rel, right, c + (rel === 'instrument' && !right && h.has & INFINITIVE ? 0.03 : 0), more, SOMETHING);
        }
        // in a form that calls, or in none the verb takes
        if (!this.roles(k.c.b, v).length) {
          const calls = Object.entries(sBundle).some(([c, x]) => /^vocative/i.test(g.lang.grammar.categories.find((y) => y.id === c)?.values.find((y) => y.id === x)?.name ?? ''));
          if (calls) this.put(out, h, k, 'called', right, 0.05);
          else this.put(out, h, k, 'loose', right, 1.5, more);
        } else if (this.fits(k.c.b, syn.roleMarking.possessor) === 0 && Object.keys(syn.roleMarking.possessor ?? {}).length) this.put(out, h, k, 'loose', right, be ? 0.5 : this.free ? 0.7 : 1.5, more, be ? SAID : 0);
        // "the city having been taken, …"
        if (this.abs && this.fits(k.c.b, this.abs) === 0) for (let x = k.kids; x; x = x.before) if (x.rel === 'describes' && x.part.c.word.participleOf) { this.put(out, h, k, 'absolute', right, 0.02); break; }
        return;
      }
      case 'place': return this.put(out, h, k, 'place', right, twice + lone, more, SOMETHING);
      case 'standard': return this.put(out, h, k, 'standard', right, h.has & STANDARD ? 2 : 0, more, STANDARD);
      case 'adverb':
        if (k.c.word.id === syn.thereWordId) return this.put(out, h, k, 'there', right, h.has & SAID ? 0.5 : 0, {}, SAID);
        // ("she was the first to put it down": it's hardly "to be" that goes down)
        return this.put(out, h, k, 'adverb', right, lone + (be && h.has & SAID && k.c.word.meanings.some((m) => /^(down|up|away|back|out|off)$/i.test(m.gloss.trim())) ? 0.25 : 0), more, SOMETHING);
      case 'not': {
        const next = right ? h.kids === undefined || h.kids.rel === 'helper' : h.kids === undefined || h.kids.right || h.kids.rel === 'helper';
        const usual = syn.negation?.position === 'after-verb';
        return this.put(out, h, k, 'not', right, h.has & NOT ? 2 : next ? (right === usual ? 0 : 0.15) : 0.4, more, NOT);
      }
      case 'helper': return v.helper === k.c.at && !(h.has & HELPER) ? this.put(out, h, k, 'helper', right, 0, {}, HELPER) : undefined;
      case 'describing': {
        const pt = !!k.c.word.participleOf;
        const b = k.c.b;
        const asSubject = this.fits(b, inf ? undefined : syn.roleMarking.subject), asObject = this.fits(b, syn.roleMarking.object);
        const comma = this.w.gap[right ? h.to : k.to] === 1;
        if (g.isArticle(k.c.word) || (k.c.pointing && !k.asks)) return;
        if (asSubject !== undefined || (inf && asObject !== undefined)) {
          const says = be || link === 'subject' || w.meanings.some((m) => LOOKS.test(m.gloss.trim()));
          if (pt && comma) this.put(out, h, k, 'participial', right, 0.05, more);
          this.put(out, h, k, 'predicate', right, (h.has & SAID ? 0.8 : 0) + (says ? 0 : pt ? 0.45 : 0.35) + lone, more, SAID);
        }
        if (asObject !== undefined && this.cased && asSubject === undefined) this.put(out, h, k, 'objectComplement', right, (link === 'object' ? 0 : 0.4) + (h.has & OBJ_SAID ? 0.8 : 0) + lone, more, OBJ_SAID);
        // far from its noun: "magna cum laude"
        this.put(out, h, k, 'loose', right, (this.side.adjective < 0.1 ? 0.3 : 0.9) + lone, more);
        return;
      }
      case 'infinitive': {
        if (h.has & INFINITIVE) return;
        const t = this.inf(w);
        const who = !!(k.has & SUBJECT);
        let c = this.finish(k) + lone;
        // ("came to be" isn't what somebody came for)
        if (t === 'infinitive' && !who) c += isMotion(w) && !w.complement && isCopula(k.c.word) ? 1 : 0;
        // ("asked her to help": somebody has to do it)
        else if (t === 'accInf') c += who ? 0 : h.has & OBJECT ? 0.1 : w.meanings.some((m) => ASKS_THAT.test(m.gloss.trim()) || SAYS.test(m.gloss.trim())) && !/^(to )?(want|wish)$/i.test(w.meanings[0].gloss.trim()) ? 0.65 : 0.35;
        else if (be) { c += 0.3; for (let x = h.kids; x; x = x.before) if (x.rel === 'predicate' && x.part.as === 'describing') c += this.sureOf(x.part.c, k); }
        else c += hasIt(w) ? (k.has & OBJECT ? 1 : 0.4) : who ? 1.5 : t === 'infinitive' ? 1 : isMotion(w) && !isCopula(k.c.word) ? 0.05 : 0.7;
        // ("let me see your house", where "me" is "you" too: nobody tells you to let yourself)
        if (k.doer && isCommand(g.lang, v.b) && w.meanings.some((m) => /^(to )?let$/i.test(m.gloss.trim())) && this.person(k.doer) === 1) c -= 0.15;
        this.put(out, h, k, 'infinitive', right, c + this.place(h, 'O', right, fronted) * 0.5, k.doer && !(h.has & SUBJECT) ? { ...more, theirs: k.doer } : more, INFINITIVE);
        // "to sing is good"
        if (!inf && !(h.has & SUBJECT) && (be || w.impersonal)) this.put(out, h, k, 'subjectInfinitive', right, this.finish(k) + 0.1 + (who ? 0.05 : 0) + (this.hasWay(h) ? 0.7 : 0), more, SUBJECT);
        return;
      }
      case 'unknown': return this.put(out, h, k, 'skip', right, 1, {}, OBJECT & 0);
    }
  }

  /** a verb and its subject: an error for each that doesn't agree */
  private agrees(v: Cand, s: Part): number {
    const { syn, lang } = this.g;
    let cost = 0;
    for (const cat of syn.verbAgreesWith) {
      const has = v.b[cat];
      if (has === undefined) continue;
      const want = s.c.b[cat] ?? syn.nounAgreement[cat];
      // (a noun is never "I" or "you")
      if (want === undefined && !this.g.isPronoun(s.c.word) && !s.c.alone) { const c = lang.grammar.categories.find((x) => x.id === cat), n = c && numberPerson(c, has).person; if (n === 1 || n === 2) { cost += 1.5; continue; } }
      if (want === undefined || want === has) {
        if (s.many === 1 && want !== undefined && /number/i.test(lang.grammar.categories.find((x) => x.id === cat)?.name ?? '') && !/^plural/i.test(lang.grammar.categories.find((x) => x.id === cat)!.values.find((x) => x.id === has)?.name ?? '')) cost += this.joinedBy(s) ? 0.05 : 1;
        continue;
      }
      if (s.many) { const x = lang.grammar.categories.find((y) => y.id === cat)?.values.find((y) => y.id === has); if (x && (/^plural/i.test(x.name) || x.abbr.toUpperCase() === 'PL')) continue; if (s.many === 2) { cost += 0.2; continue; } }
      cost += 3;
    }
    return cost;
  }

  private joinedBy(p: Part): boolean { for (let k = p.kids; k; k = k.before) if (k.rel === 'joined' && k.part.join) return true; return false; }

  private clauseOnVerb(out: Part[], h: Part, k: Part, right: boolean): void {
    const w = h.c.word;
    if (k.who) {
      // "praised what the girl did", "who comes is good"
      if (k.join) return;
      const c = 0.4;
      if (!(h.has & OBJECT) && w.valency !== 'intransitive' && !isCopula(w)) this.put(out, h, k, 'headless', right, c, {}, OBJECT);
      else if (!(h.has & SUBJECT) && h.as === 'verb') this.put(out, h, k, 'headless', right, c + 0.1, {}, SUBJECT);
      return;
    }
    if (k.join) {
      if (k.join.some((j) => !coordinates(j.word))) this.put(out, h, k, 'sub', right, right ? 0.2 : 0.1, {}, SOMETHING);
      return;
    }
    if (!k.asks && !this.question && right && h.as === 'verb' && !(h.has & (SAYS_WHAT | INFINITIVE | OBJECT)) && this.w.gap[h.to] < 2 && this.says(w)) return this.put(out, h, k, 'asked', right, 0.35, {}, SAYS_WHAT);
    if (k.asks && !(h.has & (SAYS_WHAT | INFINITIVE))) this.put(out, h, k, 'asked', right, (knowsWhat(w) ? 0 : 1.2) + (this.question ? 0.3 : 0), {}, SAYS_WHAT);
  }

  /** "thinks (that) the girl ran": what somebody says or thinks, as a clause of its own with no word before it */
  private says(w: Word): boolean { return (this.infType(w)?.type === 'accInf' || w.meanings.some((m) => SURE_THAT.test(m.gloss.trim()))) && !isMotion(w); }

  private onThing(out: Part[], h: Part, k: Part, right: boolean): void {
    const { g } = this, { syn } = g;
    // a verbal noun takes what its verb does: "of reading books"
    if (h.c.word.participleOf && !h.c.alone && k.as !== 'describing' && !(k.as === 'thing' && k.join)) this.onParticiple(out, h, k, right);
    switch (k.as) {
      case 'describing': {
        if (k.join && !this.describedAlready(h)) return;
        const pt = !!k.c.word.participleOf;
        const d = this.differ(k.c.b, h.c.b);
        if (d && (g.isArticle(h.c.word) || k.asks)) return;
        const want = k.asks || g.isArticle(k.c.word) ? undefined : pt ? (syn.participle ?? syn.adjective) : syn.adjective;
        const place = want && (want === 'after') !== right ? this.side.adjective * (k.c.pointing ? 0.6 : 1) : 0;
        const pron = g.isPronoun(h.c.word) ? 0.5 : 0;
        this.put(out, h, k, 'describes', right, d * 3 + place + pron + (h.c.alone ? 0.4 : 0), { ...(k.asks ? { asks: true } : {}), ...(k.who ? { who: k.who } : {}) });
        return;
      }
      case 'thing': {
        if (k.join) {
          const j = k.join[k.join.length - 1].word;
          if (!right || !coordinates(j) || k.join.length > 1) return;
          this.joinThing(out, h, k, k.join[0]);
          return;
        }
        const own = this.g.rule('owner')!.mark;
        if (own && Object.keys(own).length && this.fits(k.c.b, own) === 0) {
          this.put(out, h, k, 'owner', right, ((syn.genitive === 'after') !== right ? this.side.genitive + 0.02 : 0) + (g.isPronoun(h.c.word) ? (h.c.pointing ? 0.35 : 0.6) : 0) + (g.isPronoun(k.c.word) && this.fits(h.c.b, own) === 0 && !this.differ(k.c.b, h.c.b) && this.w.at[k.from].some((x) => x.pointing) ? 0.2 : 0), { ...(k.who ? { who: k.who } : {}), ...(k.asks ? { asks: true } : {}) });
        }
        if (right && !this.sameCase(h, k)) return;
        if (right && !g.isPronoun(k.c.word) && !k.who && !k.asks && !h.join) {
          const comma = this.w.gap[h.to] === 1;
          // "Rufus, her brother", "King Rufus"; "the boy, the girl and the king"
          if (!k.c.alone) this.put(out, h, k, 'beside', true, comma ? 0.35 : /^[A-Z]/.test(k.c.word.meanings[0]?.gloss ?? '') || /^[A-Z]/.test(h.c.word.meanings[0]?.gloss ?? '') ? -0.1 : 0.6);
          if (comma) this.put(out, h, k, 'joined', true, k.many === 1 && this.joinedBy(k) ? 0 : 0.3, { many: 1 });
        }
        return;
      }
      case 'clause':
        if (!k.who || !right || k.join) return;
        this.put(out, h, k, 'relative', true, this.whose(h, k));
        return;
      case 'infinitive':
        if (h.c.word.participleOf) return;
        return this.put(out, h, k, 'infinitive', right, this.finish(k) + (takesToDo(h.c.word) ? 0.1 : 1));
      case 'not': return !right ? this.put(out, h, k, 'not', false, 0.35, { opens: k.c }) : undefined;
      // "kor es mater es": the joining word after each of them
      case 'joiner': if (right && !h.opens && this.w.gap[h.to] === 0 && h.kids?.rel === 'joined' && h.kids.part.join?.[0].word === k.c.word) this.put(out, h, k, 'skip', true, 0.02, { opens: k.c }); return;
      case 'adverb': return this.put(out, h, k, 'adverb', right, k.c.word.meanings.some((m) => DEGREE.test(m.gloss.trim())) ? 0.4 : 0.9);
      case 'unknown': return this.put(out, h, k, 'skip', right, 1);
    }
  }
  /** how badly "which" goes with the thing before it */
  private whose(h: Part, k: Part): number {
    const { g } = this;
    return this.differ(k.who!.b, h.c.b, this.cats) * (g.isPronoun(h.c.word) || isMany(h.c.word) ? 0.8 : 2.5) + (g.isPronoun(h.c.word) && !isBody(h.c.word) ? 0.3 : 0);
  }
  /** "house this at": "this" by itself, with a noun beside it that it goes with */
  private hasNoun(k: Part, right: boolean): boolean {
    if (k.from !== k.to || !this.g.isPronoun(k.c.word) || !this.w.at[k.from].some((x) => x.as === 'describing' && x.word === k.c.word)) return false;
    const i = right ? k.to + 1 : k.from - 1;
    return !this.w.gap[right ? k.to : i] && !!this.w.at[i]?.some((x) => x.as === 'thing' && !!x.word && !this.g.isPronoun(x.word) && !x.alone && !this.differ(k.c.b, x.b));
  }
  private describedAlready(h: Part): boolean { for (let k = h.kids; k; k = k.before) if (k.rel === 'describes') return true; return false; }
  private sameCase(a: Part, b: Part): boolean { return this.cats.every((c) => a.c.b[c] === undefined || b.c.b[c] === undefined || a.c.b[c] === b.c.b[c]); }
  private joinThing(out: Part[], h: Part, k: Part, j: Cand): void {
    if (h.by || !this.sameCase(h, k)) return;
    const says = j.word.meanings[0]?.gloss.trim().toLowerCase() ?? '';
    const and = says === 'and' || says === 'both';
    // the word before the first of two: "both", "neither", "not … but"
    const opens = h.join?.length === 1 && h.join[0].word.id === j.word.id ? h.join[0] : h.opens;
    if (h.join && !opens) return this.put(out, h, k, 'joined', true, 0.02, { many: h.many === 2 || !and ? 2 : 1 });
    this.put(out, h, k, 'joined', true, (opens && opens.as === 'not' && says !== 'but' ? 0.4 : opens && opens.as === 'not' ? -0.3 : 0) + (h.c.alone || k.c.alone ? 0.2 : 0), { many: h.many === 2 || !and ? 2 : 1, opens, ...(opens === h.join?.[0] ? { join: undefined } : {}) });
  }

  private onDescribing(out: Part[], h: Part, k: Part, right: boolean): void {
    if (h.c.word.participleOf) this.onParticiple(out, h, k, right);
    switch (k.as) {
      case 'describing':
        if (right && k.join && k.join.length === 1 && coordinates(k.join[0].word) && !h.c.pointing && !k.c.pointing) {
          const opens = h.join?.length === 1 && h.join[0].word.id === k.join[0].word.id ? h.join[0] : undefined;
          if (!h.join || opens) this.put(out, h, k, 'joined', true, this.differ(k.c.b, h.c.b) * 1.5 - 0.02, opens ? { opens, join: undefined } : {});
        }
        return;
      case 'adverb': return this.put(out, h, k, 'adverb', right, k.c.word.meanings.some((m) => DEGREE.test(m.gloss.trim())) ? (right ? 0.3 : -0.02) : 0.5, k.asks ? { asks: true } : {});
      case 'standard': return this.put(out, h, k, 'standard', right, this.compared(h) ? 0 : 1.5);
      case 'thing': {
        if (k.join || h.c.word.participleOf) return;
        // "one of the boys", "aware of the king"
        const own = this.g.rule('owner')!.mark;
        if (own && Object.keys(own).length && this.fits(k.c.b, own) === 0) this.put(out, h, k, 'owner', right, h.c.word.meanings.some((m) => TAKES_OF.test(m.gloss.trim())) ? -0.05 : isMany(h.c.word) || (this.degree && this.compared(h)) ? 0.15 : 0.6);
        return;
      }
      case 'infinitive': return h.c.word.participleOf ? undefined : this.put(out, h, k, 'infinitive', right, this.finish(k) + this.sureOf(h.c, k) + (h.c.word.meanings.some((m) => SURE_THAT.test(m.gloss.trim()) || /^(able|ready|eager|free|quick|slow|easy|hard|willing|first|last|next|only|one)$/i.test(m.gloss.trim())) ? 0.1 : 0.8), {}, INFINITIVE);
      case 'not': return !right ? this.put(out, h, k, 'not', false, 0.4, { opens: k.c }) : undefined;
      case 'unknown': return this.put(out, h, k, 'skip', right, 1);
    }
  }
  /** "sure that the woman could sing", not "sure to be able to sing the woman": somebody there is the one who does it */
  private sureOf(a: Cand, k: Part): number {
    if (k.has & SUBJECT || !a.word.meanings.some((m) => /^(sure|certain|aware|unaware|confident|convinced|true|false|clear|obvious|evident|known|unknown)$/i.test(m.gloss.trim()))) return 0;
    const somebody = (p: Part): boolean => { for (let x = p.kids; x; x = x.before) if ((x.rel === 'object' && x.part.as === 'thing') || (x.rel === 'infinitive' && somebody(x.part))) return true; return false; };
    return somebody(k) ? 0.35 : 0;
  }
  /** A participle, with what its verb takes: "seeing the girl in the house", "thinking that she ran". */
  private onParticiple(out: Part[], h: Part, k: Part, right: boolean): void {
    const v = this.g.word(h.c.word.participleOf!.verbId);
    if (!v || k.join && k.as !== 'clause') return;
    const passive = this.passivePt(h.c.word);
    const near = right !== this.g.verbLast() ? 0 : this.side.clause;
    const { syn } = this.g;
    switch (k.as) {
      case 'thing': {
        if (k.who || k.asks) return;
        const m = v.caseFrame?.object && Object.keys(v.caseFrame.object).length ? v.caseFrame.object : syn.roleMarking.object;
        if (!passive && !(h.has & OBJECT) && this.cased && this.fits(k.c.b, m) === 0 && v.valency !== 'intransitive') this.put(out, h, k, 'object', right, near - (v.valency === 'transitive' || v.valency === 'ditransitive' ? 0.2 : 0), {}, OBJECT);
        for (const [rel, off] of this.roles(k.c.b, h.c)) if (rel === 'indirect' || rel === 'location' || rel === 'instrument' || rel === 'oblique') this.put(out, h, k, rel === 'indirect' ? 'oblique' : rel === 'instrument' && passive ? 'agent' : rel, right, off + near + 0.1);
        if (isCopula(v) && this.fits(k.c.b, syn.roleMarking.subject) === 0) this.put(out, h, k, 'predicate', right, near);
        return;
      }
      case 'place': return this.put(out, h, k, 'place', right, near + 0.05);
      case 'adverb': return this.put(out, h, k, 'adverb', right, near + 0.1);
      case 'infinitive': return this.put(out, h, k, 'infinitive', right, this.finish(k) + near + (this.inf(v) ? 0 : 0.8), {}, INFINITIVE | OBJECT);
      case 'describing': return isCopula(v) && !h.c.alone && !k.c.pointing ? this.put(out, h, k, 'predicate', right, near + 0.05) : undefined;
      case 'clause':
        if (k.who || (k.join && k.join.every((j) => coordinates(j.word)))) return;
        if (!k.asks && !k.join && right && this.says(v)) return this.put(out, h, k, 'asked', right, 0.3, {}, OBJECT);
        if (k.asks ? knowsWhat(v) : !!k.join && k.join.some((j) => /\bthat\b/i.test(j.word.meanings.map((m) => m.gloss).join(' ')))) this.put(out, h, k, k.asks ? 'asked' : 'sub', right, near, {}, OBJECT);
        return;
    }
  }
  private pts = new Map<string, boolean>();
  private passivePt(w: Word): boolean {
    let p = this.pts.get(w.id);
    if (p === undefined) this.pts.set(w.id, (p = this.g.lang.grammar.partsOfSpeech.some((x) => x.participles?.some((d) => d.id === w.participleOf!.participleId && d.english === 'ed'))));
    return p;
  }

  private onClause(out: Part[], h: Part, k: Part, right: boolean): void {
    if (k.as !== 'clause' || !right) return;
    // one after the other: "the boy ran and the girl sang", "when the king came, …"
    const sub = (p: Part) => !!p.join?.some((j) => !coordinates(j.word));
    if (k.who || k.asks !== h.asks && !this.question && k.asks) return;
    if (h.who && !(k.join && !sub(k))) return;
    // (both halves of "who runs and sings": the second goes with the first)
    if (h.who) return k.has & SUBJECT ? undefined : this.put(out, h, k, 'next', true, 0.02);
    const shares = !(k.has & SUBJECT) && !sub(k) && !!k.join && h.has & SUBJECT && this.sharedBy(h, k) ? (isCopula(h.c.word) && isCopula(k.c.word) ? (this.saysThing(k) ? 0 : -0.4) : SHARES) : 0;
    // ("runs and sees you", where "you" may be "it" too)
    let other = 0;
    if (k.join && !sub(k) && h.has & SUBJECT) for (let x = k.kids; x; x = x.before) if (x.rel === 'subject' && this.twoPersons(x.part.c) && !this.standsFor(x.part.c, h)) other = 0.5;
    if (k.join && !sub(k) && h.has & SUBJECT && this.missesObject(k)) other = Math.max(other, 0.3);
    this.put(out, h, k, 'next', true, other + (sub(k) ? 0.05 : k.join ? 0.02 : sub(h) ? 0 : 0.5) + shares);
  }

  private person(x: Cand): number | undefined { for (const cat of this.g.lang.grammar.categories) if (x.b[cat.id]) { const n = numberPerson(cat, x.b[cat.id]).person; if (n) return n; } return undefined; }
  /** a pronoun in the subject's form that is somebody else's in another: "it" and "you" */
  private twoPersons(c: Cand): boolean {
    if (!this.g.isPronoun(c.word)) return false;
    const mine = this.person(c);
    return mine === 3 && this.w.at[this.w.order.indexOf(c.at)].some((x) => x.as === 'thing' && x.word === c.word && this.person(x) !== mine && this.fits(x.b, this.g.syn.roleMarking.subject) === undefined);
  }
  /** "he ran and saw her", where "her" looks like "she": with nothing seen, it's what was seen */
  private missesObject(k: Part): boolean {
    const { word } = k.c;
    if (!this.cased || k.has & (OBJECT | SAYS_WHAT | INFINITIVE | SOMETHING) || (word.valency !== 'transitive' && word.valency !== 'ditransitive') || isPassive(this.g.lang, word, k.c.b)) return false;
    for (let x = k.kids; x; x = x.before) if (x.rel === 'subject') return this.g.isPronoun(x.part.c.word) && !x.part.who && !x.part.asks && this.w.at[this.w.order.indexOf(x.part.c.at)].some((y) => y.word === x.part.c.word && y.as === 'thing' && this.fits(y.b, this.g.syn.roleMarking.object) === 0);
    return false;
  }
  /** "it" for a thing of its own gender */
  private standsFor(c: Cand, h: Part): boolean {
    for (let x = h.kids; x; x = x.before) if (x.rel === 'subject') return this.g.lang.grammar.categories.some((cat) => /gender/i.test(`${cat.id} ${cat.name}`) && c.b[cat.id] !== undefined && c.b[cat.id] === x.part.c.b[cat.id]);
    return false;
  }
  /** "there is a way to open the door": the way is what there is */
  private hasWay(h: Part): boolean { for (let x = h.kids; x; x = x.before) if (x.rel === 'predicate' && x.part.as === 'thing' && takesToDo(x.part.c.word)) return true; return false; }
  /** "… and the river is near": what may be the subject is no predicate */
  private saysThing(k: Part): boolean { for (let x = k.kids; x; x = x.before) if (x.rel === 'predicate' && x.part.as === 'thing') return true; return false; }
  /** "the boy ran and sang": the one before says who does it */
  private sharedBy(h: Part, k: Part): boolean {
    for (let x = h.kids; x; x = x.before) if (x.rel === 'subject') return this.agrees(k.c, x.part) < 1; else if (x.rel === 'subjectInfinitive') return true;
    return false;
  }

  /** The words that take what comes after or before them without being its main word. */
  private onSmall(out: Part[], h: Part, k: Part, right: boolean): void {
    const { syn } = this.g;
    if (h.kids || (k.by && !(h.as === 'joiner' && k.as === 'place'))) return;
    const base = { from: right ? h.from : k.from, to: right ? k.to : h.to, asideL: right ? undefined : k.asideL, asideR: right ? k.asideR : undefined };
    const gap = this.w.gap[right ? h.to : k.to] ? 1 : 0;
    const make = (p: Part) => { p.rank = undefined; p.key = this.key(p); out.push(p); };
    if (h.as === 'small') {
      if (k.as === 'clause' && k.who && !k.join) return make({ ...k, ...base, as: 'place', by: h.c, cost: h.cost + k.cost + 0.4 + gap, who: undefined, has: 0, bare: true });
      if (k.as !== 'thing' || (k.join && !k.opens)) return;
      const cases = governedCases(h.c.word);
      const off = cases.length ? Math.min(...cases.map((m) => this.fits(k.c.b, m.bundle) ?? 9)) : 0;
      const usual = syn.adposition === 'post' ? !right : right;
      const poss = !cases.length && this.cased ? 0.12 : 0;
      const owned = !cases.length && Object.keys(syn.roleMarking.possessor ?? {}).length && this.fits(k.c.b, syn.roleMarking.possessor) === 0 ? 0.3 : 0;
      make({ ...k, ...base, as: 'place', by: h.c, cost: h.cost + k.cost + (off === 9 ? 3 : off) + Math.max(poss, owned) + gap + (usual ? 0 : 1) + (this.hasNoun(k, right) ? 0.3 : 0), closed: false });
    } else if (h.as === 'than') {
      const usual = syn.adposition === 'post' ? !right : right;
      if (k.as === 'thing' && !k.join && !k.who) {
        const c = syn.comparison?.case;
        make({ ...k, ...base, as: 'standard', by: h.c, cost: h.cost + k.cost + gap * 0.3 + (usual ? 0 : 1) + (c && Object.keys(c).length && this.fits(k.c.b, c) === undefined ? 3 : 0), closed: false });
      }
      if (k.as === 'clause' && right && !k.join && !k.who) make({ ...k, ...base, join: [h.c], cost: h.cost + k.cost + 0.1 });
    } else if (h.as === 'joiner') {
      const start = syn.joinerPosition !== 'end';
      const and = coordinates(h.c.word);
      if (k.as === 'unknown' || k.as === 'joiner' || k.as === 'helper' || k.as === 'not' || k.as === 'small' || k.as === 'than' || k.as === 'verb') return;
      if (k.as === 'place' && k.by && !k.join && and && right === start) return make({ ...k, ...base, join: [h.c], cost: h.cost + k.cost + gap * 0.2 });
      if (k.join && (k.as !== 'clause' || k.join.length > 1 || !and || k.join.every((j) => coordinates(j.word)))) return;
      if (!and && k.as !== 'clause') return;
      if (right !== start && !(and && !right && k.as === 'thing' && false)) return;
      make({ ...k, ...base, join: [h.c, ...(k.join ?? [])], cost: h.cost + k.cost + gap * 0.2 + (and ? (h.from !== 0 ? 0 : this.w.at[0].some((x) => x.as === 'thing') ? 0.6 : k.as === 'clause' ? 0.06 : 0) : this.needs(h.c, k)), closed: k.as === 'thing' || k.as === 'describing' ? k.closed : true });
    }
  }
  /** a joining word that asks for a mood the verb hasn't */
  private needs(j: Cand, k: Part): number {
    const ms = j.word.meanings.filter((m) => m.clauseNeeds && Object.values(m.clauseNeeds).some((v) => v?.length));
    if (!ms.length || ms.length < j.word.meanings.length) return ms.some((m) => this.meets(m.clauseNeeds!, k)) ? -0.05 : 0;
    return ms.some((m) => this.meets(m.clauseNeeds!, k)) ? 0 : 3;
  }
  private meets(n: Record<string, string[]>, k: Part): boolean { return Object.entries(n).every(([c, vs]) => !vs?.length || k.c.b[c] === undefined || vs.includes(k.c.b[c])); }

  private one(out: Part[], h: Part, k: Part, right: boolean): void {
    if (right && h.closed) return;
    // (what has its joining word or its small word is done; "both the boy" still takes "and the girl")
    if (h.by) {
      if (h.as === 'place' && k.as === 'place' && right && !h.join && k.join?.length === 1 && coordinates(k.join[0].word)) return this.put(out, h, k, 'joined', true, 0);
      // "in the house, which …", where the small word stands between the two
      if (right && k.as === 'clause' && k.who && !k.join && !h.bare && h.by.at > h.c.at) return this.put(out, h, k, 'relative', true, this.whose(h, k));
      // "murae yer tolarup" (than the wall of the city)
      if (right && k.as === 'thing' && !k.join && this.g.syn.adposition === 'post') { const own = this.g.rule('owner')!.mark; if (own && Object.keys(own).length && this.fits(k.c.b, own) === 0) this.put(out, h, k, 'owner', true, h.as === 'standard' ? 0 : this.side.genitive + 0.1); }
      if (h.as === 'place' && k.as === 'not' && !right) this.put(out, h, k, 'not', false, 0.35, { opens: k.c });
      return;
    }
    if (h.join && !(k.join && (h.as === 'thing' || h.as === 'describing')) && h.as !== 'clause') return;
    switch (h.as) {
      case 'verb': case 'infinitive': {
        if (h.as === 'infinitive' && k.as === 'infinitive' && right && k.join?.length === 1 && coordinates(k.join[0].word)) this.put(out, h, k, 'joined', true, this.finish(k));
        return this.onVerb(out, h, k, right);
      }
      case 'thing': return this.onThing(out, h, k, right);
      case 'describing': return this.onDescribing(out, h, k, right);
      case 'adverb':
        if (k.as === 'adverb' && k.join && right) return this.put(out, h, k, 'joined', true, 0);
        if (k.as === 'adverb' && !right && !k.join && k.c.word.meanings.some((m) => DEGREE.test(m.gloss.trim()))) return this.put(out, h, k, 'adverb', false, 0);
        if (k.as === 'standard') this.put(out, h, k, 'standard', right, this.compared(h) ? 0 : 1.5);
        return;
      case 'clause': return this.onClause(out, h, k, right);
      case 'small': case 'than': case 'joiner': return this.onSmall(out, h, k, right);
    }
  }

  // ---------------------------------------------------------------- the whole

  private keep(list: Part[]): Part[] {
    const best = new Map<string, Part>();
    for (const p of list) { const had = best.get(p.key); if (!had || p.cost < had.cost) best.set(p.key, p); }
    for (const p of best.values()) if (p.rank === undefined) { const f = p.as === 'verb' || p.as === 'infinitive' ? this.finish(p) : 0; p.rank = p.cost + (f >= NEVER ? 0 : f); }
    const sorted = [...best.values()].sort((a, b) => a.rank! - b.rank!);
    const each = new Map<string, number>(), min = new Map<As, number>();
    const out: Part[] = [];
    for (const p of sorted) {
      const m = min.get(p.as) ?? p.rank!;
      min.set(p.as, m);
      if (p.rank! > m + WORSE) continue;
      const k = `${p.as}${p.c.at}`, one = `${p.as}·${p.c.id}`, n = each.get(k) ?? 0, m1 = each.get(one) ?? 0;
      const forms = p.as === 'thing' || p.as === 'describing';
      if (n >= (forms ? KEEP_FORMS : KEEP_WORD) || (!forms && m1 >= KEEP_EACH) || out.length >= KEEP) continue;
      each.set(k, n + 1);
      each.set(one, m1 + 1);
      out.push(p);
    }
    return out;
  }
  private cell(i: number, j: number): Part[] { return this.cells.get(i * 1000 + j) ?? []; }

  /** Fills the chart; gives the parts for each stretch of words. */
  run(): (i: number, j: number) => Part[] {
    const n = this.w.order.length;
    const done = (list: Part[]) => { const kept = this.keep(list); return this.keep([...kept, ...kept.filter((p) => p.as === 'verb').flatMap((p) => this.close(p) ?? [])]); };
    for (let k = 0; k < n; k++) this.cells.set(k * 1000 + k, (() => { const l = this.w.at[k].map((c) => this.leaf(c, k)); return [...l, ...l.filter((p) => p.as === 'verb').flatMap((p) => this.close(p) ?? [])]; })());
    for (let len = 2; len <= n; len++) for (let i = 0; i + len <= n; i++) {
      const j = i + len - 1;
      const found: Part[] = [];
      for (let k = i; k < j; k++) {
        const L = this.cell(i, k), R = this.cell(k + 1, j);
        if (!L.length || !R.length) continue;
        for (const l of L) for (const r of R) { this.one(found, l, r, true); this.one(found, r, l, false); }
      }
      if (found.length) this.cells.set(i * 1000 + j, done(found));
    }
    return (i, j) => this.cell(i, j);
  }
}
