// Checking running text for writing apps: sentences and problems with exact
// positions in the input, as UTF-16 offsets (JavaScript string indices).

import { tokenize, glossText } from './gloss';
import { checkSentence, type IssueKind, type SentenceIssue } from './syntax';
import { primaryGloss } from './morphology';
import type { ID, LanguageDoc } from './types';

export interface TextProblem {
  kind: IssueKind;
  severity: SentenceIssue['severity'];
  /** offsets into the checked text; end is exclusive */
  start: number;
  end: number;
  message: string;
  suggestion?: string;
}

export interface TextSentence {
  start: number;
  end: number;
  text: string;
  gloss: string;
  problems: TextProblem[];
  /** clauses that can be read more than one way: pass `choices[start] = { clause: option }` to pick */
  ambiguities: { clause: number; options: string[]; chosen: number }[];
}

/** Sentences of a text with their offsets: up to and including the closing punctuation, or a line end. */
export function splitSentences(text: string): { start: number; end: number; text: string }[] {
  const out: { start: number; end: number; text: string }[] = [];
  const re = /[^.!?…\n]*(?:[.!?…]+["”’»)\]]*|\n|$)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m[0] === '') {
      if (re.lastIndex >= text.length) break;
      re.lastIndex++;
      continue;
    }
    const raw = m[0].replace(/\n$/, '');
    const lead = raw.length - raw.trimStart().length;
    const body = raw.trim();
    if (/\p{L}/u.test(body)) out.push({ start: m.index + lead, end: m.index + lead + body.length, text: body });
    if (re.lastIndex >= text.length) break;
  }
  return out;
}

/**
 * Check a text sentence by sentence. `choices` picks readings for ambiguous sentences,
 * keyed by the sentence's start offset, then clause index → option.
 */
export function checkText(lang: LanguageDoc, text: string, choices: Record<number, Record<number, number>> = {}): TextSentence[] {
  return splitSentences(text).map((s) => {
    const r = checkSentence(lang, s.text, choices[s.start] ?? {});
    // Tokens tile the sentence exactly (word + what follows), so offsets add up.
    const spans: { start: number; end: number }[] = [];
    let at = s.start;
    for (const t of tokenize(s.text)) {
      spans.push({ start: at, end: at + t.word.length });
      at += t.word.length + t.trail.length;
    }
    const problems: TextProblem[] = r.issues.map((i) => {
      const span = i.token >= 0 ? spans[i.token] : undefined;
      return {
        kind: i.kind ?? 'grammar',
        severity: i.severity,
        start: span?.start ?? s.start,
        end: span?.end ?? s.end,
        message: i.message,
        ...(i.suggestion ? { suggestion: i.suggestion } : {}),
      };
    });
    problems.sort((a, b) => a.start - b.start || a.end - b.end);
    return {
      start: s.start,
      end: s.end,
      text: s.text,
      gloss: r.gloss,
      problems,
      ambiguities: r.ambiguities.map((a) => ({ clause: a.clause, options: a.options.map((o) => o.summary), chosen: a.chosen })),
    };
  });
}

/** For each word: is it a form of a word in the language, and of which? Case doesn't matter. */
export function knownWords(lang: LanguageDoc, words: string[]): { word: string; known: boolean; lemmas: { id: ID; gloss: string }[] }[] {
  const byId = new Map(lang.words.map((w) => [w.id, w]));
  return words.map((word) => {
    const look = (w: string) => glossText(lang, w).find((t) => t.text)?.readings ?? [];
    const readings = look(word).length ? look(word) : look(word.toLowerCase());
    const ids = [...new Set(readings.map((r) => r.wordId))];
    const lemmas = ids.flatMap((id) => {
      const w = byId.get(id);
      return w ? [{ id, gloss: primaryGloss(w) }] : [];
    });
    return { word, known: lemmas.length > 0, lemmas };
  });
}
