// Checking running text for writing apps: sentences and problems with exact
// positions in the input, as UTF-16 offsets (JavaScript string indices).

import { tokenize, glossText, type FormEntry } from './gloss';
import { checkSentence, settleReading, type CheckResult, type IssueKind, type SentenceIssue } from './syntax';
import { englishToConlang, leftOutWords, renderWith, settleWithEnglish, type SubjectSaid } from './translate';
import { saidAround, tells } from './context';
import { primaryGloss, sentenceContext } from './morphology';
import { apostropheLetter } from './orthography';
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

type Span = { start: number; end: number; text: string };

/**
 * Speech with more than one sentence in it, told by somebody ("“Do you see it? The girl comes,” the boy said."), is one
 * sentence with its narration. A quotation standing alone keeps a sentence for each of its own.
 */
function joinSpeech(text: string, spans: Span[]): Span[] {
  if (spans.length < 2 || !/[“”«»„"‘']/.test(text)) return spans;
  const quotes: { from: number; to: number }[] = [];
  for (const re of [/“[^”\n]*”/g, /„[^“”\n]*[“”]/g, /«[^»\n]*»/g, /"[^"\n]*"/g, /(^|[\s(—–:])[‘'](?=\p{L})[^\n]*?[.,!?…][’'](?![\p{L}\p{M}])/gu])
    for (const m of text.matchAll(re)) quotes.push({ from: m.index! + (m[1]?.length ?? 0), to: m.index! + m[0].length });
  const join = new Set<number>(); // the piece goes on in the next one
  for (const q of quotes) {
    const a = spans.findIndex((s) => s.end > q.from);
    let b = spans.length - 1;
    while (b > 0 && spans[b].start >= q.to) b--;
    if (a < 0 || b < a) continue;
    const told = /\p{L}/u.test(text.slice(spans[a].start, q.from).replace(/“[^”]*”|«[^»]*»|"[^"]*"/g, ''));
    const goesOn = /^[ \t]*[—–-]?[ \t]*\p{Ll}/u.test(text.slice(q.to)) || /,.$/.test(text.slice(q.from, q.to));
    if (!told && !goesOn) continue;
    for (let k = a; k < b; k++) join.add(k);
    if (goesOn && spans[b].end <= q.to && spans[b + 1] && !text.slice(spans[b].end, spans[b + 1].start).includes('\n')) join.add(b);
  }
  const out: Span[] = [];
  spans.forEach((s, k) => {
    if (k && join.has(k - 1)) {
      const last = out[out.length - 1];
      out[out.length - 1] = { start: last.start, end: s.end, text: text.slice(last.start, s.end) };
    } else out.push(s);
  });
  return out;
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
  return joinSpeech(text, out);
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
    for (const t of tokenize(s.text, apostropheLetter(lang.orthography))) {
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
  const byId = sentenceContext(lang).byId;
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

// ---------------------------------------------------------------- a text and its translation

/** Sentences with where they sit in the text, so one can be replaced in place. */
export function sentenceSpans(s: string): { start: number; end: number; text: string }[] {
  const out: { start: number; end: number; text: string }[] = [];
  for (const m of s.matchAll(/[^.!?…\n]+[.!?…]*["”’'»)]*/g)) {
    const raw = m[0];
    const lead = raw.length - raw.trimStart().length;
    const t = raw.trim();
    if (!/\p{L}/u.test(t)) continue;
    out.push({ start: m.index! + lead, end: m.index! + lead + t.length, text: t });
  }
  return joinSpeech(s, out);
}

const kept = new WeakMap<LanguageDoc, Map<string, unknown>>();
/** Work on one sentence, kept while the language is the same object: typing in one sentence doesn't redo the others. */
function keep<T>(lang: LanguageDoc, key: string, f: () => T): T {
  let m = kept.get(lang);
  if (!m) kept.set(lang, (m = new Map()));
  const had = m.has(key);
  const v = had ? (m.get(key) as T) : f();
  // the ones used last stay
  m.delete(key);
  m.set(key, v);
  if (!had && m.size > 900) m.delete(m.keys().next().value!);
  return v;
}

export interface PassageSentence {
  start: number;
  end: number;
  conlang: string;
  /** its English, when the text and the translation have as many sentences */
  english?: { start: number; end: number; text: string };
  result: CheckResult;
  /** the checker's reading in English */
  rendered: string;
  /** words of the sentence that reading says nothing of */
  leftOut: string[];
}

/** Picks of readings for one sentence: −(token + 1) → reading, clause → option. */
export type ReadingPicks = Record<number, number>;

/** A text read sentence by sentence, with the author's picks and what its translation settles. */
export function checkPassage(lang: LanguageDoc, body: string, translation: string, picks: Record<string, ReadingPicks> = {}): PassageSentence[] {
  const cs = sentenceSpans(body);
  const es = sentenceSpans(translation);
  const paired = cs.length === es.length;
  const reads = cs.map((c, i) => {
    const english = paired ? es[i] : undefined;
    const own = picks[c.text];
    const key = JSON.stringify([c.text, english?.text ?? null, own ?? null]);
    const choices = () => (english ? settleWithEnglish(lang, c.text, english.text, own) : own);
    const alone = keep(lang, 'c' + key, () => checkSentence(lang, c.text, choices()));
    // a new line is a new paragraph: nothing carries over
    return { c, english, own, key, alone, starts: i === 0 || body.slice(cs[i - 1].end, c.start).includes('\n') };
  });
  // what each sentence tells the others: first by itself, then as the paragraph read it
  const told = reads.map((x) => tells(lang, x.alone));
  let before: { key: string; result: CheckResult; subject?: SubjectSaid; prev?: { key: string; result: CheckResult } } | undefined;
  let first = 0;
  return reads.map(({ c, english, own, key, alone, starts }, i) => {
    if (starts) { before = undefined; first = i; }
    const prev = before;
    let end = i + 1;
    while (end < reads.length && end <= i + 2 && !reads[end].starts) end++;
    // (its own English settles a sentence already)
    const said = english || end - first < 2 ? undefined : saidAround(alone, told.slice(first, i), told.slice(i + 1, end));
    const around = JSON.stringify(said ?? null);
    const result = !said ? alone : keep(lang, `p${key}\n${around}`, () => settleReading(lang, c.text, alone, own ?? {}, said));
    if (result !== alone) told[i] = tells(lang, result);
    const here = `${key}\n${around}`;
    const { text: rendered, subject } = keep(lang, `r${here}\n${prev?.key ?? ''}\n${prev?.prev?.key ?? ''}\n${JSON.stringify(prev?.subject ?? null)}`, () => renderWith(lang, result, prev && { ...prev.result, before: prev.prev?.result, subject: prev.subject ?? null }));
    before = { key: here, subject, result, prev: prev && { key: prev.key, result: prev.result } };
    return { ...c, conlang: c.text, english, result, rendered, leftOut: leftOutWords(lang, result, rendered).map((k) => result.tokens[k].text) };
  });
}

/** Each English sentence built in the language, with the one before it for what "it" stands for. */
export function buildPassage(lang: LanguageDoc, english: string): { text: string; built: ReturnType<typeof englishToConlang> }[] {
  const es = sentenceSpans(english);
  return es.map((s, i) => {
    const next = (k: number) => k > 0 && !english.slice(es[k - 1].end, es[k].start).includes('\n');
    // (when that one says "it" as well, what it stands for is in the one before it)
    const prev = !next(i) ? undefined : /\bits?\b/i.test(es[i - 1].text) && next(i - 1) ? `${es[i - 2].text} ${es[i - 1].text}` : es[i - 1].text;
    return { text: s.text, built: keep(lang, `b${JSON.stringify([s.text, prev ?? null])}`, () => englishToConlang(lang, s.text, prev)) };
  });
}

/** Where each word of a text's gloss is in its checked sentences, and which of its readings the checker used. */
export function passageReadings(sentences: PassageSentence[], words: { text: string; readings: FormEntry[] }[]): ({ sentence: number; token: number; reading: number } | undefined)[] {
  const flat = sentences.flatMap((s, si) => s.result.tokens.flatMap((t, ti) => (t.text ? [{ t, si, ti }] : [])));
  let at = 0;
  return words.map((w) => {
    let k = at;
    while (k < flat.length && flat[k].t.text !== w.text) k++;
    if (k >= flat.length) return undefined;
    at = k + 1;
    const { t, si, ti } = flat[k];
    const same = (e: FormEntry) => { const x = e.bundle ?? {}, y = t.bundle ?? {}; return Object.keys({ ...x, ...y }).every((c) => x[c] === y[c]); };
    const mine = w.readings.map((e, i) => ({ e, i })).filter(({ e }) => e.wordId === t.wordId);
    const reading = (mine.find(({ e }) => same(e)) ?? mine[0])?.i ?? 0;
    return { sentence: si, token: ti, reading };
  });
}

/** The picks with one more: the latest one wins, for a word (−(token + 1)) or a whole clause. */
export function pickReading(picks: ReadingPicks | undefined, at: number, option: number): ReadingPicks {
  // (a clause's readings are counted among the ones left, so picking a word starts them again)
  const rest = at < 0 ? Object.fromEntries(Object.entries(picks ?? {}).filter(([k]) => Number(k) < 0)) : { ...picks };
  return { ...rest, [at]: option };
}
