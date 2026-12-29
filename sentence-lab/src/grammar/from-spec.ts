/** `buildClause` with the new rules: the same input, the same kind of answer. */
import type { BuiltClause, ClauseSpec, InfinitiveSpec, LanguageDoc, ParticipialSpec, PhraseSpec } from '../engine';
import { grammarOf, type Grammar } from './rules';
import { isWord, sayClause, write, type Said } from './say';
import { node, type JoinAs, type Node, type Rel } from './tree';

type Places = NonNullable<ClauseSpec['adpositional']>;

function thing(g: Grammar, rel: Rel, p: PhraseSpec, more: Partial<Node> = {}): Node {
  const n = node(rel, p.wordId, p.bundle, more);
  for (const m of p.modifiers ?? []) {
    const d = thing(g, 'describes', { ...m, agent: undefined }, m.joinId ? { join: m.joinId } : {});
    for (const x of m.places ?? []) d.kids.push(place(g, x));
    if (m.agent) d.kids.push(thing(g, 'agent', m.agent));
    n.kids.push(d);
  }
  if (p.object) n.kids.push(thing(g, 'object', p.object));
  if (p.possessor) n.kids.push(thing(g, 'owner', p.possessor));
  if (p.beside) n.kids.push(thing(g, 'beside', p.beside, p.beside.bare ? { bare: true } : {}));
  // (what's joined to something said of the subject brings its own word for "and")
  const as: JoinAs = p.join ?? 'and';
  if (p.and?.length) {
    const how = p.notFirst ? 'not' : p.eitherFirst ? 'either' : p.bothFirst ? 'both' : undefined;
    const join = g.joiner(as) ?? g.joiner('and');
    n.opens = p.and.some((x) => x.joinId) ? undefined : g.opener(as, how)?.id;
    for (const x of p.and) n.kids.push(thing(g, 'joined', x, { join: x.joinId ?? join?.id, joinAs: as }));
  }
  return n;
}
const place = (g: Grammar, x: Places[number]): Node => thing(g, x.wordId ? 'place' : 'oblique', x.noun, { ...(x.wordId ? { by: { word: x.wordId, meaning: x.meaning } } : { mark: x.case }), ...(x.join ? { join: x.join } : {}), ...(x.comma ? { comma: true } : {}) });

interface Own { subject?: PhraseSpec; object?: PhraseSpec; indirect?: PhraseSpec; predicate?: PhraseSpec; comparison?: PhraseSpec; adpositional?: Places; obliques?: ClauseSpec['obliques']; adverbs?: PhraseSpec[] }
function own(g: Grammar, n: Node, s: Own): void {
  if (s.subject) n.kids.push(thing(g, 'subject', s.subject));
  if (s.object) n.kids.push(thing(g, 'object', s.object));
  if (s.indirect) n.kids.push(thing(g, 'indirect', s.indirect));
  if (s.predicate) n.kids.push(thing(g, 'predicate', s.predicate));
  if (s.comparison) n.kids.push(thing(g, 'standard', s.comparison));
  // ("to the house and to the river", with a case: among those with a word, in the order they came)
  for (const x of s.adpositional ?? []) n.kids.push({ ...place(g, x), rel: 'place' });
  for (const x of s.obliques ?? []) n.kids.push(thing(g, 'oblique', x.noun, { mark: x.case }));
  for (const a of s.adverbs ?? []) n.kids.push(node('adverb', a.wordId, a.bundle));
}
function infinitive(g: Grammar, rel: Rel, s: InfinitiveSpec, join?: string): Node {
  const n = node(rel, s.verb.wordId, s.verb.bundle, { clause: { negative: s.negative }, ...(join ? { join } : {}) });
  own(g, n, s);
  if (s.infinitive) n.kids.push(infinitive(g, 'infinitive', s.infinitive));
  for (const x of s.and ?? []) n.kids.push(infinitive(g, 'joined', x.infinitive, x.wordId || undefined));
  return n;
}
function participial(g: Grammar, s: ParticipialSpec, join?: string): Node {
  const n = node(join ? 'joined' : 'participial', s.wordId, {}, join ? { join } : {});
  own(g, n, { ...s, subject: undefined });
  if (s.more && s.joinId) n.kids.push(participial(g, s.more, s.joinId));
  return n;
}

export function treeOfSpec(g: Grammar, s: ClauseSpec): Node {
  const { mood, negative, plainNot, existential, subordinate, afterSubordinate, adverbJoin, preVerb, postVerb, order, adjective, participle, genitive } = s;
  const n = node('main', s.verb.wordId, s.verb.bundle, { clause: { mood, negative, plainNot, existential, subordinate, afterSubordinate, preVerb, postVerb, order, adjective, participle, genitive, front: s.frontAdverb, first: s.clauseFirst, pair: s.pairWord, ...(s.agrees ? { agrees: thing(g, 'subject', s.agrees) } : {}) } });
  own(g, n, s);
  const advs = n.kids.filter((k) => k.rel === 'adverb');
  if (adverbJoin && advs.length > 1) advs[advs.length - 1].join = adverbJoin;
  if (s.location) n.kids.push(thing(g, 'location', s.location));
  if (s.instrument) n.kids.push(thing(g, 'instrument', s.instrument));
  if (s.objectComplement) n.kids.push(thing(g, 'objectComplement', s.objectComplement));
  if (s.infinitive) n.kids.push(infinitive(g, 'infinitive', s.infinitive));
  if (s.infinitiveSubject) n.kids.push(infinitive(g, 'subjectInfinitive', s.infinitiveSubject));
  for (const a of s.absolutes ?? []) n.kids.push(thing(g, 'absolute', a.noun, { mark: a.case }));
  if (s.participial) n.kids.push(participial(g, s.participial));
  return n;
}

export function buildClause(lang: LanguageDoc, spec: ClauseSpec): BuiltClause {
  const g = grammarOf(lang);
  g.forget();
  const said = sayClause(g, treeOfSpec(g, spec));
  const join = (key: 'spelling' | 'ipa' | 'morphs' | 'gloss', sep: string) => [...said.before, said.words].map((ws) => write(g, ws, key)).filter(Boolean).join(sep);
  const text = join('spelling', ', ');
  // (what's set off by a comma has it on the word before)
  const flat = (ws: Said[]): Said[] => ws.reduce<Said[]>((out, w) => { if (isWord(w)) out.push(w); else { const k = out.length - 1; if (w.aside!.commas && k >= 0 && !out[k].spelling.endsWith(',')) out[k] = { ...out[k], spelling: `${out[k].spelling},` }; out.push(...flat(w.aside!.words)); } return out; }, []);
  const end = spec.mood === 'question' ? '?' : spec.mood === 'command' ? '!' : '.';
  return { words: flat([...said.before.flat(), ...said.words]).map(({ from: _f, aside: _a, ...w }) => w), text: text ? text[0].toUpperCase() + text.slice(1) + end : '', ipa: join('ipa', ' '), morphs: join('morphs', ' '), gloss: join('gloss', ' '), errors: said.errors };
}
