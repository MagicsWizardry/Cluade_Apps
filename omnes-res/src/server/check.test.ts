import { describe, it, expect, afterAll } from 'vitest';
import Fastify from 'fastify';
import fastifyCookie from '@fastify/cookie';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from './db';
import { initAiTables } from './ai';
import { installAuth } from './auth';
import { registerCheck } from './check';
import { sampleLanguage } from '../engine';

const root = mkdtempSync(join(tmpdir(), 'omr-check-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const TOKEN = 'omr_test_token_123';

async function setup(password = 'pw') {
  const db = openDb(join(mkdtempSync(join(root, 'case-')), 'data'));
  initAiTables(db);
  db.prepare('INSERT INTO api_tokens (id, name, hash, created) VALUES (?, ?, ?, ?)').run('tok1', 'Longhand', createHash('sha256').update(TOKEN).digest('hex'), Date.now());
  db.prepare('INSERT INTO projects (id, name, description, created, updated) VALUES (?, ?, ?, ?, ?)').run('proj1', 'Test project', '', 1, 1);
  const L = sampleLanguage('proj1');
  db.prepare('INSERT INTO languages (id, project_id, name, parent_id, word_count, version, doc, updated) VALUES (?, ?, ?, NULL, ?, 3, ?, ?)').run(
    L.id, 'proj1', L.name, L.words.length, JSON.stringify(L), Date.UTC(2026, 11, 1),
  );
  const app = Fastify();
  await app.register(fastifyCookie);
  const auth = installAuth(app, db, { password, secret: 'secret' });
  app.get('/api/session', async (req, reply) => {
    auth.renew(req, reply);
    return { authenticated: auth.authed(req) };
  });
  registerCheck(app, db);
  // A stand-in for the app's write routes.
  app.put('/api/languages/:id', async () => ({ ok: true }));
  app.get('/api/projects', async () => []);
  await app.ready();
  return { app, L };
}

const bearer = { authorization: `Bearer ${TOKEN}` };

describe('checker API', async () => {
  const { app, L } = await setup();

  it('lists languages for a token', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/check/languages', headers: bearer });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual([{ id: L.id, name: L.name, projectId: 'proj1', projectName: 'Test project', version: 3, updated: '2026-12-01T00:00:00.000Z' }]);
  });

  it('checks text with offsets in JavaScript string units', async () => {
    const text = '😀 Amunol mirachin kenm. Blorp talo amun';
    const r = await app.inject({ method: 'POST', url: '/api/check/text', headers: bearer, payload: { language: L.id, text } });
    expect(r.statusCode).toBe(200);
    const body = r.json();
    expect(body.language).toBe(L.id);
    expect(body.version).toBe(3);
    expect(body.sentences).toHaveLength(2);
    const [a, b] = body.sentences;
    expect(text.slice(a.start, a.end)).toBe(a.text);
    expect(a.gloss).toBeTruthy();
    const kenm = a.problems.find((p: any) => text.slice(p.start, p.end) === 'kenm');
    expect(kenm).toMatchObject({ kind: 'grammar', suggestion: 'ken' });
    const unknown = b.problems.filter((p: any) => p.kind === 'unknown-word');
    expect(unknown.map((p: any) => text.slice(p.start, p.end))).toEqual(['Blorp']);
  });

  it('finds the language by name too', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/check/text', headers: bearer, payload: { language: L.name.toUpperCase(), text: 'Mirachin' } });
    expect(r.statusCode).toBe(200);
    const bad = await app.inject({ method: 'POST', url: '/api/check/text', headers: bearer, payload: { language: 'nope', text: 'x' } });
    expect(bad.statusCode).toBe(404);
  });

  it('checks many paragraphs at once', async () => {
    const r = await app.inject({
      method: 'POST', url: '/api/check/batch', headers: bearer,
      payload: { language: L.id, paragraphs: [{ id: 'p1', text: 'Amunol mirachin ken.' }, { text: 'Blorp.' }] },
    });
    expect(r.statusCode).toBe(200);
    const { version, results } = r.json();
    expect(version).toBe(3);
    expect(results.map((x: any) => x.id)).toEqual(['p1', 1]);
    expect(results[1].sentences[0].problems[0]).toMatchObject({ kind: 'unknown-word', start: 0, end: 5 });
    const tooMany = await app.inject({ method: 'POST', url: '/api/check/batch', headers: bearer, payload: { language: L.id, paragraphs: Array.from({ length: 2001 }, () => ({ text: 'a' })) } });
    expect(tooMany.statusCode).toBe(413);
  });

  it('looks up known words', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/check/known', headers: bearer, payload: { language: L.id, words: ['MIRACHIN', 'blorp'] } });
    expect(r.statusCode).toBe(200);
    const { words } = r.json();
    expect(words.map((w: any) => w.known)).toEqual([true, false]);
    expect(words[0].lemmas[0]).toHaveProperty('gloss');
  });

  it('refuses tokens on everything else, and refuses bad tokens', async () => {
    expect((await app.inject({ method: 'PUT', url: `/api/languages/${L.id}`, headers: bearer, payload: {} })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/projects', headers: bearer })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/check/languages', headers: { authorization: 'Bearer wrong' } })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/check/languages' })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/check/../projects', headers: bearer })).statusCode).not.toBe(200);
  });

  it('accepts the login cookie and renews it', async () => {
    const login = await app.inject({ method: 'POST', url: '/api/login', payload: { password: 'pw' } });
    expect(login.statusCode).toBe(200);
    const cookie = login.cookies.find((c) => c.name === 'omnes_session')!;
    const cookies = { omnes_session: cookie.value };
    expect((await app.inject({ method: 'GET', url: '/api/check/languages', cookies })).statusCode).toBe(200);
    expect((await app.inject({ method: 'PUT', url: `/api/languages/${L.id}`, cookies, payload: {} })).statusCode).toBe(200);
    const s = await app.inject({ method: 'GET', url: '/api/session', cookies });
    const renewed = s.cookies.find((c) => c.name === 'omnes_session');
    expect(renewed?.maxAge).toBe(60 * 60 * 24 * 365);
    expect((await app.inject({ method: 'GET', url: '/api/session' })).cookies).toHaveLength(0);
  });
});
