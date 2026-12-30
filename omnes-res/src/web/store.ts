import { create } from 'zustand';
import { produce, Draft, setAutoFreeze } from 'immer';
import { useEffect } from 'react';
import { describeConflicts, mergeLanguages, migrate, readsNew, setEnglish, type LanguageDoc } from '../engine';
import { englishFromWeb } from '../engine/sentence/english/load-web';
import { api, ApiError, ProjectWithLangs, Session } from './api';

setAutoFreeze(false);

export type SaveState = 'saved' | 'dirty' | 'saving' | 'error' | 'conflict' | 'offline';

interface Toast {
  id: number;
  text: string;
}

interface UiPrefs {
  inputMode: 'spelling' | 'ipa';
  theme: 'auto' | 'light' | 'dark';
  showIpaInGloss: boolean;
  glossScriptId: string;
  ttsSpeed: number;
  /** Forms tables: hide rows, columns and tables whose forms don't exist */
  hideBlank: boolean;
}

interface State {
  session: Session | null;
  projects: ProjectWithLangs[] | null;
  langId: string | null;
  lang: LanguageDoc | null;
  version: number;
  loadError: string | null;
  saveState: SaveState;
  past: LanguageDoc[];
  future: LanguageDoc[];
  lastCoalesce: { key: string; at: number } | null;
  toasts: Toast[];
  prefs: UiPrefs;

  loadSession(): Promise<void>;
  loadProjects(): Promise<void>;
  openLanguage(id: string): Promise<void>;
  closeLanguage(): void;
  update(recipe: (d: Draft<LanguageDoc>) => void, coalesce?: string): void;
  replace(doc: LanguageDoc, label?: string): void;
  undo(): void;
  redo(): void;
  saveNow(force?: boolean): Promise<void>;
  reloadFromServer(): Promise<void>;
  toast(text: string): void;
  setPrefs(p: Partial<UiPrefs>): void;
}

const PREFS_KEY = 'omnes-res:prefs';
const defaultPrefs: UiPrefs = { inputMode: 'spelling', theme: 'auto', showIpaInGloss: false, glossScriptId: '', ttsSpeed: 130, hideBlank: false };
function loadPrefs(): UiPrefs {
  try {
    return { ...defaultPrefs, ...JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') };
  } catch {
    return defaultPrefs;
  }
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let saving: Promise<void> | null = null;
/** the language as last loaded or saved: what both sides started from, for a merge */
let base: LanguageDoc | null = null;
let merged: LanguageDoc | null = null;

/** Merge this window's edits with the server's newer version and save the result; say what happened. */
async function mergeAndSave(langId: string, mine: LanguageDoc): Promise<{ version: number }> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const { doc, version } = await api.language(langId);
    const theirs = migrate(doc);
    const r = mergeLanguages(base ?? undefined, mine, theirs, 'mine');
    if (r.conflicts.length) await api.keepInHistory(langId, theirs, `Before merging: changed both here and elsewhere (${describeConflicts(r.conflicts)})`).catch(() => {});
    try {
      const res = await api.saveLanguage(langId, r.doc, version);
      merged = r.doc;
      const st = useStore.getState();
      st.toast(
        r.conflicts.length
          ? `Merged with a change made elsewhere. ${describeConflicts(r.conflicts)} changed in both places: yours is kept, the other is in History.`
          : 'Merged with a change made elsewhere; both are kept.',
      );
      return res;
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 409)) throw e;
    }
  }
  throw new ApiError(409, 'Changed elsewhere');
}
let toastId = 0;

