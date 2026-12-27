/** Reverse form index and interlinear glossing. */
import { undoInitialChanges } from './morphology';
import { usableFirst } from './tags';
import { inventory, segment } from './core';
import { lemmaContext, Morpheme, paradigmBundles, paradigmCell, saidWithHelper, keptWords, effectiveLemma, primaryGloss, bundleLabel, formKeyLabel, PTCP, type KeptWord, type LemmaContext } from './morphology';
import { apostropheLetter, read, spell } from './orthography';
import type { Bundle, LanguageDoc, Word } from './types';

export interface FormEntry {
  wordId: string;
  ipa: string;
  bundle: Bundle | null; // null = dictionary form
  key: string;
  morphemes: Morpheme[];
  /** This combination doesn't exist in the language (a part-of-speech gap); the reason. */
  gap?: string;
}

export interface FormIndex {
  /** every reading of a form, by its sounds */
  byIpa: { get(ipa: string): FormEntry[] | undefined };
  count: number;
}

const idxCache = new WeakMap<LanguageDoc, FormIndex>();
/** more forms than any word has */
const CELLS = 1_000_000;

/** A word's forms for the index, by the place of each in its table. */
function indexedForms(lang: LanguageDoc, w: Word, ctx: LemmaContext): NonNullable<KeptWord['forms']> {
  const out: NonNullable<KeptWord['forms']> = { ipa: [], cell: [], gapIpa: [], gapCell: [] };
  const lemma = effectiveLemma(w, ctx);
  let hasLemma = false;
  // an adverb made from an adjective has one form
  if (w.adverbOf) return { ...out, ipa: [lemma], cell: [-1] };
  paradigmBundles(lang, w, ctx).forEach((b, i) => {
    const { form } = paradigmCell(lang, w, b, ctx);
    if (form.ipa === lemma) hasLemma = true;
    // two-word forms ("amatus est") are read from their two words, not as one
    if (saidWithHelper(lang, w, b, ctx)) return;
    if (form.missing) {
      // Forms that don't exist are still recognised (so the checker can say so), after every real reading.
      if (form.gap && form.regular) { out.gapIpa.push(form.regular); out.gapCell.push(i); }
      return;
    }
    for (const x of new Set([form.ipa, ...(form.alternatives ?? [])])) { out.ipa.push(x); out.cell.push(i); }
  });
  if (!w.participleOf && !hasLemma) { out.ipa.push(lemma); out.cell.push(-1); }
  return out;
}

export function formIndex(lang: LanguageDoc): FormIndex {
  const hit = idxCache.get(lang);
  if (hit) return hit;
  const ctx = lemmaContext(lang);
  const kept = keptWords(lang);
  // Participles ("verbId~participleId") are indexed with their own forms, as forms of their verb.
  // words kept out of translation (an archaic double) come after the others, so their reading is offered second
  const words = usableFirst(lang, [...lang.words, ...ctx.participles, ...ctx.adverbs]);
  // each form as a number, word × CELLS + cell, below zero for a gap: a language has tens of thousands of them, and a text uses a few
  const at = new Map<string, number | number[]>();
  let count = 0;
  const add = (ipa: string, ref: number) => {
    const had = at.get(ipa);
    if (had === undefined) at.set(ipa, ref);
    else if (typeof had === 'number') at.set(ipa, [had, ref]);
    else had.push(ref);
    count++;
  };
  const forms = words.map((w) => (kept.of(w, effectiveLemma(w, ctx)).forms ??= indexedForms(lang, w, ctx)));
  forms.forEach((f, wi) => f.ipa.forEach((x, k) => add(x, wi * CELLS + f.cell[k] + 1)));
  forms.forEach((f, wi) => f.gapIpa.forEach((x, k) => add(x, -(wi * CELLS + f.gapCell[k] + 1))));
  kept.trim();
  const entry = (ipa: string, ref: number): FormEntry => {
    const w = words[Math.floor(Math.abs(ref) / CELLS)], cell = (Math.abs(ref) % CELLS) - 1;
    if (cell < 0) return { wordId: w.id, ipa, bundle: null, key: '', morphemes: [{ segs: segment(ipa, ctx.inv), gloss: primaryGloss(w), kind: 'stem' }] };
    const c = paradigmCell(lang, w, paradigmBundles(lang, w, ctx)[cell], ctx);
    return { wordId: w.id, ipa, bundle: c.bundle, key: c.key, morphemes: c.form.morphemes, ...(ref < 0 ? { gap: c.form.gap } : {}) };
  };
  const made = new Map<string, FormEntry[]>();
  const get = (ipa: string) => {
    const refs = at.get(ipa);
    if (refs === undefined) return undefined;
    let list = made.get(ipa);
    if (!list) made.set(ipa, (list = (typeof refs === 'number' ? [refs] : refs).map((r) => entry(ipa, r))));
    return list;
  };
  const ix = { byIpa: { get }, count };
  idxCache.set(lang, ix);
  return ix;
}

