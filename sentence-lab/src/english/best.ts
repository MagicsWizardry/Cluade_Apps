/**
 * The parser's first tree is its best guess from the English alone. Where the dictionary shows that guess to be wrong
 * ("the soldiers flee" read as a noun, "ran the house" with a verb that takes no object), it parses again with that
 * ruled out, and the reading with the fewest signs of trouble is kept.
 */
import type { LanguageDoc, Lex } from '../engine';
import type { English, Limits } from './model';
import { readTree, type TreeReading } from './read';

/** how much of the sentence came out wrong, as far as can be told without building it */
export const trouble = (r: TreeReading): number => r.left.length * 2 + r.odd.length * 2 + r.clauses.reduce((n, c) => n + c.unknown.length, 0);

const set = (s: string) => new Set(s.split(' '));
/** what can't hang on a word of this kind, and what such a word can't be to another */
const NOT_UNDER: Partial<Record<Lex['kind'], Set<string>>> = {
  verb: set('det amod compound nummod poss predet nmod case'),
  noun: set('nsubj nsubjpass aux auxpass dobj expl mark prt xcomp ccomp advcl dative acomp attr oprd'),
  adj: set('nsubj nsubjpass aux auxpass dobj expl dative'),
};
const NOT_AS: Partial<Record<Lex['kind'], Set<string>>> = {
  verb: set('compound nsubj nsubjpass dobj pobj attr appos nmod advmod prep det dative npadvmod'),
  noun: set('aux auxpass prep prt mark xcomp advcl advmod det cc case'),
  adj: set('aux auxpass prep prt mark cc case'),
};
const TAGS: Partial<Record<Lex['kind'], ReadonlySet<string>>> = {
  verb: set('VB VBD VBG VBN VBP VBZ'), noun: set('NN NNS NNP NNPS'), adj: set('JJ JJR JJS'),
};

function limitsFrom(r: TreeReading, before: Ruled): Ruled | undefined {
  const next: Ruled = { kinds: new Map(before.kinds), noObject: new Set(before.noObject), arcs: new Set(before.arcs) };
  for (const { word, why } of r.odd) {
    if (why === 'object') next.noObject.add(word);
    if (why === 'role') next.arcs.add(`${r.words[word].head}>${word}`);
    // (told by the dictionary alone only where it has the word as one thing)
    const kinds = r.kinds[word].filter((k) => TAGS[k]);
    if (why === 'kind' && kinds.length === 1 && r.kinds[word].length === 1) next.kinds.set(word, kinds[0]);
  }
  return size(next) > size(before) ? next : undefined;
}
interface Ruled { kinds: Map<number, Lex['kind']>; noObject: Set<number>; arcs: Set<string> }
const size = (r: Ruled) => r.kinds.size + r.noObject.size + r.arcs.size;
const asLimits = ({ kinds, noObject, arcs }: Ruled): Limits => ({
  tags: (i) => { const k = kinds.get(i); return k ? TAGS[k] : undefined; },
  arc: (head, child, dep) => {
    const d = dep.split('||')[0];
    if (noObject.has(head) && (d === 'dobj' || d === 'dative')) return false;
    if (arcs.has(`${head}>${child}`)) return false;
    const h = kinds.get(head), c = kinds.get(child);
    return !(h && NOT_UNDER[h]?.has(d)) && !(c && NOT_AS[c]?.has(d));
  },
});

export function readBest(lang: LanguageDoc, typed: string, english: English): TreeReading {
  let best = readTree(lang, typed, english);
  let last = best;
  let ruled: Ruled = { kinds: new Map(), noObject: new Set(), arcs: new Set() };
  for (let k = 0; k < 3 && trouble(last) > 0; k++) {
    const more = limitsFrom(last, ruled);
    if (!more) break;
    ruled = more;
    last = readTree(lang, typed, english, asLimits(ruled));
    if (trouble(last) < trouble(best)) best = last;
  }
  return best;
}
