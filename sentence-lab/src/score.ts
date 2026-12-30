/**
 * node dist/score.mjs <language file> <file of sentences> [--out results.json] [--language name] [--passage] [--part 1/4]
 *
 * Each sentence the old way (the setting on Old), with only the new reader, with only the new builder, with both of them new, and
 * the two ways together (`both`: the old answer unless the new one is better). The file of sentences is a JSON list of
 * them, or text with one on each line; with --passage, each line is a paragraph, read as a whole.
 *
 * Two counts: `whole`, every word said and none added (`compareEnglish` finds nothing); and `right`, whole, and everybody
 * does in the English read back what they do in the English typed (roles.ts).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate, sentenceSpans, type LanguageDoc } from '../../omnes-res/src/engine/sentence/engine';
import { judge, right, whole, type Judged } from '../../omnes-res/src/engine/sentence/english/choose';
import { englishFrom } from '../../omnes-res/src/engine/sentence/english/load-node';
import { sayRole } from '../../omnes-res/src/engine/sentence/english/roles';
import { chosenFrom, lab } from '../../omnes-res/src/engine/sentence/lab';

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

const english = englishFrom(join(dirname(fileURLToPath(import.meta.url)), '../../omnes-res/public/assets'));
const MODES = ['old', 'reader', 'builder', 'new', 'both'] as const;
type Each<T> = Record<(typeof MODES)[number], T>;
const each = <T>(f: (m: (typeof MODES)[number]) => T): Each<T> => Object.fromEntries(MODES.map((m) => [m, f(m)])) as Each<T>;
const labs = each((m) => lab(lang, m, english));
const time = each(() => 0);
const timed = <T>(k: keyof typeof time, f: () => T): T => { const t = performance.now(); const r = f(); time[k] += performance.now() - t; return r; };
const short = (j: Judged) => ({
  text: j.built.text, readBack: j.built.readBack ?? '', whole: whole(j), right: right(j), missing: j.built.missing,
  ...(j.built.notes?.length ? { notes: j.built.notes } : {}), ...(j.built.differences ? { differences: j.built.differences } : {}),
  ...(j.roleDifferences ? { roles: { lost: j.roleDifferences.lost.map(sayRole), added: j.roleDifferences.added.map(sayRole) } } : {}),
});
const sentences: Record<string, unknown>[] = [];
const zero = () => ({ whole: 0, right: 0, nothingBuilt: 0 });
const totals = { sentences: 0, failed: 0, ...each(zero), fromNew: 0, brokenByNew: 0, brokenByBoth: 0 };
for (const text of texts) {
  try {
    const list = passages ? sentenceSpans(text).map((s) => s.text) : [text];
    const answers = each((k) => timed(k, () => (passages ? labs[k].buildPassage(text).map((x) => x.built) : [labs[k].englishToConlang(text)])));
    list.forEach((s, i) => {
      const j = each((k) => judge(english, s, answers[k][i]));
      const fromNew = chosenFrom(answers.both[i])?.pick === 'new';
      totals.sentences++;
      for (const k of MODES) { if (whole(j[k])) totals[k].whole++; if (right(j[k])) totals[k].right++; if (!j[k].built.text) totals[k].nothingBuilt++; }
      if (fromNew) totals.fromNew++;
      if (right(j.old) && !right(j.new)) totals.brokenByNew++;
      if (right(j.old) && !right(j.both)) totals.brokenByBoth++;
      sentences.push({ english: s, ...each((k) => ({ ...short(j[k]), ...(k === 'both' ? { from: fromNew ? 'new' : 'old' } : {}) })) });
    });
  } catch (e) {
    totals.failed++;
    sentences.push({ english: text, error: (e as Error).stack });
  }
}
const n = Math.max(1, totals.sentences);
const result = { language: lang.name, words: lang.words.length, totals, msPerSentence: each((k) => Math.round(time[k] / n)), sentences };
if (out) { writeFileSync(out, JSON.stringify(result, null, 1)); console.log(JSON.stringify({ totals, msPerSentence: result.msPerSentence }, null, 1)); }
else console.log(JSON.stringify(result, null, 1));
