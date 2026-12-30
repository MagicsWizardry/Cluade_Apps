// Two real Omnes Res servers — "this PC" (no password) and "the server" (password) — kept in agreement.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { httpSide, sync, type SyncState } from './engine';
import { sampleLanguage } from '../engine/defaults';

const procs: ChildProcess[] = [];
async function start(port: number, password?: string) {
  const p = spawn(process.execPath, ['--import', 'tsx', 'src/server/index.ts'], {
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: mkdtempSync(join(tmpdir(), 'omnes-sync-')), LOG_LEVEL: 'warn', OMNES_PASSWORD: password ?? '' },
    stdio: 'ignore',
  });
  procs.push(p);
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) return `http://127.0.0.1:${port}`;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server did not start');
}

let A = '';
let B = '';
let cookie = '';
let token = '';
let state: SyncState = { items: {} };
const local = () => httpSide(A, 'this PC');
const remote = () => httpSide(B, 'the server', { authorization: `Bearer ${token}` });
const run = async () => {
  const r = await sync(local(), remote(), state);
  state = r.state;
  return r;
};
// ordinary app calls: A needs no login; B uses the login cookie
const api = async (base: string, method: string, path: string, body?: unknown) => {
  const r = await fetch(base + path, {
    method,
    headers: { ...(base === B ? { cookie } : {}), ...(body !== undefined && !(body instanceof Uint8Array) ? { 'content-type': 'application/json' } : {}), ...(body instanceof Uint8Array ? { 'content-type': 'audio/webm' } : {}) },
    body: body === undefined ? undefined : body instanceof Uint8Array ? (body as unknown as BodyInit) : JSON.stringify(body),
  });
  return { status: r.status, data: r.headers.get('content-type')?.includes('json') ? await r.json() : await r.arrayBuffer() };
};
const getDoc = async (base: string, id: string) => (await api(base, 'GET', `/api/languages/${id}`)).data as { doc: any; version: number };
const save = async (base: string, id: string, fn: (d: any) => void) => {
  const { doc, version } = await getDoc(base, id);
  fn(doc);
  return api(base, 'PUT', `/api/languages/${id}`, { doc, baseVersion: version });
};
const keys = async (base: string, headers: Record<string, string>) => {
  const m = (await (await fetch(base + '/api/sync/manifest', { headers })).json()) as { items: { kind: string; id: string }[] };
  return m.items.map((i) => `${i.kind}:${i.id}`).sort();
};

let projectId = '';
let langId = '';

beforeAll(async () => {
  [A, B] = await Promise.all([start(8851), start(8852, 'pw')]);
  const login = await fetch(B + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: 'pw' }) });
  cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
  // the server already has a project with a language
  projectId = (await api(B, 'POST', '/api/projects', { name: 'World' })).data.id;
  const doc = sampleLanguage(projectId);
  langId = (await api(B, 'POST', '/api/languages', { doc })).data.id;
}, 30000);
afterAll(() => procs.forEach((p) => p.kill()));

