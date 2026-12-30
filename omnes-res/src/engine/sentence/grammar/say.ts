/** Says a tree in the language: every word gets its form and its place from the rules (rules.ts). */
import {
  bundleLabel, bundleWants, fixedValues, genderOf, glossLines, helperCell, helperFormFor, infinitiveBundle, initialChangeFor, isCopula, participleDef,
  posCategories, primaryGloss, reduceBundle, spell, spellWord, type BuiltWord, type ID, type Word,
  TO_VERB,
} from '../engine';
import type { Grammar, Rule } from './rules';
import { kid, kids, walk, type Bundle, type JoinAs, type Node } from './tree';

/** A word as said, or a clause of its own in the middle of another ("the boy, who ran, …"). */
export interface Said extends BuiltWord {
  /** the part of the tree it comes from */
  from: Node;
  /** a whole clause set in here: its words; `commas`: set off by them */
  aside?: { words: Said[]; commas: boolean };
}
export interface SaidClause {
  /** the words that join it to the one before */
  lead: Said[];
  /** what goes before it, each set off by a comma */
  before: Said[][];
  words: Said[];
  errors: string[];
  /** its verb was left out, as asked */
  silent?: boolean;
}

export const isWord = (x: Said) => !x.aside;
const has = (b?: Bundle): b is Bundle => !!b && Object.keys(b).length > 0;

