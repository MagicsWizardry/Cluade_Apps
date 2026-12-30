/**
 * An English reading (from either reader) → the tree the language is built from.
 *
 * Every part of the reading becomes a node or is listed in `missing`: there is no third way out of a function here.
 */
import {
  absoluteCase, bareWouldHave, bundleWants, existentialMode, fixedValues, genderOf, governedCases, hortativeForm, inflect, isCopula, isTimeWord, linkingOf, nounNumber, notForTranslation, numberPerson, participleDef, participleWording,
  posCategories, primaryGloss, spell, takesQuestion, unrealForms, usableFirst, verbFeatures,
  type EnglishClauseReading as Clause, type EnglishInfinitive, type EnglishNoun, type EnglishParticipial, type ID, type LanguageDoc, type VerbFeatures, type Word,
} from '../engine';
import { saidIn, type Contrast, type Paired, type PlacePair, type Under, type WithUnder } from '../english/read';
import { isOccasion } from '../reading/words';
import { formsOf, has, type Features } from './forms';
import { grammarOf, type Grammar, type Rule } from './rules';
import { kid, node, walk, type Bundle, type JoinAs, type Node, type Rel } from './tree';

export interface FromEnglish {
  clauses: Node[];
  missing: string[];
  notes: string[];
  /** words used whose own form isn't in the tree ("praise" in its participle) */
  used: ID[];
  /** English words said by a word whose own meaning is another ("whether" by "if") */
  said: Set<string>;
  /** the joining words that take no comma before them ("neither runs nor sings") */
  close: Set<ID>;
}
export interface TreeOptions { before?: Clause[]; full?: boolean }

const clean = (x?: string) => (x ?? '').replace(/^=|=$/g, '').replace(/\./g, ' ').trim();
const low = (x?: string) => clean(x).toLowerCase();
const SAME: Record<string, string[]> = { can: ['can', 'be able to'], 'be able to': ['be able to', 'can'], must: ['must', 'have to', 'need'], 'have to': ['have to', 'must', 'need'], should: ['should', 'ought to', 'need'] };
/** "towards", "upon", "like": with no word or case of their own, the nearest that has one */
const NEAR: Record<string, string[]> = { towards: ['toward', 'to'], toward: ['towards', 'to'], upon: ['on'], onto: ['on'], within: ['in'], inside: ['in'], like: ['as'], as: ['like'] };
const ANDS = ['and', 'or', 'but'];
const PLURAL_SIDE = ['and', 'or', 'but', 'nor'];

/** How a clause stands to the others. */
type As = { kind: 'main' } | { kind: 'inside'; host: Clause } | { kind: 'asked'; host: Clause } | { kind: 'under'; host: Clause } | { kind: 'relative'; head: EnglishNoun; role: string; goesOn: boolean };
interface Hanging { ec: Clause; joiner?: string; asSubject?: boolean }