describe('sync between the Windows app and the server', () => {
  it('a device signs in with the password; its token opens sync only', async () => {
    const bad = await fetch(B + '/api/sync-connect', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: 'nope' }) });
    expect(bad.status).toBe(401);
    const ok = await (await fetch(B + '/api/sync-connect', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: 'pw', name: 'Test PC' }) })).json();
    token = ok.token;
    expect((await fetch(B + '/api/sync/manifest')).status).toBe(401);
    expect((await fetch(B + '/api/sync/manifest', { headers: { authorization: `Bearer ${token}` } })).status).toBe(200);
    expect((await fetch(B + '/api/projects', { headers: { authorization: `Bearer ${token}` } })).status).toBe(401);
    const devices = (await api(B, 'GET', '/api/sync-devices')).data as { name: string }[];
    expect(devices.map((d) => d.name)).toContain('Test PC');
  });

  it('the first sync brings everything down, and both sides agree', async () => {
    const r = await run();
    expect(r.errors).toEqual([]);
    expect(r.pulled).toBe(2);
    expect((await getDoc(A, langId)).doc.words.length).toBe((await getDoc(B, langId)).doc.words.length);
    expect(await keys(A, {})).toEqual(await keys(B, { authorization: `Bearer ${token}` }));
    expect((await run()).pulled + (await run()).pushed).toBe(0); // nothing left to do
  });

  it('an edit on one side is copied to the other', async () => {
    await save(A, langId, (d) => (d.description = 'edited on the PC'));
    const r = await run();
    expect(r.pushed).toBe(1);
    expect((await getDoc(B, langId)).doc.description).toBe('edited on the PC');
    await save(B, langId, (d) => (d.description = 'edited in the browser'));
    expect((await run()).pulled).toBe(1);
    expect((await getDoc(A, langId)).doc.description).toBe('edited in the browser');
  });

  it('edited on both sides: the newer edit wins; the older one is kept in history on both sides', async () => {
    await save(B, langId, (d) => (d.description = 'older, on the server'));
    await new Promise((r) => setTimeout(r, 20));
    await save(A, langId, (d) => (d.description = 'newer, on the PC'));
    const r = await run();
    expect(r.conflicts).toEqual([{ kind: 'language', id: langId, winner: 'local' }]);
    expect((await getDoc(B, langId)).doc.description).toBe('newer, on the PC');
    const hist = (await api(B, 'GET', `/api/languages/${langId}/snapshots`)).data as { id: number; label?: string }[];
    const kept = hist.find((h) => h.label === 'Replaced by a newer edit from this PC')!;
    expect((await api(B, 'GET', `/api/snapshots/${kept.id}`)).data.description).toBe('older, on the server');
    const histA = (await api(A, 'GET', `/api/languages/${langId}/snapshots`)).data as { label?: string }[];
    expect(histA.some((h) => h.label === 'Older edit from the server, replaced by this one')).toBe(true);
    // and the other way round
    await save(A, langId, (d) => (d.description = 'older, on the PC'));
    await new Promise((r) => setTimeout(r, 20));
    await save(B, langId, (d) => (d.description = 'newer, on the server'));
    expect((await run()).conflicts[0].winner).toBe('remote');
    expect((await getDoc(A, langId)).doc.description).toBe('newer, on the server');
  });

  it('new projects, recordings and quiz progress travel too', async () => {
    const p2 = (await api(A, 'POST', '/api/projects', { name: 'Made offline' })).data.id;
    const l2 = (await api(A, 'POST', '/api/languages', { doc: { ...sampleLanguage(p2), id: 'lang_offline1', name: 'Offline' } })).data.id;
    const aud = (await api(A, 'POST', `/api/audio?languageId=${l2}&wordId=w_talo`, new Uint8Array([1, 2, 3, 4]))).data.id;
    await api(A, 'PUT', `/api/languages/${l2}/quiz`, { items: [{ item: 'w_talo', box: 2, due: 5, correct: 3, wrong: 0 }] });
    const r = await run();
    expect(r.errors).toEqual([]);
    expect((await getDoc(B, l2)).doc.name).toBe('Offline');
    expect(new Uint8Array((await api(B, 'GET', `/api/audio/${aud}`)).data as ArrayBuffer)).toEqual(new Uint8Array([1, 2, 3, 4]));
    expect((await api(B, 'GET', `/api/languages/${l2}/quiz`)).data).toEqual([{ item: 'w_talo', box: 2, due: 5, correct: 3, wrong: 0 }]);
    // quiz practised on both sides: each item keeps the side with more answers
    await api(A, 'PUT', `/api/languages/${l2}/quiz`, { items: [{ item: 'w_talo', box: 3, due: 9, correct: 5, wrong: 0 }] });
    await api(B, 'PUT', `/api/languages/${l2}/quiz`, { items: [{ item: 'w_hen', box: 1, due: 4, correct: 1, wrong: 1 }] });
    await run();
    const q = ((await api(A, 'GET', `/api/languages/${l2}/quiz`)).data as { item: string; correct: number }[]).sort((a, b) => a.item.localeCompare(b.item));
    expect(q.map((x) => `${x.item}:${x.correct}`)).toEqual(['w_hen:1', 'w_talo:5']);
    expect((await api(B, 'GET', `/api/languages/${l2}/quiz`)).data).toHaveLength(2);
    expect(await keys(A, {})).toEqual(await keys(B, { authorization: `Bearer ${token}` }));
  });

  it('deletions sync, stay restorable, and a restore syncs back', async () => {
    await api(B, 'DELETE', `/api/languages/${langId}`);
    await run();
    expect((await api(A, 'GET', `/api/languages/${langId}`)).status).toBe(404);
    const trash = (await api(A, 'GET', '/api/trash')).data as { kind: string; id: string }[];
    expect(trash).toContainEqual(expect.objectContaining({ kind: 'language', id: langId }));
    expect((await api(A, 'POST', `/api/trash/language/${langId}/restore`)).status).toBe(200);
    await run();
    expect((await getDoc(B, langId)).doc.description).toBe('newer, on the server');
    expect(await keys(A, {})).toEqual(await keys(B, { authorization: `Bearer ${token}` }));
  });

  it('an edit newer than a deletion on the other side wins', async () => {
    await api(A, 'DELETE', `/api/languages/${langId}`);
    // (longer than a busy machine can be off in comparing the two clocks)
    await new Promise((r) => setTimeout(r, 1500));
    await save(B, langId, (d) => (d.description = 'edited after the PC deleted it'));
    const r = await run();
    expect(r.conflicts[0]).toMatchObject({ winner: 'remote' });
    expect((await getDoc(A, langId)).doc.description).toBe('edited after the PC deleted it');
  });

  it('offline: a failed sync changes nothing, and the next one catches up', async () => {
    await save(A, langId, (d) => (d.description = 'written offline'));
    const before = JSON.stringify(state);
    await expect(sync(local(), httpSide('http://127.0.0.1:9', 'the server'), state)).rejects.toThrow();
    expect(JSON.stringify(state)).toBe(before);
    expect((await run()).pushed).toBe(1);
    expect((await getDoc(B, langId)).doc.description).toBe('written offline');
  });
});
