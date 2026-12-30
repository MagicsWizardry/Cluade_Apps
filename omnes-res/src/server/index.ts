import Fastify, { FastifyReply, FastifyRequest } from 'fastify';
import fastifyStatic from '@fastify/static';
import fastifyCookie from '@fastify/cookie';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ENGLISH } from '../engine/sentence/english/model';
import { englishFrom } from '../engine/sentence/english/load-node';
import { setEnglish } from '../engine';
import { openDb } from './db';
import { VERSION } from '../version';
import { synthesize, ttsAvailable } from './tts';
import { initAiTables, registerAi } from './ai';
import { installAuth } from './auth';
import { registerOAuth } from './oauth';
import { registerCheck } from './check';
import { exportProject, registerBackups } from './backups';
import { deleteWithTrash, deviceValid, initSyncTables, registerSync, storeLabelledSnapshot } from './sync';

const PORT = Number(process.env.PORT ?? 8080);
const DATA_DIR = resolve(process.env.DATA_DIR ?? './data');
const PASSWORD = process.env.OMNES_PASSWORD ?? '';
const here = dirname(fileURLToPath(import.meta.url));
const WEB_DIR = [process.env.WEB_DIR, join(here, '../web'), resolve('dist/web')].find((d): d is string => !!d && existsSync(join(d, 'index.html')));
const HOST = process.env.HOST ?? '0.0.0.0';

const db = openDb(DATA_DIR);
initAiTables(db);
initSyncTables(db);

function meta(key: string, init: () => string): string {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined;
  if (row) return row.value;
  const v = init();
  db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run(key, v);
  return v;
}
const SECRET = meta('secret', () => randomBytes(32).toString('hex'));

const app = Fastify({ trustProxy: true, logger: { level: process.env.LOG_LEVEL ?? 'info' }, bodyLimit: 100 * 1024 * 1024 });
await app.register(fastifyCookie);
app.addContentTypeParser(/^audio\/.*/, { parseAs: 'buffer' }, (_req, body, done) => done(null, body));
app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_req, body, done) => done(null, body));

const { authed, renew, setLoginCookie } = installAuth(app, db, {
  password: PASSWORD,
  secret: SECRET,
  // The Windows app's device token opens the sync routes only.
  allow: (req, pattern) => pattern === '/api/sync-connect' || (!!pattern?.startsWith('/api/sync/') && deviceValid(db, req)),
});
const oauth = registerOAuth(app, db, { password: PASSWORD, secret: SECRET, cookieAuthed: authed, setLoginCookie, publicUrl: process.env.OMNES_PUBLIC_URL });

// The part that reads English, for the new way of reading sentences: the page's own files, read when a sentence first needs them.
const ENGLISH_DIR = [...(WEB_DIR ? [join(WEB_DIR, 'assets')] : []), join(here, '../../public/assets'), resolve('public/assets')].find((d) => existsSync(join(d, `${ENGLISH}.bin`)));
setEnglish(() => {
  try {
    if (ENGLISH_DIR) return englishFrom(ENGLISH_DIR);
    app.log.warn('The English part is missing: sentences are read the old way.');
  } catch (e) { app.log.warn(e, 'The English part didn’t load: sentences are read the old way.'); }
  return undefined;
});

// ---------------------------------------------------------------- session

app.get('/api/health', async () => ({ ok: true, version: VERSION }));
app.get('/api/session', async (req, reply) => {
  renew(req, reply);
  return { authRequired: !!PASSWORD, authenticated: authed(req), tts: ttsAvailable() };
});

registerAi(app, db, { cookieAuthed: authed, resourceMetadataUrl: oauth.resourceMetadataUrl });
registerCheck(app, db);
registerSync(app, db, { password: PASSWORD });

// --------------------------------------------------------------- projects

interface LangRow { id: string; project_id: string; name: string; parent_id: string | null; word_count: number; version: number; updated: number; doc?: string }

const summary = (r: LangRow) => ({ id: r.id, projectId: r.project_id, name: r.name, parentId: r.parent_id ?? undefined, wordCount: r.word_count, version: r.version, updated: r.updated });

app.get('/api/projects', async () => {
  const projects = db.prepare('SELECT * FROM projects ORDER BY updated DESC').all();
  const langs = db.prepare('SELECT id, project_id, name, parent_id, word_count, version, updated FROM languages ORDER BY name').all() as unknown as LangRow[];
  return projects.map((p: any) => ({ ...p, languages: langs.filter((l) => l.project_id === p.id).map(summary) }));
});

