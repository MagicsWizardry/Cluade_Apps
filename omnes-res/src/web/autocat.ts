// Word categories filled in by themselves: the built-in English list at once, the author's model (when
// switched on under AI & corpus) in the background. Only empty or automatic fields are ever filled.
import { allKinds, applyGuess, guessFromList, KIND_GROUPS, kindOf, resolveSyntax, suggestionToGuess, type CategoryGuess, type LanguageDoc, type Word } from '../engine';
import { api } from './api';
import { update, useStore } from './store';

let enabled: Promise<boolean> | null = null;
/** Whether the model fills in categories (asked once; call `modelSettingChanged` after changing it). */
export const modelFillsCategories = () => (enabled ??= api.aiModel().then((m) => !!(m.categorize && m.baseUrl && m.model), () => false));
export const modelSettingChanged = () => void (enabled = null);

const nounOrVerb = (lang: LanguageDoc, w: Word): 'noun' | 'verb' | undefined => {
  const k = kindOf(resolveSyntax(lang), w.posId);
  return k === 'noun' || k === 'verb' ? k : undefined;
};

/** Ask the model about some words. Throws with the model's problem in words. */
export async function askModel(lang: LanguageDoc, words: Word[]): Promise<Record<string, CategoryGuess>> {
  const list = words.flatMap((w) => {
    const pos = nounOrVerb(lang, w);
    const gloss = w.meanings[0]?.gloss?.trim();
    return pos && gloss ? [{ id: w.id, gloss, pos, ...(pos === 'verb' && w.valency ? { transitive: w.valency !== 'intransitive' } : {}) }] : [];
  });
  if (!list.length) return {};
  const out: Record<string, CategoryGuess> = {};
  for (let i = 0; i < list.length; i += 40) {
    const r = await api.suggestKinds({
      words: list.slice(i, i + 40),
      kinds: allKinds(lang).map((k) => ({ id: k.id, name: k.name })),
      groups: KIND_GROUPS.map((g) => ({ id: g.id, name: g.name })),
    });
    for (const [id, s] of Object.entries(r.suggestions)) {
      const w = list.find((x) => x.id === id);
      if (w) out[id] = suggestionToGuess(s, w.pos);
    }
  }
  return out;
}

let queue = new Set<string>();
let timer: ReturnType<typeof setTimeout> | null = null;

/** Fill in categories for these words: from the word list now, from the model a moment later. */
export function autoCategorize(ids: string[]) {
  const lang = useStore.getState().lang;
  if (!lang || !ids.length) return;
  update((d) => {
    for (const id of ids) {
      const w = d.words.find((x) => x.id === id) as Word | undefined;
      if (!w) continue;
      const k = nounOrVerb(d as LanguageDoc, w);
      const g = k && guessFromList(w, k);
      if (g) applyGuess(w, g);
    }
  }, 'autocat');
  for (const id of ids) queue.add(id);
  if (timer) clearTimeout(timer);
  timer = setTimeout(async () => {
    timer = null;
    const batch = [...queue];
    queue = new Set();
    if (!(await modelFillsCategories())) return;
    const cur = useStore.getState().lang;
    if (!cur) return;
    try {
      const guesses = await askModel(cur, cur.words.filter((w) => batch.includes(w.id)));
      if (!Object.keys(guesses).length || useStore.getState().lang?.id !== cur.id) return;
      update((d) => {
        for (const [id, g] of Object.entries(guesses)) {
          const w = d.words.find((x) => x.id === id) as Word | undefined;
          if (w) applyGuess(w, g);
        }
      }, 'autocat');
    } catch {
      // the model is optional: the word list's answer stays
    }
  }, 1500);
}
