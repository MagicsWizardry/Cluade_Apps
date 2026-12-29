/**
 * What a paragraph says, and which of a sentence's close readings it makes the likelier one.
 *
 * The checker (syntax.ts) works out every reading by the grammar and keeps the ones that come close. Here the paragraph
 * chooses among them: who is speaking, who is spoken to, what was just mentioned. The points are always smaller than one
 * grammar warning, so a reading with worse grammar never wins, and with nothing to go by the grammar's own choice stays.
 */
import { genderOf, valueMeans } from './casemeaning';
import { sentenceContext } from './morphology';
import { addressesSomebody, isNeuter, isThing, numberPerson, pronounPos, withForm, type CheckResult, type CheckedToken } from './syntax';
import type { Bundle, ID, LanguageDoc } from './types';

type Person = 1 | 2 | 3;
/** something mentioned, that "he", "she" or "it" can stand for */
interface Mention { gender?: 'm' | 'f' | 'n'; plural?: boolean }
/** what is known around a sentence; `later` is what only the sentences after it say */
export interface Said {
  /** somebody says "I" */
  speaker?: boolean | 'later';
  /** somebody is spoken to */
  addressed?: boolean | 'later';
  /** a neuter thing in the singular was just named, that "it" can stand for */
  thing?: boolean;
  /** what the paragraph has named so far; undefined for a sentence on its own */
  named?: Mention[];
  /** who the sentence just before is about, when that's one person or thing it names */
  about?: Mention;
}

const LEAVE = 0.05;

function features(lang: LanguageDoc, b: Bundle | undefined): { person?: Person; plural?: boolean; gender?: 'm' | 'f' | 'n' } {
  const out: { person?: Person; plural?: boolean; gender?: 'm' | 'f' | 'n' } = {};
  for (const [c, x] of Object.entries(b ?? {})) {
    const cat = lang.grammar.categories.find((y) => y.id === c);
    if (!cat) continue;
    const np = numberPerson(cat, x);
    out.person ??= np.person;
    out.plural ??= np.plural;
    out.gender ??= genderOf(cat, x);
  }
  return out;
}

/** is this word in the middle of a quotation? What "I" and "you" are there is another matter than around it. */
const inQuote = (r: CheckResult, i: number) => r.clauses.some((c) => c.kind === 'quote' && c.toks.includes(i));

/** the person a word is, when it can't be another one here ("es" = me, you or it says nothing by itself) */
function settledPerson(lang: LanguageDoc, t: CheckedToken, pron: Set<ID>): Person | undefined {
  const w = t.wordId ? sentenceContext(lang).byId.get(t.wordId) : undefined;
  if (!w || (t.role !== 'verb' && !pron.has(w.posId))) return undefined;
  const p = features(lang, t.bundle).person;
  return p && t.alternatives?.some((a) => a.wordId !== t.wordId || features(lang, a.bundle).person !== p) ? undefined : p;
}

const pronounIds = (lang: LanguageDoc) => new Set(pronounPos(lang).map((p) => p.id));

