/** Reverse form index and interlinear glossing. */
import { inventory, segment } from './core';
import { lemmaContext, Morpheme, paradigm, effectiveLemma, primaryGloss, bundleLabel, formKeyLabel, PTCP } from './morphology';
import { read, spell } from './orthography';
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
  byIpa: Map<string, FormEntry[]>;
  /** fold(spelling) → entries, for loose matching */
  count: number;
}

const idxCache = new WeakMap<LanguageDoc, FormIndex>();

export function formIndex(lang: LanguageDoc): FormIndex {
  const hit = idxCache.get(lang);
  if (hit) return hit;
  const ctx = lemmaContext(lang);
  const inv = ctx.inv;
  const byIpa = new Map<string, FormEntry[]>();
  let count = 0;
  const add = (e: FormEntry) => {
    const k = e.ipa;
    const list = byIpa.get(k);
    if (list) {
      if (!list.some((x) => x.wordId === e.wordId && x.key === e.key)) list.push(e);
    } else byIpa.set(k, [e]);
    count++;
  };
  // Forms that don't exist are still recognised (so the checker can say so), after every real reading.
  const gaps: FormEntry[] = [];
  // Participles ("verbId~participleId") are indexed with their own forms, as forms of their verb.
  for (const w of [...lang.words, ...ctx.participles]) {
    const lemma = effectiveLemma(w, ctx);
    const cells = paradigm(lang, w, ctx);
    for (const c of cells) {
      if (c.form.missing) {
        if (c.form.gap && c.form.regular) gaps.push({ wordId: w.id, ipa: c.form.regular, bundle: c.bundle, key: c.key, morphemes: c.form.morphemes, gap: c.form.gap });
        continue;
      }
      add({ wordId: w.id, ipa: c.form.ipa, bundle: c.bundle, key: c.key, morphemes: c.form.morphemes });
    }
    if (!w.participleOf && !cells.some((c) => c.form.ipa === lemma))
      add({ wordId: w.id, ipa: lemma, bundle: null, key: '', morphemes: [{ segs: segment(lemma, inv), gloss: primaryGloss(w), kind: 'stem' }] });
  }
  for (const g of gaps) add(g);
  const ix = { byIpa, count };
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
}

export function tokenize(text: string): { word: string; trail: string }[] {
  const out: { word: string; trail: string }[] = [];
  const re = /([\p{L}\p{M}'’ʼ\-]+)([^\p{L}\p{M}'’ʼ\-]*)/gu;
  const lead = text.match(/^[^\p{L}\p{M}]*/u)?.[0] ?? '';
  if (lead) out.push({ word: '', trail: lead });
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) out.push({ word: m[1], trail: m[2] });
  return out;
}

export function glossText(lang: LanguageDoc, text: string): GlossToken[] {
  const ix = formIndex(lang);
  return tokenize(text).map(({ word, trail }) => {
    if (!word) return { text: '', trail, ipa: '', readings: [], unknownChars: [] };
    const r = read(word.replace(/^['’ʼ\-]+|['’ʼ\-]+$/g, ''), lang.orthography);
    const readings = ix.byIpa.get(r.ipa.normalize('NFC')) ?? [];
    return { text: word, trail, ipa: r.ipa, readings, unknownChars: r.unknown };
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
  return {
    word: tok.text,
    morphs: morphs.map((m) => spell(m.segs.join(''), lang.orthography)).join('-'),
    gloss: morphs.map((m) => (m.kind === 'stem' && raw ? m.gloss.replace(raw, dotted) : m.gloss)).join('-'),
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
