/**
 * A reading as the app takes it (`CheckResult`): each word's role and gloss, what hangs on what, the clauses, the warnings.
 *
 * The warnings are still the old checker's: it's given each clause with the forms chosen here, and what it says of a word
 * counts where it ties the word to the same one.
 */
import {
  bundleLabel, coordinates, evaluate, genderOf, glossLines, governedCases, initialChangeNotes, isCopula, isTimeWord, numberPerson, primaryGloss, spell, takesToDo, wordKind,
  type CheckedClause, type CheckedToken, type CheckResult, type Choice, type OldParse, type ParseLink, type SentenceIssue, type TokenRole,
 TO_VERB,
} from '../engine';
import type { Grammar } from '../grammar/rules';
import { firstOf, tokensOf, type Read, type Reading } from './settle';
import { isPassive, type Cand, type Words } from './words';

const kid = (n: Read, rel: Read['rel']) => n.kids.find((k) => k.rel === rel);
/** what an infinitive hangs on */
const hostOf = (n: Read, k: Read): Read | undefined => (n.kids.includes(k) ? n : n.kids.map((x) => hostOf(x, k)).find(Boolean));
const SEES = /^(to )?(see|hear|watch|feel|notice|make|let|observe)$/i;
const alike = (g: Grammar, k: Read) => g.kind(k.c!.word) === 'adjective' || !!k.c!.pointing;

const compares = (g: Grammar, c: Cand) => {
  const d = g.syn.comparison?.degree;
  return (!!d && Object.keys(d).length > 0 && Object.entries(d).every(([x, v]) => c.b[x] === v)) || c.word.adverbOf?.degree === 'comparative' || c.word.meanings.some((m) => /^(more|less|better|worse|other|same|different)$/i.test(m.gloss.trim()));
};

/** One clause of the answer. */
export interface Part { read: Read; toks: number[]; roles: Map<number, TokenRole>; links: ParseLink[]; out: CheckedClause; ghost?: number }

