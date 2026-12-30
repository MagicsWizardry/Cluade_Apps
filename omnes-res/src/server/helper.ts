/**
 * "Ask a model" on the Translation page: what the model is told, fitted to the room it has, and what the app checks of
 * its answer. What a word is and which constructions fit is worked out by the app (`sentence/advice.ts`); the model only
 * explains it.
 */
import {
  buildPassage, checkEnglish, checkPassage, effectiveLemma, englishWordTypes, fittingConstructions, grammarOutline, grammarSummary, intentionKey, lemmaContext, looksLikeLanguage,
  searchDictionary, sentenceSpans, spell, type Construction, type LanguageDoc, type ReadingPicks, type WordType,
} from '../engine';

export interface PageText { body?: string; translation?: string; picks?: Record<string, ReadingPicks>; intended?: string[] }
export interface Said { role: string; content: string }
export interface Prompt { messages: Said[]; leftOut: string[]; size: number }

/** About how many tokens a piece of text takes: made-up words and accents take more than English does. */
export const tokensIn = (s: string): number => { let wide = 0; for (const c of s) if (c > '\u007f') wide++; return Math.ceil((s.length - wide) / 3.2 + wide * 0.8); };
/** kept free for the answer, and for what the model looks up */
export const forAnswer = (room: number) => Math.min(4000, Math.round(room * 0.2));
const forLookups = (room: number) => Math.min(6000, Math.round(room * 0.18));

const RULES = (name: string) => `You help the author of the constructed language “${name}” in the app Omnes Res. Answer in English, short and concrete, about what is asked.
- Below is the author's text with what the app worked out: its reading, warnings, what type each English word is, which constructions fit, and the grammar. The app's facts are right: use them and explain them. Asked what type a word is, answer from the list.
- Asked about structure, name the constructions that fit, say how this language makes them, and give the app's example. If the grammar has no way for one yet, say so and name the setting.
- Never invent a word or a form. For a word that isn't listed, use lookup. If the dictionary has none, say so.
- Before you give a sentence in ${name}, make it with build or test it with check. Put each one on its own line starting with "» ", and its English on the next line.
- If you don't know, say so.`;

