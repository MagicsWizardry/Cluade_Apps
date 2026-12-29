/**
 * The grammar of one language as one list of rules, made from its settings. Each says that a word may belong to another
 * as this or that, what form it then has, what small word goes with it and on which side it stands.
 *
 * Building looks a rule up by what the word is to its head, and forms and places it. Reading (../reading)
 * looks the same rules up by the form it finds.
 */
import {
  caseMayMean, casePreps, completeBundle, governedCases, inflect, isArticle, notForTranslation, passiveAgent, pronounPos, resolveSyntax, sentenceContext, wordKind,
  type ID, type LanguageDoc, type ResolvedSyntax, type Word,
} from '../engine';
import type { Bundle, JoinAs, Node, Order, Rel } from './tree';

export interface Rule {
  rel: Rel;
  /** what kind of word it belongs to */
  to: 'verb' | 'noun' | 'any';
  /** the values it has there */
  mark?: Bundle;
  /** it takes the gender, number and case of what it belongs to */
  agrees?: boolean;
  /** the small word with it, which of its meanings, and what that says in English */
  by?: { word: ID; meaning?: number };
  says?: string;
  /** which side of a noun; among a clause's words the `slots` say it */
  side?: 'before' | 'after';
}

export type Slot = Rel | 'verb';

export interface Grammar {
  lang: LanguageDoc;
  syn: ResolvedSyntax;
  ctx: ReturnType<typeof sentenceContext>;
  rules: Rule[];
  /** the rule for this, where there is one of it */
  rule(rel: Rel): Rule | undefined;
  /** "under", "to": the word that says it, else the case that does */
  placeWord(says: string): Rule | undefined;
  placeCase(says: string): Rule | undefined;
  /** the word with this meaning among those that join clauses and words */
  joiner(says: string): Word | undefined;
  /** the word before the first of two: "both … and" */
  opener(as: JoinAs, how?: 'not' | 'either' | 'both' | 'neither'): Word | undefined;
  order(n?: Node): Order;
  verbLast(n?: Node): boolean;
  /** the parts of a clause in the order they're said */
  slots(n: Node): Slot[];
  word(id: ID | undefined): Word | undefined;
  kind(w: Word): ReturnType<typeof wordKind>;
  isPronoun(w: Word | undefined): boolean;
  isArticle(w: Word | undefined): boolean;
  /** `completeBundle` and `inflect`, remembered for as long as one sentence is worked on: a sentence is said many times */
  complete(w: Word, b: Bundle): Bundle;
  inflect(w: Word, b: Bundle): ReturnType<typeof inflect>;
  /** a new sentence: words may have changed since */
  forget(): void;
}

const full = (b?: Bundle): b is Bundle => !!b && Object.keys(b).length > 0;
const clean = (g: string) => g.trim().toLowerCase();

// (made anew when a word was added or the sentence settings changed, as `sentenceContext` is)
const made = new WeakMap<LanguageDoc, { g: Grammar; words: number; settings: string }>();
export function grammarOf(lang: LanguageDoc): Grammar {
  const settings = JSON.stringify(lang.grammar.syntax ?? null);
  let m = made.get(lang);
  if (!m || m.words !== lang.words.length || m.settings !== settings) made.set(lang, (m = { g: makeGrammar(lang), words: lang.words.length, settings }));
  return m.g;
}

