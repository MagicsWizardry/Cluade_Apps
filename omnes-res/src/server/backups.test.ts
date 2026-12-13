import { describe, it, expect, afterAll } from 'vitest';
import Fastify from 'fastify';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from './db';
import { registerBackups } from './backups';

const root = mkdtempSync(join(tmpdir(), 'omr-bk-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function setup(withFolder: boolean) {
  const dir = mkdtempSync(join(root, 'case-'));
  const db = openDb(join(dir, 'data'));
  const out = join(dir, 'backups');
  if (withFolder) mkdirSync(out);
  const app = Fastify();
  const bk = registerBackups(app, db, out);
  const set = (k: string, v: unknown) => db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, JSON.stringify(v));
  return { db, out, app, set, ...bk };
}
const t = (s: string) => new Date(s);

describe('backup schedule', () => {
  const { set, due } = setup(false);
  it('runs daily at the chosen hour', () => {
    expect(due(t('2026-12-13T10:00:00'))).toBe(true);
    set('backup_last_ok', t('2026-12-13T03:00:30').getTime());
    set('backup_status', { at: t('2026-12-13T03:00:30').getTime(), ok: true, message: '' });
    expect(due(t('2026-12-13T10:00:00'))).toBe(false);
    expect(due(t('2026-12-14T02:59:00'))).toBe(false);
    expect(due(t('2026-12-14T03:00:00'))).toBe(true);
  });
  it('waits an hour after a failure', () => {
    set('backup_status', { at: t('2026-12-14T03:00:00').getTime(), ok: false, message: 'x' });
    expect(due(t('2026-12-14T03:30:00'))).toBe(false);
    expect(due(t('2026-12-14T04:01:00'))).toBe(true);
  });
  it('handles weekly, every 6 hours and off', () => {
    set('backup_status', { at: 0, ok: true, message: '' });
    set('backup_settings', { frequency: 'weekly' });
    expect(due(t('2026-12-14T03:00:00'))).toBe(false);
    expect(due(t('2026-12-20T03:00:00'))).toBe(true);
    set('backup_settings', { frequency: '6h' });
    expect(due(t('2026-12-13T08:00:00'))).toBe(false);
    expect(due(t('2026-12-13T09:00:30'))).toBe(true);
    set('backup_settings', { enabled: false });
    expect(due(t('2026-12-20T03:00:00'))).toBe(false);
  });
});

describe('backup run', () => {
  it('reports a missing folder', async () => {
    const { run } = setup(false);
    const r = await run(true);
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/Host Path/);
  });
  it('writes importable exports and a database copy, and keeps the newest N', async () => {
    const { db, out, run, set } = setup(true);
    const now = Date.now();
    db.prepare('INSERT INTO projects (id, name, description, created, updated) VALUES (?, ?, ?, ?, ?)').run('p1', 'My World', '', now, now);
    db.prepare('INSERT INTO languages (id, project_id, name, doc, updated) VALUES (?, ?, ?, ?, ?)').run('l1', 'p1', 'Velisi', JSON.stringify({ id: 'l1', name: 'Velisi', words: [] }), now);
    db.prepare('INSERT INTO audio (id, language_id, word_id, mime, data, created) VALUES (?, ?, ?, ?, ?, ?)').run('a1', 'l1', 'w1', 'audio/webm', Buffer.from('xyz'), now);
    set('backup_settings', { keep: 2, recordings: false });
    const runs = [];
    for (let i = 0; i < 3; i++) runs.push(await run(true));
    expect(runs.every((r) => r.ok)).toBe(true);
    expect(readdirSync(out).sort()).toEqual([runs[1].name, runs[2].name].sort());
    const folder = join(out, runs[2].name!);
    const json = JSON.parse(readFileSync(join(folder, 'My World.omnes.json'), 'utf8'));
    expect(json.format).toBe('omnes-res');
    expect(json.languages[0].name).toBe('Velisi');
    expect(json.audio).toBeUndefined();
    const copy = new DatabaseSync(join(folder, 'omnes-res.db'));
    expect((copy.prepare('SELECT COUNT(*) AS n FROM languages').get() as { n: number }).n).toBe(1);
    expect((copy.prepare('SELECT COUNT(*) AS n FROM audio').get() as { n: number }).n).toBe(0);
    copy.close();
    set('backup_settings', { keep: 2, recordings: true });
    const newest = (await run(true)).name!;
    expect(readdirSync(out)).toContain(newest);
    expect(JSON.parse(readFileSync(join(out, newest, 'My World.omnes.json'), 'utf8')).audio).toHaveLength(1);
    expect(existsSync(join(out, newest, 'README.txt'))).toBe(true);
  });
});