export interface GlossToken {
  text: string;
  /** punctuation or whitespace that follows */
  trail: string;
  ipa: string;
  readings: FormEntry[];
  unknownChars: string[];
  /** A clitic split off a written word: joined to the word before it (puella=que) or after it. */
  clitic?: 'before' | 'after';
}

/** Words with what follows each. `letters`: the language writes a sound with an apostrophe, so none of them are quotation marks. */
export function tokenize(text: string, letters = false): { word: string; trail: string }[] {
  const out: { word: string; trail: string }[] = [];
  // ‘ … ’ around a sentence are quotation marks, not part of the words
  const marks = new Set<number>();
  if (!letters)
    for (const m of text.matchAll(/(^|[^\p{L}\p{M}])‘(?=[\p{L}\p{M}])[^‘]*?(?:[.,!?…]’(?![\p{L}\p{M}])|\s[\p{L}\p{M}'\-]+’(?=[.,!?;:]))/gu)) marks.add(m.index! + m[1].length).add(m.index! + m[0].length - 1);
  // ('Go,' he said: the same with straight ones, only with a mark before the last)
  if (!letters)
    for (const m of text.matchAll(/(^|[^\p{L}\p{M}])'(?=[\p{L}\p{M}])[^\n]*?[.,!?…]'(?![\p{L}\p{M}])/gu)) marks.add(m.index! + m[1].length).add(m.index! + m[0].length - 1);
  const src = [...marks].reduce((s, k) => s.slice(0, k) + (s[k] === '‘' ? '\u0001' : s[k] === '’' ? '\u0002' : '\u0003') + s.slice(k + 1), text);
  // (an apostrophe or a hyphen on its own is no word)
  const re = /(['’ʼʻ‘\-]*[\p{L}\p{M}][\p{L}\p{M}'’ʼʻ‘\-]*)((?:(?!['’ʼʻ‘\-]*[\p{L}\p{M}])[^])*)/gu;
  const lead = src.match(/^(?:(?!['’ʼʻ‘\-]*[\p{L}\p{M}])[^])*/u)?.[0] ?? '';
  const back = (x: string) => x.replace(/\u0001/g, '‘').replace(/\u0002/g, '’').replace(/\u0003/g, "'");
  if (lead) out.push({ word: '', trail: back(lead) });
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) out.push({ word: m[1], trail: back(m[2]) });
  return out;
}

export function glossText(lang: LanguageDoc, text: string): GlossToken[] {
  const ix = formIndex(lang);
  const letters = apostropheLetter(lang.orthography);
  const readWord = (word: string, trail: string): GlossToken => {
    let r = read(word, lang.orthography);
    let readings = (letters && ix.byIpa.get(r.ipa.normalize('NFC'))) || [];
    if (!readings.length) {
      r = read(word.replace(/^['’ʼʻ‘\-]+|['’ʼʻ‘\-]+$/g, ''), lang.orthography);
      readings = ix.byIpa.get(r.ipa.normalize('NFC')) ?? [];
    }
    // a word whose first sound was changed by the word before it ("ferch" = merch after "y"): the forms it comes from
    if (!readings.length && lang.grammar.initialChanges?.length) readings = undoInitialChanges(lang, r.ipa.normalize('NFC')).flatMap((x) => ix.byIpa.get(x) ?? []);
    return { text: word, trail, ipa: r.ipa, readings, unknownChars: r.unknown };
  };
  const clitics = lang.words.filter((w) => w.clitic).map((w) => ({ w, sp: spell(w.lemma, lang.orthography).toLowerCase() })).filter((c) => c.sp);
  return tokenize(text, letters).flatMap(({ word, trail }): GlossToken[] => {
    if (!word) return [{ text: '', trail, ipa: '', readings: [], unknownChars: [] }];
    const whole = readWord(word, trail);
    if (whole.readings.length || !clitics.length) return [whole];
    // A word that isn't in the dictionary may be a word with a clitic written onto it: puellaque = puella + que.
    const low = word.toLowerCase();
    for (const { w, sp } of clitics) {
      if (w.clitic === 'before' && low.endsWith(sp) && low.length > sp.length) {
        const host = readWord(word.slice(0, word.length - sp.length).replace(/-$/, ''), '');
        const cl = readWord(word.slice(word.length - sp.length), trail);
        if (host.readings.length && cl.readings.length) return [host, { ...cl, readings: cl.readings.filter((e) => e.wordId === w.id), clitic: 'before' }];
      }
      if (w.clitic === 'after' && low.startsWith(sp) && low.length > sp.length) {
        const cl = readWord(word.slice(0, sp.length), '');
        const host = readWord(word.slice(sp.length).replace(/^-/, ''), trail);
        if (host.readings.length && cl.readings.length) return [{ ...cl, readings: cl.readings.filter((e) => e.wordId === w.id), clitic: 'after' }, host];
      }
    }
    return [whole];
  });
}

export interface GlossLine {
  word: string;
  morphs: string;
  gloss: string;
  ipa: string;
}

/** Leipzig-style lines for one reading. */
/** `meaningGloss`: gloss the stem with this meaning instead of the first (a preposition's "by means of"). */
export function glossLines(lang: LanguageDoc, tok: GlossToken, reading: FormEntry | undefined, word?: Word, meaningGloss?: string): GlossLine {
  if (!reading) return { word: tok.text, morphs: tok.text, gloss: '???', ipa: tok.ipa };
  const morphs = reading.morphemes.filter((m) => m.segs.length || m.kind === 'stem');
  const raw = word ? primaryGloss(word) : '';
  const dotted = (meaningGloss?.trim() || raw).replace(/\s+/g, '.');
  // A clitic is marked with "=" on the side it attaches to (Leipzig): =que / =and.
  const mark = (x: string) => (tok.clitic === 'before' ? '=' + x : tok.clitic === 'after' ? x + '=' : x);
  return {
    word: tok.text,
    morphs: mark(morphs.map((m) => spell(m.segs.join(''), lang.orthography)).join('-')),
    gloss: mark(morphs.map((m) => (m.kind === 'stem' && raw ? m.gloss.replace(raw, dotted) : m.gloss)).join('-')),
    ipa: reading.ipa,
  };
}

export function readingLabel(lang: LanguageDoc, e: FormEntry): string {
  const [verbId, pid] = e.wordId.split(PTCP);
  const verb = pid ? lang.words.find((w) => w.id === verbId) : undefined;
  if (verb) return formKeyLabel(lang, verb, `${PTCP}${pid}:${e.key}`);
  return e.bundle ? bundleLabel(lang, e.bundle) || 'base form' : 'dictionary form';
}

export { inventory };

/**
 * A word being typed that's already in the dictionary: as a word of its own, or as a form of another word
 * ("arēno" = ar, plural nominative). For the repeated-word notice; `exceptId` is the word being edited.
 */
export function alreadyInDictionary(lang: LanguageDoc, ipa: string, exceptId?: string): { wordId: string; spelling: string; gloss: string; form?: string }[] {
  const v = ipa.trim();
  if (!v) return [];
  const idx = formIndex(lang);
  const out: { wordId: string; spelling: string; gloss: string; form?: string }[] = [];
  const byId = new Map(lang.words.map((w) => [w.id, w]));
  const bundles = new Map<string, Bundle[]>();
  for (const e of idx.byIpa.get(v) ?? []) {
    if (e.gap) continue;
    const id = e.wordId.split('~')[0];
    if (id === exceptId) continue;
    const w = byId.get(id);
    if (!w) continue;
    const isLemma = !e.bundle || w.lemma === v;
    if (isLemma) {
      if (!out.some((o) => o.wordId === id && !o.form)) out.push({ wordId: id, spelling: spell(w.lemma, lang.orthography), gloss: primaryGloss(w) });
      continue;
    }
    (bundles.get(id) ?? bundles.set(id, []).get(id)!).push(e.bundle ?? {});
  }
  // the forms of one word, said briefly: a category whose every value fits is left out ("nominative plural", any gender)
  const valueName = (c: string, val: string) => lang.grammar.categories.find((x) => x.id === c)?.values.find((x) => x.id === val)?.name.toLowerCase() ?? val;
  for (const [id, bs] of bundles) {
    const w = byId.get(id)!;
    const cats = [...new Set(bs.flatMap((b) => Object.keys(b)))];
    const parts: string[] = [];
    let alts = false;
    for (const c of cats) {
      const vals = [...new Set(bs.map((b) => b[c]).filter(Boolean))] as string[];
      const all = lang.grammar.categories.find((x) => x.id === c)?.values.length ?? 0;
      if (vals.length === 1) parts.push(valueName(c, vals[0]));
      else if (vals.length < all) {
        parts.push(vals.map((x) => valueName(c, x)).join(' or '));
        alts = true;
      }
    }
    // two categories varying at once can't be said this way: list the forms themselves (at most three)
    const varying = cats.filter((c) => new Set(bs.map((b) => b[c])).size > 1 && new Set(bs.map((b) => b[c])).size < (lang.grammar.categories.find((x) => x.id === c)?.values.length ?? 0));
    const form = alts && varying.length > 1 ? bs.slice(0, 3).map((b) => Object.entries(b).map(([c, x]) => valueName(c, x)).join(' ')).join('; ') + (bs.length > 3 ? '…' : '') : parts.join(' ');
    out.push({ wordId: id, spelling: spell(w.lemma, lang.orthography), gloss: primaryGloss(w), form });
  }
  return out.sort((a, b) => Number(!!a.form) - Number(!!b.form)).slice(0, 4);
}