export function sayClause(g: Grammar, n: Node): SaidClause {
  const { lang, syn, ctx } = g;
  const errors: string[] = [];
  const get = (id: ID | undefined): Word | undefined => { const w = g.word(id); if (id && !w) errors.push(`No word with id ${id}`); return w; };
  const posOf = (w: Word) => lang.grammar.partsOfSpeech.find((p) => p.id === w.posId);

  const form = (from: Node, w: Word, bundle: Bundle, role: BuiltWord['role'], meaning?: number): Said => {
    const b = g.complete(w, bundle);
    const f = g.inflect(w, b);
    if (f.missing) errors.push(`“${spell(w.lemma, lang.orthography)}” (${primaryGloss(w)}) has no ${bundleLabel(lang, b, 'name') || 'such'} form${f.gap ? `: ${f.gap}` : '.'}`);
    const spelling = spellWord(lang, w, f.ipa);
    const gl = glossLines(lang, { text: spelling, trail: '', ipa: f.ipa, readings: [], unknownChars: [] }, { wordId: w.id, ipa: f.ipa, bundle: b, key: '', morphemes: f.morphemes }, w, meaning !== undefined ? w.meanings[meaning]?.gloss : undefined);
    return { from, wordId: w.id, ipa: f.ipa, spelling, bundle: b, role, morphs: gl.morphs, gloss: gl.gloss };
  };
  const small = (from: Node, id: ID | undefined, role: BuiltWord['role'] = 'particle', meaning?: number): Said[] => { const w = get(id); return w ? [form(from, w, {}, role, meaning)] : []; };
  const aside = (from: Node, words: Said[], commas: boolean): Said => ({ from, wordId: '', ipa: '', spelling: '', bundle: {}, role: 'particle', morphs: '', gloss: '', aside: { words, commas } });
  /** the values of what it belongs to, in the categories the word has */
  const agreeing = (w: Word, head: Bundle, own?: Bundle): Bundle => ({ ...own, ...Object.fromEntries(posCategories(lang, posOf(w)).filter((c) => head[c.id]).map((c) => [c.id, head[c.id]])) });
  const allOf = (w: Word, b: Bundle) => ({ ...fixedValues(lang, w, ctx), ...b });
  /** "-que": written onto the word it goes before */
  const onto = (first: Said, j: Said): Said => ({ ...first, spelling: first.spelling + j.spelling, ipa: first.ipa + j.ipa, morphs: `${first.morphs}=${j.morphs}`, gloss: `${first.gloss}=${j.gloss}` });
  const joinedTo = (k: Node, words: Said[]): Said[] => {
    if (!words.length || !k.join) return words;
    const [j] = small(k, k.join);
    if (!j) return words;
    return g.word(k.join)?.clitic === 'before' ? [onto(words[0], j), ...words.slice(1)] : [j, ...words];
  };
  /** a clause inside this one: its words, and what's wrong with it is wrong with this one */
  const inner = (k: Node): Said[] => { const c = sayClause(g, k); errors.push(...c.errors); return words(c); };
  const last = g.verbLast(n);
  const adjectiveSide = n.clause?.adjective ?? syn.adjective;
  const participleSide = n.clause?.participle ?? syn.participle ?? adjectiveSide;
  const ownerSide = n.clause?.genitive ?? syn.genitive;

  /** What stands with a verb or a participle: "in the house", "with the sword", "by the king". */
  function place(k: Node): Said[] {
    const rule: Rule | undefined = k.by && (g.rules.find((r) => r.rel === 'place' && r.by?.word === k.by!.word && r.by.meaning === k.by!.meaning) ?? g.rules.find((r) => r.rel === 'place' && r.by?.word === k.by!.word));
    const w = g.word(k.word);
    // (a gerund with a word that asks for no case: as an object, so it isn't left without a form)
    const gerund = w?.participleOf && participleDef(lang, w)?.kind === 'gerund' ? syn.roleMarking.object : undefined;
    const words = thing(k, 'complement', k.by ? (rule?.mark ?? k.mark ?? gerund ?? {}) : (k.mark ?? g.rule(k.rel)?.mark ?? {}));
    const adp = k.by ? small(k, k.by.word, 'adposition', rule?.by?.meaning ?? k.by.meaning) : [];
    const all = [...(k.join ? small(k, k.join) : []), ...(syn.adposition === 'post' ? [...words.words, ...adp] : [...adp, ...words.words])];
    return k.comma && all.length ? [{ ...all[0], comma: true }, ...all.slice(1)] : all;
  }

  /** The words describing a noun, those that agree with it. */
  function describing(k: Node, bundle: Bundle, article: Bundle): Said[] {
    const w = get(k.word);
    if (!w) return [];
    const own = new Set(posCategories(lang, posOf(w)).map((c) => c.id));
    const after = !g.isArticle(w) && g.kind(w) === 'adjective' ? Object.fromEntries(Object.entries(article).filter(([c]) => own.has(c))) : {};
    const said = form(k, w, { ...after, ...agreeing(w, bundle, k.want) }, 'modifier');
    // "praising the boy", "praised by the boy": on the side its verb would have it
    const with_ = [...kids(k, 'object').flatMap((o) => thing(o, 'complement', syn.roleMarking.object ?? {}).words), ...kids(k, 'place', 'oblique', 'agent').flatMap(doing), ...kids(k, 'adverb').flatMap(adverb)];
    return [...(k.join ? small(k, k.join) : []), ...withUnder(k, with_, said, bundle)];
  }
  /** a participle with what it takes, an infinitive ("wanting to see her") and a clause ("thinking that she ran") after it */
  function withUnder(k: Node, with_: Said[], p: Said, of: Bundle): Said[] {
    const v = g.word(g.word(k.word)?.participleOf?.verbId);
    const more = [...kids(k, 'predicate').flatMap((x) => said(x, of, 'complement', of)), ...kids(k, 'infinitive').flatMap((x) => infinitive(x, v, undefined))];
    return [...(last ? [...with_, ...more, p] : [p, ...with_, ...more]), ...clausesOf(k)];
  }
  const clausesOf = (k: Node): Said[] => kids(k, 'asked').map((x) => aside(k, inner(x), true));
  /** who does it, in the passive */
  function doing(k: Node): Said[] {
    if (k.rel !== 'agent') return place(k);
    const r = g.rule('agent')!;
    if (!r.by) return thing(k, 'complement', r.mark ?? {}).words;
    const adp = small(k, r.by.word, 'adposition');
    const words = thing(k, 'complement', {}).words;
    return syn.adposition === 'post' ? [...words, ...adp] : [...adp, ...words];
  }

  /** A noun or pronoun with all that belongs to it. */
  function thing(k: Node, role: BuiltWord['role'], mark: Bundle): { words: Said[]; bundle: Bundle } {
    const clauses = kids(k, 'relative');
    const relative = (): Said[] => (clauses.length ? [aside(k, clauses.flatMap((c, i) => [...(i ? small(c, c.join) : []), ...inner(c)]), true)] : []);
    const w = get(k.word);
    if (!w) return { words: relative(), bundle: {} };
    const bundle = g.complete(w, { ...k.want, ...mark });
    const head = form(k, w, bundle, role);
    const mods = kids(k, 'describes').map((m) => ({ m, w: g.word(m.word) }));
    // "der alte Mann", "ein alter Mann", "alter Wein": the ending an article (or none) asks of the adjectives; "dieser",
    // "mein" count as one
    const art = mods.find((x) => g.isArticle(x.w) || (!x.w?.participleOf && g.isPronoun(x.w)))?.w;
    const ending = (art ? art.adjectiveAfter : syn.adjectiveNoArticle) ?? {};
    const say = (test: (x: Word | undefined) => boolean) => mods.filter((x) => test(x.w)).flatMap((x) => describing(x.m, bundle, ending));
    const first = (x: Word | undefined) => !x?.participleOf && (g.isArticle(x) || (adjectiveSide === 'before' && g.isPronoun(x)));
    const adjectives = say((x) => !x?.participleOf && !first(x));
    const participles = say((x) => !!x?.participleOf);
    let out = [
      ...(participleSide === 'before' ? participles : []), ...say(first), ...(adjectiveSide === 'before' ? adjectives : []), head,
      ...(adjectiveSide === 'before' ? [] : adjectives), ...(participleSide === 'before' ? [] : participles), ...relative(),
    ];
    // "by praising the boy": a gerund's own object
    const own = w.participleOf ? [...kids(k, 'object').flatMap((o) => thing(o, 'complement', syn.roleMarking.object ?? {}).words), ...kids(k, 'infinitive').flatMap((x) => infinitive(x, g.word(w.participleOf!.verbId), undefined)), ...kids(k, 'predicate').flatMap((x) => said(x, {}, 'complement', {}))] : [];
    out = [...(last ? [...own, ...out] : [...out, ...own]), ...(w.participleOf ? clausesOf(k) : [])];
    for (const o of kids(k, 'owner')) { const ws = thing(o, 'possessor', g.rule('owner')?.mark ?? {}).words; out = ownerSide === 'before' ? [...ws, ...out] : [...out, ...ws]; }
    for (const b of kids(k, 'beside')) {
      const ws = thing({ ...b, want: { ...bundle, ...b.want } }, role, mark).words;
      const comma = (xs: Said[]): Said[] => (b.bare || !ws.length ? xs : [...xs, aside(b, [], true)]);
      out = [...comma(out), ...comma(ws)];
    }
    // "the boy and the girl": each in the place of the first
    if (k.opens) out = [...small(k, k.opens), ...out];
    for (const j of kids(k, 'joined')) out = [...out, ...joinedTo(j, thing(j, role, mark).words)];
    return { words: out, bundle };
  }

  /** "good", "good and old", agreeing with what it's said of; or a noun, in the same place as that one */
  function said(k: Node, of: Bundle, role: BuiltWord['role'], mark: Bundle): Said[] {
    const w = get(k.word);
    if (!w) return [];
    if (g.kind(w) === 'noun') return thing(k, role, mark).words;
    return [...(k.opens ? small(k, k.opens) : []), ...[k, ...kids(k, 'joined')].flatMap((x) => { const y = get(x.word); return y ? joinedTo(x === k ? { ...x, join: undefined } : x, [...kids(x, 'describes').flatMap((m) => describing(m, of, {})), form(x, y, agreeing(y, of, x.want), 'modifier')]) : []; })];
  }
  /** "than the girl": the word for "than" on the side small words stand, before the noun's owner ("than the wall of the city") */
  function standard(k: Node): Said[] {
    const r = g.rule('standard');
    if (!r) return [];
    const isObject = has(syn.roleMarking.object) && Object.entries(syn.roleMarking.object).every(([c, v]) => k.want[c] === v);
    const mark = r.mark ?? (isObject ? syn.roleMarking.object! : syn.roleMarking.subject ?? {});
    const than = r.by ? small(k, r.by.word) : [];
    const ws = thing(k, 'complement', mark).words;
    if (syn.adposition !== 'post') return [...than, ...ws];
    const own = than.length && kid(k, 'owner') && !kid(k, 'joined') && ownerSide === 'after' ? thing({ ...k, kids: k.kids.filter((x) => x.rel !== 'owner') }, 'complement', mark).words.length : ws.length;
    return [...ws.slice(0, own), ...than, ...ws.slice(own)];
  }
  const adverb = (k: Node): Said[] => { const w = get(k.word); return w ? [...(k.join ? small(k, k.join) : []), form(k, w, k.want, 'adverb')] : []; };
  const objectMark = (v: Word | undefined, what: 'object' | 'indirect'): Bundle => (has(v?.caseFrame?.[what]) ? v!.caseFrame![what]! : g.rule(what)?.mark ?? {});

  /** An infinitive with all of its own: "to see the king". `of`: whom what's said in it is said of */
  function infinitive(k: Node, host: Word | undefined, of: { mark: Bundle; bundle: Bundle } | undefined): Said[] {
    const v = get(k.word);
    const mark = has(host?.complement?.subjectCase) ? host!.complement!.subjectCase! : syn.roleMarking.object ?? {};
    const s = kid(k, 'subject');
    const who = s && thing(s, 'complement', mark);
    const own = who && s?.word ? { mark, bundle: allOf(g.word(s.word)!, who.bundle) } : of;
    const verb = v ? [form(k, v, k.want, 'complement')] : [];
    const not = k.clause?.negative && syn.negation?.particleWordId ? small(k, syn.negation.particleWordId) : [];
    if (not.length && verb.length) verb.splice(syn.negation!.position === 'after-verb' ? 1 : 0, 0, ...not);
    const to = (what: 'object' | 'indirect') => kids(k, what).flatMap((x) => thing(x, 'complement', objectMark(v, what)).words);
    const pred = [
      ...kids(k, 'predicate').flatMap((p) => said(p, own?.bundle ?? predicateOf, 'complement', own?.mark ?? syn.roleMarking.subject ?? {})),
      ...kids(k, 'standard').flatMap(standard),
    ];
    const complement = kids(k, 'objectComplement').flatMap((p) => { const o = kid(k, 'object'); const ow = g.word(o?.word); return said(p, o && ow ? allOf(ow, g.complete(ow, { ...o.want, ...objectMark(v, 'object') })) : {}, 'complement', objectMark(v, 'object')); });
    const more = [...kids(k, 'place', 'location', 'instrument').flatMap(place), ...kids(k, 'oblique', 'agent').flatMap(doing), ...kids(k, 'adverb').flatMap(adverb)];
    const inner = kids(k, 'infinitive').flatMap((x) => infinitive(x, v, own));
    // ("do what the girl does": a clause that stands for a thing comes after the infinitive)
    const late = (x: Said) => !!x.aside && !x.from.word;
    const all = last
      ? [...(who?.words ?? []), ...to('indirect'), ...to('object'), ...complement, ...more, ...pred, ...inner, ...verb]
      : [...(who?.words ?? []), ...verb, ...pred, ...to('indirect'), ...to('object'), ...complement, ...inner, ...more];
    const half = all.some(late) ? [...all.filter((x) => !late(x)), ...all.filter(late)] : all;
    return [...half, ...kids(k, 'joined').flatMap((j) => {
      const next = infinitive(j, host, of);
      return j.join || !next.length ? joinedTo(j, next) : [{ ...next[0], comma: true }, ...next.slice(1)];
    })];
  }

  // ------------------------------------------------------------ the clause
  const c = n.clause ?? {};
  const mood = c.mood ?? 'statement';
  const vw = get(n.word);
  const sNode = mood === 'command' && syn.command?.dropSubject !== false ? undefined : kid(n, 'subject');
  const subj = sNode ? thing(sNode, 'subject', g.rule('subject')!.mark ?? {}) : undefined;
  const subjWord = g.word(sNode?.word);
  // what's said of the subject agrees with it, also when it is left out, and is neuter for "to sing is good"
  const leftOut = !subjWord && c.agrees ? g.word(c.agrees.word) : undefined;
  const neuter = (): Bundle => Object.fromEntries(lang.grammar.categories.flatMap((x) => x.values.filter((v) => genderOf(x, v.id) === 'n').slice(0, 1).map((v) => [x.id, v.id])));
  const predicateOf: Bundle = subjWord ? allOf(subjWord, subj!.bundle)
    : leftOut ? allOf(leftOut, g.complete(leftOut, { ...c.agrees!.want, ...(syn.roleMarking.subject ?? {}) }))
      : kid(n, 'subjectInfinitive') ? neuter() : {};

  const verb = verbWords();
  const parts = new Map<string, Said[]>();
  const put = (slot: string, f: (k: Node) => Said[]) => parts.set(slot, kids(n, slot as Node['rel']).flatMap(f));
  parts.set('verb', verb);
  parts.set('subject', subj?.words ?? []);
  for (const what of ['object', 'indirect'] as const) put(what, (k) => thing(k, what, objectMark(vw, what)).words);
  const obj = kid(n, 'object');
  const objWord = g.word(obj?.word);
  put('objectComplement', (k) => (objWord ? said(k, allOf(objWord, g.complete(objWord, { ...obj!.want, ...objectMark(vw, 'object') })), 'object', g.rule('objectComplement')!.mark ?? {}) : thing(k, 'object', g.rule('object')!.mark ?? {}).words));
  for (const what of ['location', 'instrument'] as const) put(what, (k) => thing(k, what, k.mark ?? g.rule(what)!.mark ?? {}).words);
  put('place', place);
  parts.set('oblique', kids(n, 'oblique', 'agent').flatMap(doing));
  put('adverb', adverb);
  put('predicate', (k) => said(k, predicateOf, 'subject', g.rule('predicate')!.mark ?? {}));
  put('standard', standard);
  // ("wants the boy to be good": agreeing with the boy; "left the house to be a king" isn't about the house)
  const objOf = obj && objWord && vw && TO_VERB(vw) ? { mark: objectMark(vw, 'object'), bundle: allOf(objWord, g.complete(objWord, { ...obj.want, ...objectMark(vw, 'object') })) } : undefined;
  put('infinitive', (k) => infinitive(k, vw, objOf));
  put('subjectInfinitive', (k) => infinitive(k, undefined, undefined));
  // a clause that stands for a thing ("praises what the girl has") and one that is asked ("asks who came"): right before the
  // verb where that comes last, else after it all
  const late: Said[] = [];
  for (const what of ['object', 'indirect', 'place', 'oblique'] as const) if (kids(n, what).some((k) => !k.word)) { const ws = parts.get(what)!; late.push(...ws.filter((x) => x.aside && !x.from.word)); parts.set(what, ws.filter((x) => !(x.aside && !x.from.word))); }
  for (const k of kids(n, 'asked')) late.push(aside(k, inner(k), false));
  let silent = false;
  let out = g.slots(n).flatMap((s) => parts.get(s) ?? []);
  if (late.length) { const at = last && !syn.verbSecond ? out.findIndex((x) => x.role === 'verb') : -1; out = at > 0 ? [...out.slice(0, at), ...late, ...out.slice(at)] : [...out, ...late]; }

  // "There is a boy …"
  if (c.existential && syn.thereWordId) out = [...small(n, syn.thereWordId), ...out];
  if (syn.verbSecond && verb.length && mood !== 'command') out = verbSecond(out);
  // the word that asks, and the one that stands for "who", come first, with what goes with them
  if (c.shares) out = out.filter((x) => g.word(x.wordId)?.special !== 'relative');
  else if (c.asks || n.rel === 'relative') out = asksFirst(out);
  // "neither the boy runs …"; "the boy neither sees …"
  if (c.first) out = [...small(n, c.first), ...out];
  if (c.pair) { const at = subj?.words.length ? out.indexOf(subj.words[subj.words.length - 1]) + 1 : 0; out = [...out.slice(0, at), ...small(n, c.pair), ...out.slice(at)]; }
  if (mood === 'question') {
    // turned round: the first word of the verb before the subject
    if (syn.question?.invert && subj?.words.length && verb.length) {
      const si = out.indexOf(subj.words[0]), fi = out.indexOf(verb[0]);
      if (si >= 0 && fi > si) { out.splice(fi, 1); out.splice(si, 0, verb[0]); }
    }
    const [q] = syn.question?.particleWordId ? small(n, syn.question.particleWordId) : [];
    // ("-ne" goes on the first word)
    if (q) out = g.word(q.wordId)?.clitic === 'before' ? [...out.slice(0, 1), q, ...out.slice(1)] : syn.question!.position === 'start' ? [q, ...out] : [...out, q];
  }
  if (c.silent) {
    // the verb said once for both: "the boy runs to the house, the girl to the river"
    const helper = c.silent === 'helper';
    const kept = out.filter((x) => !(x.from === n && x.role === 'verb') && !(!helper && x.role === 'complement' && x.from.rel === 'infinitive' && x.from.word === x.wordId));
    if (kept.length > 1 && kept.length < out.length) { out = kept; silent = true; }
  }
  if (c.fragment) out = out.filter((x) => !(x.from === n && x.role === 'verb'));
  // sound changes at the start of a word, set off by the word before ("y ferch" from merch)
  if (lang.grammar.initialChanges?.length) {
    let before: Said | undefined;
    out = out.map((x) => {
      if (!isWord(x)) return x;
      const changed = before && initialChangeFor(lang, before, { ...x, posId: g.word(x.wordId)?.posId });
      before = x;
      return changed ? { ...x, ipa: changed, spelling: spell(changed, lang.orthography) } : x;
    });
  }

  // set off before it: "The girl having been praised, …", "Seeing the girl, …"
  const before = kids(n, 'called', 'absolute').sort((a, b) => Number(b.rel === 'called') - Number(a.rel === 'called')).map((a) => thing(a, 'complement', a.mark ?? {}).words);
  const participial = (k: Node): Said[] => {
    const w = get(k.word);
    if (!w) return [];
    const p = form(k, w, agreeing(w, predicateOf), 'modifier');
    const with_ = [...kids(k, 'object').flatMap((o) => thing(o, 'complement', syn.roleMarking.object ?? {}).words), ...kids(k, 'place').flatMap(place), ...kids(k, 'oblique', 'agent').flatMap(doing), ...kids(k, 'adverb').flatMap(adverb)];
    return [...withUnder(k, with_, p, predicateOf), ...kids(k, 'joined').flatMap((j) => [...small(j, j.join), ...participial(j)])];
  };
  for (const k of kids(n, 'participial')) before.push(participial(k));
  return { lead: (c.joiners ?? []).flatMap((id) => small(n, id)), words: out, before: before.filter((x) => x.length), errors, silent };

  /** The verb with its helpers and its "not". */
  function verbWords(): Said[] {
    // ("Not the boy.": nothing but the "not")
    if (!vw) return c.negative ? small(n, syn.negation?.particleWordId) : [];
    let b: Bundle = { ...n.want };
    // it agrees with its subject: with two of them in the plural, but "or" and "nor" go by the nearest
    for (const cat of syn.verbAgreesWith) { const v = subj?.bundle[cat] ?? (subjWord ? syn.nounAgreement[cat] : undefined); if (v) b[cat] = v; }
    const more = sNode ? kids(sNode, 'joined') : [];
    const near = more[more.length - 1];
    if (near && more.some((x) => (x.joinAs ?? 'and') !== 'and')) {
      if (g.word(near.word)) for (const cat of syn.verbAgreesWith) { const v = near.want[cat] ?? syn.nounAgreement[cat]; if (v) b[cat] = v; }
    } else if (near) for (const cat of syn.verbAgreesWith) {
      const pl = lang.grammar.categories.find((x) => x.id === cat)?.values.find((v) => v.abbr.toUpperCase() === 'PL' || /^plural/i.test(v.name));
      if (pl) b[cat] = pl.id;
    }
    if (mood === 'command') b = { ...b, ...(syn.command?.verbBundle ?? {}) };
    if (mood === 'question') b = { ...b, ...(syn.question?.verbBundle ?? {}) };
    if (c.negative) b = { ...b, ...(syn.negation?.verbBundle ?? {}) };
    const whole = g.complete(vw, b);
    // a form made with a helper ("amata est"): the helper first where the verb comes before its object
    const def = helperFormFor(lang, vw, whole);
    const cell = def && helperCell(lang, vw, def, whole, ctx, subjWord ? allOf(subjWord, subj!.bundle) : {});
    const o = g.order(n);
    const helperFirst = !!syn.verbSecond || o.indexOf('V') < o.indexOf('O');
    let ws: Said[];
    if (cell) {
      const p = form(n, g.word(cell.participle.wordId)!, cell.participle.bundle, 'verb'), h = form(n, g.word(cell.helper.wordId)!, cell.helper.bundle, 'verb');
      ws = helperFirst ? [h, p] : [p, h];
    } else ws = [form(n, vw, b, 'verb')];
    const isBe = isCopula(vw);
    // "to be" left out, in a statement with something said of the subject
    const drop = syn.copulaDrop ?? 'never';
    const says = !!kid(n, 'predicate') || !!kid(n, 'adverb') || !!kid(n, 'place');
    if (drop !== 'never' && isBe && says && !kid(n, 'object') && !c.negative && mood === 'statement' && !c.existential && (drop === 'always' || !bundleWants(lang, b, ['past', 'future', 'perfect', 'imperative', 'subjunctive', 'infinitive']))) ws = [];
    // "does not run", "does the boy see …?": in a language that turns questions round and has a verb for "do"
    const doWord = syn.doSupport === 'none' ? undefined : syn.doSupport ? g.word(syn.doSupport) : syn.question?.invert ? lang.words.find((w) => g.kind(w) === 'verb' && w.meanings.some((m) => /^(to )?do$/i.test(m.gloss.trim()))) : undefined;
    const inf = infinitiveBundle(lang, syn);
    const helped = !!doWord && !!inf && !cell && ws.length === 1 && !isBe && vw.id !== doWord.id && !vw.complement && (!!c.negative || (mood === 'question' && !!syn.question?.invert)) && mood !== 'command';
    if (helped) {
      // (the tense is the helper's: the infinitive in its own first form when it has no other)
      let ib = reduceBundle(posOf(vw), { ...b, ...inf });
      if (g.inflect(vw, ib).missing) ib = g.complete(vw, { ...inf });
      ws = [form(n, doWord!, b, 'verb'), form(n, vw, ib, 'verb')];
    }
    // commands and wishes may have a "not" of their own (nē)
    const wish = !c.plainNot && (mood === 'command' || bundleWants(lang, b, ['imperative', 'subjunctive'])) && !!syn.negation?.commandWordId;
    const [not] = c.negative ? small(n, wish ? syn.negation!.commandWordId : syn.negation?.particleWordId) : [];
    if (not) {
      const at = wish ? syn.negation!.commandPosition ?? syn.negation!.position : syn.negation!.position;
      ws = at !== 'after-verb' ? [not, ...ws] : helped ? [ws[0], not, ws[1]] : [...ws, not];
    }
    for (const id of c.preVerb ?? []) ws = [...small(n, id), ...ws];
    for (const id of c.postVerb ?? []) ws = [...ws, ...small(n, id)];
    return ws;
  }

  /** The verb that carries person second, the rest of the verb at the end; after "that", "because" all of it at the end. */
  function verbSecond(all: Said[]): Said[] {
    const own = verb.filter((x) => x.role === 'verb');
    const rest = own.slice(1);
    const front = verb.filter((x) => !rest.includes(x));
    let body = all.filter((x) => !verb.includes(x));
    if (c.subordinate) return [...body, ...rest, ...front];
    // "Heute sieht der Junge …": an adverb the English has first
    const first = c.front ? body.find((x) => x.wordId === c.front && x.role === 'adverb') : undefined;
    if (first) body = [first, ...body.filter((x) => x !== first)];
    // (after a clause of its own the verb comes first: that clause is what stands before it)
    const len = c.afterSubordinate ? 0 : first ? 1 : subj?.words.length && body[0] === subj.words[0] ? subj.words.length : 1;
    return [...body.slice(0, len), ...front, ...body.slice(len), ...rest];
  }

  function asksFirst(all: Said[]): Said[] {
    const special = n.rel === 'relative' ? 'relative' : 'question';
    const k = all.findIndex((x) => isWord(x) && g.word(x.wordId)?.special === special);
    if (k < 0) return all;
    const who = all[k];
    // "which old house": with the noun it asks about, and what describes that
    const about = who.role === 'modifier' ? [...walk(n)].find((x) => x.kids.includes(who.from)) : undefined;
    const mine = (x?: Said) => !!x && (!!about && (x.from === about || (about.kids.includes(x.from) && x.from.rel === 'describes')));
    let from = k, to = k + 1;
    while (mine(all[from - 1])) from--;
    while (mine(all[to])) to++;
    // the small word that goes with it: "weroti", "mit dem"
    const adp = (x?: Said) => x?.role === 'adposition' && (x.from === who.from || x.from === about);
    if (adp(all[to])) to++;
    const lead = adp(all[from - 1]) ? [all[from - 1]] : [];
    if (lead.length) from--;
    const run = all.slice(from, to).filter((x) => !lead.includes(x));
    return [...lead, who, ...run.filter((x) => x !== who), ...all.slice(0, from), ...all.slice(to)];
  }
}

