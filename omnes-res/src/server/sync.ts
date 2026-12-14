// Sync between a copy of Omnes Res (the Windows app's own server) and the main server.
//
// Every syncable thing is an item: a project, a language, a recording, or a language's quiz
// progress. The manifest lists each item with a version marker and its last edit time, plus
// deletions (tombstones). The Windows app compares the two manifests with what it saw at the
// last sync (src/sync/engine.ts) and copies items across with the routes below.
//
// Deleted projects and languages are kept under "Recently deleted" (deleted_items.data) so a
// deletion, local or synced, can be undone.

import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

export type ItemKind = 'project' | 'language' | 'audio' | 'quiz';
export interface ManifestItem {
  kind: ItemKind;
  id: string;
  /** changes whenever the item changes on this side */
  v: string;
  /** last edit time (this side's clock), for "newer wins" */
  t: number;
}
export interface Tombstone {
  kind: ItemKind;
  id: string;
  t: number;
}
export interface Manifest {
  now: number;
  items: ManifestItem[];
  deleted: Tombstone[];
}

const hash = (s: string) => createHash('sha256').update(s).digest('hex');

export function initSyncTables(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS deleted_items (
      kind TEXT NOT NULL, id TEXT NOT NULL, deleted_at INTEGER NOT NULL, name TEXT, data TEXT,
      PRIMARY KEY (kind, id)
    );
    CREATE TABLE IF NOT EXISTS sync_devices (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, created INTEGER NOT NULL, last_seen INTEGER
    );
  `);
  const cols = db.prepare('PRAGMA table_info(snapshots)').all() as { name: string }[];
  if (!cols.some((c) => c.name === 'label')) db.exec('ALTER TABLE snapshots ADD COLUMN label TEXT');
  // "Recently deleted" keeps things 90 days; after that only the note that they were deleted stays, so syncs agree
  db.prepare('UPDATE deleted_items SET data = NULL WHERE data IS NOT NULL AND deleted_at < ?').run(Date.now() - 90 * 86400_000);
}

/** A device token for /api/sync/* (Authorization: Bearer …). */
export function deviceValid(db: DatabaseSync, req: FastifyRequest): boolean {
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? '');
  if (!m) return false;
  const row = db.prepare('SELECT id FROM sync_devices WHERE hash = ?').get(hash(m[1])) as { id: string } | undefined;
  if (!row) return false;
  db.prepare('UPDATE sync_devices SET last_seen = ? WHERE id = ?').run(Date.now(), row.id);
  return true;
}

// ------------------------------------------------------------------ records

interface ProjectRec { id: string; name: string; description: string; created: number; updated: number }
interface LanguageRec { id: string; projectId: string; doc: unknown; updated: number }
interface AudioRec { id: string; languageId: string; wordId: string; mime: string; data: string; created: number }
interface QuizRow { item: string; box: number; due: number; correct: number; wrong: number }
interface QuizRec { languageId: string; rows: QuizRow[] }

const projectV = (p: { name: string; description?: string }) => hash(`${p.name}\u0000${p.description ?? ''}`).slice(0, 16);
const quizVersion = (rows: QuizRow[]) => hash(JSON.stringify([...rows].sort((a, b) => (a.item < b.item ? -1 : 1))));

export function storeLabelledSnapshot(db: DatabaseSync, languageId: string, version: number, doc: string, label: string) {
  const wc = (JSON.parse(doc) as { words?: unknown[] }).words?.length ?? 0;
  db.prepare('INSERT INTO snapshots (language_id, version, word_count, doc, created, label) VALUES (?, ?, ?, ?, ?, ?)').run(languageId, version, wc, doc, Date.now(), label);
}

/** Keep a project or language (with its languages, history and recordings) under "Recently deleted", then delete it. */
export function deleteWithTrash(db: DatabaseSync, kind: 'project' | 'language', id: string, at = Date.now()) {
  const langData = (lid: string) => {
    const l = db.prepare('SELECT * FROM languages WHERE id = ?').get(lid) as { project_id: string; doc: string; version: number; updated: number; name: string } | undefined;
    if (!l) return null;
    const audio = db.prepare('SELECT id, word_id, mime, data, created FROM audio WHERE language_id = ?').all(lid) as { id: string; word_id: string; mime: string; data: Uint8Array; created: number }[];
    const quiz = db.prepare('SELECT item, box, due, correct, wrong FROM quiz WHERE language_id = ?').all(lid);
    return {
      id: lid,
      projectId: l.project_id,
      name: l.name,
      doc: JSON.parse(l.doc),
      updated: l.updated,
      audio: audio.map((a) => ({ id: a.id, wordId: a.word_id, mime: a.mime, data: Buffer.from(a.data).toString('base64'), created: a.created })),
      quiz,
    };
  };
  const tomb = (k: ItemKind, iid: string, name: string | null, data: unknown) =>
    db.prepare('INSERT INTO deleted_items (kind, id, deleted_at, name, data) VALUES (?, ?, ?, ?, ?) ON CONFLICT(kind, id) DO UPDATE SET deleted_at = excluded.deleted_at, name = excluded.name, data = excluded.data').run(
      k, iid, at, name, data === null ? null : JSON.stringify(data),
    );
  db.exec('BEGIN');
  try {
    if (kind === 'language') {
      const d = langData(id);
      if (d) {
        for (const a of d.audio) tomb('audio', a.id, null, null);
        tomb('language', id, d.name, d);
      }
      db.prepare('DELETE FROM languages WHERE id = ?').run(id);
    } else {
      const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as ProjectRec | undefined;
      if (p) {
        const langs = (db.prepare('SELECT id FROM languages WHERE project_id = ?').all(id) as { id: string }[]).map((l) => langData(l.id)).filter(Boolean);
        for (const l of langs) {
          for (const a of l!.audio) tomb('audio', a.id, null, null);
          tomb('language', l!.id, l!.name, null); // restored with its project
        }
        tomb('project', id, p.name, { project: p, languages: langs });
      }
      db.prepare('DELETE FROM projects WHERE id = ?').run(id);
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

/** Put a deleted project or language back (a new edit, so it syncs as newer than the deletion). */
export function restoreFromTrash(db: DatabaseSync, kind: 'project' | 'language', id: string): { ok: boolean; error?: string } {
  const row = db.prepare('SELECT data FROM deleted_items WHERE kind = ? AND id = ?').get(kind, id) as { data: string | null } | undefined;
  if (!row?.data) return { ok: false, error: 'Nothing to restore' };
  const data = JSON.parse(row.data);
  const now = Date.now();
  const putLang = (l: { id: string; projectId: string; name: string; doc: any; audio: AudioRec[] & { wordId: string }[]; quiz: QuizRow[] }) => {
    const json = JSON.stringify(l.doc);
    db.prepare('INSERT OR REPLACE INTO languages (id, project_id, name, parent_id, word_count, version, doc, updated) VALUES (?, ?, ?, ?, ?, 1, ?, ?)').run(
      l.id, l.projectId, l.doc.name ?? l.name, l.doc.parentId ?? null, l.doc.words?.length ?? 0, json, now,
    );
    storeLabelledSnapshot(db, l.id, 1, json, 'Restored after being deleted');
    for (const a of l.audio ?? []) {
      db.prepare('INSERT OR REPLACE INTO audio (id, language_id, word_id, mime, data, created) VALUES (?, ?, ?, ?, ?, ?)').run(a.id, l.id, a.wordId, a.mime, Buffer.from(a.data, 'base64'), a.created);
      db.prepare("DELETE FROM deleted_items WHERE kind = 'audio' AND id = ?").run(a.id);
    }
    for (const q of l.quiz ?? []) db.prepare('INSERT OR REPLACE INTO quiz (language_id, item, box, due, correct, wrong) VALUES (?, ?, ?, ?, ?, ?)').run(l.id, q.item, q.box, q.due, q.correct, q.wrong);
    db.prepare("DELETE FROM deleted_items WHERE kind = 'language' AND id = ?").run(l.id);
  };
  db.exec('BEGIN');
  try {
    if (kind === 'project') {
      const p = data.project as ProjectRec;
      db.prepare('INSERT OR REPLACE INTO projects (id, name, description, created, updated) VALUES (?, ?, ?, ?, ?)').run(p.id, p.name, p.description ?? '', p.created, now);
      for (const l of data.languages ?? []) putLang(l);
      db.prepare("DELETE FROM deleted_items WHERE kind = 'project' AND id = ?").run(id);
    } else {
      if (!db.prepare('SELECT id FROM projects WHERE id = ?').get(data.projectId)) return rollback('Its project was deleted too. Restore the project first.');
      putLang(data);
      db.prepare('UPDATE projects SET updated = ? WHERE id = ?').run(now, data.projectId);
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return { ok: true };
  function rollback(error: string) {
    db.exec('ROLLBACK');
    return { ok: false, error };
  }
}

// ------------------------------------------------------------------- routes

export function registerSync(app: FastifyInstance, db: DatabaseSync, opts: { password: string }) {
  initSyncTables(db);
  // A cheap marker that changes whenever anything is written, so the Windows app can sync soon after an edit.
  let stamp = Date.now();
  app.addHook('onResponse', async (req, reply) => {
    if (req.method !== 'GET' && req.url.startsWith('/api/') && !req.url.startsWith('/api/sync/') && reply.statusCode < 400) stamp++;
  });

  // ---- devices (the Windows app signs in once with the password and keeps a device token)
  let lastFail = 0;
  app.post('/api/sync-connect', async (req, reply) => {
    const { password, name } = (req.body ?? {}) as { password?: string; name?: string };
    if (opts.password) {
      if (Date.now() - lastFail < 1500) await new Promise((r) => setTimeout(r, 1500));
      const a = Buffer.from(String(password ?? ''));
      const b = Buffer.from(opts.password);
      if (a.length !== b.length || !timingSafeEqual(a, b)) {
        lastFail = Date.now();
        return reply.code(401).send({ error: 'Wrong password' });
      }
    }
    const token = 'omd_' + randomBytes(24).toString('base64url');
    const id = 'dev_' + randomUUID().slice(0, 12);
    db.prepare('INSERT INTO sync_devices (id, name, hash, created) VALUES (?, ?, ?, ?)').run(id, String(name || 'Windows app').slice(0, 80), hash(token), Date.now());
    return { token, deviceId: id };
  });
  app.get('/api/sync-devices', async () => db.prepare('SELECT id, name, created, last_seen AS lastSeen FROM sync_devices ORDER BY created DESC').all());
  app.delete('/api/sync-devices/:id', async (req) => {
    db.prepare('DELETE FROM sync_devices WHERE id = ?').run((req.params as { id: string }).id);
    return { ok: true };
  });

  // ---- recently deleted
  app.get('/api/trash', async () =>
    db.prepare("SELECT kind, id, name, deleted_at AS deletedAt FROM deleted_items WHERE kind IN ('project', 'language') AND data IS NOT NULL ORDER BY deleted_at DESC LIMIT 200").all(),
  );
  app.post('/api/trash/:kind/:id/restore', async (req, reply) => {
    const { kind, id } = req.params as { kind: 'project' | 'language'; id: string };
    const r = restoreFromTrash(db, kind, id);
    return r.ok ? r : reply.code(409).send({ error: r.error });
  });

  // ---- sync
  app.get('/api/sync/stamp', async () => ({ stamp }));

  app.get('/api/sync/manifest', async (): Promise<Manifest> => {
    const items: ManifestItem[] = [];
    for (const p of db.prepare('SELECT id, name, description, updated FROM projects').all() as unknown as ProjectRec[])
      items.push({ kind: 'project', id: p.id, v: projectV(p), t: p.updated });
    for (const l of db.prepare('SELECT id, version, updated FROM languages').all() as { id: string; version: number; updated: number }[])
      items.push({ kind: 'language', id: l.id, v: `${l.version}@${l.updated}`, t: l.updated });
    for (const a of db.prepare('SELECT id, created FROM audio').all() as { id: string; created: number }[]) items.push({ kind: 'audio', id: a.id, v: '1', t: a.created });
    const byLang = new Map<string, QuizRow[]>();
    for (const q of db.prepare('SELECT language_id, item, box, due, correct, wrong FROM quiz').all() as unknown as (QuizRow & { language_id: string })[]) {
      const { language_id, ...row } = q;
      byLang.set(language_id, [...(byLang.get(language_id) ?? []), row]);
    }
    for (const [lid, rows] of byLang) items.push({ kind: 'quiz', id: lid, v: quizVersion(rows).slice(0, 16), t: Math.max(...rows.map((r) => r.due)) });
    const deleted = db.prepare('SELECT kind, id, deleted_at AS t FROM deleted_items').all() as unknown as Tombstone[];
    return { now: Date.now(), items, deleted };
  });

  app.get('/api/sync/item/:kind/:id', async (req, reply) => {
    const { kind, id } = req.params as { kind: ItemKind; id: string };
    if (kind === 'project') {
      const p = db.prepare('SELECT id, name, description, created, updated FROM projects WHERE id = ?').get(id);
      return p ?? reply.code(404).send({ error: 'Not found' });
    }
    if (kind === 'language') {
      const l = db.prepare('SELECT id, project_id, doc, updated FROM languages WHERE id = ?').get(id) as { id: string; project_id: string; doc: string; updated: number } | undefined;
      return l ? ({ id: l.id, projectId: l.project_id, doc: JSON.parse(l.doc), updated: l.updated } satisfies LanguageRec) : reply.code(404).send({ error: 'Not found' });
    }
    if (kind === 'audio') {
      const a = db.prepare('SELECT id, language_id, word_id, mime, data, created FROM audio WHERE id = ?').get(id) as { id: string; language_id: string; word_id: string; mime: string; data: Uint8Array; created: number } | undefined;
      return a ? ({ id: a.id, languageId: a.language_id, wordId: a.word_id, mime: a.mime, data: Buffer.from(a.data).toString('base64'), created: a.created } satisfies AudioRec) : reply.code(404).send({ error: 'Not found' });
    }
    if (kind === 'quiz') return { languageId: id, rows: db.prepare('SELECT item, box, due, correct, wrong FROM quiz WHERE language_id = ?').all(id) as unknown as QuizRow[] } satisfies QuizRec;
    return reply.code(400).send({ error: 'Unknown kind' });
  });

  /** Write an item as the other side has it (keeping its edit time). `keep`: save what's here first, under this label. */
  app.put('/api/sync/item/:kind/:id', async (req, reply) => {
    const { kind, id } = req.params as { kind: ItemKind; id: string };
    const { record, keep } = req.body as { record: any; keep?: string };
    const untomb = () => db.prepare('DELETE FROM deleted_items WHERE kind = ? AND id = ?').run(kind, id);
    if (kind === 'project') {
      const p = record as ProjectRec;
      db.prepare('INSERT INTO projects (id, name, description, created, updated) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, description = excluded.description, updated = excluded.updated').run(
        id, p.name, p.description ?? '', p.created, p.updated,
      );
      untomb();
      return { ok: true, v: projectV(p) };
    }
    if (kind === 'language') {
      const l = record as LanguageRec & { doc: any };
      if (!db.prepare('SELECT id FROM projects WHERE id = ?').get(l.projectId)) return reply.code(409).send({ error: 'project missing', projectId: l.projectId });
      const cur = db.prepare('SELECT version, doc FROM languages WHERE id = ?').get(id) as { version: number; doc: string } | undefined;
      if (cur && keep) storeLabelledSnapshot(db, id, cur.version, cur.doc, keep);
      const json = JSON.stringify({ ...l.doc, id });
      const version = (cur?.version ?? 0) + 1;
      db.prepare(
        'INSERT INTO languages (id, project_id, name, parent_id, word_count, version, doc, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET project_id = excluded.project_id, name = excluded.name, parent_id = excluded.parent_id, word_count = excluded.word_count, version = excluded.version, doc = excluded.doc, updated = excluded.updated',
      ).run(id, l.projectId, l.doc.name ?? 'Language', l.doc.parentId ?? null, l.doc.words?.length ?? 0, version, json, l.updated);
      if (!cur) storeLabelledSnapshot(db, id, version, json, 'Synced');
      untomb();
      return { ok: true, v: `${version}@${l.updated}` };
    }
    if (kind === 'audio') {
      const a = record as AudioRec;
      if (!db.prepare('SELECT id FROM languages WHERE id = ?').get(a.languageId)) return reply.code(409).send({ error: 'language missing' });
      db.prepare('INSERT OR REPLACE INTO audio (id, language_id, word_id, mime, data, created) VALUES (?, ?, ?, ?, ?, ?)').run(id, a.languageId, a.wordId, a.mime, Buffer.from(a.data, 'base64'), a.created);
      untomb();
      return { ok: true, v: '1' };
    }
    if (kind === 'quiz') {
      const q = record as QuizRec;
      if (!db.prepare('SELECT id FROM languages WHERE id = ?').get(id)) return reply.code(409).send({ error: 'language missing' });
      db.exec('BEGIN');
      db.prepare('DELETE FROM quiz WHERE language_id = ?').run(id);
      const st = db.prepare('INSERT INTO quiz (language_id, item, box, due, correct, wrong) VALUES (?, ?, ?, ?, ?, ?)');
      for (const r of q.rows) st.run(id, r.item, r.box, r.due, r.correct, r.wrong);
      db.exec('COMMIT');
      untomb();
      return { ok: true, v: quizVersion(q.rows).slice(0, 16) };
    }
    return reply.code(400).send({ error: 'Unknown kind' });
  });

  /** Delete an item because it was deleted on the other side at time `t`. */
  app.post('/api/sync/delete/:kind/:id', async (req) => {
    const { kind, id } = req.params as { kind: ItemKind; id: string };
    const { t } = (req.body ?? {}) as { t?: number };
    const at = t ?? Date.now();
    if (kind === 'project' || kind === 'language') deleteWithTrash(db, kind, id, at);
    else {
      if (kind === 'audio') db.prepare('DELETE FROM audio WHERE id = ?').run(id);
      if (kind === 'quiz') db.prepare('DELETE FROM quiz WHERE language_id = ?').run(id);
      db.prepare('INSERT OR REPLACE INTO deleted_items (kind, id, deleted_at) VALUES (?, ?, ?)').run(kind, id, at);
    }
    return { ok: true };
  });

  /** Save a copy of a language in its history (the version that lost a conflict on the other side). */
  app.post('/api/sync/snapshot/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const { doc, label } = req.body as { doc: unknown; label: string };
    const cur = db.prepare('SELECT version FROM languages WHERE id = ?').get(id) as { version: number } | undefined;
    if (!cur) return reply.code(404).send({ error: 'Not found' });
    storeLabelledSnapshot(db, id, cur.version, JSON.stringify(doc), label);
    return { ok: true };
  });
}