/** The clauses with the ties inside them, by the names the old checker gives them. */
export function partsOf(g: Grammar, r: Reading, n: number): Part[] {
  // ("Boy, run!": who's called stands by itself)
  const alone = r.clauses.flatMap((c) => (c.c ? c.kids.filter((k) => k.rel === 'called') : []).map((k): Read => ({ rel: 'main', kids: [k], clause: { fragment: true } } as Read)));
  const parts = [...r.clauses, ...alone].map((read): Part => ({ read, toks: [], roles: new Map(), links: [], out: { toks: [] } }));
  const of = new Map(parts.map((p) => [p.read, p]));
  let ghosts = n;
  for (const p of parts) {
    const { read: c, roles, links } = p;
    const role = (t: number | undefined, x: TokenRole) => { if (t !== undefined) roles.set(t, x); };
    const link = (from: number | undefined, to: number | undefined, type: ParseLink['type'], more = {}) => { if (from !== undefined && to !== undefined && from !== to) links.push({ from, to, type, ...more }); };
    if (c.lent) { p.ghost = ghosts++; role(p.ghost, 'verb'); }
    const verb = c.at ?? p.ghost;
    role(c.at, 'verb');

    const joined = (k: Read, first: Read, x: TokenRole | undefined, to: number | undefined, type: ParseLink['type'] | undefined) => {
      let last = first;
      for (const j of k.kids.filter((y) => y.rel === 'joined')) {
        (j.joinAt ?? []).forEach((t) => role(t, 'joiner'));
        if (j.opensAt !== undefined) role(j.opensAt, 'joiner');
        // "through the river and to the house"
        if (j.byAt !== undefined) {
          role(j.at, 'complement'); role(j.byAt, 'adposition');
          link(j.at, j.byAt, 'adposition'); link(j.byAt, last.byAt, 'and');
          last = j;
          under(j, j);
          joined(j, j, x, j.byAt, 'adposition');
          continue;
        }
        if (x) role(j.at, x);
        if (type) link(j.at, to, type);
        if (first.c?.as === 'thing') link(j.at, last.at, 'and');
        last = j;
        under(j, first);
        joined(j, j, x, to, type);
      }
    };
    /** a thing (or what stands for one) as `x` of the word at `to` */
    const put = (k: Read, x: TokenRole | undefined, to: number | undefined, type: ParseLink['type'], hung = false) => {
      if (k.how === 'headless') {
        const who = whoOf(k.kids[0]);
        if (k.byAt !== undefined) { role(k.byAt, 'adposition'); link(who?.at, k.byAt, 'adposition'); } else if (!(k.rel === 'subject' && standsFirst(k, c))) link(who?.at, verb, 'headless');
        return;
      }
      if (k.byAt !== undefined && k.rel !== 'standard') { role(k.at, 'complement'); role(k.byAt, 'adposition'); link(k.at, k.byAt, 'adposition'); if (type === 'oblique' && hung) link(k.byAt, to, 'oblique'); } else {
        if (x) role(k.at, x);
        link(k.at, to, type);
      }
      if (k.opensAt !== undefined && !g.syn.negation?.particleWordId?.includes(k.opens ?? '·')) role(k.opensAt, 'joiner');
      under(k, k);
      // ("my boy and my girl": the second of what's said of somebody hangs on the first)
      const second = k.rel === 'predicate' && x === 'complement' && k.c?.as === 'thing' ? undefined : type;
      joined(k, k, k.byAt !== undefined ? 'complement' : x, k.byAt ?? to, k.byAt !== undefined ? 'adposition' : second);
    };
    /** what hangs on a thing or a describing word */
    const under = (h: Read, _first: Read) => {
      const pt = !!h.c?.word.participleOf, v = pt || h.c?.as === 'infinitive';
      for (const k of h.kids) switch (k.rel) {
        case 'joined': case 'relative': case 'asked': break;
        case 'describes': put(k, 'modifier', h.at, 'modifier'); break;
        case 'owner': if (h.c?.as === 'describing') put(k, 'complement', h.at, 'complement'); else put(k, 'possessor', h.at, 'possessor'); break;
        case 'beside': link(k.at, h.at, 'beside'); under(k, k); break;
        case 'standard': role(k.at, 'standard'); role(k.byAt, 'joiner'); link(k.at, h.at, 'comparison'); under(k, k); break;
        case 'adverb': under(k, k); break;
        case 'subject': put(k, 'subject', h.at, 'subject'); break;
        case 'object': put(k, 'object', h.at, 'object'); break;
        case 'infinitive': put(k, 'complement', h.at, 'complement'); break;
        case 'predicate': case 'objectComplement': said(h, k, h.at); break;
        case 'indirect': put(k, 'indirect', h.at, 'indirect'); break;
        case 'instrument': case 'agent': put(k, 'instrument', h.at, 'instrument'); break;
        case 'location': put(k, 'location', h.at, 'location'); break;
        default: put(k, undefined, h.at, k.how === 'time' ? 'time' : v || k.byAt !== undefined ? 'oblique' : 'complement', pt);
      }
    };
    /** "the king is good", "made the boy king" */
    const said = (h: Read, k: Read, at: number | undefined) => {
      const of = k.rel === 'objectComplement' ? kid(h, 'object') : kid(h, 'subject') ?? kid(h, 'subjectInfinitive') ?? (h.c?.as === 'infinitive' ? kid(c, 'object') ?? kid(c, 'subject') : undefined);
      const asks = k.c?.word?.special === 'question';
      // ("wants the boy to be good", "let him be good": it stays with "to be")
      const host = h.c?.as === 'infinitive' && h.kids.includes(of!) ? hostOf(c, h)?.c?.word : undefined;
      if (host && alike(g, k) && !asks && (TO_VERB(host) || SEES.test(primaryGloss(host).trim()))) return put(k, 'complement', at, 'complement');
      // ("wants to be good" is said of the infinitive; "says that she is good" of her)
      if (alike(g, k) && !asks && of?.at !== undefined && !(h.c?.as === 'infinitive' && !h.kids.includes(of))) put(k, 'modifier', of.at, 'modifier');
      else if (alike(g, k) && !asks && h === c) { role(k.at, 'modifier'); under(k, k); joined(k, k, 'modifier', undefined, undefined); }
      else put(k, 'complement', at, 'complement');
    };

    const be = !!c.c?.word && isCopula(c.c.word), good = c.kids.find((k) => k.rel === 'predicate' && k.c?.as === 'describing' && !k.c.word.participleOf);
    // ("there is a boy in the house")
    const there = be && !kid(c, 'subject') && !kid(c, 'subjectInfinitive') && !!(kid(c, 'location') ?? kid(c, 'place'));
    for (const k of c.kids) switch (k.rel) {
      case 'relative': case 'asked': break;
      case 'subject': put(k, 'subject', verb, 'subject'); break;
      // ("it is good that the boy came")
      case 'subjectInfinitive': if (kid(k, 'subject') && be && good) put(k, 'complement', verb, 'complement'); else put(k, 'subject', verb, 'subject'); break;
      case 'object': put(k, 'object', verb, 'object'); break;
      case 'indirect': put(k, 'indirect', verb, 'indirect'); break;
      case 'location': case 'instrument': if (k.c?.word && k.byAt === undefined && isTimeWord(k.c.word)) put(k, undefined, verb, 'time'); else put(k, k.rel, verb, k.rel); break;
      // ("happy to see": it goes with what's said of the one)
      case 'infinitive': { const way = [kid(c, 'subject'), kid(c, 'object')].find((x) => x?.c?.word && takesToDo(x.c.word)); put(k, 'complement', kid(k, 'subject') || !be ? verb : way?.c?.word && way.at! < k.at! && takesToDo(way.c.word) ? way.at : good ? good.at : verb, 'complement'); break; }
      case 'predicate': case 'objectComplement': if (there && k.c?.as === 'thing') put(k, 'subject', verb, 'subject'); else if (be && good === k && kid(c, 'subjectInfinitive') && kid(kid(c, 'subjectInfinitive')!, 'subject')) { role(k.at, 'modifier'); under(k, k); } else said(c, k, verb); break;
      case 'participial': { const s = kid(c, 'subject'); if (s?.at !== undefined) put(k, 'modifier', s.at, 'modifier'); else put(k, 'complement', verb, 'complement'); break; }
      case 'standard': {
        role(k.at, 'standard'); role(k.byAt, 'joiner');
        const words = [...c.kids, ...c.kids.flatMap((x) => x.kids)].filter((x) => x !== k && x.c?.word && !k.kids.includes(x));
        const better = words.find((x) => compares(g, x.c!)) ?? words.find((x) => x.rel === 'predicate' || x.rel === 'describes' || x.rel === 'adverb');
        link(k.at, better?.at, 'comparison');
        under(k, k);
        break;
      }
      case 'adverb': under(k, k); joined(k, k, undefined, undefined, undefined); break;
      case 'absolute': put(k, 'absolute', verb, 'absolute'); break;
      case 'called': if (c.c) break; role(k.at, 'subject'); under(k, k); joined(k, k, undefined, undefined, undefined); break;
      default: put(k, undefined, verb, k.how === 'time' || (k.c?.word && k.byAt === undefined && isTimeWord(k.c.word)) ? 'time' : 'oblique');
    }
    role(c.helperAt, 'auxiliary');
    link(c.helperAt, c.at, 'auxiliary');
    const s = c.goesOn && c.joinAt && !kid(c, 'subject') && !kid(c, 'subjectInfinitive') ? sharedSubject(c) : undefined;
    if (s) links.push({ from: s.at!, to: verb!, type: 'subject', shared: true });
    // a clause under another
    const up = c.parent && of.get(c.parent);
    // ("neither … nor …": the first only says that there's a second)
    const next = r.clauses[r.clauses.indexOf(c) + 1], pair = c.joinAt?.length === 1 && !c.goesOn && next?.rel === 'main' && next.joinAt?.length === 1 && c.clause?.joiners?.[0] !== undefined && next.clause?.joiners?.[0] === c.clause.joiners[0];
    for (const t of c.joinAt ?? []) role(t, 'joiner');
    const j = pair ? [] : c.joinAt ?? [];
    p.toks = [...new Set([...inside(c).filter((t) => (pair && c.joinAt!.includes(t)) || (!j.includes(t) && roles.get(t) !== 'joiner')), ...(p.ghost !== undefined ? [p.ghost] : [])])].sort((a, b) => a - b);
    p.out = { toks: p.toks, ...(j.length ? { joiner: j[j.length - 1] } : {}), ...(j.length > 1 ? { lead: j[0] } : {}) };
    if (j.length && verb !== undefined && (c.rel === 'main' || c.goesOn)) link(verb, j[j.length - 1], 'clause');
    if (up && c.rel === 'relative' && up.read.kids.some((k) => k.kids.includes(c) && standsFirst(k, up.read))) {
      // ("who comes is good": two clauses, side by side)
    } else if (up && c.rel === 'relative') {
      const who = c.goesOn ? whoOf(c.goesOn) : whoOf(c);
      p.out = { ...p.out, kind: 'relative', ...(who?.at !== undefined ? { head: who.at } : {}), parent: parts.indexOf(up) };
      const noun = holder(c.parent!, c);
      if (!c.goesOn && noun?.at !== undefined) links.push({ from: who!.at!, to: noun.at, type: 'relative' });
    } else if (up && c.rel === 'asked') {
      const q = c.clause!.asks ? asker(c) : undefined;
      const over = holder(c.parent!, c);
      p.out = { ...p.out, ...(q?.at !== undefined ? { kind: 'question', head: q.at } : {}), parent: parts.indexOf(up) };
      link(verb, over?.at, 'complement');
    }
    const ph = c.kids.find((k) => k.rel === 'participial');
    if (ph) p.out.phrase = inside(ph).sort((a, b) => a - b);
  }
  // in the order of the text
  const start = (p: Part) => Math.min(...p.toks.filter((t) => t < n), p.out.joiner ?? Infinity), before = [...parts];
  parts.sort((a, b) => start(a) - start(b));
  for (const p of parts) if (p.out.parent !== undefined) p.out.parent = parts.indexOf(before[p.out.parent]);
  return parts;
}
/** "who comes is good", said without "he": the clause that stands for the subject, before the verb */
const standsFirst = (k: Read, c: Read) => k.how === 'headless' && k.rel === 'subject' && k.byAt === undefined && c.kids.includes(k) && c.at !== undefined && Math.min(...tokensOf(k)) < Math.min(...inside(c));
const whoOf = (c: Read): Read | undefined => find(c, (x) => x.c?.word?.special === 'relative');
const asker = (c: Read): Read | undefined => find(c, (x) => x.c?.word?.special === 'question') ?? c.kids.find((x) => x.rel === 'adverb' && x.at === firstOf(c));
function find(n: Read, is: (x: Read) => boolean): Read | undefined {
  if (is(n)) return n;
  for (const k of n.kids) if (k.rel !== 'relative' && k.rel !== 'asked') { const x = find(k, is); if (x) return x; }
  return undefined;
}
/** the word a clause hangs on */
function holder(n: Read, c: Read): Read | undefined {
  let first = c;
  while (first.goesOn) first = first.goesOn;
  const look = (x: Read): Read | undefined => { if (x.kids.includes(first)) return x; for (const k of x.kids) { const y = look(k); if (y) return y; } return undefined; };
  return look(n);
}
function sharedSubject(c: Read): Read | undefined {
  for (let x: Read | undefined = c.goesOn; x; x = x.goesOn) { const s = kid(x, 'subject') ?? kid(x, 'subjectInfinitive'); if (s) return s.at === undefined ? undefined : s; }
  return undefined;
}
/** a clause's own tokens, without those of the clauses that hang on it */
function inside(c: Read): number[] {
  const strip = (n: Read): Read => ({ ...n, kids: n.kids.filter((k) => k.rel !== 'relative' && k.rel !== 'asked' && !(n === c && c.c && k.rel === 'called')).map(strip) });
  return tokensOf(strip(c));
}