/** all of a clause's words, with what's set off before it */
export const words = (c: SaidClause): Said[] => [...c.lead, ...c.before.flatMap((x) => [...x, { ...x[0], wordId: '', aside: { words: [], commas: true } }]), ...c.words];

/** Words written out, with those that lean on their neighbour written onto it (puellaque; in glosses girl=and). */
export function write(g: Grammar, ws: Said[], key: 'spelling' | 'ipa' | 'morphs' | 'gloss'): string {
  const mark = key === 'morphs' || key === 'gloss' ? '=' : '';
  const comma = key === 'spelling' ? ',' : '';
  let out = '';
  let glue = false;
  for (const w of ws) {
    if (w.aside) {
      const inside = write(g, w.aside.words, key);
      out += `${out && w.aside.commas && !glue ? comma : ''}${inside ? `${out ? ' ' : ''}${inside}${w.aside.commas ? comma : ''}` : ''}`;
      glue = false;
      continue;
    }
    const c = g.word(w.wordId)?.clitic;
    if (c === 'before' && out) out += mark + w[key];
    else out += (out && !glue ? (w.comma && comma ? ', ' : ' ') : '') + w[key] + (c === 'after' ? mark : '');
    glue = c === 'after';
  }
  // (two commas meeting, and one with nothing after it)
  return out.replace(/,(?=\s*,)|,\s*$/g, '');
}
export const usedIn = (ws: Said[]): ID[] => ws.flatMap((w) => (w.aside ? usedIn(w.aside.words) : [w.wordId]));
export type { JoinAs };