app.post('/api/projects', async (req) => {
  const { name, description } = req.body as { name: string; description?: string };
  const id = 'proj_' + randomUUID().slice(0, 12);
  const now = Date.now();
  db.prepare('INSERT INTO projects (id, name, description, created, updated) VALUES (?, ?, ?, ?, ?)').run(id, name || 'Untitled project', description ?? '', now, now);
  return { id, name, description, created: now, updated: now, languages: [] };
});

app.patch('/api/projects/:id', async (req) => {
  const { id } = req.params as { id: string };
  const { name, description } = req.body as { name?: string; description?: string };
  const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as any;
  if (!p) return { error: 'not found' };
  db.prepare('UPDATE projects SET name = ?, description = ?, updated = ? WHERE id = ?').run(name ?? p.name, description ?? p.description, Date.now(), id);
  return { ok: true };
});

app.delete('/api/projects/:id', async (req) => {
  const { id } = req.params as { id: string };
  deleteWithTrash(db, 'project', id);
  return { ok: true };
});

// -------------------------------------------------------------- languages

function storeSnapshot(id: string, version: number, wordCount: number, doc: string) {
  db.prepare('INSERT INTO snapshots (language_id, version, word_count, doc, created) VALUES (?, ?, ?, ?, ?)').run(id, version, wordCount, doc, Date.now());
  db.prepare('DELETE FROM snapshots WHERE language_id = ? AND id NOT IN (SELECT id FROM snapshots WHERE language_id = ? ORDER BY created DESC LIMIT 150)').run(id, id);
}

function insertLanguage(projectId: string, doc: any) {
  const now = Date.now();
  const json = JSON.stringify(doc);
  db.prepare('INSERT INTO languages (id, project_id, name, parent_id, word_count, version, doc, updated) VALUES (?, ?, ?, ?, ?, 1, ?, ?)').run(
    doc.id, projectId, doc.name, doc.parentId ?? null, doc.words?.length ?? 0, json, now,
  );
  db.prepare('UPDATE projects SET updated = ? WHERE id = ?').run(now, projectId);
  storeSnapshot(doc.id, 1, doc.words?.length ?? 0, json);
}

app.post('/api/languages', async (req, reply) => {
  const { doc } = req.body as { doc: any };
  if (!doc?.id || !doc?.projectId || !doc?.phonology) return reply.code(400).send({ error: 'Invalid language document' });
  if (!db.prepare('SELECT id FROM projects WHERE id = ?').get(doc.projectId)) return reply.code(404).send({ error: 'Project not found' });
  if (db.prepare('SELECT id FROM languages WHERE id = ?').get(doc.id)) doc.id = 'lang_' + randomUUID().slice(0, 12);
  insertLanguage(doc.projectId, doc);
  return { id: doc.id, version: 1 };
});

// cheap check for an open page: has the language changed elsewhere (another device, a connector)?
app.get('/api/languages/:id/version', async (req, reply) => {
  const { id } = req.params as { id: string };
  const r = db.prepare('SELECT version FROM languages WHERE id = ?').get(id) as { version: number } | undefined;
  if (!r) return reply.code(404).send({ error: 'Language not found' });
  return { version: r.version };
});

app.get('/api/languages/:id', async (req, reply) => {
  const { id } = req.params as { id: string };
  const r = db.prepare('SELECT * FROM languages WHERE id = ?').get(id) as unknown as LangRow | undefined;
  if (!r) return reply.code(404).send({ error: 'Language not found' });
  return { doc: JSON.parse(r.doc!), version: r.version };
});

app.put('/api/languages/:id', async (req, reply) => {
  const { id } = req.params as { id: string };
  const { doc, baseVersion, force } = req.body as { doc: any; baseVersion: number; force?: boolean };
  const r = db.prepare('SELECT version, project_id FROM languages WHERE id = ?').get(id) as { version: number; project_id: string } | undefined;
  if (!r) return reply.code(404).send({ error: 'Language not found' });
  if (!force && r.version !== baseVersion) return reply.code(409).send({ error: 'This language was changed elsewhere', version: r.version });
  const version = r.version + 1;
  const now = Date.now();
  doc.id = id;
  const json = JSON.stringify(doc);
  const wc = doc.words?.length ?? 0;
  db.prepare('UPDATE languages SET name = ?, parent_id = ?, word_count = ?, version = ?, doc = ?, updated = ? WHERE id = ?').run(doc.name, doc.parentId ?? null, wc, version, json, now, id);
  db.prepare('UPDATE projects SET updated = ? WHERE id = ?').run(now, r.project_id);
  const last = db.prepare('SELECT created FROM snapshots WHERE language_id = ? ORDER BY created DESC LIMIT 1').get(id) as { created: number } | undefined;
  if (!last || now - last.created > 10 * 60 * 1000 || force) storeSnapshot(id, version, wc, json);
  return { version };
});