const SAME: Record<string, string> = { location: 'where', instrument: 'where', oblique: 'where', agent: 'where', time: 'where', indirect: 'where', adposition: 'where' };
/** What each word hangs on and how, to compare two answers with; the lesser differences ("to" a place or a person) left out. */
export function tiesOf(r: Pick<CheckResult, 'links' | 'tokens' | 'clauses'>): Map<number, string> {
  const out = new Map<number, string>();
  for (const l of r.links) {
    if (l.shared || l.type === 'clause' || l.type === 'and' || l.type === 'auxiliary' || l.type === 'beside' || l.type === 'headless') continue;
    if (l.type === 'relative') { out.set(-1 - l.from, `${l.to} relative`); continue; }
    if (out.has(l.from)) continue;
    let { to } = l;
    if (l.type === 'adposition') {
      const up = r.links.find((x) => x.from === l.to && x.type === 'oblique');
      to = up?.to ?? r.clauses.find((c) => c.toks.includes(l.from))?.toks.find((k) => r.tokens[k]?.role === 'verb') ?? -1;
    }
    out.set(l.from, l.type === 'comparison' ? 'than' : `${to} ${SAME[l.type] ?? l.type}`);
  }
  return out;
}

const choiceOf = (g: Grammar, c: Cand): Choice => {
  const word = g.word(c.entry.wordId)!;
  return { tok: c.at, entry: c.entry, word, kind: c.as === 'small' ? 'adposition' : wordKind(g.syn, word), bundle: c.entry.bundle ?? {} };
};

