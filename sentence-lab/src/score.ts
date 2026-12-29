/**
 * node dist/score.mjs <language file> <file of sentences> [--out results.json] [--language name] [--passage] [--part 1/4]
 *
 * Each sentence through the old reader, the new one alone, and the two together. The file of sentences is a JSON list of
 * them, or text with one on each line; with --passage, each line is a paragraph, read as a whole.
 *
 * Two counts: `whole`, every word said and none added (`compareEnglish` finds nothing); and `right`, whole, and everybody
 * does in the English read back what they do in the English typed (roles.ts).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate, sentenceSpans, type LanguageDoc } from './engine';
import { judge, right, whole, type Judged } from './english/choose';
import { englishFrom } from './english/load-node';
import { sayRole } from './english/roles';
import { chosenFrom, lab } from './lab';

const args = process.argv.slice(2);
const flag = (name: string, takes = true): string | undefined => { const i = args.indexOf(`--${name}`); return i < 0 ? undefined : args.splice(i, takes ? 2 : 1)[takes ? 1 : 0]; };
const out = flag('out');
const named = flag('language');
const [part, parts] = (flag('part') ?? '1/1').split('/').map(Number);
const passages = !!flag('passage', false);
const [langFile, textFile] = args;
if (!langFile || !textFile || !(part >= 1 && part <= parts)) {
  console.error('node dist/score.mjs <language file> <file of sentences> [--out results.json] [--language name] [--passage] [--part 1/4]');
  process.exit(2);
}
const file = JSON.parse(readFileSync(langFile, 'utf8'));
const languages: LanguageDoc[] = file.languages ?? [file.language ?? file];
const found = named ? languages.find((l) => l.name === named) : languages[0];
if (!found) { console.error(`No language “${named}” in that file. It has: ${languages.map((l) => l.name).join(', ')}`); process.exit(2); }
const lang = migrate(found);
const raw = readFileSync(textFile, 'utf8');
const texts: string[] = (/^\s*\[/.test(raw) ? (JSON.parse(raw) as string[]) : raw.split('\n').map((s) => s.trim()).filter(Boolean)).filter((_, i) => i % parts === part - 1);

const english = englishFrom(join(dirname(fileURLToPath(import.meta.url)), '..', 'model'));
const old = lab(lang, 'old', english), fresh = lab(lang, 'new', english), both = lab(lang, 'both', english);
const time = { old: 0, new: 0, both: 0 };
const timed = <T>(k: keyof typeof time, f: () => T): T => { const t = performance.now(); const r = f(); time[k] += performance.now() - t; return r; };
const short = (j: Judged) => ({
  text: j.built.text, readBack: j.built.readBack ?? '', whole: whole(j), right: right(j), missing: j.built.missing,
  ...(j.built.notes?.length ? { notes: j.built.notes } : {}), ...(j.built.differences ? { differences: j.built.differences } : {}),
  ...(j.roleDifferences ? { roles: { lost: j.roleDifferences.lost.map(sayRole), added: j.roleDifferences.added.map(sayRole) } } : {}),
});
const sentences: Record<string, unknown>[] = [];
const zero = () => ({ whole: 0, right: 0, nothingBuilt: 0 });
const totals = { sentences: 0, failed: 0, old: zero(), new: zero(), both: { ...zero(), fromNew: 0 }, brokenByNew: 0, brokenByBoth: 0 };
for (const text of texts) {
  try {
    const list = passages ? sentenceSpans(text).map((s) => s.text) : [text];
    const get = (k: 'old' | 'new' | 'both', l: typeof old) => timed(k, () => (passages ? l.buildPassage(text).map((x) => x.built) : [l.englishToConlang(text)]));
    const answers = { old: get('old', old), new: get('new', fresh), both: get('both', both) };
    list.forEach((s, i) => {
      const j = { old: judge(english, s, answers.old[i]), new: judge(english, s, answers.new[i]), both: judge(english, s, answers.both[i]) };
      const fromNew = chosenFrom(answers.both[i])?.pick === 'new';
      totals.sentences++;
      for (const k of ['old', 'new', 'both'] as const) { if (whole(j[k])) totals[k].whole++; if (right(j[k])) totals[k].right++; if (!j[k].built.text) totals[k].nothingBuilt++; }
      if (fromNew) totals.both.fromNew++;
      if (right(j.old) && !right(j.new)) totals.brokenByNew++;
      if (right(j.old) && !right(j.both)) totals.brokenByBoth++;
      sentences.push({ english: s, old: short(j.old), new: short(j.new), both: { ...short(j.both), from: fromNew ? 'new' : 'old' } });
    });
  } catch (e) {
    totals.failed++;
    sentences.push({ english: text, error: (e as Error).stack });
  }
}
const n = Math.max(1, totals.sentences);
const result = { language: lang.name, words: lang.words.length, totals, msPerSentence: { old: Math.round(time.old / n), new: Math.round(time.new / n), both: Math.round(time.both / n) }, sentences };
if (out) { writeFileSync(out, JSON.stringify(result, null, 1)); console.log(JSON.stringify({ totals, msPerSentence: result.msPerSentence }, null, 1)); }
else console.log(JSON.stringify(result, null, 1));
