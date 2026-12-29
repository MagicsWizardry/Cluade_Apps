/**
 * Nothing English vanishes: every word of the sentence that has a word in the dictionary and wasn't used, or has none at
 * all, is listed. The builder lists what it can't say itself; this finds what the reader already passed over.
 */
import { AUX, englishBases, englishLexicon, participleDef, plainEnglish, PREPS, PRON, type EnglishClauseReading, type ID, type Lex, type Word } from '../engine';
import type { Grammar } from './rules';

const low = (x?: string) => (x ?? '').replace(/^=|=$/g, '').replace(/\./g, ' ').trim().toLowerCase();
const REFLEXIVE = /^(myself|yourself|himself|herself|itself|ourselves|yourselves|themselves|oneself)$/;
/** the little words English needs and the language says some other way */
const LITTLE = "having been being about able more most there let's let if the a an of to not don't doesn't didn't isn't aren't wasn't weren't can't cannot won't that than and my your his her its our their whose who whom which what".split(' ');

const byWord = new WeakMap<Grammar, { all: Lex[]; one: Map<string, Lex[]>; inside: Set<string> }>();
function lexiconOf(g: Grammar) {
  let x = byWord.get(g);
  if (!x) {
    const all = englishLexicon(g.lang, g.syn);
    const one = new Map<string, Lex[]>();
    for (const l of all) if (l.words.length === 1) { const ls = one.get(l.words[0]); if (ls) ls.push(l); else one.set(l.words[0], [l]); }
    byWord.set(g, (x = { all, one, inside: new Set(all.flatMap((l) => l.words)) }));
  }
  return x;
}

/** Adds to `missing` what is said by none of the words used. */
export function account(g: Grammar, english: string, E: EnglishClauseReading[], usedIds: ID[], said: ReadonlySet<string>, missing: string[]): void {
  const { lang, syn } = g;
  const lex = lexiconOf(g);
  // (a participle counts for its verb)
  const used = new Set([...usedIds, ...usedIds.filter((x) => x.includes('~')).map((x) => x.split('~')[0])]);
  const usedWords = [...used].map((id) => g.word(id)).filter((w): w is Word => !!w);
  const words = plainEnglish(english).toLowerCase().replace(/([a-z])'s\b/g, '$1').replace(/s'(?= [a-z])/g, 's').replace(/[“”"«»„]/g, ' ').match(/[a-z']+/g) ?? [];
  const little = new Set([...LITTLE, ...AUX, ...PREPS, ...Object.keys(PRON), ...said, ...(E.some((c) => c.joiner === 'if') ? ['then'] : []), ...(E.some((c) => c.verb?.features.used) ? ['used', 'use'] : [])]);
  const listed = (w: string) => missing.some((m) => m.split(/\s+/).includes(w));
  const list = (w: string) => { if (!(w === 'could' && missing.includes('can')) && !listed(w)) missing.push(w); };
  const says = (re: RegExp) => usedWords.some((w) => w.meanings.some((m) => re.test(low(m.gloss))));
  const has = (x: string) => lang.words.some((w) => w.meanings.some((m) => m.gloss.trim().toLowerCase() === x));
  const wordFor = (x: string) => lang.words.find((w) => w.meanings.some((m) => low(m.gloss) === x));

  // "so that" said by one word: its "so" isn't left over
  const inPhrase = new Set<number>();
  for (const w of usedWords) for (const m of w.meanings) {
    const ws = low(m.gloss).split(/[\s-]+/);
    if (ws.length > 1) words.forEach((_, k) => { if (ws.every((x, d) => words[k + d] === x)) ws.forEach((_x, d) => inPhrase.add(k + d)); });
  }

  // little words that do say something of their own
  const plain = ` ${words.join(' ')} `;
  const who = / (who|whom|whose) /.exec(plain);
  if (who && !usedWords.some((w) => w.special === 'relative' || w.special === 'question') && !says(/^(who|whom|whose|which|that|what)$/) && lang.words.some((w) => w.special === 'relative')) list(who[1]);
  const no = syn.negation;
  if (/ (not|cannot|\w+n't) /.test(plain) && no?.particleWordId && !Object.keys(no.verbBundle ?? {}).length && !used.has(no.particleWordId) && !says(/\b(not|no|none|nothing|nobody|never|neither|nor|without|unless|lest)\b/)) list('not');
  const must = / (must|should|ought) /.exec(plain)?.[1] ?? / (had|has|have) to (?!the |a |an |my |your |his |her |our |their )/.exec(plain)?.[1];
  if (must && !says(/^(to )?(must|have to|need|should|ought( to)?|be necessary|be obliged)$/) && !usedWords.some((w) => w.participleOf && participleDef(lang, w)?.kind === 'gerundive') && !missing.some((m) => / to$/.test(m))) list(/^h/.test(must) ? `${must} to` : must);
  // ("said no more", "has more"; not "more slowly", "more good")
  if (words.some((x, k) => x === 'more' && !(lex.one.get(words[k + 1] ?? '') ?? []).some((l) => l.kind === 'adj' || l.kind === 'other')) && !says(/^(more|much|many|great|big|large)$/)) list('more');
  // ("But why would they?")
  const lastOne = E[E.length - 1];
  const left = / (would|could|should|may|might|must|can|shall|will)(?: (?:not|i|you|he|she|it|we|they))* $/.exec(plain)?.[1];
  if (left && lastOne && (lastOne.fragment || !lastOne.verb?.wordIds.length)) list(left);
  for (const c of E) if (c.onlyHelper && (c.fragment || !c.verb?.wordIds.length) && /^(would|could|should|may|might|must|can|shall|will)$/.test(c.onlyHelper.word)) list(c.onlyHelper.word);

  words.forEach((word, k) => {
    if (inPhrase.has(k) || little.has(word) || listed(word) || englishBases(word).some((b) => missing.includes(b))) return;
    // "no" said by the language's "not"
    if (word === 'no' && no?.particleWordId && used.has(no.particleWordId)) return;
    // a joining word is fine when the language has one for it ("neither" may be said by the "nor" word)
    if (/^(or|nor|but|neither|either|both)$/.test(word)) {
      // "Both boys run" (no "and" to come) needs a word of its own for "both"
      const other = { neither: 'nor', either: 'or', both: 'and' }[word];
      if (!has(word) && !(other && has(other) && (word === 'either' || words.slice(k + 1).includes(other)))) missing.push(word);
      return;
    }
    if (REFLEXIVE.test(word) || /^(someone|somebody|something|this|these|those|own)$/.test(word)) {
      const base = REFLEXIVE.test(word) ? 'self' : ({ somebody: 'someone', these: 'this', those: 'that' } as Record<string, string>)[word] ?? word;
      // ("the king himself": a word meaning "himself" itself says it too)
      if (![wordFor(base), wordFor(word)].some((w) => w && used.has(w.id))) missing.push(word);
      return;
    }
    const ls = lex.one.get(word);
    if (ls ? !ls.some((l) => l.wordId && used.has(l.wordId)) : !lex.inside.has(word)) missing.push(word);
  });
}