// Keep a copy in History with a label: the version a merge replaced where the same word was changed in two places.
app.post('/api/languages/:id/keep', async (req, reply) => {
  const { id } = req.params as { id: string };
  const { doc, label } = req.body as { doc: unknown; label: string };
  const r = db.prepare('SELECT version FROM languages WHERE id = ?').get(id) as { version: number } | undefined;
  if (!r) return reply.code(404).send({ error: 'Language not found' });
  storeLabelledSnapshot(db, id, r.version, JSON.stringify(doc), String(label).slice(0, 200));
  return { ok: true };
});

app.delete('/api/languages/:id', async (req) => {
  const { id } = req.params as { id: string };
  deleteWithTrash(db, 'language', id);
  return { ok: true };
});

app.get('/api/languages/:id/snapshots', async (req) => {
  const { id } = req.params as { id: string };
  return db.prepare('SELECT id, version, word_count AS wordCount, created, label FROM snapshots WHERE language_id = ? ORDER BY created DESC').all(id);
});

app.get('/api/snapshots/:sid', async (req, reply) => {
  const { sid } = req.params as { sid: string };
  const r = db.prepare('SELECT doc FROM snapshots WHERE id = ?').get(Number(sid)) as { doc: string } | undefined;
  if (!r) return reply.code(404).send({ error: 'Snapshot not found' });
  return JSON.parse(r.doc);
});

// -------------------------------------------------------------------- tts

app.post('/api/tts', async (req, reply) => {
  if (!ttsAvailable()) return reply.code(503).send({ error: 'espeak-ng is not installed on the server' });
  const { ipa, speed, voice } = req.body as { ipa: string; speed?: number; voice?: string };
  if (!ipa || ipa.length > 500) return reply.code(400).send({ error: 'Nothing to say' });
  const out = await synthesize(ipa, { speed, voice });
  reply.header('X-Voice', out.voice).header('Cache-Control', 'private, max-age=3600').type('audio/wav');
  return reply.send(out.wav);
});

// ------------------------------------------------------------------ audio

app.post('/api/audio', async (req, reply) => {
  const { languageId, wordId } = req.query as { languageId: string; wordId: string };
  const body = req.body as Buffer;
  if (!Buffer.isBuffer(body) || body.length === 0) return reply.code(400).send({ error: 'No audio' });
  if (!db.prepare('SELECT id FROM languages WHERE id = ?').get(languageId)) return reply.code(404).send({ error: 'Language not found' });
  const id = 'aud_' + randomUUID().slice(0, 12);
  const mime = String(req.headers['content-type'] ?? 'audio/webm').split(';')[0];
  db.prepare('INSERT INTO audio (id, language_id, word_id, mime, data, created) VALUES (?, ?, ?, ?, ?, ?)').run(id, languageId, wordId, mime, body, Date.now());
  return { id };
});

app.get('/api/audio/:id', async (req, reply) => {
  const { id } = req.params as { id: string };
  const r = db.prepare('SELECT mime, data FROM audio WHERE id = ?').get(id) as { mime: string; data: Uint8Array } | undefined;
  if (!r) return reply.code(404).send({ error: 'Recording not found' });
  reply.type(r.mime).header('Cache-Control', 'private, max-age=31536000, immutable');
  return reply.send(Buffer.from(r.data));
});

app.delete('/api/audio/:id', async (req) => {
  const { id } = req.params as { id: string };
  db.prepare('DELETE FROM audio WHERE id = ?').run(id);
  db.prepare("INSERT OR REPLACE INTO deleted_items (kind, id, deleted_at) VALUES ('audio', ?, ?)").run(id, Date.now());
  return { ok: true };
});

// ------------------------------------------------------------------- quiz

app.get('/api/languages/:id/quiz', async (req) => {
  const { id } = req.params as { id: string };
  return db.prepare('SELECT item, box, due, correct, wrong FROM quiz WHERE language_id = ?').all(id);
});

app.put('/api/languages/:id/quiz', async (req) => {
  const { id } = req.params as { id: string };
  const items = (req.body as { items: { item: string; box: number; due: number; correct: number; wrong: number }[] }).items ?? [];
  const st = db.prepare(`INSERT INTO quiz (language_id, item, box, due, correct, wrong) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(language_id, item) DO UPDATE SET box = excluded.box, due = excluded.due, correct = excluded.correct, wrong = excluded.wrong`);
  for (const it of items) st.run(id, it.item, it.box, it.due, it.correct, it.wrong);
  db.prepare("DELETE FROM deleted_items WHERE kind = 'quiz' AND id = ?").run(id);
  return { ok: true };
});

