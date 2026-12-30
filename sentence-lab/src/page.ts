/** The page: type English or the language, and see the old and the new answer side by side. Nothing typed or loaded leaves it. */
import { migrate, type LanguageDoc } from '../../omnes-res/src/engine/sentence/engine';
import { better, right, whole, type Judged } from '../../omnes-res/src/engine/sentence/english/choose';
import { englishFromWeb } from '../../omnes-res/src/engine/sentence/english/load-web';
import type { English } from '../../omnes-res/src/engine/sentence/english/model';
import { sayRole } from '../../omnes-res/src/engine/sentence/english/roles';
import { chosenFrom, lab } from '../../omnes-res/src/engine/sentence/lab';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const state = $('state'), answers = $('answers'), text = $<HTMLTextAreaElement>('text'), file = $<HTMLInputElement>('file'), pick = $<HTMLSelectElement>('language');
let english: English | undefined;
let languages: LanguageDoc[] = [];
let lang: LanguageDoc | undefined;

const el = (tag: string, cls = '', ...inside: (Node | string | undefined)[]) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...inside.filter((x) => x !== undefined)); return e; };
const list = (items: (Node | undefined)[]) => { const there = items.filter((x) => !!x); return there.length ? el('ul', '', ...there) : undefined; };
const item = (what: string, words: string[], cls = 'bad') => (words.length ? el('li', cls, `${what}: ${words.join(', ')}`) : undefined);

function answer(title: string, j: Judged, used: boolean): HTMLElement {
  const { built } = j;
  const d = built.differences, r = j.roleDifferences;
  return el('div', `answer${used ? ' used' : ''}`, el('h3', '', title),
    el('p', 'built', built.text || 'Nothing built'), built.text ? el('p', 'gloss', built.gloss) : undefined,
    built.readBack ? el('p', '', `Reads back: ${built.readBack}`) : undefined,
    list([
      right(j) ? el('li', 'good', 'Every word is there, and everybody does what they should') : whole(j) ? el('li', 'good', 'Every word is there') : undefined,
      item('No word for', built.missing),
      d && item('Lost', d.lost), d && item('Added', d.added), d && item('Said differently', d.changed.map(([a, b]) => `${a} → ${b}`)),
      r && item('Who does what, lost', r.lost.map(sayRole)), r && item('Who does what, added', r.added.map(sayRole)),
      ...(built.notes ?? []).map((n) => el('li', '', n)),
    ]));
}

function showEnglish(l: LanguageDoc, e: English): Node[] {
  return lab(l, 'both', e, true).buildPassage(text.value).map(({ text: s, built }) => {
    const b = chosenFrom(built)!;
    const why = b.pick === 'new' ? 'The new answer is better, so it is the one used.' : b.new && better(b.old, b.new) ? 'The old answer is better, so it stays.' : 'The new answer is no better, so the old one stays.';
    return el('section', 'sentence', el('h2', '', s), el('div', 'pair', answer('Old', b.old, b.pick === 'old'), answer('New', b.new!, b.pick === 'new')), el('p', 'gloss', why));
  });
}

function showLanguage(l: LanguageDoc, e: English): Node[] {
  const side = (title: string, mode: 'old' | 'both') => lab(l, mode, e).checkPassage(text.value).map((s) => ({ s, node: el('div', 'answer', el('h3', '', title), el('p', 'built', s.rendered || 'No reading'), el('p', 'gloss', s.result.gloss),
    list([...s.result.issues.map((i) => el('li', i.severity === 'note' ? '' : 'bad', i.message)), item('Left out of the English', s.leftOut), ...s.result.ambiguities.flatMap((x) => x.options.filter((_, k) => k !== x.chosen).map((o) => el('li', '', `Other reading: ${o.summary}`)))])) }));
  const a = side('Old', 'old'), b = side('New', 'both');
  return a.map((x, i) => el('section', 'sentence', el('h2', '', x.s.conlang), el('div', 'pair', x.node, b[i].node)));
}

function show() {
  if (!lang || !english) return;
  try {
    const t = performance.now();
    const from = document.querySelector<HTMLInputElement>('input[name=from]:checked')!.value;
    answers.replaceChildren(...(text.value.trim() ? (from === 'english' ? showEnglish : showLanguage)(lang, english) : []));
    state.textContent = `${lang.name}, ${lang.words.length} words${text.value.trim() ? `. Took ${Math.round(performance.now() - t)} ms` : ''}`;
  } catch (e) { state.textContent = `That went wrong: ${(e as Error).message}`; }
}
function use(l: LanguageDoc | undefined) { lang = l; $('lname').textContent = l?.name ?? 'The language'; show(); }
function ready() { if (!lang) state.textContent = english ? 'Choose a language file exported from Omnes Res.' : 'Loading the English reader…'; else show(); }

file.addEventListener('change', async () => {
  const f = file.files?.[0];
  if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    languages = (d.languages ?? [d.language ?? d]).map((x: LanguageDoc) => migrate(x));
    if (!languages[0]?.words) throw new Error('there is no language in it');
    pick.replaceChildren(...languages.map((l, i) => new Option(l.name, String(i))));
    pick.hidden = languages.length < 2;
    use(languages[0]);
    ready();
  } catch (e) { state.textContent = `That file can't be used: ${(e as Error).message}`; }
});
pick.addEventListener('change', () => use(languages[Number(pick.value)]));
let wait: ReturnType<typeof setTimeout> | undefined;
text.addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(show, 250); });
for (const r of document.querySelectorAll('input[name=from]')) r.addEventListener('change', show);
englishFromWeb('./assets').then((e) => { english = e; ready(); }, (e) => { state.textContent = `The English reader didn't load: ${e.message}`; });
