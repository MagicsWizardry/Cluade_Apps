/**
 * Training data from the author's own texts: every sentence with English that checks clean (or whose
 * English differences are marked as intended), both directions, with a literal English reading, the
 * gloss and what each word is. About one sentence in ten goes to a held-out test file, chosen by a seed
 * kept with the language so the split stays the same until the author reshuffles.
 */
import { corpusLines } from './corpus';
import { bundleLabel, lemmaContext, primaryGloss } from './morphology';
import { checkSentence } from './syntax';
import { checkEnglish, intentionKey, renderEnglish } from './translate';
import type { LanguageDoc } from './types';

export interface TrainingWord {
  form: string;
  lemma?: string;
  meaning?: string;
  pos?: string;
  /** the features of the form used, e.g. "LOC.SG" */
  formUsed?: string;
}

export interface TrainingExample {
  direction: 'to-english' | 'to-conlang';
  input: string;
  output: string;
  conlang: string;
  english: string;
  literal: string;
  gloss: string;
  words: TrainingWord[];
  text: string;
}

export interface TrainingExport {
  train: TrainingExample[];
  test: TrainingExample[];
  /** sentences used */
  sentences: number;
  skipped: { text: string; conlang: string; reason: string }[];
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Whether a sentence goes to the test file: about one in ten, the same every time for one seed. */
export const isHeldOut = (seed: number, conlang: string) => hash(`${seed}\u0001${conlang.trim().toLowerCase()}`) % 10 === 0;

export function trainingExport(lang: LanguageDoc, seed = lang.ai?.trainingSeed ?? 1): TrainingExport {
  const ctx = lemmaContext(lang);
  const out: TrainingExport = { train: [], test: [], sentences: 0, skipped: [] };
  const seen = new Set<string>();
  for (const t of lang.texts) {
    if (!t.translation.trim() || !t.body.trim()) continue;
    const intended = new Set(t.intended ?? []);
    for (const line of corpusLines(lang, t)) {
      if (!line.english.trim()) continue;
      const key = line.conlang.trim().toLowerCase();
      if (seen.has(key)) continue;
      const r = checkSentence(lang, line.conlang);
      const err = r.issues.find((i) => i.severity === 'error');
      if (err) {
        out.skipped.push({ text: t.title, conlang: line.conlang, reason: err.message });
        continue;
      }
      const diff = checkEnglish(lang, r, line.english).find((i) => !intended.has(intentionKey(line.conlang, line.english, i.code)));
      if (diff) {
        out.skipped.push({ text: t.title, conlang: line.conlang, reason: diff.message });
        continue;
      }
      seen.add(key);
      out.sentences++;
      const words: TrainingWord[] = r.tokens
        .filter((tk) => tk.text)
        .map((tk) => {
          const w = tk.wordId ? ctx.byId.get(tk.wordId) : undefined;
          const pos = w ? lang.grammar.partsOfSpeech.find((p) => p.id === w.posId)?.name : undefined;
          return { form: tk.text, lemma: w?.lemma, meaning: w ? primaryGloss(w) : undefined, pos, formUsed: tk.bundle && Object.keys(tk.bundle).length ? bundleLabel(lang, tk.bundle) : undefined };
        });
      const base = { conlang: line.conlang, english: line.english, literal: renderEnglish(lang, r), gloss: r.gloss, words, text: t.title };
      const into = isHeldOut(seed, line.conlang) ? out.test : out.train;
      into.push({ direction: 'to-english', input: line.conlang, output: line.english, ...base }, { direction: 'to-conlang', input: line.english, output: line.conlang, ...base });
    }
  }
  return out;
}

export const toJsonl = (xs: TrainingExample[]) => (xs.length ? xs.map((x) => JSON.stringify(x)).join('\n') + '\n' : '');