/** What one sentence tells the ones around it: inside its quotations, and outside them. */
export interface Tells { plain: { speaker: boolean; addressed: boolean }; quote: { speaker: boolean; addressed: boolean }; thing: boolean; named: Mention[]; about?: Mention; /** who says its quotation, when a noun names them */ by?: ID }
/** the people and things these words name */
function mentionsIn(lang: LanguageDoc, toks: CheckedToken[], pron: Set<ID>): Mention[] {
  const ctx = sentenceContext(lang);
  return toks.flatMap((t) => {
    const w = t.wordId ? ctx.byId.get(t.wordId) : undefined;
    if (!w || t.kind !== 'noun' || w.special) return [];
    const f = features(lang, { ...w.fixed, ...t.bundle });
    return !pron.has(w.posId) || f.person === 3 ? [{ gender: f.gender, plural: f.plural }] : [];
  });
}
const toldBy = new WeakMap<CheckResult, Tells>();
export function tells(lang: LanguageDoc, r: CheckResult): Tells {
  let t = toldBy.get(r);
  if (!t) toldBy.set(r, (t = tellsOf(lang, r)));
  return t;
}
function tellsOf(lang: LanguageDoc, r: CheckResult): Tells {
  const pron = pronounIds(lang), ctx = sentenceContext(lang);
  const side = (q: boolean) => {
    const at = r.tokens.map((t, i) => (inQuote(r, i) === q ? t : { text: '', readings: 0 }));
    return { speaker: at.some((t) => t.text && settledPerson(lang, t, pron) === 1), addressed: addressesSomebody(lang, { ...r, tokens: at }) };
  };
  const named = mentionsIn(lang, r.tokens, pron);
  const main = [...r.clauses].reverse().find((c) => !c.kind && c.toks.some((k) => r.tokens[k].role === 'subject'));
  const s = main?.toks.filter((k) => r.tokens[k].role === 'subject') ?? [];
  const f = s.length === 1 && !r.links.some((l) => l.type === 'and' && (l.from === s[0] || l.to === s[0])) ? features(lang, { ...ctx.byId.get(r.tokens[s[0]].wordId ?? '')?.fixed, ...r.tokens[s[0]].bundle }) : undefined;
  const about = f && !f.plural && (f.person ?? 3) === 3 ? { gender: f.gender, plural: f.plural } : undefined;
  const teller = s.length === 1 && r.clauses.some((c) => c.kind === 'quote') ? ctx.byId.get(r.tokens[s[0]].wordId ?? '') : undefined;
  const by = teller && !pron.has(teller.posId) && !teller.special ? teller.id : undefined;
  return { ...(about ? { about } : {}), ...(by ? { by } : {}), plain: side(false), quote: side(true), thing: r.tokens.some((t) => isThing(lang, t)), named };
}

/** What a sentence knows from the ones before it in its paragraph, and from the one or two after it. */
export function saidAround(r: CheckResult, before: Tells[], after: Tells[]): Said {
  // a sentence that is all quotation goes on from the quotations; any other from what is said around them
  const own = r.clauses.filter((c) => c.toks.length);
  const side = own.length > 0 && own.every((c) => c.kind === 'quote') ? 'quote' : 'plain';
  // "“E kakt,” kor dikat. “Kor es lart,” tir dikat. “Tir es mort.”": a quotation goes on with the one who spoke last, and
  // what another said before is no longer theirs
  const same = new Set<Tells>([...before, ...after]);
  if (side === 'quote') {
    const now = before.reduce<ID | undefined>((x, b) => b.by ?? x, undefined);
    let who: ID | undefined;
    if (now) for (const b of [...before, ...after]) {
      if (b === after[0]) who = now;
      who = b.by ?? who;
      if (who && who !== now) same.delete(b);
    }
  }
  const has = (k: 'speaker' | 'addressed') => (before.some((b) => same.has(b) && b[side][k]) ? true : after.some((a) => same.has(a) && a[side][k]) ? ('later' as const) : undefined);
  return { speaker: has('speaker'), addressed: has('addressed'), thing: before.at(-1)?.thing, about: before.at(-1)?.about, named: [...new Map(before.flatMap((b) => b.named).map((m) => [`${m.gender}|${m.plural}`, m])).values()] };
}

/** Who a verb says does it. A command is said to "you", unless its form can only be "let us …" or "let him …". */
function doerOf(lang: LanguageDoc, v: CheckedToken): Person | undefined {
  const p = features(lang, v.bundle).person;
  const command = Object.entries(v.bundle ?? {}).some(([c, x]) => { const cat = lang.grammar.categories.find((y) => y.id === c); return !!cat && valueMeans(cat, x) === 'imperative'; });
  return command && (!p || v.alternatives?.some((a) => a.wordId === v.wordId && features(lang, a.bundle).person === 2)) ? 2 : p;
}

/** How well "me", "you" or "it" goes with what was said, for a pronoun that isn't its verb's subject. `doer`: who its verb says does it. */
function personFits(p: Person | undefined, doer: Person | undefined, s: Said): number {
  // ("I see me", "praise you!": who does it is somebody else)
  if (p === 1) return doer === 1 ? -0.7 : s.speaker === true ? 0.3 : s.speaker || doer === 2 ? 0.15 : 0;
  if (p === 2) return doer === 2 ? -0.7 : s.addressed === true ? 0.6 : s.addressed ? 0.2 : 0.1;
  if (p === 3) return s.thing ? 0.4 : 0;
  return 0;
}

