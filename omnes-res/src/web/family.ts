import { useEffect, useMemo, useState } from 'react';
import { migrate, type LanguageDoc } from '../engine';
import { api } from './api';
import { useLang, useStore } from './store';

/** Other languages' documents, cached by version so moving between pages doesn't refetch. */
const cache = new Map<string, { version: number; doc: LanguageDoc }>();

export async function fetchDoc(id: string, version?: number): Promise<LanguageDoc> {
  const c = cache.get(id);
  if (c && version !== undefined && c.version === version) return c.doc;
  const r = await api.language(id);
  const doc = migrate(r.doc);
  cache.set(id, { version: r.version, doc });
  return doc;
}

/** The languages in the current project. */
export function useProjectLanguages() {
  const lang = useLang();
  const projects = useStore((s) => s.projects);
  const loadProjects = useStore((s) => s.loadProjects);
  useEffect(() => {
    if (!projects) loadProjects().catch(() => {});
  }, [projects, loadProjects]);
  return projects?.find((p) => p.id === lang.projectId)?.languages ?? null;
}

/**
 * Every language document in the current project, keyed by id. The open
 * language is the live (possibly unsaved) one. Null while loading.
 */
export function useFamilyDocs(): Map<string, LanguageDoc> | null {
  const lang = useLang();
  const summaries = useProjectLanguages();
  const [docs, setDocs] = useState<LanguageDoc[] | null>(null);
  const key = summaries?.map((s) => `${s.id}:${s.version}`).join(',');
  useEffect(() => {
    if (!summaries) return;
    let alive = true;
    Promise.all(summaries.filter((s) => s.id !== lang.id).map((s) => fetchDoc(s.id, s.version).catch(() => null)))
      .then((list) => alive && setDocs(list.filter((d): d is LanguageDoc => !!d)))
      .catch(() => alive && setDocs([]));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, lang.id]);
  return useMemo(() => (docs ? new Map([...docs, lang].map((d) => [d.id, d])) : null), [docs, lang]);
}