/** Short descriptions: every one of them takes room from the text. */
export const HELPER_TOOLS = [
  { name: 'lookup', description: 'Find words in the dictionary, by English or by a form of the language.', parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
  { name: 'inflect', description: 'One form of a word, e.g. word "river", features {"number":"plural","case":"accusative"}.', parameters: { type: 'object', properties: { word: { type: 'string' }, features: { type: 'object', additionalProperties: { type: 'string' } } }, required: ['word'] } },
  { name: 'build', description: 'Say an English sentence in the language. Tells what could not be said.', parameters: { type: 'object', properties: { english: { type: 'string' } }, required: ['english'] } },
  { name: 'check', description: 'Check a sentence of the language: how it reads in English, and what is wrong.', parameters: { type: 'object', properties: { text: { type: 'string' }, english: { type: 'string', description: 'what it should mean' } }, required: ['text'] } },
  { name: 'grammar', description: 'The full rules about something, e.g. "participle", "prepositions", "comparison".', parameters: { type: 'object', properties: { about: { type: 'string' } }, required: ['about'] } },
].map((f) => ({ type: 'function', function: f }));

export interface CheckedSentence { text: string; english?: string; reads: string; ok: boolean; problems: { severity: 'error' | 'warning' | 'note'; message: string; suggestion?: string }[] }

/** What the checker has against one or more sentences of the language. */
export function checkSentences(lang: LanguageDoc, text: string, english = '', picks?: Record<string, ReadingPicks>, intended: string[] = []): CheckedSentence[] {
  const meant = new Set(intended);
  return checkPassage(lang, text, english, picks).map((p) => {
    const problems = [
      ...p.result.issues.map((i) => ({ severity: i.severity, message: i.message, ...(i.suggestion ? { suggestion: i.suggestion } : {}) })),
      ...(p.english ? checkEnglish(lang, p.result, p.english.text).filter((i) => !meant.has(intentionKey(p.conlang, p.english!.text, i.code))).map((i) => ({ severity: i.severity, message: i.message })) : []),
    ];
    return { text: p.conlang, ...(p.english ? { english: p.english.text } : {}), reads: p.rendered, ok: !problems.some((x) => x.severity !== 'note'), problems };
  });
}

const typeLine = (t: WordType) => `- ${t.word}: ${t.type}${t.does ? `, ${t.does}` : ''}${t.entry ? ` [${t.entry}]` : ''}${t.note ? ` (${t.note})` : ''}`;
const wayLine = (c: Construction) =>
  `- ${c.name}: ${c.what}. Fits “${c.from}”. ${c.setting ? `The grammar has no way for it yet: it needs ${c.setting.needs} (set it at: ${c.setting.where}).` : c.example ? `Example: ${c.example.text} = ${c.example.english}` : c.form ? `Its form: ${c.form.text} (${c.form.english})` : 'The app has no example.'}`;

/** The text, sentence by sentence, with how it's read and what is wrong. This part always goes. */
function textPart(lang: LanguageDoc, t: PageText): { lines: string[]; english: string; wordIds: Set<string> } {
  const body = t.body?.trim() ?? '', tr = t.translation?.trim() ?? '';
  const wordIds = new Set<string>();
  if (!body && !tr) return { lines: ['Both text boxes are empty.'], english: '', wordIds };
  if (!body) {
    const lines = buildPassage(lang, tr).map((x, i) => {
      const d = x.built.differences;
      return `${i + 1}. English: ${x.text}${x.built.text ? `\n   The app would say: ${x.built.text}${x.built.readBack ? ` (reads back: ${x.built.readBack})` : ''}` : ''}${x.built.missing.length ? `\n   Warning: no word for ${x.built.missing.map((m) => `“${m}”`).join(', ')}` : ''}${d ? `\n   Warning: it differs from the English${d.lost.length ? `, lost: ${d.lost.join(', ')}` : ''}${d.added.length ? `, added: ${d.added.join(', ')}` : ''}` : ''}`;
    });
    return { lines, english: tr, wordIds };
  }
  const passage = checkPassage(lang, body, tr, t.picks);
  const checked = checkSentences(lang, body, tr, t.picks, t.intended);
  for (const p of passage) for (const k of p.result.tokens) if (k.wordId) wordIds.add(k.wordId.split('~')[0]);
  const paired = passage.some((p) => p.english);
  const lines = checked.map((c, i) => `${i + 1}. ${c.text}${c.english ? `\n   English: ${c.english}` : ''}\n   The app reads: ${c.reads || '(nothing)'}${c.problems.map((x) => `\n   ${x.severity === 'note' ? 'Note' : 'Warning'}: ${x.message}${x.suggestion ? ` Suggested: ${x.suggestion}` : ''}`).join('') || '\n   No warnings.'}`);
  if (tr && !paired) lines.push(`English of the whole text (it doesn't have as many sentences): ${tr}`);
  return { lines, english: tr || checked.map((c) => c.reads).filter(Boolean).join(' '), wordIds };
}

interface Part { name: string; title: string; lines: string[]; all: number }

/** Everything the model is told, cut to fit: the oldest questions go first, then the grammar details, then the rest. */
export function helperPrompt(lang: LanguageDoc, text: PageText, asked: Said[], room: number): Prompt {
  const limit = room - forAnswer(room) - forLookups(room) - tokensIn(JSON.stringify(HELPER_TOOLS));
  const T = textPart(lang, text);
  const types = T.english ? englishWordTypes(lang, T.english) : [];
  const ways = T.english ? fittingConstructions(lang, T.english) : [];
  const ctx = lemmaContext(lang);
  for (const t of types) if (t.wordId) T.wordIds.add(t.wordId.split('~')[0]);
  // the words of the question too: "what's the word for river?"
  const last = asked[asked.length - 1]?.content ?? '';
  const inQuestion = [...last.matchAll(/[“"‘']([^”"’']{2,30})[”"’']/g)].map((m) => m[1]);
  for (const x of inQuestion) for (const h of searchDictionary(lang, { query: x, direction: 'both', includeForms: true }).slice(0, 3)) T.wordIds.add(h.entry.word.id.split('~')[0]);
  const words = lang.words.filter((w) => T.wordIds.has(w.id));
  const part = (name: string, title: string, lines: string[]): Part => ({ name, title, lines, all: lines.length });
  const several = sentenceSpans(T.english).length > 1;
  const parts = {
    text: part('the end of your text', `# The author's text`, T.lines),
    types: part('word types', '# What each English word is (from the app)', types.map((t, i) => (several && t.sentence !== types[i - 1]?.sentence ? `Sentence ${t.sentence + 1}:\n` : '') + typeLine(t))),
    ways: part('constructions', '# Constructions that fit the English (from the app)', ways.map(wayLine)),
    outline: part('the grammar outline', '', grammarOutline(lang).split('\n')),
    words: part('dictionary words', '# Dictionary words used here', words.map((w) => `- ${spell(effectiveLemma(w, ctx), lang.orthography)} (${lang.grammar.partsOfSpeech.find((p) => p.id === w.posId)?.name ?? '?'}): ${w.meanings.map((m) => m.gloss).join('; ')}`)),
    details: part('grammar details', '# Grammar details for these words', grammarSummary(lang, { only: T.wordIds }).split('\n').filter(Boolean)),
  };
  const style = lang.ai?.styleNotes ? `\n- The author's notes on style: ${lang.ai.styleNotes.slice(0, 600)}` : '';
  const order = [parts.text, parts.types, parts.ways, parts.outline, parts.words, parts.details];
  const system = () => [RULES(lang.name) + style, ...order.filter((p) => p.lines.length).map((p) => [p.title, ...p.lines].filter(Boolean).join('\n'))].join('\n\n');
  let earlier = asked.slice(0, -1);
  const dropped = { questions: 0 };
  const size = () => tokensIn(system()) + [...earlier, ...asked.slice(-1)].reduce((n, m) => n + tokensIn(m.content) + 6, 0);
  while (size() > limit && earlier.length) {
    // (a question goes with its answer)
    const next = earlier.findIndex((m, i) => i > 0 && m.role === 'user');
    const cut = next < 0 ? earlier.length : next;
    dropped.questions += earlier.slice(0, cut).filter((m) => m.role === 'user').length;
    earlier = earlier.slice(cut);
  }
  // then line by line from the end of a part, as few as it takes
  for (const p of [parts.details, parts.words, parts.types, parts.ways, parts.outline, parts.text]) {
    const over = () => size() - limit;
    let n = over();
    while (n > 0 && p.lines.length > (p === parts.text ? 1 : 0)) {
      while (n > 0 && p.lines.length > (p === parts.text ? 1 : 0)) n -= tokensIn(`${p.lines.pop()}\n`);
      n = over();
    }
  }
  const leftOut = [
    ...(dropped.questions ? [dropped.questions === 1 ? 'the oldest question and its answer' : `the ${dropped.questions} oldest questions and their answers`] : []),
    ...[parts.details, parts.words, parts.types, parts.ways, parts.outline].flatMap((p) => (p.lines.length === p.all ? [] : [p.lines.length ? `part of the ${p.name.replace(/^the /, '')}` : p.name.replace(/^(?!the )/, 'the ')])),
    ...(parts.text.lines.length < parts.text.all ? [`the end of your text (only the first ${parts.text.lines.length} of ${parts.text.all} sentences fit)`] : []),
  ];
  const told = leftOut.length ? `\n\n(Left out for lack of room: ${leftOut.join('; ')}. Use the tools for what you miss.)` : '';
  return { messages: [{ role: 'system', content: system() + told }, ...earlier, ...asked.slice(-1)], leftOut, size: size() };
}

// ------------------------------------------------------------------ the tools

const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
/** The lines of the full grammar about something, with what is under them. */
export function grammarAbout(lang: LanguageDoc, about: string): string {
  const lines = grammarSummary(lang, { maxWords: 0 }).split('\n').filter((l) => l.trim() && !/^## Vocabulary/.test(l));
  const stems = words(about).filter((w) => w.length > 2).map((w) => w.replace(/(ing|ions?|ives?|s|es)$/, '').slice(0, 9));
  const hit = lines.filter((l) => { const x = l.toLowerCase(); return stems.some((s) => x.includes(s)); });
  if (hit.length) return hit.join('\n');
  return `Nothing about “${about}”. ${grammarOutline(lang)}`;
}
export const buildFrom = (lang: LanguageDoc, english: string) =>
  buildPassage(lang, english).map((x) => ({
    english: x.text, sentence: x.built.text, readsBack: x.built.readBack, ...(x.built.missing.length ? { noWordFor: x.built.missing } : {}), ...(x.built.notes?.length ? { notes: x.built.notes } : {}),
    ...(x.built.differences ? { differs: x.built.differences } : {}),
  }));

// ------------------------------------------------------------------ the answer

const bare = (s: string) => s.trim().replace(/^[-*•\d.)\s]*(?=[^\s])/, '').replace(/^[“"*_`(]+|[”"*_`)]+$/g, '').trim();
/** Every sentence of the language in an answer, with the English beside it: marked with "»", or written among the English. */
export function sentencesIn(lang: LanguageDoc, reply: string): { text: string; english?: string }[] {
  const out: { text: string; english?: string }[] = [];
  const put = (text: string, english?: string) => { const t = bare(text); if (words(t).length && !out.some((x) => x.text === t)) out.push({ text: t, ...(english ? { english } : {}) }); };
  const many = (s: string) => words(s).length > 1;
  const said = (s?: string) => { const x = bare((s ?? '').replace(/^\s*(→|=|English:)\s*/i, '')); return x && many(x) && !looksLikeLanguage(lang, x) ? x : undefined; };
  const lines = reply.split('\n');
  lines.forEach((line, i) => {
    const cut = line.split(/\s+(?:=|→|—|–)\s+/);
    if (/^\s*(?:[-*]\s*)?»/.test(line)) {
      const next = lines.slice(i + 1).find((l) => l.trim());
      put(cut[0].replace(/^\s*(?:[-*]\s*)?»\s*/, ''), said(cut[1]) ?? (next && !next.includes('»') ? said(next) : undefined));
      return;
    }
    const whole = cut.findIndex((c) => many(bare(c)) && looksLikeLanguage(lang, bare(c)));
    if (whole >= 0) { put(cut[whole], said(cut[whole + 1])); return; }
    for (const m of line.matchAll(/“([^”]+)”|"([^"]+)"|\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`/g)) {
      const x = m.slice(1).find(Boolean)!;
      if (many(x) && looksLikeLanguage(lang, x)) put(x);
    }
  });
  return out;
}

/** The answer's sentences, each checked by the app. */
export const checkReply = (lang: LanguageDoc, reply: string): CheckedSentence[] =>
  sentencesIn(lang, reply).slice(0, 20).map(({ text, english }) => {
    const all = checkSentences(lang, text, english ?? '');
    return { text, ...(english ? { english } : {}), reads: all.map((x) => x.reads).filter(Boolean).join(' '), ok: all.length > 0 && all.every((x) => x.ok), problems: all.flatMap((x) => x.problems) };
  });