function makeGrammar(lang: LanguageDoc): Grammar {
  const syn = resolveSyntax(lang);
  const ctx = sentenceContext(lang);
  const rules: Rule[] = [];
  const marking = syn.roleMarking;

  // what belongs to a verb
  for (const rel of ['subject', 'object', 'indirect', 'location', 'instrument'] as const) rules.push({ rel, to: 'verb', mark: marking[rel] ?? {} });
  rules.push({ rel: 'predicate', to: 'verb', mark: marking.subject ?? {}, agrees: true });
  rules.push({ rel: 'objectComplement', to: 'verb', mark: marking.object ?? {}, agrees: true });
  rules.push({ rel: 'adverb', to: 'verb' }, { rel: 'infinitive', to: 'verb', mark: marking.object ?? {} }, { rel: 'subjectInfinitive', to: 'verb' }, { rel: 'participial', to: 'verb', agrees: true }, { rel: 'absolute', to: 'verb' });
  const agent = passiveAgent(lang, syn);
  rules.push({ rel: 'agent', to: 'any', ...(agent?.wordId ? { by: { word: agent.wordId } } : { mark: agent?.case ?? marking.instrument ?? {} }) });
  // the small words, with the case each of their meanings asks for
  const side = syn.adposition === 'post' ? 'after' : 'before';
  for (const w of lang.words) {
    if (wordKind(syn, w) !== 'adposition') continue;
    const cases = governedCases(w);
    w.meanings.forEach((m, i) => rules.push({ rel: 'place', to: 'any', by: { word: w.id, meaning: i }, says: clean(m.gloss), mark: (cases.find((c) => c.i === i) ?? cases[0])?.bundle, side }));
  }
  // the cases that say it alone
  const cats = new Set(Object.values(marking).flatMap((m) => Object.keys(m ?? {})));
  for (const cid of cats) {
    const c = lang.grammar.categories.find((x) => x.id === cid);
    for (const v of c?.values ?? []) for (const p of casePreps(c!, v.id)) rules.push({ rel: 'oblique', to: 'any', says: p, mark: { [cid]: v.id } });
  }
  // what belongs to a noun
  rules.push({ rel: 'describes', to: 'noun', agrees: true, side: syn.adjective });
  rules.push({ rel: 'owner', to: 'noun', mark: marking.possessor ?? {}, side: syn.genitive });
  rules.push({ rel: 'beside', to: 'noun', agrees: true, side: 'after' });
  rules.push({ rel: 'relative', to: 'noun', agrees: true, side: 'after' });
  rules.push({ rel: 'joined', to: 'any', side: 'after' });
  // "than the girl"
  const cmp = syn.comparison;
  if (cmp) rules.push({ rel: 'standard', to: 'any', mark: full(cmp.case) ? cmp.case : undefined, ...(cmp.marking === 'word' && cmp.wordId ? { by: { word: cmp.wordId } } : {}), side });

  const word = (id: ID | undefined) => (id ? ctx.byId.get(id) : undefined);
  const prons = new Set(pronounPos(lang).map((p) => p.id));
  const joinPos = new Set(lang.grammar.partsOfSpeech.filter((x) => /conj|particle/i.test(x.name)).map((x) => x.id));
  const joinWords = [...syn.connectorWordIds.map((id) => ctx.byId.get(id)).filter((x): x is Word => !!x), ...lang.words.filter((w) => joinPos.has(w.posId))];
  const says = (w: Word, g: string) => w.meanings.some((m) => clean(m.gloss) === g);
  const joiner = (g: string) => joinWords.find((w) => says(w, g));

  const places = new Map<string, Rule | undefined>();
  const once = (key: string, f: () => Rule | undefined) => { if (!places.has(key)) places.set(key, f()); return places.get(key); };
  const order = (n?: Node): Order => n?.clause?.order ?? (syn.wordOrder === 'free' ? 'SOV' : syn.wordOrder);

  const wholes = new Map<string, Bundle>(), forms = new Map<string, ReturnType<typeof inflect>>();
  const keyOf = (w: Word, b: Bundle) => { let k = w.id; for (const c of Object.keys(b).sort()) k += `|${c}=${b[c]}`; return k; };
  return {
    complete: (w, b) => { const k = keyOf(w, b); let x = wholes.get(k); if (!x) wholes.set(k, (x = completeBundle(lang, w, b))); return { ...x }; },
    inflect: (w, b) => { const k = keyOf(w, b); let x = forms.get(k); if (!x) forms.set(k, (x = inflect(lang, w, b, ctx))); return x; },
    forget: () => { wholes.clear(); forms.clear(); },
    lang, syn, ctx, rules, word, joiner, order,
    rule: (rel) => rules.find((r) => r.rel === rel),
    placeWord: (g) => once(`w ${g}`, () => {
      const own = rules.find((r) => r.rel === 'place' && r.says === g);
      if (own || !/^(like|as)$/.test(g)) return own;
      // ("like" may be a joining word: "sicut", "wie")
      for (const w of lang.words) if (!['verb', 'noun', 'adjective'].includes(wordKind(syn, w)) && !notForTranslation(lang, w) && says(w, g)) return { rel: 'place', to: 'any', by: { word: w.id, meaning: w.meanings.findIndex((m) => clean(m.gloss) === g) }, says: g };
      return undefined;
    }),
    placeCase: (g) => once(`c ${g}`, () => {
      for (const cid of cats) {
        const c = lang.grammar.categories.find((x) => x.id === cid)!;
        const v = c.values.find((x) => casePreps(c, x.id)[0] === g) ?? c.values.find((x) => casePreps(c, x.id).includes(g)) ?? (g === 'by' ? undefined : c.values.find((x) => caseMayMean(c, x.id, g)));
        if (v) return { rel: 'oblique', to: 'any', says: g, mark: { [cid]: v.id } };
      }
      return undefined;
    }),
    opener: (as, how) => (as === 'nor' ? joiner('neither') ?? joiner('nor') ?? joiner('and')
      : as === 'but' ? (how === 'not' ? word(syn.negation?.particleWordId) : undefined)
        : as === 'or' ? (how === 'either' ? joiner('either') ?? joiner('or') ?? joiner('and') : undefined)
          : as === 'and' && how === 'both' ? joiner('both') ?? joiner('and') : undefined),
    verbLast: (n) => order(n).endsWith('V'),
    slots: (n) => {
      if (n.clause?.existential) return ['verb', 'predicate', 'standard', 'adverb', 'location', 'instrument', 'place', 'oblique', 'subject', 'subjectInfinitive', 'indirect', 'object', 'objectComplement', 'infinitive'];
      const o = order(n);
      const where: Slot[] = ['location', 'instrument', 'place', 'oblique'];
      const group: Record<string, Slot[]> = {
        S: ['subject', 'subjectInfinitive'],
        O: ['indirect', 'object', 'objectComplement', 'infinitive'],
        // where and how stand next to the verb: before it where it comes last, else after all of it
        V: o.endsWith('V') ? [...where, 'adverb', 'predicate', 'standard', 'verb'] : ['verb', 'predicate', 'standard', 'adverb'],
      };
      return [...o.split('').flatMap((k) => group[k]), ...(o.endsWith('V') ? [] : where)];
    },
    kind: (w) => wordKind(syn, w),
    isPronoun: (w) => !!w && prons.has(w.posId),
    isArticle: (w) => isArticle(syn, w),
  };
}
