import Fastify, { FastifyReply, FastifyRequest } from 'fastify';
import fastifyStatic from '@fastify/static';
import fastifyCookie from '@fastify/cookie';
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db';
import { synthesize, ttsAvailable } from './tts';
import { initAiTables, registerAi, tokenValid } from './ai';

const PORT = Number(process.env.PORT ?? 8080);
const DATA_DIR = resolve(process.env.DATA_DIR ?? './data');
const PASSWORD = process.env.OMNES_PASSWORD ?? '';
const here = dirname(fileURLToPath(import.meta.url));
const WEB_DIR = [join(here, '../web'), resolve('dist/web')].find((d) => existsSync(join(d, 'index.html')));

const db = openDb(DATA_DIR);
initAiTables(db);

function meta(key: string, init: () => string): string {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined;
  if (row) return row.value;
  const v = init();
  db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run(key, v);
  return v;
}
const SECRET = meta('secret', () => randomBytes(32).toString('hex'));
const sessionToken = () => createHmac('sha256', SECRET).update('session:' + PASSWORD).digest('hex');

const app = Fastify({ trustProxy: true, logger: { level: process.env.LOG_LEVEL ?? 'info' }, bodyLimit: 100 * 1024 * 1024 });
await app.register(fastifyCookie);
app.addContentTypeParser(/^audio\/.*/, { parseAs: 'buffer' }, (_req, body, done) => done(null, body));
app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_req, body, done) => done(null, body));

function authed(req: FastifyRequest): boolean {
  if (!PASSWORD) return true;
  const c = req.cookies['omnes_session'];
  if (!c) return false;
  const a = Buffer.from(c);
  const b = Buffer.from(sessionToken());
  return a.length === b.length && timingSafeEqual(a, b);
}

app.addHook('onRequest', async (req, reply) => {
  if (!req.url.startsWith('/api/')) return;
  if (req.url.startsWith('/api/session') || req.url.startsWith('/api/login') || req.url.startsWith('/api/health')) return;
  if (req.url.startsWith('/api/ai/tools') && tokenValid(db, req)) return;
  if (!authed(req)) return reply.code(401).send({ error: 'Login required' });
});

// ---------------------------------------------------------------- session

app.get('/api/health', async () => ({ ok: true }));
app.get('/api/session', async (req) => ({ authRequired: !!PASSWORD, authenticated: authed(req), tts: ttsAvailable() }));

let lastFail = 0;
app.post('/api/login', async (req, reply) => {
  const { password } = (req.body ?? {}) as { password?: string };
  if (!PASSWORD) return { ok: true };
  if (Date.now() - lastFail < 1500) await new Promise((r) => setTimeout(r, 1500));
  const a = Buffer.from(String(password ?? ''));
  const b = Buffer.from(PASSWORD);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    lastFail = Date.now();
    return reply.code(401).send({ error: 'Wrong password' });
  }
  reply.setCookie('omnes_session', sessionToken(), {
    path: '/', httpOnly: true, sameSite: 'lax', maxAge: 60 * 60 * 24 * 365,
    secure: req.protocol === 'https',
  });
  return { ok: true };
});
app.post('/api/logout', async (_req, reply) => {
  reply.clearCookie('omnes_session', { path: '/' });
  return { ok: true };
});

registerAi(app, db, { cookieAuthed: authed });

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
  db.prepare('DELETE FROM projects WHERE id = ?').run(id);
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

app.delete('/api/languages/:id', async (req) => {
  const { id } = req.params as { id: string };
  db.prepare('DELETE FROM languages WHERE id = ?').run(id);
  return { ok: true };
});

app.get('/api/languages/:id/snapshots', async (req) => {
  const { id } = req.params as { id: string };
  return db.prepare('SELECT id, version, word_count AS wordCount, created FROM snapshots WHERE language_id = ? ORDER BY created DESC').all(id);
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
  return { ok: true };
});

app.delete('/api/languages/:id/quiz', async (req) => {
  const { id } = req.params as { id: string };
  db.prepare('DELETE FROM quiz WHERE language_id = ?').run(id);
  return { ok: true };
});

// ---------------------------------------------------------- export/import

app.get('/api/projects/:id/export', async (req, reply) => {
  const { id } = req.params as { id: string };
  const { audio, language } = req.query as { audio?: string; language?: string };
  const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as any;
  if (!p) return reply.code(404).send({ error: 'Project not found' });
  const rows = (language
    ? db.prepare('SELECT doc FROM languages WHERE project_id = ? AND id = ?').all(id, language)
    : db.prepare('SELECT doc FROM languages WHERE project_id = ?').all(id)) as { doc: string }[];
  const languages = rows.map((r) => JSON.parse(r.doc));
  const out: any = { format: 'omnes-res', formatVersion: 1, exported: new Date().toISOString(), project: { name: p.name, description: p.description }, languages };
  if (audio === '1') {
    const ids = languages.map((l) => l.id);
    out.audio = ids.flatMap((lid) =>
      (db.prepare('SELECT id, word_id, mime, data FROM audio WHERE language_id = ?').all(lid) as any[]).map((a) => ({
        id: a.id, languageId: lid, wordId: a.word_id, mime: a.mime, data: Buffer.from(a.data).toString('base64'),
      })),
    );
  }
  const name = (language ? languages[0]?.name : p.name) ?? 'export';
  reply.header('Content-Disposition', `attachment; filename="${String(name).replace(/[^\w\- ]+/g, '_')}.omnes.json"`);
  return out;
});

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
  await app.register(fastifyStatic, { root: WEB_DIR, index: 'index.html', maxAge: '1h' });
}
app.setNotFoundHandler((req: FastifyRequest, reply: FastifyReply) => {
  if (req.url.startsWith('/api/') || !WEB_DIR) return reply.code(404).send({ error: 'Not found' });
  return reply.header('Cache-Control', 'no-cache').sendFile('index.html');
});

await app.listen({ port: PORT, host: '0.0.0.0' });
app.log.info(`Omnes Res on :${PORT}, data in ${DATA_DIR}${PASSWORD ? ', password login on' : ', no login'}`);
