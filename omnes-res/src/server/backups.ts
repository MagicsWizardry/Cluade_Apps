// Automatic backups to a folder outside the data volume (by default /backups,
// which TrueNAS maps to a second Host Path). Each backup is a folder with an
// importable JSON export per project plus a copy of the SQLite database.

import type { FastifyInstance } from 'fastify';
import { DatabaseSync } from 'node:sqlite';
import { accessSync, constants, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface BackupSettings {
  enabled: boolean;
  frequency: '6h' | '12h' | 'daily' | 'weekly';
  /** hour of day (server time) for daily and weekly backups */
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

const DEFAULTS: BackupSettings = { enabled: true, frequency: 'daily', hour: 3, keep: 30, recordings: true };
const PREFIX = 'omnes-res-';

/** The full export of one project, the same format the Import button reads. */
export function exportProject(db: DatabaseSync, id: string, opts: { audio?: boolean; language?: string } = {}) {
  const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as { name: string; description: string } | undefined;
  if (!p) return null;
  const rows = (opts.language
    ? db.prepare('SELECT doc FROM languages WHERE project_id = ? AND id = ?').all(id, opts.language)
    : db.prepare('SELECT doc FROM languages WHERE project_id = ?').all(id)) as { doc: string }[];
  const languages = rows.map((r) => JSON.parse(r.doc));
  const out: Record<string, unknown> = { format: 'omnes-res', formatVersion: 1, exported: new Date().toISOString(), project: { name: p.name, description: p.description }, languages };
  if (opts.audio) {
    out.audio = languages.flatMap((l) =>
      (db.prepare('SELECT id, word_id, mime, data FROM audio WHERE language_id = ?').all(l.id) as { id: string; word_id: string; mime: string; data: Uint8Array }[]).map((a) => ({
        id: a.id, languageId: l.id, wordId: a.word_id, mime: a.mime, data: Buffer.from(a.data).toString('base64'),
      })),
    );
  }
  return { name: p.name, data: out };
}

const pad = (n: number) => String(n).padStart(2, '0');
const stamp = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
const safe = (s: string) => s.replace(/[^\w\- ]+/g, '_').trim() || 'project';

function folderSize(dir: string): number {
  let n = 0;
  for (const f of readdirSync(dir)) {
    const st = statSync(join(dir, f));
    n += st.isDirectory() ? folderSize(join(dir, f)) : st.size;
  }
  return n;
}

export function registerBackups(app: FastifyInstance, db: DatabaseSync, dir = process.env.BACKUP_DIR || '/backups') {
  const getMeta = <T>(key: string): T | undefined => {
    const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined;
    return row ? (JSON.parse(row.value) as T) : undefined;
  };
  const setMeta = (key: string, v: unknown) =>
    db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(v));
  const settings = (): BackupSettings => ({ ...DEFAULTS, ...(getMeta<Partial<BackupSettings>>('backup_settings') ?? {}) });
  const status = () => getMeta<BackupStatus>('backup_status');

  /** Why the folder can't be used, or '' when it can. */
  const folderProblem = () => {
    if (!existsSync(dir)) return `The backup folder ${dir} doesn’t exist. Add a second Host Path for ${dir} to the app (see the README).`;
    try {
      accessSync(dir, constants.W_OK);
    } catch {
      return `The app can’t write to ${dir}. Check the folder’s permissions.`;
    }
    return '';
  };

  /** Finished backups, newest first (by the time written inside, then by name). */
  const list = () => {
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .filter((n) => n.startsWith(PREFIX) && !n.endsWith('.partial'))
      .map((name) => {
        let bytes = 0;
        let time = 0;
        try {
          bytes = folderSize(join(dir, name));
          time = statSync(join(dir, name, 'README.txt')).mtimeMs;
        } catch {
          /* removed meanwhile, or not ours */
        }
        return { name, bytes, time };
      })
      .sort((a, b) => b.time - a.time || b.name.localeCompare(a.name))
      .map(({ name, bytes }) => ({ name, bytes }));
  };

  let running = false;
  const run = async (manual = false): Promise<BackupStatus> => {
    if (running) return { at: Date.now(), ok: false, message: 'A backup is already running.', manual };
    running = true;
    const s = settings();
    const at = Date.now();
    let result: BackupStatus;
    try {
      const problem = folderProblem();
      if (problem) throw new Error(problem);
      let name = PREFIX + stamp(new Date(at));
      for (let k = 2; existsSync(join(dir, name)); k++) name = PREFIX + stamp(new Date(at)) + '-' + k;
      const tmp = join(dir, name + '.partial');
      rmSync(tmp, { recursive: true, force: true });
      mkdirSync(tmp);
      // 1. one importable JSON export per project
      const projects = db.prepare('SELECT id FROM projects ORDER BY name').all() as { id: string }[];
      const used = new Set<string>();
      for (const { id } of projects) {
        const e = exportProject(db, id, { audio: s.recordings });
        if (!e) continue;
        let file = safe(e.name);
        while (used.has(file.toLowerCase())) file += '_';
        used.add(file.toLowerCase());
        writeFileSync(join(tmp, `${file}.omnes.json`), JSON.stringify(e.data));
      }
      // 2. a consistent copy of the whole database
      const dbFile = join(tmp, 'omnes-res.db');
      db.prepare('VACUUM INTO ?').run(dbFile);
      if (!s.recordings) {
        const copy = new DatabaseSync(dbFile);
        copy.exec('DELETE FROM audio; VACUUM;');
        copy.close();
      }
      writeFileSync(
        join(tmp, 'README.txt'),
        `Omnes Res backup, ${new Date(at).toString()}\n\n` +
          `*.omnes.json  one file per project. Restore with Projects → Import in the app.\n` +
          `omnes-res.db  the whole database${s.recordings ? '' : ' (without recordings)'}. To restore everything, stop the app and put it in the data folder in place of omnes-res.db (remove omnes-res.db-wal and -shm there).\n`,
      );
      renameSync(tmp, join(dir, name));
      // 3. keep the newest N
      const all = list();
      for (const old of all.slice(Math.max(1, s.keep))) rmSync(join(dir, old.name), { recursive: true, force: true });
      const bytes = folderSize(join(dir, name));
      result = { at, ok: true, message: `Backed up ${projects.length} ${projects.length === 1 ? 'project' : 'projects'}.`, name, bytes, manual };
    } catch (e) {
      result = { at, ok: false, message: (e as Error).message, manual };
    } finally {
      running = false;
    }
    setMeta('backup_status', result);
    if (result.ok) setMeta('backup_last_ok', at);
    if (!result.ok) app.log.warn(`Backup failed: ${result.message}`);
    return result;
  };

  /** Is a scheduled backup due now? */
  const due = (now: Date) => {
    const s = settings();
    if (!s.enabled) return false;
    const last = status();
    // After a failure (e.g. the folder is missing), wait an hour before trying again.
    if (last && !last.ok && now.getTime() - last.at < 3600_000) return false;
    const lastAt = getMeta<number>('backup_last_ok') ?? 0;
    if (s.frequency === '6h' || s.frequency === '12h') return now.getTime() - lastAt >= interval(s) - 60_000;
    const slot = new Date(now);
    slot.setHours(s.hour, 0, 0, 0);
    if (now < slot) slot.setDate(slot.getDate() - 1);
    if (s.frequency === 'weekly' && now.getTime() - lastAt < 7 * 86400_000 - 3600_000) return false;
    return lastAt < slot.getTime();
  };
  const interval = (s: BackupSettings) => ({ '6h': 6, '12h': 12, daily: 24, weekly: 168 })[s.frequency] * 3600_000;

  const timer = setInterval(() => {
    if (!running && due(new Date())) void run();
  }, 60_000);
  timer.unref();

  app.get('/api/backups', async () => ({
    settings: settings(),
    status: status() ?? null,
    folder: dir,
    problem: folderProblem(),
    backups: list(),
    serverTime: new Date().toString(),
  }));
  app.put('/api/backups/settings', async (req, reply) => {
    const b = (req.body ?? {}) as Partial<BackupSettings>;
    const cur = settings();
    const next: BackupSettings = {
      enabled: b.enabled ?? cur.enabled,
      frequency: (['6h', '12h', 'daily', 'weekly'] as const).includes(b.frequency as never) ? b.frequency! : cur.frequency,
      hour: Number.isInteger(b.hour) && b.hour! >= 0 && b.hour! <= 23 ? b.hour! : cur.hour,
      keep: Number.isInteger(b.keep) && b.keep! >= 1 && b.keep! <= 1000 ? b.keep! : cur.keep,
      recordings: b.recordings ?? cur.recordings,
    };
    if (b.keep !== undefined && next.keep !== b.keep) return reply.code(400).send({ error: 'Keep between 1 and 1000 backups' });
    setMeta('backup_settings', next);
    return next;
  });
  app.post('/api/backups/run', async () => run(true));

  return { run, due };
}