/** the words between two quotation marks */
export interface Quote { toks: Set<number>; marks: { open: string; close: string; punct: string } }

/** The whole answer for one reading. `old`: the old checker's own, for what it says of the sentence's marks. */
export function answerOf(g: Grammar, w: Words, r: Reading, all: Reading[], old: CheckResult, choices: Record<number, number>, quotes: Quote[] = []): CheckResult {
  const { lang, syn, ctx } = g, { toks } = w;
  const parts = partsOf(g, r, toks.length);
  for (const p of parts) {
    const q = quotes.findIndex((x) => p.toks.some((t) => x.toks.has(t)));
    if (q < 0) continue;
    const last = Math.max(...p.toks.filter((t) => t < toks.length));
    const more = quotes[q].toks.has(last + 1) && /[.!?]+/.exec(toks[last].trail);
    p.out = { ...p.out, ...(p.out.kind ? {} : { kind: 'quote' as const }), ...(more ? { end: more[0] } : {}), marks: quotes[q].marks, span: q };
  }
  parts.forEach((p, k) => { const last = Math.max(...p.toks.filter((t) => t < toks.length)); if (!p.out.kind && k < parts.length - 1 && toks[last]?.trail.includes(':')) p.out.colon = true; });
  const issues: SentenceIssue[] = old.issues.filter((x) => x.kind === 'unknown-word');
  const links: ParseLink[] = [], meanings = new Map<number, number>();
  const tokens: CheckedToken[] = toks.map((t) => ({ text: t.text, readings: t.readings.length, ...(t.clitic ? { clitic: t.clitic } : {}) }));
  const parses = new Map<Part, OldParse>();
  const inOrder = [...parts].sort((a, b) => Number(!!a.read.goesOn) - Number(!!b.read.goesOn));
  for (const p of inOrder) {
    const p0 = p.read.goesOn && parts.find((x) => x.read === p.read.goesOn);
    parses.set(p, warningsOf(g, w, r, p, p0, parts.length === 1, old));
  }
  for (const p of parts) {
    const e = parses.get(p)!;
    issues.push(...e.issues);
    links.push(...e.links);
    for (const [t, m] of e.meanings) meanings.set(t, m);
    for (const [t, x] of e.roles) if (t < toks.length) tokens[t].role = x;
    if (p.ghost !== undefined) {
      const v = p.read.lent!.c!, gl = glossLines(lang, toks[v.at], v.entry, g.word(v.entry.wordId)!);
      tokens[p.ghost] = { text: '', readings: 0, repeats: v.at, role: 'verb', wordId: v.entry.wordId, kind: 'verb', morphs: '', gloss: gl.gloss, bundle: v.entry.bundle ?? {} };
    }
    // a relative word agrees with its noun
    const rel = p.links.find((l) => l.type === 'relative');
    if (rel) issues.push(...agrees(g, r.cands.get(rel.from), r.cands.get(rel.to)));
    const and = p.out.joiner !== undefined && p !== parts[0] && coordinates(r.cands.get(p.out.joiner)!.word);
    if (!p.read.c && !p.read.lent && !and && p.toks.length && old.ended && !p.read.kids.some((k) => k.rel === 'called') && parts.length > 1 && (syn.copulaDrop ?? 'never') === 'never' && !(old.exclaim && p.toks.length <= 2))
      issues.push({ severity: 'warning', token: p.toks[0], message: `No verb in “${p.toks.map((k) => toks[k].text).join(' ')}”.` });
  }
  if (parts.length === 1 && !parts[0].read.c) issues.push(...old.issues.filter((x) => x.message.startsWith('No verb in')));
  const gloss: string[] = [];
  toks.forEach((t, i) => {
    if (!t.text) return;
    const c = r.cands.get(i);
    const entry = c?.entry ?? (w.asks === i ? t.readings.find((e) => e.wordId === syn.question?.particleWordId) : undefined) ?? t.readings[0];
    const word = entry && g.word(entry.wordId), m = meanings.get(i);
    const gl = glossLines(lang, t, entry, word, m !== undefined ? word?.meanings[m]?.gloss : undefined);
    Object.assign(tokens[i], { wordId: word?.id, kind: word ? wordKind(syn, word) : undefined, morphs: gl.morphs, gloss: gl.gloss, bundle: entry?.bundle });
    const sense = Math.floor((choices[-(i + 1)] ?? 0) / 1000);
    if (sense > 0) tokens[i].sense = sense;
    if (entry) tokens[i].reading = Math.max(0, t.readings.indexOf(entry));
    gloss.push(gl.gloss);
  });
  // the same with another form of a word ("es": me, you or it)
  const shape = shapeOf(g, r, toks.length);
  const pers = new Set(lang.grammar.categories.filter((x) => x.values.some((v) => numberPerson(x, v.id).person)).map((x) => x.id));
  const twins = all.filter((x) => x !== r && x.cost < r.cost + 0.06 && shapeOf(g, x, toks.length) === shape);
  toks.forEach((t, i) => {
    const c = r.cands.get(i);
    if (!c?.entry || choices[-(i + 1)] !== undefined) return;
    const others = [...(c.also ?? []), ...twins.flatMap((x) => { const y = x.cands.get(i); return y?.entry && y.entry !== c.entry ? [y, ...(y.also ?? [])] : []; })].map((x) => x.entry);
    // (a verb it's the subject of tells who it is; an infinitive doesn't)
    if (g.isPronoun(c.word) && (tokens[i].role !== 'subject' || links.some((l) => l.from === i && l.type === 'subject' && r.cands.get(l.to)?.as === 'infinitive'))) for (const y of w.at[w.order.indexOf(i)]) if (y.word === c.word && y.as === c.as && Object.entries(y.b).some(([x, v]) => pers.has(x) && c.b[x] !== v) && Object.entries(y.b).every(([x, v]) => pers.has(x) || /gender/i.test(x) || lang.grammar.categories.find((z) => z.id === x)?.values.some((z) => genderOf(lang.grammar.categories.find((q) => q.id === x)!, z.id)) || c.b[x] === v)) others.push(y.entry, ...(y.also ?? []).map((x) => x.entry));
    const list = [...new Set(others)].filter((e) => e !== c.entry);
    if (list.length) tokens[i].alternatives = list.map((e) => ({ wordId: e.wordId, bundle: e.bundle ?? {}, label: `${primaryGloss(ctx.byId.get(e.wordId)!)} ${bundleLabel(lang, e.bundle ?? {})}`.trim(), reading: t.readings.indexOf(e) }));
  });
  const { question, exclaim, ended } = old;
  const out: CheckResult = {
    ok: !issues.some((x) => x.severity === 'error'), tokens, issues, gloss: gloss.join(' '), links, ambiguities: [], clauses: parts.map((p) => p.out),
    ...(question ? { question } : {}), ...(exclaim ? { exclaim } : {}), ...(ended ? { ended } : {}),
  };
  return initialChangeNotes(lang, out);
}

