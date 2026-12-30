import type { LanguageDoc, LanguageSummary, Project, Text as PageText } from '../engine';

export class ApiError extends Error {
  constructor(public status: number, message: string, public data?: any) {
    super(message);
  }
}

async function req<T>(method: string, url: string, body?: unknown, raw?: { body: Blob; type: string }): Promise<T> {
  const res = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: raw ? { 'Content-Type': raw.type } : body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: raw ? raw.body : body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    let data: any = null;
    try {
      data = await res.json();
    } catch {
      /* ignore */
    }
    if (res.status === 401 && !url.includes('/login')) window.dispatchEvent(new Event('omnes:unauthorized'));
    throw new ApiError(res.status, data?.error ?? res.statusText, data);
  }
  const ct = res.headers.get('content-type') ?? '';
  return (ct.includes('json') ? res.json() : (res.blob() as unknown)) as Promise<T>;
}

export interface Session {
  authRequired: boolean;
  authenticated: boolean;
  tts: boolean;
}
export type ProjectWithLangs = Project & { languages: LanguageSummary[] };

/** What a model answered on the Translation page, and what the app found in it. */
export interface ModelReply {
  reply: string;
  trace: { tool: string; args: unknown; result: string; ok: boolean }[];
  /** the answer's sentences in the language, each checked */
  checked: { text: string; english?: string; reads: string; ok: boolean; problems: { severity: 'error' | 'warning' | 'note'; message: string; suggestion?: string }[] }[];
  /** what didn't fit in the model's room */
  leftOut: string[];
  room: number;
  cut: boolean;
}

export const api = {
  session: () => req<Session>('GET', '/api/session'),
  login: (password: string) => req<{ ok: true }>('POST', '/api/login', { password }),
  logout: () => req('POST', '/api/logout', {}),
  projects: () => req<ProjectWithLangs[]>('GET', '/api/projects'),
  createProject: (name: string) => req<ProjectWithLangs>('POST', '/api/projects', { name }),
  updateProject: (id: string, data: { name?: string; description?: string }) => req('PATCH', `/api/projects/${id}`, data),
  deleteProject: (id: string) => req('DELETE', `/api/projects/${id}`),
  createLanguage: (doc: LanguageDoc) => req<{ id: string; version: number }>('POST', '/api/languages', { doc }),
  language: (id: string) => req<{ doc: LanguageDoc; version: number }>('GET', `/api/languages/${id}`),
  saveLanguage: (id: string, doc: LanguageDoc, baseVersion: number, force = false) =>
    req<{ version: number }>('PUT', `/api/languages/${id}`, { doc, baseVersion, force }),
  deleteLanguage: (id: string) => req('DELETE', `/api/languages/${id}`),
  snapshots: (id: string) => req<{ id: number; version: number; wordCount: number; created: number; label?: string | null }[]>('GET', `/api/languages/${id}/snapshots`),
  trash: () => req<{ kind: 'project' | 'language'; id: string; name: string | null; deletedAt: number }[]>('GET', '/api/trash'),
  restoreTrash: (kind: string, id: string) => req<{ ok: true }>('POST', `/api/trash/${kind}/${encodeURIComponent(id)}/restore`, {}),
  syncDevices: () => req<{ id: string; name: string; created: number; lastSeen: number | null }[]>('GET', '/api/sync-devices'),
  deleteSyncDevice: (id: string) => req('DELETE', `/api/sync-devices/${id}`),
  snapshot: (sid: number) => req<LanguageDoc>('GET', `/api/snapshots/${sid}`),
  keepInHistory: (id: string, doc: LanguageDoc, label: string) => req<{ ok: boolean }>('POST', `/api/languages/${id}/keep`, { doc, label }),
  tts: (ipa: string, speed?: number) => req<Blob>('POST', '/api/tts', { ipa, speed }),
  uploadAudio: (languageId: string, wordId: string, blob: Blob) =>
    req<{ id: string }>('POST', `/api/audio?languageId=${encodeURIComponent(languageId)}&wordId=${encodeURIComponent(wordId)}`, undefined, {
      body: blob,
      type: blob.type || 'audio/webm',
    }),
  deleteAudio: (id: string) => req('DELETE', `/api/audio/${id}`),
  quiz: (id: string) => req<QuizItem[]>('GET', `/api/languages/${id}/quiz`),
  saveQuiz: (id: string, items: QuizItem[]) => req('PUT', `/api/languages/${id}/quiz`, { items }),
  resetQuiz: (id: string) => req('DELETE', `/api/languages/${id}/quiz`),
  tokens: () => req<{ id: string; name: string; created: number; lastUsed: number | null; canWrite?: boolean }[]>('GET', '/api/tokens'),
  setTokenWrite: (id: string, canWrite: boolean) => req('PUT', `/api/tokens/${encodeURIComponent(id)}`, { canWrite }),
  createToken: (name: string) => req<{ id: string; token: string }>('POST', '/api/tokens', { name }),
  deleteToken: (id: string) => req('DELETE', `/api/tokens/${id}`),
  aiModel: () => req<{ baseUrl: string; model: string; hasKey: boolean; categorize: boolean; room: number }>('GET', '/api/ai/model'),
  setAiModel: (m: { baseUrl?: string; model?: string; apiKey?: string | null; categorize?: boolean; room?: number }) => req('PUT', '/api/ai/model', m),
  aiTest: () => req<{ ok: boolean; error?: string; model?: string; ms?: number; reply?: string; room?: number; ollama?: boolean }>('POST', '/api/ai/test'),
  aiModels: () => req<string[]>('GET', '/api/ai/models'),
  suggestKinds: (body: { words: { id: string; gloss: string; pos: 'noun' | 'verb'; transitive?: boolean }[]; kinds: { id: string; name: string }[]; groups: { id: string; name: string }[] }) =>
    req<{ suggestions: Record<string, { kinds?: string[]; subject?: string[]; object?: string[]; takesObject?: boolean }> }>('POST', '/api/ai/suggest-kinds', body),
  backups: () => req<BackupInfo>('GET', '/api/backups'),
  setBackupSettings: (s: Partial<BackupSettings>) => req<BackupSettings>('PUT', '/api/backups/settings', s),
  runBackup: () => req<BackupStatus>('POST', '/api/backups/run', {}),
  aiChat: (language: string, messages: { role: 'user' | 'assistant'; content: string }[], text?: { body: string; translation: string; picks?: PageText['parseChoices']; intended?: string[] }) =>
    req<ModelReply>('POST', '/api/ai/chat', { language, messages, text }),
  import: (data: unknown, projectId?: string) =>
    req<{ projectId: string; languageIds: string[] }>('POST', `/api/import${projectId ? `?projectId=${projectId}` : ''}`, data),
  exportUrl: (projectId: string, opts: { audio?: boolean; language?: string } = {}) =>
    `/api/projects/${projectId}/export?${new URLSearchParams({ ...(opts.audio ? { audio: '1' } : {}), ...(opts.language ? { language: opts.language } : {}) })}`,
};

export interface BackupSettings {
  enabled: boolean;
  frequency: '6h' | '12h' | 'daily' | 'weekly';
  hour: number;
  keep: number;
  recordings: boolean;
}
export interface BackupStatus {
  at: number;
  ok: boolean;
  message: string;
  name?: string;
  bytes?: number;
  manual?: boolean;
}
export interface BackupInfo {
  settings: BackupSettings;
  status: BackupStatus | null;
  folder: string;
  problem: string;
  backups: { name: string; bytes: number }[];
  serverTime: string;
}

export interface QuizItem {
  item: string;
  box: number;
  due: number;
  correct: number;
  wrong: number;
}
