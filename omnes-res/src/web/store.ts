import { create } from 'zustand';
import { produce, Draft, setAutoFreeze } from 'immer';
import { migrate, type LanguageDoc } from '../engine';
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
      set({ lang: migrate(doc), version, saveState: 'saved' });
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
        const res = await api.saveLanguage(langId, sent, version, force);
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
    set({ lang: migrate(doc), version, saveState: 'saved', past: [], future: [] });
  },

  toast(text) {
    const id = ++toastId;
    set({ toasts: [...get().toasts, { id, text }] });
    setTimeout(() => set({ toasts: get().toasts.filter((t) => t.id !== id) }), 2600);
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

export const update = (recipe: (d: Draft<LanguageDoc>) => void, coalesce?: string) => useStore.getState().update(recipe, coalesce);
export const toast = (t: string) => useStore.getState().toast(t);