/** How a reading is told from another: who does what, whatever the forms. */
export function shapeOf(g: Grammar, r: Reading, n: number, only?: number): string {
  const all = partsOf(g, r, n), parts = only === undefined ? all : [all[only]];
  return `${parts.flatMap((p) => [...p.roles].map(([t, x]) => `${t}:${x}`)).sort().join(',')}|${parts.flatMap((p) => p.links.map((l) => `${l.from}>${l.to}:${l.type}`)).sort().join(',')}|${[...r.cands].filter(([t]) => only === undefined || parts[0].toks.includes(t)).map(([t, c]) => `${t}${c.word?.id}`).sort().join(',')}`;
}

/** What the old checker says of one clause with these forms: all of it where it ties the words alike, else what still holds. */
function warningsOf(g: Grammar, w: Words, r: Reading, p: Part, before: Part | undefined, whole: boolean, old: CheckResult): OldParse {
  const mine: OldParse = { issues: [], roles: p.roles, links: p.links, score: 0, hard: 0, meanings: new Map() };
  const c = p.read;
  if (!c.c || p.ghost !== undefined) return mine;
  const ch = p.toks.map((t) => r.cands.get(t)).filter((x): x is Cand => !!x?.entry).map((x) => choiceOf(g, x));
  if (!ch.length) return mine;
  const at = (n: Read | undefined) => { const x = n?.at !== undefined ? r.cands.get(n.at) : undefined; return x && choiceOf(g, x); };
  const joiner = p.out.joiner !== undefined ? r.cands.get(p.out.joiner) : undefined;
  const coord = new Map<number, number>(), beside = new Map<number, number>(), asNoun = new Set<number>(), notAnd = new Set<number>();
  for (const l of p.links) { if (l.type === 'and') coord.set(l.from, l.to); if (l.type === 'beside') beside.set(l.from, l.to); }
  let halves: number[][] | undefined;
  const walk = (n: Read) => {
    for (const k of n.kids) {
      if (k.rel === 'relative' || k.rel === 'asked') continue;
      if (k.rel === 'joined' && k.at !== undefined) {
        if (k.joinAs !== 'and') notAnd.add(k.at);
        if (n.c?.as === 'thing' && n.c.alone) asNoun.add(n.at!);
        if (k.c?.as === 'thing' && k.c.alone) asNoun.add(k.at);
        if (k.c?.as === 'infinitive' && k.joinAt?.length) { const cut = k.joinAt[0]; halves = (halves ?? [p.toks]).flatMap((h) => { const a = h.filter((t) => t < cut), b = h.filter((t) => t > cut); return a.length && b.length ? [a, b] : [h]; }); }
      }
      walk(k);
    }
  };
  walk(c);
  const s = before && sharedSubject(c), o = before && kid(before.read, 'object');
  let e: OldParse;
  try {
    e = evaluate(g.lang, g.syn, g.ctx, ch, joiner ? { tok: joiner.at, word: g.word(joiner.entry.wordId)!, text: w.toks[joiner.at].text } : undefined, {
      coord, beside, notAnd, whole, ...(asNoun.size ? { asNoun } : {}), ...(halves ? { halves } : {}), ...(p.out.phrase ? { phrase: p.out.phrase } : {}),
      quoteObject: !p.out.marks && [Math.min(...p.toks) - 1, Math.max(...p.toks) + 1].some((t) => old.clauses.some((x) => x.kind === 'quote' && x.toks.includes(t))), asksInside: p.out.kind === 'question', relative: p.out.kind === 'relative', question: c.rel === 'main' && !!old.question, exclaim: !!old.exclaim,
      ...(joiner && coordinates(g.word(joiner.entry.wordId)!) && (s || o) ? { shared: { subject: at(s), object: at(o) } } : {}),
    });
  } catch { return mine; }
  const inAll = (links: ParseLink[], roles: Map<number, TokenRole>) => tiesOf({ links, clauses: [{ toks: p.toks }], tokens: w.toks.map((t, i) => ({ text: t.text, readings: 1, role: roles.get(i), kind: undefined })) });
  const a = inAll(p.links, p.roles), b = inAll(e.links, e.roles);
  const own = [...a].filter(([t]) => t >= 0 && p.toks.includes(t)), differ = new Set<number>();
  for (const [t, x] of own) if (b.get(t) !== x) { differ.add(t); differ.add(parseInt(x, 10)); }
  for (const [t, x] of b) if (t >= 0 && a.get(t) !== x) { differ.add(t); differ.add(parseInt(x, 10)); }
  // ("like the god running through the house": the old way sees no noun beside "like", the tree has it, in the right form)
  const hasNoun = (t: number) => p.links.some((l) => {
    const a = r.cands.get(t), n = r.cands.get(l.from);
    if (l.to !== t || l.type !== 'adposition' || !a || !n) return false;
    const cases = governedCases(a.word);
    return !cases.length || cases.some((m) => Object.entries(m.bundle).every(([k, v]) => n.b[k] === undefined || n.b[k] === v));
  });
  // ("it is said that he is old": "it" is only what the rest is told of, not what's said)
  const itIs = (x: SentenceIssue) => x.kind === 'meaning' && c.kids.some((k) => k.rel === 'subject' && k.at === x.token && !!k.c && g.isPronoun(k.c.word) && !k.c.pointing) && c.kids.some((k) => k.rel === 'infinitive' || k.rel === 'asked') && isPassive(g.lang, c.c!.word, c.c!.b);
  e = { ...e, issues: e.issues.filter((x) => !(/ has no noun\b/.test(x.message) && hasNoun(x.token)) && !itIs(x)) };
  if (!differ.size) {
    // (what ties this clause to another is only known here)
    const outer = p.links.filter((l) => !e.links.some((x) => x.from === l.from && x.to === l.to) && (l.type === 'relative' || l.type === 'clause' || l.type === 'headless' || l.shared || !p.toks.includes(l.to)));
    const roles = new Map([...e.roles]);
    for (const [t, x] of p.roles) if (!roles.has(t)) roles.set(t, x);
    const said = c.kids.some((k) => k.how === 'headless' || k.rel === 'asked');
    return { ...e, roles, links: [...e.links, ...outer], issues: e.issues.filter((x) => !(said && /usually takes an object/.test(x.message)) && !(p.out.phrase && x.kind === 'order')) };
  }
  return { ...mine, meanings: new Map([...e.meanings].filter(([t]) => !differ.has(t))), issues: e.issues.filter((x) => x.severity !== 'note' && x.kind !== 'order' && x.token >= 0 && !differ.has(x.token)) };
}