app.delete('/api/languages/:id/quiz', async (req) => {
  const { id } = req.params as { id: string };
  db.prepare('DELETE FROM quiz WHERE language_id = ?').run(id);
  db.prepare("INSERT OR REPLACE INTO deleted_items (kind, id, deleted_at) VALUES ('quiz', ?, ?)").run(id, Date.now());
  return { ok: true };
});

// ---------------------------------------------------------- export/import

app.get('/api/projects/:id/export', async (req, reply) => {
  const { id } = req.params as { id: string };
  const { audio, language } = req.query as { audio?: string; language?: string };
  const e = exportProject(db, id, { audio: audio === '1', language });
  if (!e) return reply.code(404).send({ error: 'Project not found' });
  const langs = e.data.languages as { name: string }[];
  const name = (language ? langs[0]?.name : e.name) ?? 'export';
  reply.header('Content-Disposition', `attachment; filename="${String(name).replace(/[^\w\- ]+/g, '_')}.omnes.json"`);
  return e.data;
});

registerBackups(app, db);

app.post('/api/import', async (req, reply) => {
  const body = req.body as any;
  const intoProject: string | undefined = (req.query as any).projectId;
  const langs: any[] = body?.languages ?? (body?.phonology ? [body] : null);
  if (!langs) return reply.code(400).send({ error: 'Not an Omnes Res export' });
  let projectId = intoProject;
  const now = Date.now();
  if (!projectId || !db.prepare('SELECT id FROM projects WHERE id = ?').get(projectId)) {
    projectId = 'proj_' + randomUUID().slice(0, 12);
    db.prepare('INSERT INTO projects (id, name, description, created, updated) VALUES (?, ?, ?, ?, ?)').run(
      projectId, body.project?.name ?? langs[0]?.name ?? 'Imported', body.project?.description ?? '', now, now,
    );
  }
  const langMap = new Map<string, string>();
  for (const l of langs) langMap.set(l.id, 'lang_' + randomUUID().slice(0, 12));
  const audioMap = new Map<string, string>();
  for (const a of body.audio ?? []) audioMap.set(a.id, 'aud_' + randomUUID().slice(0, 12));
  db.exec('BEGIN');
  try {
    for (const l of langs) {
      l.id = langMap.get(l.id);
      l.projectId = projectId;
      if (l.parentId) l.parentId = langMap.get(l.parentId) ?? l.parentId;
      if (l.branch?.fromLanguageId) l.branch.fromLanguageId = langMap.get(l.branch.fromLanguageId) ?? l.branch.fromLanguageId;
      for (const w of l.words ?? []) {
        if (w.origin?.parentLanguageId) w.origin.parentLanguageId = langMap.get(w.origin.parentLanguageId) ?? w.origin.parentLanguageId;
        if (w.audio) w.audio = w.audio.map((a: string) => audioMap.get(a)).filter(Boolean);
      }
      insertLanguage(projectId, l);
    }
    for (const a of body.audio ?? []) {
      const lid = langMap.get(a.languageId);
      if (!lid) continue;
      db.prepare('INSERT INTO audio (id, language_id, word_id, mime, data, created) VALUES (?, ?, ?, ?, ?, ?)').run(
        audioMap.get(a.id)!, lid, a.wordId, a.mime, Buffer.from(a.data, 'base64'), now,
      );
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return { projectId, languageIds: [...langMap.values()] };
});

// ----------------------------------------------------------------- static

if (WEB_DIR) {
  // The page, manifest and icons are always re-checked (an update shows on the next load);
  // Vite's fingerprinted files under /assets/ never change, so they're cached for good.
  await app.register(fastifyStatic, {
    root: WEB_DIR,
    index: 'index.html',
    cacheControl: false,
    setHeaders: (res, path) => {
      res.header('Cache-Control', /[\\/]assets[\\/]/.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache');
    },
  });
}
app.setNotFoundHandler((req: FastifyRequest, reply: FastifyReply) => {
  if (req.url.startsWith('/api/') || !WEB_DIR) return reply.code(404).send({ error: 'Not found' });
  return reply.header('Cache-Control', 'no-cache').sendFile('index.html');
});

await app.listen({ port: PORT, host: HOST });
app.log.info(`Omnes Res on :${PORT}, data in ${DATA_DIR}${PASSWORD ? ', password login on' : ', no login'}`);