export function treeFromEnglish(lang: LanguageDoc, E: Clause[], english: string, opts: TreeOptions = {}): FromEnglish {
  const g: Grammar = grammarOf(lang);
  const { syn, ctx } = g;
  const F = formsOf(g);
  const missing: string[] = [];
  const notes: string[] = [];
  const used: ID[] = [];
  const said = new Set<string>(E.flatMap((c) => c.said ?? []));
  const close = new Set<ID>();
  const lose = (...xs: (string | undefined)[]) => { missing.push(...xs.filter((x): x is string => !!x)); };
  const marking = syn.roleMarking;
  const words = lang.words;
  const free = (w: Word) => !notForTranslation(lang, w);
  const says = (w: Word, x: string) => w.meanings.some((m) => low(m.gloss) === x);
  const connectors = words.filter((w) => syn.connectorWordIds.includes(w.id));
  const joining = (x?: string): Word | undefined => (!x ? undefined : x === 'than' && syn.comparison?.wordId ? g.word(syn.comparison.wordId) : connectors.find((w) => w.meanings.some((m) => m.gloss.trim().toLowerCase() === x)));
  /** the word that joins, or "and" in its place, with it listed */
  const joinOr = (x: string): Word | undefined => { const w = joining(x); if (!w) lose(x); return w ?? joining('and'); };
  const special = (x: 'relative' | 'question') => words.find((w) => w.special === x);
  const relWord = special('relative');
  const pronWord = usableFirst(lang, words.filter((w) => free(w) && g.isPronoun(w) && posCategories(lang, lang.grammar.partsOfSpeech.find((p) => p.id === w.posId)).some((c) => c.values.some((v) => numberPerson(c, v.id).person))))[0];
  const superlative = F.value('superlative');
  const than = syn.comparison && (syn.comparison.wordId || syn.comparison.case);
  const owners = has(marking.possessor);
  const thing = (n: EnglishNoun): Word | undefined => g.word(n.wordIds[0]);

  // -------------------------------------------------------- where things are
  const placeOf = (rel: string): Rule | undefined => g.placeWord(rel) ?? g.placeCase(rel);
  const nearest = (rel: string): string => {
    if (g.placeWord(rel) || (rel !== 'like' && rel !== 'as' && g.placeCase(rel))) return rel;
    const n = (NEAR[rel] ?? []).find((x) => g.placeWord(x) || (rel !== 'like' && g.placeCase(x)));
    if (n) said.add(rel);
    return n ?? rel;
  };
  /** puts a noun in the place a rule gives it: with a small word, or in a case */
  const at = (n: Node, r: Rule): Node => Object.assign(n, r.by ? { rel: 'place' as Rel, by: r.by } : { rel: 'oblique' as Rel, mark: r.mark });

  // ------------------------------------------- the clauses that hang on others
  const inside = new Map<Clause, Hanging[]>();
  const saidThat = new Set<Clause>();
  /** "can run and sing": the word joining what the one "can" is for */
  const oneModal = new Map<Clause, ID>();
  const hang = (host: Clause, h: Hanging) => inside.set(host, [...(inside.get(host) ?? []), h]);
  const asClause = (x: EnglishInfinitive): Clause => ({ nouns: x.nouns, unknown: [], ...(x.predicate ? { predicate: x.predicate } : {}), ...(x.infinitive ? { infinitive: x.infinitive } : {}), verb: { wordIds: x.wordIds, text: x.text, features: { tense: 'present', ...(x.passive ? { voice: 'passive' as const } : {}) }, negative: !!x.negative } });
  const infinitivesOf = (ec: Clause): Hanging[] => [...(ec.infSubject ? [{ ec: asClause(ec.infSubject), asSubject: true }] : []), ...(ec.infinitive ? [{ ec: asClause(ec.infinitive) }] : []), ...(inside.get(ec) ?? [])];
  const hasSubject = (c: Clause) => c.nouns.some((n) => n.rel === 'subject');

  /** "can", "must have", "has to" before the verb, where the language has a verb for it */
  const helperOf = (c: Clause): string | undefined => {
    const h = /^ ((?:can|could|must|should)(?: have)?|(?:(?:do|does|did|will|would) )?(?:has|have|had) to|(?:is|are|was|were|am) able to) \w+ $/.exec(` ${(c.verb?.text ?? '').toLowerCase()} `)?.[1];
    const re = !h ? undefined : /can|could|able/.test(h) ? /^(to )?(can|be able to)$/ : /should/.test(h) ? /^(to )?(should|ought to|need)$/ : /^(to )?(must|have to|need)$/;
    return h && words.some((w) => g.kind(w) === 'verb' && w.meanings.some((m) => re!.test(low(m.gloss)))) ? h : undefined;
  };
  /** "can run and sing", "wants to run and to sing": what follows and shares the "can". Says how many clauses that takes. */
  const shareModal = (ec: Clause, after: Clause[]): number => {
    const h = helperOf(ec);
    if (!ec.verb || !(ec.infinitive || h)) return 0;
    const s = ec.nouns.find((n) => n.rel === 'subject');
    const toVerb = !!ec.infinitive || / to \w+$/.test(ec.verb.text);
    // "wants to run and sing": a plain verb that doesn't go with "he wants"
    const third = !!s && !s.plural && !ec.nouns.some((n) => n.joined && n.rel === 'subject') && (!s.pronoun || (s.pronoun.person === 3 && !s.pronoun.plural));
    const plain = (x: Clause) => { const f = x.verb!.features; return toVerb && !/\s/.test(x.verb!.text) && f.mood === 'indicative' && f.tense === 'present' && f.person === undefined && (ec.verb!.features.tense === 'past' || third); };
    let n = 0;
    for (const x of after) {
      const w = joining(x.joiner);
      if (!w || !ANDS.includes(x.joiner!) || !x.verb?.wordIds.length || x.lead || x.afterComma || hasSubject(x) || x.infinitive || x.predicate || x.clausePair || (x.verb.negative && !x.carried)) break;
      if (!(x.verb.features.mood === 'infinitive' || plain(x) || (h && helperOf(x) === h && (!ec.verb.negative || x.carried)))) break;
      hang(ec, { ec: { ...x, verb: { ...x.verb, negative: x.verb.negative && !x.carried, text: x.verb.text.split(' ').pop()!, features: { tense: 'present', ...(x.verb.features.voice === 'passive' ? { voice: 'passive' as const } : {}) } } }, joiner: x.joiner });
      if (!ec.infinitive && !oneModal.has(ec)) oneModal.set(ec, w.id);
      n++;
    }
    return n;
  };

  const tops: { ec: Clause; asked?: Clause }[] = [];
  for (let k = 0; k < E.length; k++) {
    const ec = E[k];
    const vw = g.word(ec.verb?.wordIds[0]);
    const takesThat = vw?.complement?.type === 'accInf';
    // "ordered the enemies to stand and the envoys to run": the second half hangs on the same verb
    for (let x = E[k + 1]; ec.infinitive && takesThat && x && (ANDS.includes(x.joiner ?? '') || (!x.joiner && x.afterComma)) && x.verb?.wordIds.length && x.verb.features.mood === 'infinitive' && hasSubject(x); x = E[k + 1]) {
      hang(ec, { ec: { ...x, verb: { ...x.verb, features: { tense: 'present' } } }, joiner: x.joiner });
      k++;
    }
    k += shareModal(ec, E.slice(k + 1));
    const next = E[k + 1];
    if (next?.joiner === 'that' && next.verb?.wordIds.length && vw) {
      // "sees the girl run": seeing and making take the object and an infinitive, as "say" does with "that"
      const f = next.verb;
      const seeMake = !vw.complement && vw.meanings.some((m) => /^(to )?(see|hear|watch|feel|notice|make|let|observe)$/i.test(m.gloss.trim())) && !!f.text && f.features.tense !== 'past' && !/\b(is|are|was|were|has|had|have|will|\w+s|\w+ed)$/.test(f.text);
      // "is sure that", "it is true that"
      const sure = !vw.complement && isCopula(vw) && !!ec.predicate?.wordIds.length && !ec.infinitive && words.some((x) => x.complement?.type === 'accInf');
      if (takesThat || seeMake || sure) {
        const itIs = sure && ec.nouns.length === 1 && ec.nouns[0].text === 'it';
        if (itIs) { ec.nouns = []; saidThat.add(ec); }
        const embed = (x: Clause) => { k++; hang(ec, { ec: x, joiner: x.joiner, asSubject: itIs }); };
        embed(next);
        // "said that the enemies came and took the city", "… and the king fled": said too, with no comma between and
        // nothing in its time against it
        const saidToo = (x: Clause) => !x.afterComma && !x.leftOut && takesThat && (ec.verb!.features.tense === 'past') === (x.verb!.features.tense === 'past' || x.verb!.features.mood === 'conditional');
        for (let x = E[k + 1]; !seeMake && x && ANDS.includes(x.joiner ?? '') && x.verb?.wordIds.length && !x.clausePair && (!hasSubject(x) || saidToo(x)); x = E[k + 1]) embed(x);
        tops.push({ ec });
        continue;
      }
    }
    // (with no word for "knows", what is asked isn't said by itself either: "why the boy ran" doesn't say he ran)
    if (next?.asked && next.verb) { tops.push({ ec, asked: next }); k++; } else tops.push({ ec });
  }

  // --------------------------------------------------------------- nouns
  const nounsOf = (cs: Clause[]): EnglishNoun[] => cs.flatMap((c) => [...c.nouns.filter((n) => n.rel !== 'subject'), ...(c.infinitive?.nouns ?? []), ...c.nouns.filter((n) => n.rel === 'subject')]);
  /** the gender of the thing "it" stands for, unless a person of that gender could be meant too */
  const thingGender = (ec: Clause): 'm' | 'f' | 'n' | undefined => {
    const list = (cs: Clause[]) => nounsOf(cs).filter((n) => !n.plural && !n.pronoun && !n.pronWord && n.wordIds.length && thing(n)).map((n) => {
      const w = thing(n)!;
      return { g: Object.entries(fixedValues(lang, w, ctx)).map(([c, v]) => { const cat = lang.grammar.categories.find((x) => x.id === c); return cat && genderOf(cat, v); }).find(Boolean), thing: !!w.kinds?.length && !w.kinds.includes('person') };
    });
    const own = list(E.slice(0, Math.max(0, E.indexOf(ec))));
    const pool = own.some((x) => x.thing) ? own : list(opts.before ?? []);
    const it = [...pool].reverse().find((x) => x.thing);
    return it?.g && !pool.some((x) => !x.thing && x.g === it.g) ? it.g : undefined;
  };
  const genderSaid = (text: string, ec: Clause) => (/^(he|him|his)$/.test(text) ? 'm' : /^(she|her|hers)$/.test(text) ? 'f' : /^(it|its)$/.test(text) ? thingGender(ec) ?? 'n' : undefined);

  const pronoun = (n: Pick<EnglishNoun, 'pronoun' | 'text'>, ec: Clause, rel: Rel): Node | undefined => {
    if (!pronWord || !n.pronoun) return undefined;
    const want: Bundle = {};
    const gen = genderSaid(n.text, ec);
    for (const c of posCategories(lang, lang.grammar.partsOfSpeech.find((p) => p.id === pronWord.posId))) {
      const v = c.values.find((x) => { const np = numberPerson(c, x.id); return np.person === n.pronoun!.person || (np.person === undefined && np.plural !== undefined && np.plural === n.pronoun!.plural); });
      if (v) want[c.id] = v.id;
      const gv = gen && c.values.find((x) => genderOf(c, x.id) === gen);
      if (gv) want[c.id] = gv.id;
    }
    return node(rel, pronWord.id, want);
  };
  /** what "himself" and "his own" agree with */
  const subjectLike = (ec: Clause): Bundle => {
    const s = ec.nouns.find((x) => x.rel === 'subject');
    if (!s) return {};
    if (s.pronoun) { const x = genderSaid(s.text, ec); return x ? F.gender(x) : {}; }
    const w = thing(s);
    return w ? { ...fixedValues(lang, w, ctx) } : {};
  };
  const neuterOr = (n: EnglishNoun) => F.gender(n.gen ?? (/^what/.test(n.text) ? 'n' : 'm'));
  /** "the", "a": the language's own article, when it has them */
  const article = (text: string): Word | undefined => {
    if (!syn.posMap.article) return undefined;
    const det = text.match(/(?:^|\s)(the|a|an)\s/i)?.[1]?.toLowerCase();
    if (!det) return undefined;
    const arts = words.filter((x) => x.posId === syn.posMap.article && free(x) && says(x, det === 'an' ? 'a' : det));
    // (two words for "a": the one written as the English has it)
    return arts.find((x) => spell(x.lemma, lang.orthography).toLowerCase() === det) ?? arts[0];
  };

  /** every noun a node was made for: at the end each of them has to be in the tree */
  const made: [EnglishNoun, Node][] = [];
  /** a subject the settings leave to the verb */
  const unsaid = new Set<Node>();
  /** A noun or pronoun with all that belongs to it. Lists what it can't say; gives nothing back only when it is listed whole. */
  function noun(n: EnglishNoun, ec: Clause, rel: Rel): Node | undefined {
    let p: Node | undefined;
    if (n.headless) p = node(rel, undefined);
    else if (n.pronoun) { p = pronoun(n, ec, rel); if (p) p.kids.push(...(n.pronMods ?? []).filter((id) => g.word(id)).map((id) => node('describes', id))); }
    else if (thing(n)) p = named(n, ec, rel);
    if (!p) return undefined;
    made.push([n, p]);
    if (n.beside) { const b = noun({ ...n.beside, plural: n.plural || n.beside.plural }, ec, 'beside'); if (b) p.kids.push(Object.assign(b, n.beside.bare ? { bare: true } : {})); else lose(n.beside.text); }
    if (n.relative) relative(n, p, ec);
    return p;
  }

  function named(n: EnglishNoun, ec: Clause, rel: Rel): Node {
    const w = thing(n)!;
    const p = node(rel, w.id, F.number(w, n.plural));
    const kind = n.pronWord?.kind;
    if (kind === 'reflexive') p.want = { ...subjectLike(ec), ...F.number(w, n.plural || !!ec.nouns.find((x) => x.rel === 'subject')?.plural) };
    else if (kind === 'demonstrative' || kind === 'indefinite') {
      // "one of the girls": of the girls' gender
      const of = ec.nouns[ec.nouns.indexOf(n) + 1];
      const like = n.text === 'one' || (kind === 'indefinite' && of?.rel === 'of') ? of && thing(of) : undefined;
      p.want = { ...(like ? fixedValues(lang, like, ctx) : F.gender(n.gen ?? (/^(some(one|body)|every(one|body)|nobody|no one|all|some|each|the .*)$/.test(n.text) ? 'm' : 'n'))), ...p.want, ...(n.supIds?.includes(w.id) ? superlative : {}) };
    } else if (kind === 'question') p.want = { ...F.gender(n.text === 'what' ? 'n' : 'm'), ...p.want };
    const mods = (n.pronMods ?? []).filter((id) => g.word(id));
    // (a name or a pronoun takes no article)
    const art = !n.pronWord && !g.isPronoun(w) && !/^[A-Z]/.test(primaryGloss(w)) && !mods.some((id) => g.isArticle(g.word(id))) ? article(n.text) : undefined;
    p.kids.push(...[...(art ? [art.id] : []), ...mods].map((id) => node('describes', id)));
    owner(n, p, ec);
    for (const id of n.adjIds ?? []) {
      const j = n.adjJoins?.[id];
      p.kids.push(node('describes', id, n.supIds?.includes(id) ? superlative : n.cmpIds?.includes(id) ? syn.comparison?.degree ?? {} : {}, j ? { join: joinOr(j)?.id } : {}));
      if (n.supIds?.includes(id) && !has(superlative)) lose(`${low(primaryGloss(g.word(id)!))} (no superlative set up)`);
    }
    // what a participle or a gerund takes: "praising the boy", "praised by the boy", "running to the house"
    const verbal = w.participleOf && n.gerund ? p : p.kids.find((k) => g.word(k.word)?.participleOf);
    for (const [x, r] of [[n.ptcpObject, 'object'], [n.ptcpAgent, 'agent']] as const) {
      if (!x) continue;
      const o = (verbal && noun(x, ec, r)) || undefined;
      if (o) verbal!.kids.push(o); else lose(x.text);
    }
    for (const x of n.ptcpPlaces ?? []) {
      const r = placeOf(nearest(x.rel));
      const o = verbal && r && noun(x, ec, 'place');
      if (o) verbal.kids.push(at(o, r)); else lose(x.text);
    }
    const { under: u } = n as WithUnder;
    if (u) { if (verbal) under(u, verbal, ec); else lose(...saidIn(u)); }
    return p;
  }

  /** what a participle or a gerund has under it: "wanting to see the queen", "thinking that she ran", "being good" */
  function under(u: Under, p: Node, ec: Clause): void {
    const verbId = g.word(p.word)?.participleOf?.verbId;
    if (!verbId) { lose(...saidIn(u)); return; }
    const host: Clause = { nouns: [], unknown: [], verb: { wordIds: [verbId], text: '', negative: false, features: { tense: ec.verb?.features.tense ?? 'present' } }, ...(u.infinitive ? { infinitive: u.infinitive } : {}) };
    // (the sentence goes on with its own subject)
    const kept = [lastSubject, lastCommand, lastPast] as const;
    infinitives(host, p, {});
    if (u.predicate) { const x = predicate(u.predicate, host, 'predicate'); if (x) p.kids.push(x); }
    for (const c of u.clauses ?? []) {
      const word = joining(c.joiner);
      if (!word && c.joiner && c.joiner !== 'that') lose(c.joiner);
      const x = clause(c, { kind: c.asked ? 'asked' : 'under', host });
      if (!x) continue;
      if (word) x.clause!.joiners = [word.id, ...(x.clause!.joiners ?? [])];
      p.kids.push(x);
    }
    [lastSubject, lastCommand, lastPast] = kept;
  }

  /** "my", "whose", "the house wall": who it belongs to */
  function owner(n: EnglishNoun, p: Node, ec: Clause): void {
    if (n.ownerQuestion) { const q = special('question'); if (q && owners) p.kids.push(node('owner', q.id)); else lose('whose'); }
    if (n.ofNoun) { const o = owners ? noun(n.ofNoun, ec, 'owner') : undefined; if (o) p.kids.push(o); else lose(n.ofNoun.text); }
    if (!n.owner) return;
    // "his own house": "own" says whose by itself
    const own = words.find((x) => says(x, 'own'));
    if (own && n.pronMods?.includes(own.id)) return;
    const my = words.find((w) => free(w) && says(w, n.owner!.text));
    if (my) { p.kids.push(node('describes', my.id)); return; }
    const pr = pronoun(n.owner, ec, 'owner');
    if (pr && owners) { p.kids.push(pr); return; }
    // no possessor case set (English): the pronoun in a case named genitive or possessive, said before the noun
    const gen = pr && posCategories(lang, lang.grammar.partsOfSpeech.find((x) => x.id === g.word(pr.word)!.posId)).flatMap((c) => c.values.filter((v) => /^(genitive|possessive)/i.test(v.name) || /^(GEN|POSS)$/i.test(v.abbr)).map((v): Bundle => ({ [c.id]: v.id })))[0];
    if (pr && gen && !has(marking.subject) && !has(marking.object)) p.kids.unshift(node('describes', pr.word, { ...pr.want, ...gen }));
    else lose(n.owner.text);
  }

  /** "the girl who runs (and sings)" */
  function relative(n: EnglishNoun, p: Node, ec: Clause): void {
    const { reading, role, more = [] } = n.relative!;
    if (!relWord) { lose(role === 'possessor' ? 'whose' : 'who'); return; }
    for (const x of [reading, ...more]) {
      const goesOn = x !== reading;
      const c = clause(x, { kind: 'relative', head: n, role, goesOn });
      if (!c) continue;
      if (goesOn && x.joiner) c.join = joining(x.joiner)?.id;
      if (goesOn && x.joiner && !c.join) lose(x.joiner);
      p.kids.push(c);
    }
    void ec;
  }

  // -------------------------------------------------------------- clauses
  let lastSubject: { n: EnglishNoun; ec: Clause } | undefined;
  let lastCommand = false;
  let lastPast = false;
  let afterSubordinate = false;

  function clause(ec: Clause, as: As, asked?: Clause): Node | undefined {
    const main = as.kind === 'main';
    for (const n of ec.nouns) if (NEAR[n.rel]) n.rel = nearest(n.rel);
    lose(...ec.unknown);
    const verbId = ec.verb?.wordIds[0];
    const verb = g.word(verbId);
    if (!verb && !ec.fragment) {
      // "is" with no word for "be"; a verb that isn't in the dictionary is among the unknown words
      if (ec.verb) lose(ec.verb.text.split(' ').some((x) => ['am', 'is', 'are', 'was', 'were', 'be', 'been'].includes(x)) ? 'be' : ec.verb.text);
      else if (!ec.unknown.length) lose('a verb');
      return undefined;
    }
    // "there is a boy": the noun after "is" is the subject
    const there = !!ec.there && existentialMode(syn) === 'beFirst';
    if (there && !hasSubject(ec)) { const n = ec.nouns.find((x) => x.rel === 'object'); if (n) n.rel = 'subject'; }
    // (of two with nothing joining them, the one next to the verb: "Twenty minutes after, he came")
    const subject = [...ec.nouns].reverse().find((n) => n.rel === 'subject' && !n.joined);
    const text = ec.verb?.text.toLowerCase() ?? '';
    const vw = text.split(' ');
    const f: Features = ec.verb?.features ?? {};
    // "Sees the boy.": a verb with -s or in the past isn't a command; its subject is just not said
    const notCommand = vw.length === 1 && (f.person === 3 || f.tense === 'past');
    if (main && !subject && !(ec as Contrast).contrast && !ec.infSubject && !ec.fragment && notCommand && !ec.joiner && ec === E[0]) notes.push(`“${english.trim()}” has no subject; it's read as “it …”.`);
    if (subject && !ec.verbCopied && vw.length === 1 && f.tense === 'present' && f.mood === 'indicative') {
      // "The boy see the girl": built as if it agreed
      const joined = ec.nouns.filter((n) => n.joined && n.rel === 'subject');
      const near = joined.length && joined.every((n) => n.joinedBy) ? joined[joined.length - 1] : undefined;
      const pr = subject.pronoun;
      const third = near ? !near.plural : (pr ? pr.person === 3 && !pr.plural : !subject.plural) && !joined.length;
      if (third !== (({ is: true, are: false, am: false } as Record<string, boolean>)[vw[0]] ?? f.person === 3) && !subject.pronWord) notes.push(`In “${english.trim()}”, “${ec.verb!.text}” doesn't agree with “${subject.text}”; it's read as if it did.`);
    }
    // "Sing!", "Don't praise the mother!", "Be praised!", "take the sword and run!"
    const command = main && !subject && !(ec as Contrast).contrast && !ec.infSubject && !saidThat.has(ec) && !ec.fragment && !notCommand && !ec.letUs && (!ec.joiner || (lastCommand && ANDS.includes(ec.joiner))) && /^(do be \S+|do \S+|be \S+|\S+)$/.test(text);
    // "The girls run and see the boy": it agrees with the one before
    const shared = (ec as Contrast).contrast && !subject ? lastSubject : !subject && !command && ANDS.includes(ec.joiner ?? '') ? lastSubject : undefined;
    const who = subject ?? shared?.n;
    const person = ec.letUs ? 1 : who?.pronoun?.person ?? (command ? 2 : 3);
    const plural = ec.letUs ? true : who?.pronoun?.plural ?? who?.plural ?? false;
    if (subject && as.kind !== 'inside' && as.kind !== 'asked') lastSubject = { n: subject, ec };
    if (main) lastCommand = command;

    const c = node(as.kind === 'inside' ? 'infinitive' : as.kind === 'under' ? 'asked' : as.kind, verbId, {}, { clause: { asks: as.kind !== 'inside' && as.kind !== 'under' } });
    const say = c.clause!;
    if (ec.fragment) { say.fragment = true; c.word = undefined; }

    // ------------------------------------------------------------ its verb
    const unrealSentence = E.some((x) => x.joiner === 'if') && E.some((x) => x.verb?.features.mood === 'conditional');
    const asIf = (ec.asIf || ec.joiner === 'as if') && f.tense === 'past' && f.mood === 'indicative';
    const unreal = (unrealSentence && (ec.joiner === 'if' ? f.tense === 'past' : f.mood === 'conditional')) || asIf;
    const voice = f.voice ?? 'active';
    const wouldAlone = !unreal && f.mood === 'conditional' && as.kind !== 'inside' && !F.hasConditional;
    // (not after "that", "because": there it isn't read as "would")
    const wouldBy = (w: Word, v: VerbFeatures['voice']) => (wouldAlone && !(ec.joiner && !PLURAL_SIDE.includes(ec.joiner)) ? F.would(w, v, person, plural, f.aspect === 'perfect') : undefined);
    const would = verb && wouldBy(verb, voice);
    // "said he would come": the future, for a language that has one
    const futureSays = !!verb && !unreal && !would && f.mood === 'conditional' && !F.hasConditional && lastPast && F.hasFuture(verb);
    if (((wouldAlone && !would) || (unreal && ec.joiner !== 'if' && !asIf && !F.hasConditional && !unrealForms(lang, syn))) && !futureSays) lose('would');
    lastPast = f.tense === 'past';
    const imperfect: VerbFeatures['aspect'] = F.hasImperfect ? 'progressive' : 'simple';
    const want: VerbFeatures = futureSays ? { tense: 'future', aspect: 'simple', mood: 'indicative', voice, person: person as 1 | 2 | 3, plural }
      : unreal || would?.bundle ? { tense: 'past', aspect: would && f.aspect === 'perfect' ? 'perfect' : imperfect, mood: 'subjunctive', voice, person: person as 1 | 2 | 3, plural }
        : ec.letUs ? { tense: 'present', aspect: 'simple', mood: 'subjunctive', voice: 'active', person: person as 1 | 2 | 3, plural }
          : { tense: f.tense ?? 'present', aspect: f.aspect ?? 'simple', mood: f.mood ?? 'indicative', voice, person: person as 1 | 2 | 3, plural };
    if (verb && !ec.fragment) {
      c.want = F.closest(verb, want, !!f.used);
      // "will run", "has run", in a form that says no more than "runs"
      const wide = ` ${text} `;
      const lost = as.kind === 'inside' || infinitivesOf(ec).length || would || wouldAlone || unreal || / (can|could|must|should|ought) /.test(wide) || (helperOf(ec) && !/^will /.test(text)) ? undefined
        : want.tense === 'future' ? 'will' : want.aspect === 'perfect' && want.tense === 'present' ? / (has|have|had) /.exec(wide)?.[1] : undefined;
      if (lost) {
        const s = verbFeatures(lang, c.want, verb), now = F.present(c.want);
        if ((lost === 'will' ? s.tense !== 'future' : s.aspect !== 'perfect' && s.tense !== 'past') || (JSON.stringify(now) !== JSON.stringify(c.want) && g.inflect(verb, c.want).ipa === g.inflect(verb, now).ipa)) lose(lost);
      }
      // "let's", "if he came, I would sing": the forms the settings name
      const lets = ec.letUs ? hortativeForm(lang, syn) : undefined;
      if (ec.letUs && !lets) lose("let's");
      const wish = unreal ? unrealForms(lang, syn) : undefined;
      // ("If the boy had come": the same in the pluperfect)
      const had = wish && f.aspect === 'perfect' ? bareWouldHave(lang, syn) : undefined;
      c.want = { ...c.want, ...lets?.bundle, ...(wish ? (ec.joiner === 'if' || asIf ? wish.ifBundle : wish.mainBundle) : {}), ...had, ...would?.bundle };
      if (lets?.wordId) say.preVerb = [lets.wordId];
      if (wish?.wordId ?? would?.wordId) say.postVerb = [(would?.wordId ?? wish?.wordId)!];
    }
    // "asks who runs": the form that verb's questions take ("rogat quis currat")
    const asker = as.kind === 'asked' ? g.word(as.host.verb?.wordIds[0]) : undefined;
    if (asker && takesQuestion(asker)) for (const [cat, vs] of Object.entries(asker.complement?.needs ?? {})) if (vs?.length && !vs.includes(c.want[cat])) c.want = { ...c.want, [cat]: vs[0] };

    // ------------------------------------------------- what the clause says
    if (ec.joiner && !PLURAL_SIDE.includes(ec.joiner)) say.subordinate = true;
    else if (main && afterSubordinate) say.afterSubordinate = true;
    if (main) afterSubordinate = !!say.subordinate;
    if (unreal || would || ec.joiner === 'if' || asker) say.plainNot = true;
    if (command) say.mood = 'command';
    // (not when the question word is the subject: "Who sees the girl?")
    else if (syn.question?.invert && /\?\s*$/.test(english) && main && !ec.joiner && subject?.pronWord?.kind !== 'question') say.mood = 'question';
    if (there) say.existential = true;
    const pairWord = (p: 'neither' | 'either' | 'both') => { const j = p === 'neither' ? 'nor' : p === 'both' ? 'and' : 'or'; return connectors.find((x) => says(x, j) || says(x, p)); };
    if (ec.clausePair) { say.first = pairWord(ec.clausePair)?.id; if (!say.first) lose(ec.clausePair); }
    if (ec.verbPair) { say.pair = pairWord(ec.verbPair)?.id; if (say.pair) close.add(say.pair); else lose(ec.verbPair); }
    if (ec.verb?.negative) {
      const no = syn.negation;
      if (g.word(no?.particleWordId) || (no?.commandWordId && command) || has(no?.verbBundle)) say.negative = true;
      else lose('not');
    }
    adverbs(ec, c);
    if (main && ec === E[0] && ec.adverbs?.length) {
      const first = english.trim().split(/\s+/)[0]?.toLowerCase().replace(/[^a-z']/g, '');
      say.front = ec.adverbs.find((id) => g.word(id) && says(g.word(id)!, first));
    }
    if (as.kind === 'asked' && ec.askAdv) say.joiners = [ec.askAdv];
    // "Be praised!": the passive participle with the command form of "to be"
    if (verb && command && voice === 'passive') {
      const ps = ctx.participles.filter((w) => w.participleOf?.verbId === verb.id && participleDef(lang, w)?.english === 'ed' && (participleDef(lang, w)?.kind ?? 'participle') === 'participle');
      const p = ps.find((w) => participleWording(participleDef(lang, w)!) === 'plain') ?? ps[0];
      const be = words.find((w) => isCopula(w));
      if (p && be) { c.word = be.id; c.want = F.closest(be, { tense: 'present', aspect: 'simple', mood: 'imperative', voice: 'active', person: 2, plural: false }); c.kids.push(node('predicate', p.id)); used.push(verb.id); }
    }
    if (ec.predicate) { const p = predicate(ec.predicate, ec, 'predicate'); if (p) c.kids.push(p); }
    // ("was painted red": said of the subject, as "is red")
    if (ec.objectPredicate) { const p = predicate(ec.objectPredicate, ec, want.voice === 'passive' && !ec.nouns.some((n) => n.rel === 'object') ? 'predicate' : 'objectComplement'); if (p) c.kids.push(p); }

    nouns(ec, c, verb, want.voice === 'passive');
    // what's said of a subject that isn't there still agrees with it
    const loose = ec.nouns.find((n) => n.headless && n.rel === 'subject');
    if (loose && pronWord) say.agrees = node('subject', pronWord.id, { ...(loose.plural ? pronoun({ pronoun: { person: 3, plural: true }, text: 'they' }, ec, 'subject')?.want : {}), ...neuterOr(loose) });
    if (shared && !shared.n.headless) say.agrees = shared.n.pronoun ? pronoun(shared.n, shared.ec, 'subject') : thing(shared.n) ? node('subject', shared.n.wordIds[0], named({ ...shared.n, relative: undefined, owner: undefined, ofNoun: undefined, adjIds: undefined, pronMods: undefined, ptcpObject: undefined, ptcpAgent: undefined, ptcpPlaces: undefined }, shared.ec, 'subject').want) : undefined;
    if (ec.participial) c.kids.push(...participial(ec.participial, ec, !!(kid(c, 'subject')?.word || say.agrees)));

    // ----------------------------------------------- the ones that hang on it
    infinitives(ec, c, f);
    const time = verb && !ec.fragment ? modal(ec, c, verb, { would, wouldAlone, unreal, wouldBy, person, plural, imperfect, inside: as.kind === 'inside' }) : f;
    if (asked) { const q = clause(asked, { kind: 'asked', host: ec }); if (q) c.kids.push(q); else if (asked.askAdv) lose(low(primaryGloss(g.word(asked.askAdv)!))); }
    if (as.kind === 'relative') relativeWord(as, c);
    if (as.kind === 'inside') return asInfinitive(ec, c, time, as.host.verb!.features);

    // "Regnum tenet": the subject pronoun left out, as the settings say
    const s = kid(c, 'subject');
    const mode = syn.subjectPronouns ?? 'never';
    if (s && subject?.pronoun && s.word === pronWord?.id && as.kind !== 'relative' && !ec.fragment && !s.kids.some((k) => k.rel !== 'relative') && (mode === 'always' || (mode === 'verbShows' && lang.grammar.categories.some((x) => lang.grammar.partsOfSpeech.find((p) => p.id === syn.posMap.verb)?.categoryIds.includes(x.id) && x.values.some((v) => numberPerson(x, v.id).person !== undefined))))) {
      say.agrees = node('subject', s.word, s.want);
      if (s.kids.length) s.word = undefined; else { unsaid.add(s); c.kids.splice(c.kids.indexOf(s), 1); }
    }
    // ("…, not without fear", with no word for "without": "he ran, he did not run" would be told of something else)
    if ((ec as Contrast).contrast && !c.kids.some((k) => k.rel !== 'subject') && (shared || !kid(c, 'subject'))) { lose('not'); return undefined; }
    // the verb said once for both: "the boy runs to the house, the girl to the river"
    if (ec.leftOut && !opts.full && (syn.copulaDrop ?? 'never') === 'never' && (!say.negative || ec.onlyHelper)) { say.silent = ec.leftOut === 'verb' ? 'all' : 'helper'; if (c.word) used.push(c.word); }
    return c;
  }

  function adverbs(ec: Clause, c: Node): void {
    const ids = (ec.adverbs ?? []).filter((id) => g.word(id));
    const join = ec.advJoin && ids.length > 1 ? joining(ec.advJoin) : undefined;
    if (ec.advJoin && ids.length > 1 && !join) lose(ec.advJoin);
    ids.forEach((id, k) => {
      const d = ec.adverbDegree?.[id];
      c.kids.push(node('adverb', id, ec.noMore?.includes(id) ? F.gender('n') : d === 'comparative' ? syn.comparison?.degree ?? {} : d ? superlative : {}, k === ids.length - 1 && join ? { join: join.id } : {}));
    });
  }

  /** "good", "good and old", "a good king", said of the subject or the object */
  function predicate(p: NonNullable<Clause['predicate']>, ec: Clause, rel: Rel): Node | undefined {
    const w = g.word(p.wordIds[0]);
    if (!w) { lose(p.text); return undefined; }
    const degree = syn.comparison?.degree;
    if (p.comparative && !has(degree)) lose(`${p.text} (no comparative set up)`);
    if (p.superlative && !has(superlative)) lose(`${p.text} (no superlative set up)`);
    const n = node(rel, w.id, p.kind === 'noun' ? F.number(w, !!p.plural) : { ...(p.comparative ? degree : {}), ...(p.superlative ? superlative : {}) });
    const art = p.kind === 'noun' ? article(p.text) : undefined;
    n.kids.push(...[...(art ? [art.id] : []), ...(p.pronMods ?? []), ...(p.adjIds ?? [])].filter((id) => g.word(id)).map((id) => node('describes', id)));
    for (const m of p.more ?? []) {
      const j = joinOr(m.join);
      if (!j) { lose(low(primaryGloss(g.word(m.id)!))); continue; }
      n.kids.push(node('joined', m.id, m.comparative ? degree ?? {} : {}, { join: j.id, joinAs: m.join }));
    }
    const { pairOpen } = p as Paired;
    if (pairOpen) { const by = p.more?.[0]?.join ?? 'and'; n.opens = g.opener(by as JoinAs, pairOpen)?.id; if (!n.opens) lose(pairOpen); }
    return n;
  }

  /** The nouns of a clause, each in its place. */
  function nouns(ec: Clause, c: Node, verb: Word | undefined, passive: boolean): void {
    // "sing her the song": of two objects the first is the one it's given to; "remains king", "made Marcus consul"
    const objs = ec.nouns.filter((x) => x.rel === 'object' && !x.joined);
    const person = (x: EnglishNoun) => !!x.pronoun || x.wordIds.some((id) => g.word(id)?.kinds?.includes('person'));
    const link = verb && !ec.fragment ? linkingOf(verb) : undefined;
    // "loves the girl more": how much; nobody is given anything
    const howMuch = objs.length === 2 && objs[1].text === 'more' && verb?.valency !== 'ditransitive' && link !== 'object' ? objs[1] : undefined;
    // (as a thing, one: the neuter singular, as in "runs more")
    const amount = howMuch ?? (objs.length === 1 && objs[0].text === 'more' && verb?.valency === 'intransitive' ? objs[0] : undefined);
    if (amount?.pronWord) { amount.gen = 'n'; amount.plural = false; }
    const roleOf = new Map<EnglishNoun, Rel>();
    if (link === 'subject' && objs.length === 1) roleOf.set(objs[0], 'predicate');
    if (link === 'object' && objs.length === 2) roleOf.set(objs[1], 'objectComplement');
    else {
      if (objs.length === 2 && !howMuch) roleOf.set(objs[0], 'indirect');
      if (has(marking.indirect)) for (const x of ec.nouns) if (x.rel === 'to' && person(x)) roleOf.set(x, 'indirect');
    }
    /** the one a joined noun hangs on: the first of its list; and each noun's own node */
    const listOf = new Map<EnglishNoun, Node>();
    const own = new Map<EnglishNoun, Node>();
    const listOpens = new Map<Node, EnglishNoun>();
    let last: Node | undefined;
    ec.nouns.forEach((n, i) => {
      if (n.rel === 'ptcpObject' || n.rel === 'ptcpAgent') return;
      if (n.rel === 'vocative') {
        const v = noun(n, ec, 'called');
        const voc = lang.grammar.categories.map((x) => ({ c: x, v: x.values.find((y) => /vocative/i.test(y.name) || /^VOC$/i.test(y.abbr)) })).find((x) => x.v);
        if (v) c.kids.push(Object.assign(v, { mark: voc ? { [voc.c.id]: voc.v!.id } : marking.subject ?? {} })); else lose(n.text);
        return;
      }
      const absCase = n.absolute ? absoluteCase(lang, syn) : undefined;
      const p = n.absolute && !absCase ? undefined : noun(n, ec, 'object');
      if (!p) {
        // (a subject may be left to the verb; anything else must be said)
        if (!(n.pronoun && n.rel === 'subject' && !n.joined)) lose(n.text);
        return;
      }
      if (n.absolute) { c.kids.push(Object.assign(p, { rel: 'absolute', mark: absCase })); return; }
      own.set(n, p);
      const before = ec.nouns[i - 1];
      if (n.joined) {
        const first = n.joinHead ?? before;
        const to = (first && listOf.get(first)) ?? last;
        if (to) {
          // ("neither the boy, the mother nor the father": the last one's word joins them all)
          const others = to.kids.filter((k) => k.rel === 'joined');
          const joinAs: JoinAs = n.joinedBy ?? others[0]?.joinAs ?? 'and';
          const j = g.joiner(joinAs) ?? g.joiner('and');
          if (!g.joiner(joinAs)) lose(joinAs);
          if (!j) { lose(n.text); return; }
          for (const k of [...others, p]) Object.assign(k, { rel: 'joined', join: j.id, joinAs });
          const opens = (listOpens.get(to) ?? first)?.pairOpen;
          if (!others.length && first) listOpens.set(to, first);
          to.opens = g.opener(joinAs, opens)?.id;
          to.kids.push(p);
          listOf.set(n, to);
          return;
        }
      }
      // "the house of the father": of the noun before it, or of the last one said that has no owner yet
      if (n.rel === 'of' && !n.ofAdj && owners) {
        const prev = before && own.get(before);
        const free_ = (x?: Node) => x && x.word && !kid(x, 'owner') ? x : undefined;
        const to = free_(prev) ?? free_(last);
        if (to) { p.rel = 'owner'; to.kids.push(p); listOf.set(n, p); return; }
      }
      last = p;
      listOf.set(n, p);
      const put = (rel: Rel, more: Partial<Node> = {}) => { c.kids.push(Object.assign(p, { rel, ...more })); };
      const role = roleOf.get(n) ?? ({ subjectComplement: 'predicate', objectComplement: 'objectComplement', indirect: 'indirect' } as Record<string, Rel>)[n.rel];
      if (role) { if (n.rel === 'to' && (n.placeJoin || (n as PlacePair).notHere)) return place(n, p, c, { rel: 'oblique', to: 'any', mark: marking.indirect }); return put(role); }
      if (n === howMuch) return put('oblique', { mark: marking.object ?? {} });
      if (n.rel === 'subject') { const other = kid(c, 'subject'); if (other) Object.assign(other, { rel: 'called', mark: marking.subject ?? {} }); return put('subject'); }
      if (n.rel === 'object') return put('object');
      if (n.rel === 'than' && than) {
        // ("became nothing more than a king": he is the king)
        const isIt = !syn.comparison!.case && ec.nouns.some((x) => roleOf.get(x) === 'predicate' || x.rel === 'subjectComplement') ? marking.subject : undefined;
        const more = isIt ? isIt : !syn.comparison!.case && ec.nouns.some((x) => x.rel === 'object' && x.pronWord?.kind === 'indefinite' && x.adjIds?.length) ? marking.object : undefined;
        p.want = { ...p.want, ...more };
        return put('standard');
      }
      if (n.rel === 'by' && passive) {
        const r = g.rule('agent')!;
        if (r.by) return put('place', { by: r.by });
        return put('agent');
      }
      if (n.ofAdj && owners && !g.placeWord('of')) return place(n, p, c, { rel: 'oblique', to: 'any', mark: marking.possessor });
      const r = where(n);
      if (r) place(n, p, c, r); else lose(n.text);
    });
  }

  /** what says where or when it is: a word, else a case */
  function where(n: EnglishNoun): Rule | undefined {
    const by = (mark?: Bundle): Rule | undefined => (has(mark) ? { rel: 'oblique', to: 'any', says: n.rel, mark } : undefined);
    if (n.text === 'in house' && /\bat home\b/i.test(english)) return by(marking.location) ?? placeOf(n.rel);
    if (n.gerund) {
      const w = thing(n)!;
      // (a gerund has only some of the cases)
      const real = (r?: Rule) => (r && !inflect(lang, w, g.complete(w, r.mark ?? (r.by ? governedCases(g.word(r.by.word)!)[0]?.bundle : undefined) ?? {}), ctx).missing ? r : undefined);
      if (n.rel === 'by') { const r = real(by(marking.instrument) ?? g.placeCase('by')); if (r) return r; }
      return g.placeWord(n.rel) ? real(g.placeWord(n.rel)) : real(g.placeCase(n.rel));
    }
    // "for three years", "on that day": a time takes the object's or the instrument's case; "in the night" as "in the house"
    if (n.wordIds.some((id) => { const x = g.word(id); return !!x && (isTimeWord(x) || (n.rel === 'for' && n.plural && !!n.adjIds?.length && isOccasion(x))); })) {
      const r = (/^(in|at)$/.test(n.rel) && !g.placeWord(n.rel) ? by(marking.location) : undefined) ?? (n.rel === 'for' && !/\b(first|second|third|last|next) time$/.test(n.text) ? by(marking.object) : ['on', 'in', 'at', 'during'].includes(n.rel) ? by(marking.instrument) : undefined);
      if (r) return r;
    }
    return placeOf(n.rel);
  }

  /** a place, after the one before it and "and" when they're joined */
  function place(n: EnglishNoun, p: Node, c: Node, r: Rule): void {
    at(p, r);
    if ((n as PlacePair).notHere) { p.opens = g.opener('but', 'not')?.id; if (!p.opens) lose('not'); }
    const j = n.placeJoin ? joinOr(n.placeJoin) : undefined;
    if (j) {
      p.join = j.id;
      // (the one before may be in a case of its own, or the one it's given to: the two stay together)
      const same = c.kids.filter((k) => k.rel === 'place' || k.rel === 'oblique' || k.rel === 'indirect');
      const prev = same[same.length - 1];
      if (prev) { if (prev.rel === 'indirect') prev.mark = marking.indirect ?? {}; prev.rel = 'place'; }
      p.rel = 'place';
    } else if (r.by && n.comma) p.comma = true;
    c.kids.push(p);
  }

  /** "Seeing the girl (and singing), the boy ran" */
  function participial(pt: EnglishParticipial, ec: Clause, agrees: boolean): Node[] {
    const more = pt.more ? participial(pt.more, ec, agrees) : [];
    if (!pt.wordId || !g.word(pt.wordId) || !agrees) { lose([pt.text, ...pt.nouns.map((n) => n.text)].join(' '), ...pt.unknown, ...saidIn((pt as WithUnder).under ?? {})); return more; }
    const c = node('participial', pt.wordId, {}, { clause: {} });
    for (const id of pt.adverbs ?? []) c.kids.push(node('adverb', id));
    nouns({ nouns: pt.nouns, unknown: [] }, c, undefined, participleDef(lang, g.word(pt.wordId)!)?.english === 'ed');
    lose(...pt.unknown);
    const { under: u } = pt as WithUnder;
    if (u) under(u, c, ec);
    const and = joining('and');
    if (more.length && and) { for (const m of more) c.kids.push(Object.assign(m, { rel: 'joined', join: and.id })); return [c]; }
    return [c, ...more];
  }

  /** "wants to run", "says that he runs and (that) she sings": the infinitives on a verb */
  function infinitives(ec: Clause, c: Node, f: Features): void {
    let first: Node | undefined;
    void f;
    for (const h of infinitivesOf(ec)) {
      const x = clause(h.ec, { kind: 'inside', host: ec });
      if (!x) continue;
      if (h.asSubject) { if (kid(c, 'subjectInfinitive')) { x.rel = 'joined'; x.join = joinOr(h.joiner ?? 'and')?.id; kid(c, 'subjectInfinitive')!.kids.push(x); } else { x.rel = 'subjectInfinitive'; c.kids.push(x); } continue; }
      if (!first) { first = x; c.kids.push(x); continue; }
      // ("ordered the boy to stand, the other to run": a comma)
      if (h.joiner) { const j = joinOr(h.joiner); if (!j) { lose(h.ec.verb!.text); continue; } x.join = j.id; }
      x.rel = 'joined';
      first.kids.push(x);
    }
  }
  /** the clause it was worked out as → an infinitive on its host */
  function asInfinitive(ec: Clause, c: Node, time: Features, host: Features): Node | undefined {
    const w = g.word(c.word);
    const b = w && F.infinitive(w, time, host);
    if (!b) { lose(ec.verb!.text); return undefined; }
    const future = bundleWants(lang, b, ['future']);
    if (time.mood === 'conditional' && !(host.tense === 'past' && future)) lose('would');
    if (time.tense === 'future' && !future) lose('will');
    const had = time.aspect === 'perfect' ? ec.verb!.text.split(' ').find((x) => /^(had|has|have)$/.test(x)) : undefined;
    if (had && bundleWants(lang, b, ['present'])) lose(had);
    if (c.clause!.negative && !syn.negation?.particleWordId) { c.clause!.negative = false; lose('not'); }
    c.want = b;
    return c;
  }

  /** "can run", "must run", "has to run": the language's verb for it with the verb as its infinitive, or a gerundive. Gives back what the clause says of the time. */
  function modal(ec: Clause, c: Node, verb: Word, x: { would: unknown; wouldAlone: boolean; unreal: boolean; wouldBy(w: Word, v: VerbFeatures['voice']): { bundle?: Bundle } | undefined; person: number; plural: boolean; imperfect: VerbFeatures['aspect']; inside: boolean }): Features {
    const f: Features = ec.verb!.features;
    const say = c.clause!;
    const t = ` ${ec.verb!.text.toLowerCase()} `;
    const key = / (can|could|cannot) /.test(t) ? 'can' : / must /.test(t) ? 'must' : / should /.test(t) ? 'should' : / able /.test(t) ? 'be able to' : / (has|have|had) to /.test(t) ? 'have to' : undefined;
    if (!key || /^(to )?(must|can|should|have to|be able to|ought to|may)$/i.test(clean(primaryGloss(verb)))) return f;
    const time: Features = x.inside ? { ...f, aspect: 'simple', tense: / (could|had|was|were) /.test(t) ? 'past' : f.tense === 'future' ? 'future' : 'present' } : f;
    const passive = (f.voice === 'passive' && !/ to (?!be )\w+ $/.test(t)) || / to be \w+(ed|en|n)\b/.test(t) || / be (read|done|made|seen|taken|given|written|said|kept|held|won|built|sent)\b/.test(t);
    const word = SAME[key].map((s) => words.find((w) => g.kind(w) === 'verb' && w.meanings.some((m) => low(m.gloss).replace(/^to /, '') === s))).find(Boolean);
    const needs = !!word && word.meanings.some((m) => /^(to )?need$/.test(low(m.gloss)));
    const passInf = passive ? F.passiveInfinitive(verb) : undefined;
    const person = x.person as 1 | 2 | 3;
    const object = kid(c, 'object');
    // no verb for "must": the gerundive with "to be" ("liber legendus est" = the book has to be read; "mihi liber legendus
    // est" = I have to read the book, whoever must in the obligation case)
    const gerundive = (key === 'have to' || key === 'must') && (!word || (needs && ((key === 'have to' && !say.negative) || (passive && !passInf)))) ? ctx.participles.find((w) => w.participleOf?.verbId === verb.id && participleDef(lang, w)?.kind === 'gerundive') : undefined;
    const be = gerundive && words.find((w) => g.kind(w) === 'verb' && isCopula(w));
    const whoMust = has(syn.obligationAgentCase) ? syn.obligationAgentCase : marking.indirect;
    if (gerundive && be && (passive || (object && whoMust))) {
      if (!passive) {
        const s = kid(c, 'subject');
        if (s) Object.assign(s, { rel: 'oblique', mark: whoMust });
        object!.rel = 'subject';
      }
      const s = kid(c, 'subject');
      c.word = be.id;
      c.want = F.closest(be, { tense: / (had|was|were|did) /.test(t) ? 'past' : / will /.test(t) ? 'future' : 'present', aspect: 'simple', mood: 'indicative', voice: 'active', person: passive ? person : 3, plural: passive ? x.plural : nounNumber(lang, s?.want) });
      c.kids.push(node('predicate', gerundive.id));
      if (f.mood === 'conditional' && !x.inside) lose('would');
      used.push(verb.id);
      return time;
    }
    if (!word) { lose(key); return time; }
    const conditional = f.mood === 'conditional';
    // "could have run", "should have run": the pluperfect of the form that says "would"; "must have run": the infinitive's
    const haveRun = / (can|could|must|should) have (?!to )\S/.test(t);
    const didOf = haveRun && key !== 'must';
    const needed = key === 'should' && needs;
    const past = needed || didOf;
    let form = F.closest(word, { tense: past ? 'past' : / must have \S/.test(t) ? 'present' : / (could|had|was|were|did) /.test(t) ? 'past' : / will /.test(t) ? 'future' : 'present', aspect: didOf ? 'perfect' : needed ? x.imperfect : 'simple', mood: past ? 'subjunctive' : conditional && F.hasConditional ? 'conditional' : 'indicative', voice: 'active', person, plural: x.plural });
    if (didOf) { const s = verbFeatures(lang, form, word); if (s.aspect !== 'perfect' || s.tense !== 'past' || (s.mood !== 'subjunctive' && s.mood !== 'conditional')) lose('have'); }
    // "I would be able to run": "would" goes on the verb for "can"
    if (conditional && !x.inside) {
      const wb = x.unreal ? unrealForms(lang, syn)?.mainBundle : x.wouldBy(word, 'active');
      if (wb) form = { ...form, ...(x.unreal ? (wb as Bundle) : (wb as { bundle?: Bundle }).bundle) };
      else if (!F.hasConditional) lose('would');
    }
    const had = haveRun && key === 'must' ? F.infinitive(verb, { tense: 'past', aspect: 'perfect', ...(passive ? { voice: 'passive' as const } : {}) }, { tense: 'present' }) : undefined;
    const hadOk = !!had && !bundleWants(lang, had, ['present']) && (!passive || verbFeatures(lang, had).voice === 'passive');
    if (haveRun && key === 'must' && !hadOk) lose('have');
    const inf = hadOk ? had : passive ? passInf : F.infinitive(verb, { tense: 'present', aspect: 'simple' }, { tense: 'present' });
    if (!inf) { lose(ec.verb!.text); return time; }
    // "must not run" is "need not-to-run"; "does not have to run" is "not need to run"
    const forbids = needs && key === 'must' && !!say.negative && !!syn.negation?.particleWordId;
    const i = node('infinitive', verb.id, inf, { clause: { negative: forbids } });
    if (forbids) say.negative = false;
    // (a "not" as a statement has it, though the form is a wish's)
    if (say.negative) say.plainNot = true;
    const take = c.kids.filter((k) => k.rel === 'object' || k.rel === 'objectComplement');
    c.kids = c.kids.filter((k) => !take.includes(k));
    i.kids.push(...take);
    const own = kid(c, 'infinitive');
    if (own) {
      c.kids.splice(c.kids.indexOf(own), 1);
      const join = oneModal.get(ec);
      // "can run and sing": the others beside the first; "can try to run": on it
      if (join) { const more = own.kids.filter((k) => k.rel === 'joined'); own.kids = own.kids.filter((k) => k.rel !== 'joined'); i.kids.push(Object.assign(own, { rel: 'joined', join }), ...more); } else i.kids.push(own);
    }
    c.kids.push(i);
    c.word = word.id;
    c.want = form;
    used.push(verb.id);
    return time;
  }

  /** the relative word in its own clause: like its noun, in the case of what it does here */
  function relativeWord(as: Extract<As, { kind: 'relative' }>, c: Node): void {
    const h = thing(as.head);
    const p = node('object', relWord!.id, { ...(h && !as.head.pronoun ? fixedValues(lang, h, ctx) : as.head.headless ? neuterOr(as.head) : /^(she|her)$/.test(as.head.text) ? F.gender('f') : {}), ...F.number(relWord!, as.head.plural) });
    const { role } = as;
    const instead = (rel: Rel) => { c.kids = c.kids.filter((k) => k.rel !== rel); p.rel = rel; c.kids.push(p); };
    if (as.goesOn) c.clause!.shares = true;
    // "the gift (that) the girl had shown him": he is who it was shown to
    const whom = role === 'object' ? kid(c, 'object') : undefined;
    if (whom && has(marking.indirect) && !kid(c, 'indirect')) whom.rel = 'indirect';
    if (role === 'subject' || role === 'object') { instead(role); return; }
    // ("with whom I walk and run": said once)
    if (as.goesOn) return;
    if (role === 'possessor') {
      const owned = kid(c, 'subject') ?? kid(c, 'object') ?? c.kids.find((k) => k.word && g.kind(g.word(k.word)!) === 'noun');
      if (owned) owned.kids = [...owned.kids.filter((k) => k.rel !== 'owner'), Object.assign(p, { rel: 'owner' })]; else lose('whose');
      return;
    }
    if (role === 'to' && has(marking.indirect)) { p.rel = 'indirect'; c.kids.push(p); return; }
    const r = placeOf(nearest(role));
    if (r) c.kids.push(at(p, r)); else lose(role);
  }

  // ---------------------------------------------------------- the sentence
  const clauses: Node[] = [];
  let set: Node[] = [];
  const absCase = absoluteCase(lang, syn);
  for (const { ec, asked } of tops) {
    let word = joining(ec.joiner);
    if (!word && ec.joiner === 'whether' && (word = joining('if'))) said.add('whether');
    // "after the city had been taken", with no word for "after": an absolute phrase on the clause beside it
    if (absCase && ec.joiner && !word && ec.verb?.wordIds.length && ['after', 'with', 'once', 'before', 'while', 'when', 'as'].includes(ec.joiner)) {
      const s = ec.nouns.find((n) => n.rel === 'subject' && thing(n));
      const passive = ec.verb.features.voice === 'passive';
      const kind = passive ? 'ed' : ec.verb.features.aspect === 'progressive' ? 'ing' : undefined;
      const p = kind && ctx.participles.find((w) => w.participleOf?.verbId === ec.verb!.wordIds[0] && participleDef(lang, w)?.english === kind);
      if (s && p && !infinitivesOf(ec).length && !ec.predicate) {
        const n = noun(s, ec, 'absolute')!;
        const d = node('describes', p.id);
        const rest = ec.nouns.slice(ec.nouns.indexOf(s) + 1);
        const c = node('main', p.id, {}, { clause: {} });
        nouns({ nouns: [s, ...rest], unknown: [] }, c, undefined, passive);
        // (what's joined to the subject or belongs to it came with it)
        const s2 = kid(c, 'subject')!;
        adverbs(ec, d);
        d.kids.push(...c.kids.filter((k) => k !== s2));
        set.push(Object.assign(n, { kids: [...s2.kids, d], opens: s2.opens, mark: absCase }));
        lose(...ec.unknown);
        if (ec.verb.negative) lose('not');
        continue;
      }
    }
    const c = clause(ec, { kind: 'main' }, asked);
    // (one the reader put there itself isn't missing, nor "that", which English can leave out; "then" after "if" only sets
    // the two apart)
    const typed = !!ec.joiner && ec.joiner !== 'that' && new RegExp(`\\b${ec.joiner}\\b`, 'i').test(english) && !(ec.joiner === 'then' && E.some((x) => x.joiner === 'if'));
    if (!word && typed && !said.has(ec.joiner!)) lose(ec.joiner);
    if (!c) continue;
    const lead = joining(ec.lead);
    if (ec.lead && !lead) lose(ec.lead);
    c.clause!.joiners = [lead?.id, word?.id].filter((x): x is ID => !!x);
    if (set.length) { c.kids.unshift(...set); set = []; }
    clauses.push(c);
  }
  // (one that comes last goes with the clause before it)
  if (set.length && clauses.length) clauses[clauses.length - 1].kids.unshift(...set);
  const there = new Set(clauses.flatMap((c) => [...walk(c)]));
  const placed = new Set(made.filter(([, p]) => !p.word || there.has(p) || unsaid.has(p)).map(([n]) => n));
  for (const [n] of made) if (!placed.has(n)) lose(n.text);
  for (const c of clauses) for (const n of walk(c)) scrub(n);
  return { clauses, missing, notes, used, said, close };

  /** a word tagged "Don't use when translating" is left out wherever it is, and listed; what's joined to it takes its place */
  function scrub(n: Node): void {
    n.kids = n.kids.flatMap((k) => {
      const by = g.word(k.by?.word);
      if (by && !free(by)) { lose(low(primaryGloss(by)), low(primaryGloss(g.word(k.word)!))); return []; }
      const w = g.word(k.word);
      if (!w || free(w) || k.clause) return [k];
      lose(low(primaryGloss(w)));
      const [next, ...more] = k.kids.filter((x) => x.rel === 'joined');
      return next ? [{ ...next, rel: k.rel, join: k.join, joinAs: undefined, by: k.by, mark: k.mark, kids: [...next.kids, ...more] }] : [];
    });
  }
}