export const useStore = create<State>((set, get) => ({
  session: null,
  projects: null,
  langId: null,
  lang: null,
  version: 0,
  loadError: null,
  saveState: 'saved',
  past: [],
  future: [],
  lastCoalesce: null,
  toasts: [],
  prefs: loadPrefs(),

  async loadSession() {
    try {
      set({ session: await api.session() });
    } catch {
      set({ session: { authRequired: false, authenticated: false, tts: false } });
    }
  },

  async loadProjects() {
    set({ projects: await api.projects() });
  },

  async openLanguage(id) {
    if (get().langId === id && get().lang) return;
    if (get().saveState === 'dirty') await get().saveNow();
    set({ langId: id, lang: null, loadError: null, past: [], future: [] });
    try {
      const { doc, version } = await api.language(id);
      if (get().langId !== id) return;
      const m = migrate(doc);
      base = m;
      set({ lang: m, version, saveState: 'saved' });
    } catch (e) {
      set({ loadError: e instanceof Error ? e.message : String(e) });
    }
  },

  closeLanguage() {
    set({ langId: null, lang: null, past: [], future: [] });
  },

  update(recipe, coalesce) {
    const { lang, past, lastCoalesce } = get();
    if (!lang) return;
    const next = produce(lang, recipe);
    if (next === lang) return;
    const now = Date.now();
    const merge = coalesce && lastCoalesce && lastCoalesce.key === coalesce && now - lastCoalesce.at < 1500;
    set({
      lang: next,
      past: merge ? past : [...past.slice(-79), lang],
      future: [],
      lastCoalesce: coalesce ? { key: coalesce, at: now } : null,
      saveState: 'dirty',
    });
    scheduleSave();
  },

  replace(doc, label) {
    const { lang, past } = get();
    if (!lang) return;
    set({ lang: doc, past: [...past.slice(-79), lang], future: [], saveState: 'dirty', lastCoalesce: null });
    scheduleSave();
    if (label) get().toast(label);
  },

  undo() {
    const { past, lang, future } = get();
    if (!past.length || !lang) return;
    set({ lang: past[past.length - 1], past: past.slice(0, -1), future: [lang, ...future], saveState: 'dirty', lastCoalesce: null });
    scheduleSave();
  },

  redo() {
    const { past, lang, future } = get();
    if (!future.length || !lang) return;
    set({ lang: future[0], future: future.slice(1), past: [...past, lang], saveState: 'dirty', lastCoalesce: null });
    scheduleSave();
  },

  async saveNow(force = false) {
    if (saving) await saving;
    const { lang, version, langId, saveState } = get();
    if (!lang || !langId || (saveState === 'saved' && !force) || (saveState === 'conflict' && !force)) return;
    set({ saveState: 'saving' });
    const sent = lang;
    saving = (async () => {
      try {
        let res: { version: number };
        try {
          res = await api.saveLanguage(langId, sent, version, force);
        } catch (e) {
          // changed elsewhere (a connector, another window): merge word by word instead of overwriting either
          if (!(e instanceof ApiError && e.status === 409) || force) throw e;
          res = await mergeAndSave(langId, sent);
          if (get().langId !== langId) return;
          // edits made while merging go on top of the merged copy
          const now = get().lang;
          if (now === sent) set({ lang: merged! });
          else if (now) set({ lang: mergeLanguages(sent, now, merged!, 'mine').doc });
          set({ version: res.version, saveState: get().lang === merged ? 'saved' : 'dirty' });
          base = merged!;
          merged = null;
          if (get().saveState === 'dirty') scheduleSave();
          return;
        }
        base = sent;
        if (get().langId !== langId) return;
        set({ version: res.version, saveState: get().lang === sent ? 'saved' : 'dirty' });
        if (get().lang !== sent) scheduleSave();
        // keep the project list summary fresh
        const projects = get().projects;
        if (projects)
          set({
            projects: projects.map((p) => ({
              ...p,
              languages: p.languages.map((l) => (l.id === langId ? { ...l, name: sent.name, wordCount: sent.words.length, version: res.version } : l)),
            })),
          });
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) set({ saveState: 'conflict' });
        else if (e instanceof ApiError) set({ saveState: 'error' });
        else {
          set({ saveState: 'offline' });
          setTimeout(() => get().saveState === 'offline' && get().saveNow(), 5000);
        }
      }
    })();
    await saving;
    saving = null;
  },

  async reloadFromServer() {
    const id = get().langId;
    if (!id) return;
    const { doc, version } = await api.language(id);
    const m = migrate(doc);
    base = m;
    set({ lang: m, version, saveState: 'saved', past: [], future: [] });
  },

  toast(text) {
    const id = ++toastId;
    set({ toasts: [...get().toasts, { id, text }] });
    // longer notices stay long enough to read
    setTimeout(() => set({ toasts: get().toasts.filter((t) => t.id !== id) }), Math.max(2600, text.length * 70));
  },

  setPrefs(p) {
    const prefs = { ...get().prefs, ...p };
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    set({ prefs });
  },
}));

function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => useStore.getState().saveNow(), 700);
}

window.addEventListener('beforeunload', (e) => {
  const s = useStore.getState().saveState;
  if (s === 'dirty' || s === 'saving' || s === 'offline') {
    useStore.getState().saveNow();
    e.preventDefault();
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && useStore.getState().saveState === 'dirty') useStore.getState().saveNow();
});

/** The open language. Only use inside language routes. */
export function useLang(): LanguageDoc {
  return useStore((s) => s.lang!) as LanguageDoc;
}

let engineCopy: LanguageDoc | null = null;
/** The language as the checker sees it: the same object until something other than a text changes, so typing in a text
 * doesn't build the index of every word's forms again. Its `texts` can be out of date: take those from useLang(). */
export function engineLang(lang: LanguageDoc): LanguageDoc {
  // (none is open for a moment when a language is closed)
  if (!lang) return lang;
  const a = lang as unknown as Record<string, unknown>;
  const b = engineCopy as unknown as Record<string, unknown> | null;
  if (b && [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => k === 'texts' || a[k] === b[k])) return engineCopy!;
  return (engineCopy = lang);
}
export function useEngineLang(): LanguageDoc {
  useEnglish();
  return useStore((s) => engineLang(s.lang!)) as LanguageDoc;
}

/** The part that reads English, for the new way of reading sentences: fetched when a page first needs it. */
export type EnglishState = 'none' | 'loading' | 'ready' | 'failed';
const useEnglishState = create<{ state: EnglishState }>(() => ({ state: 'none' }));
let loadingEnglish: Promise<void> | undefined;
export function loadEnglish(): Promise<void> {
  if (useEnglishState.getState().state !== 'ready') useEnglishState.setState({ state: 'loading' });
  return (loadingEnglish ??= englishFromWeb().then(
    (e) => {
      setEnglish(e);
      // a new object, so what was read the old way until now is read again
      if (engineCopy) engineCopy = { ...engineCopy };
      useEnglishState.setState({ state: 'ready' });
    },
    () => {
      // (the old way goes on answering; the next page that needs it tries again)
      loadingEnglish = undefined;
      useEnglishState.setState({ state: 'failed' });
    },
  ));
}
/** Loads it if the open language is read the new way, and says how far it is: what checks a sentence depends on this. */
export function useEnglish(): EnglishState {
  const wanted = useStore((s) => !!s.lang && readsNew(s.lang));
  useEffect(() => { if (wanted) void loadEnglish(); }, [wanted]);
  return useEnglishState((s) => s.state);
}

export const update = (recipe: (d: Draft<LanguageDoc>) => void, coalesce?: string) => useStore.getState().update(recipe, coalesce);
export const toast = (t: string) => useStore.getState().toast(t);
