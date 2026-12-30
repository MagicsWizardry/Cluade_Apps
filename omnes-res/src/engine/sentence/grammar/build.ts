/** English → the language with the new rules: read, turned into a tree, said. Same input and answer as `englishToConlangPlain`. */
import { inOnePiece } from '../numbers';
import {
  englishLexicon, fillLeftOut, gapNotesFor, notForTranslation, plainEnglish, primaryGloss, readEnglish, spell,
  type BuildOptions, type EnglishClauseReading, type ID, type LanguageDoc, type Plain,
} from '../engine';
import { account } from './account';
import { treeFromEnglish } from './from-english';
import { grammarOf, type Grammar } from './rules';
import { sayClause, usedIn, words, write, type Said } from './say';

const low = (x: string) => x.replace(/^=|=$/g, '').replace(/\./g, ' ').trim().toLowerCase();
const upper = (x: string) => (x ? x[0].toUpperCase() + x.slice(1) : x);
const uniq = (xs: string[]) => [...new Set(xs)];

/** "Yes.", "Well then!": words that don't change, in the order they came */
function fixedWords(g: Grammar, english: string): Plain | undefined {
  const { lang, syn } = g;
  const ws = english.toLowerCase().match(/[a-z']+/g) ?? [];
  const fixed = englishLexicon(lang, syn).filter((l) => (l.kind === 'other' || l.kind === 'joiner') && l.wordId && g.word(l.wordId) && !notForTranslation(lang, g.word(l.wordId)!));
  const ids: ID[] = [];
  for (let k = 0; k < ws.length; ) {
    const hit = fixed.filter((l) => l.words.every((x, d) => ws[k + d] === x)).sort((a, b) => b.words.length - a.words.length)[0];
    if (!hit) return undefined;
    ids.push(hit.wordId!);
    k += hit.words.length;
  }
  if (!ids.length) return undefined;
  return { text: upper(ids.map((id) => spell(g.word(id)!.lemma, lang.orthography)).join(' ')) + (english.trim().match(/[?!]$/)?.[0] ?? '.'), gloss: ids.map((id) => low(primaryGloss(g.word(id)!))).join(' '), missing: [] };
}

/** "An old house.", "Rufus, her brother.": what has no verb and needs none is said as it stands */
function markFragments(g: Grammar, english: string, E: EnglishClauseReading[]): void {
  const said = plainEnglish(english).toLowerCase().match(/[\p{L}'-]+/gu) ?? [];
  for (const c of E) {
    if (c.verb) continue;
    // ("An old house", with no word for "old": still the house. "The mother kicks" isn't: that's a verb with no word)
    const oldHouse = E.length === 1 && c.nouns.length === 1 && c.nouns[0].wordIds.length > 0 && /^(the|a|an|this|that|these|those|some|my|your|his|her|its|our|their|every|each|all)$/.test(said[0] ?? '') && !c.unknown.includes(said[said.length - 1]);
    if ((c.unknown.length && !oldHouse) || !(c.nouns.some((n) => n.wordIds.length || n.pronoun) || c.lone || c.adverbs?.length)) continue;
    // (beside other clauses only what names something: a verb the reader didn't find may be in the rest)
    if (E.length > 1 && (!c.nouns.some((n) => n.rel === 'subject' || n.rel === 'object') || c.infinitive || (c.lone && !c.nouns.length) || !['', 'and', 'or', 'but', 'nor'].includes(c.joiner ?? ''))) continue;
    c.fragment = true;
    c.verbCopied = true;
    c.verb = { wordIds: [], text: '', features: { tense: 'present' }, negative: !!c.onlyHelper?.not };
    if (c.lone) c.predicate = { wordIds: c.lone.ids, text: c.lone.text, kind: 'adj' };
  }
}

export function buildPlain(lang: LanguageDoc, english: string, opts: BuildOptions): Plain {
  const g = grammarOf(lang);
  g.forget();
  const { syn } = g;
  // "No, the boy came": the language's own word for "no" first, or "no" is listed
  const answer = /^\s*(yes|no),\s+(?=\S)/i.exec(english);
  if (answer) {
    const word = answer[1].toLowerCase();
    const w = englishLexicon(lang, syn).filter((l) => l.kind === 'other' && l.wordId && l.words.length === 1 && l.words[0] === word).map((l) => g.word(l.wordId)!).find((x) => !notForTranslation(lang, x));
    const r = buildPlain(lang, english.slice(answer[0].length), opts);
    if (!r.text || !w) return { ...r, missing: uniq([word, ...r.missing]) };
    return { ...r, text: `${upper(spell(w.lemma, lang.orthography))}, ${lowerStart(r)}`, gloss: `${word} ${r.gloss}` };
  }
  const E = readEnglish(lang, english);
  const first = E[0];
  // “…,” said the king: he says it
  if (opts.tells && first?.verb && !first.nouns.some((n) => n.rel === 'subject') && first.nouns[0]?.rel === 'object' && /^\s*(\w+ed|said|says?|told|cried|cries|replie[sd]|asks?|answers?|thought)\b/i.test(english)) {
    first.nouns[0].rel = 'subject';
    for (let k = 1; first.nouns[k]?.joined && first.nouns[k].rel === 'object'; k++) first.nouns[k].rel = 'subject';
  }
  fillLeftOut(lang, E);
  const before = opts.before ? readEnglish(lang, opts.before) : [];
  // "The boy did not." after "Did the boy run?"
  if (E.length === 1 && !first.verb && first.onlyHelper) {
    const b = before.filter((c) => c.verb?.wordIds.length).pop();
    if (b) { fillLeftOut(lang, [{ ...b, joiner: undefined }, first]); first.leftOut = undefined; }
  }
  if (!E.length) { const r = fixedWords(g, english); if (r) return r; }
  markFragments(g, english, E);

  const tree = treeFromEnglish(lang, E, english, { before, full: opts.full });
  const { missing } = tree;
  const said: Said[][] = [];
  tree.clauses.forEach((c) => {
    const s = sayClause(g, c);
    const ws = words(s);
    if (s.errors.length || !ws.length) { missing.push(...(s.errors.length ? [low(primaryGloss(g.word(c.word) ?? g.word(usedIn(ws)[0])!))] : ['a verb'])); return; }
    if (s.silent) opts.leftOut = true;
    said.push(ws);
  });
  // nothing could be built: what stopped it is listed, not every other word
  const notesFor = () => gapNotesFor(lang, missing);
  if (!said.length) { const n = notesFor(); return { text: '', gloss: '', missing: inOnePiece(uniq(missing), english), ...(n.length ? { notes: n } : {}) }; }
  const all = said.flat();
  account(g, english, E, [...usedIn(all), ...tree.used], tree.said, missing);
  // "kor leste gert leste kakt" (neither runs nor sings): no comma inside a pair of verbs
  const text = said.map((ws) => write(g, ws, 'spelling')).reduce((a, x, k) => `${a}${tree.close.has(said[k][0].wordId) ? '' : ','} ${x}`).replace(/,(?=\s*,)|,\s*$/g, '');
  const notes = [...notesFor(), ...E.flatMap((c) => (c.tenseNote ? [c.tenseNote] : [])), ...tree.notes];
  const made: Plain = { text: upper(text) + (/\?\s*$/.test(english) ? '?' : /!\s*$/.test(english) ? '!' : '.'), gloss: said.map((ws) => write(g, ws, 'gloss')).join(' '), missing: inOnePiece(uniq(missing), english), ...(notes.length ? { notes } : {}) };
  asWritten.set(made, text);
  wordsSaid.set(made, all);
  return made;
}
/** an answer's text without the capital a sentence starts with */
const asWritten = new WeakMap<Plain, string>();
/** the words of an answer with the part of the tree each comes from: the key for testing the reader */
export const wordsSaid = new WeakMap<Plain, Said[]>();
const lowerStart = (r: Plain) => { const t = asWritten.get(r); return t ? t + r.text.slice(-1) : r.text[0].toLowerCase() + r.text.slice(1); };
