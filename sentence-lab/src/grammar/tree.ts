/**
 * A sentence as a tree: what each word is to the one it belongs to, and what is meant by it. English is turned into it,
 * and the language is built from it (and, in the next part of stage 2, read into it).
 *
 * The tree says what is meant, never how it looks: `want` holds the values the meaning asks for (plural, past), and the
 * values a word gets from its place (the object's case, an adjective's gender) are left to the rules (rules.ts).
 */
import type { ID } from '../engine';

export type Bundle = Record<ID, ID>;

export type Rel =
  // in a clause
  | 'subject' | 'object' | 'indirect' | 'objectComplement' | 'infinitive' | 'subjectInfinitive'
  | 'location' | 'instrument' | 'place' | 'oblique' | 'adverb' | 'predicate' | 'standard' | 'absolute' | 'participial'
  // to a noun
  | 'describes' | 'owner' | 'beside' | 'relative' | 'agent'
  // to any of them: "the boy and the girl", "ran and sang"
  | 'joined'
  // to nothing (`called`: named before it, "Rufus, run!")
  | 'main' | 'asked' | 'called';

export interface Node {
  rel: Rel;
  /** the word it is; none: only what hangs on it is said ("who runs is good") */
  word?: ID;
  want: Bundle;
  kids: Node[];
  /** the values its place gives it, where that is chosen by meaning ("in the house" as a locative) */
  mark?: Bundle;
  /** the small word that goes with it, and which of its meanings: "under the house" */
  by?: { word: ID; meaning?: number };
  /** the word before it that joins it to the one before ("and"), and what that says */
  join?: ID;
  joinAs?: JoinAs;
  /** the word before the first of a pair: "both", "neither" */
  opens?: ID;
  /** set off from the one before by a comma */
  comma?: boolean;
  /** beside another noun with no commas: "King Rufus" */
  bare?: boolean;
  /** what only a clause has */
  clause?: ClauseSays;
}
export type JoinAs = 'and' | 'or' | 'nor' | 'but' | 'rather than';
export type Order = 'SOV' | 'SVO' | 'VSO' | 'VOS' | 'OVS' | 'OSV';

export interface ClauseSays {
  mood?: 'statement' | 'question' | 'command';
  negative?: boolean;
  /** "not" as a statement has it, though the form is a wish's */
  plainNot?: boolean;
  /** "there is a boy" */
  existential?: boolean;
  /** it hangs on another by a joining word; it comes right after one that does */
  subordinate?: boolean;
  afterSubordinate?: boolean;
  /** the joining words before it: "but when …" */
  joiners?: ID[];
  /** the subject left out, which what's said of it still agrees with */
  agrees?: Node;
  /** an adverb the English has first */
  front?: ID;
  /** the word joining its adverbs */
  adverbJoin?: ID;
  /** small words right before and after the verb ("let's", "would") */
  preVerb?: ID[];
  postVerb?: ID[];
  /** "neither" before the whole clause; before all that's said of the subject */
  first?: ID;
  pair?: ID;
  /** its verb isn't said: `all` of it, or only the `helper` */
  silent?: 'all' | 'helper';
  /** its question word comes first, with what goes with it */
  asks?: boolean;
  /** "who runs and sings": the relative word was said before, here it only tells the verb its person */
  shares?: boolean;
  /** no verb was meant at all: "An old house." */
  fragment?: boolean;
  /** another order than the language's usual one */
  order?: Order;
  adjective?: 'before' | 'after';
  participle?: 'before' | 'after';
  genitive?: 'before' | 'after';
}

export const node = (rel: Rel, word: ID | undefined, want: Bundle = {}, more: Partial<Node> = {}): Node => ({ rel, word, want, kids: [], ...more });
export const kid = (n: Node, rel: Rel): Node | undefined => n.kids.find((k) => k.rel === rel);
export const kids = (n: Node, ...rels: Rel[]): Node[] => n.kids.filter((k) => rels.includes(k.rel));
export function* walk(n: Node): Generator<Node> { yield n; for (const k of n.kids) yield* walk(k); }