function agrees(g: Grammar, who: Cand | undefined, noun: Cand | undefined): SentenceIssue[] {
  if (!who || !noun) return [];
  const cases = new Set(Object.values(g.syn.roleMarking).flatMap((m) => Object.keys(m ?? {})));
  const off = (x: Cand) => Object.keys(x.b).filter((c) => !cases.has(c) && noun.b[c] !== undefined && noun.b[c] !== x.b[c]);
  if ([who, ...(who.also ?? [])].some((x) => !off(x).length)) return [];
  const cats = off(who), name = (c: string) => g.lang.grammar.categories.find((x) => x.id === c)?.name.toLowerCase() ?? c;
  const fixed = g.inflect(who.word, { ...who.entry.bundle, ...Object.fromEntries(cats.map((c) => [c, noun.b[c]])) });
  return [{ severity: 'error', token: who.at, message: `“${textOf(g, who)}” refers to “${textOf(g, noun)}”, so it agrees with it in ${cats.map(name).join(' and ')}; its case comes from its own clause.`, suggestion: spellOf(g, fixed.ipa) }];
}
const spellOf = (g: Grammar, ipa: string) => spell(ipa, g.lang.orthography);
const textOf = (g: Grammar, c: Cand) => spellOf(g, c.entry.ipa);