/** Settle a sentence's open words and clauses by what is said around it. `reread` reads it again with other shapes of its clauses. */
export function chooseReadings(lang: LanguageDoc, r0: CheckResult, said: Said, picked: Record<number, number>, reread: (wanted: Map<number, string>) => CheckResult): CheckResult {
  const pron = pronounIds(lang), ctx = sentenceContext(lang);
  const isPron = (id: ID | undefined) => !!id && pron.has(ctx.byId.get(id)?.posId ?? '');
  let r = r0;
  // "The boy came. Es lart.": "it" as the one who praises, where nothing it could be was named, is less likely than "me" or "you"
  // (only right after a sentence about somebody else, who can be the one who does it)
  const wanted = new Map<number, string>();
  // (again after each change: "He loves you and praises you", where the second half shares what the first one got)
  for (let more = !!said.about && said.about.gender !== 'n' && !!said.named?.length, turn = 0; more && r.near && turn < 4; turn++) {
    // (what the sentence itself names before this clause counts too: "The house is good and it runs")
    const earlier = (at: number) => { const first = Math.min(...(r.clauses[at]?.toks ?? [0])); return mentionsIn(lang, r.tokens.slice(0, first), pron); };
    const fits = (words: { wordId: ID; bundle: Bundle; role?: string }[], named: Mention[]) => words.reduce((t, w) => {
      if (w.role !== 'subject' || !isPron(w.wordId) || ctx.byId.get(w.wordId)?.special) return t;
      const f = features(lang, w.bundle);
      return f.person === 3 && f.gender && !named.some((m) => (m.gender ?? f.gender) === f.gender && (m.plural ?? f.plural) === f.plural) ? t - (turn ? 0.5 : 0.3) : t;
    }, 0);
    more = false;
    for (const n of r.near) {
      const now = n.list[n.chosen];
      if (!now) continue;
      const named = [...said.named!, ...earlier(n.clause)];
      const worth = (x: (typeof n.list)[number]) => fits(x.words, named) - x.score;
      const top = n.list.reduce((a, b) => (worth(b) > worth(a) + 1e-9 ? b : a), now);
      if (worth(top) <= worth(now) + LEAVE || wanted.has(n.clause)) continue;
      wanted.set(n.clause, top.shape);
      more = true;
      break;
    }
    if (more) r = reread(new Map(wanted));
  }
  // "es" (me, you or it) beside a verb: the one that fits best; the rest are in the menu
  r.tokens.forEach((_, i) => {
    const t = r.tokens[i];
    if (!t.alternatives?.length || !isPron(t.wordId) || picked[-(i + 1)] !== undefined || t.role === 'subject') return;
    const all = [{ wordId: t.wordId!, bundle: t.bundle ?? {}, reading: t.reading ?? 0 }, ...t.alternatives].filter((a) => a.wordId === t.wordId);
    const personOf = (b: Bundle) => features(lang, b).person;
    if (new Set(all.map((a) => personOf(a.bundle))).size < 2) return;
    const clause = r.clauses.find((c) => c.toks.includes(i));
    const vt = clause?.toks.find((k) => r.tokens[k].role === 'verb');
    const doer = vt === undefined ? undefined : doerOf(lang, r.tokens[vt]);
    // what the sentence itself says elsewhere counts too, on the same side of any quotation marks
    const q = inQuote(r, i);
    const mine = r.tokens.map((x, k) => (inQuote(r, k) === q ? x : { text: '', readings: 0 }));
    const here: Said = {
      speaker: said.speaker === true || mine.some((x, k) => !clause?.toks.includes(k) && settledPerson(lang, x, pron) === 1) || said.speaker,
      addressed: said.addressed === true || addressesSomebody(lang, { ...r, tokens: mine }) || said.addressed,
      thing: said.thing || r.tokens.some((x, k) => k < i && !clause?.toks.includes(k) && isThing(lang, x)),
    };
    const best = all.reduce((a, b) => (personFits(personOf(b.bundle), doer, here) > personFits(personOf(a.bundle), doer, here) + 1e-9 ? b : a));
    const want = personOf(best.bundle);
    if (want === personOf(t.bundle ?? {})) return;
    const pick = (want === 3 && all.find((a) => personOf(a.bundle) === 3 && isNeuter(lang, a.bundle))) || best;
    r = withForm(lang, r, i, pick.reading, pick.wordId);
  });
  return r;
}
