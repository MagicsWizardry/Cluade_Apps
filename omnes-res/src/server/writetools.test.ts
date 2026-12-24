import { describe, it, expect, afterAll } from 'vitest';
import Fastify from 'fastify';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from './db';
import { initAiTables, registerAi } from './ai';
import { inserter } from '../engine/inserter.fixture';
import { inflect, spell } from '../engine';

const root = mkdtempSync(join(tmpdir(), 'omr-write-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const READ = 'omr_read_only_key';
const WRITE = 'omr_may_change_key';

async function setup() {
  const db = openDb(join(mkdtempSync(join(root, 'case-')), 'data'));
  initAiTables(db);
  const h = (t: string) => createHash('sha256').update(t).digest('hex');
  db.prepare('INSERT INTO api_tokens (id, name, hash, created) VALUES (?, ?, ?, ?)').run('r', 'Reader', h(READ), 1);
  db.prepare('INSERT INTO api_tokens (id, name, hash, created, can_write) VALUES (?, ?, ?, ?, 1)').run('w', 'Claude', h(WRITE), 1);
  db.prepare('INSERT INTO projects (id, name, description, created, updated) VALUES (?, ?, ?, ?, ?)').run('p', 'P', '', 1, 1);
  const L = inserter();
  L.projectId = 'p';
  db.prepare('INSERT INTO languages (id, project_id, name, parent_id, word_count, version, doc, updated) VALUES (?, ?, ?, NULL, ?, 3, ?, 1)').run(L.id, 'p', L.name, L.words.length, JSON.stringify(L));
  const app = Fastify();
  registerAi(app, db, { cookieAuthed: () => false });
  await app.ready();
  let n = 0;
  const call = async (key: string, name: string, args: object) => {
    const r = await app.inject({ method: 'POST', url: '/mcp', headers: { authorization: `Bearer ${key}` }, payload: { jsonrpc: '2.0', id: ++n, method: 'tools/call', params: { name, arguments: args } } });
    const res = r.json().result;
    const text = res.content[0].text as string;
    return { error: res.isError ? text : undefined, data: res.isError ? undefined : (JSON.parse(text) as any) };
  };
  const doc = () => JSON.parse((db.prepare('SELECT doc FROM languages WHERE id = ?').get(L.id) as { doc: string }).doc);
  const version = () => (db.prepare('SELECT version FROM languages WHERE id = ?').get(L.id) as { version: number }).version;
  const history = () => db.prepare('SELECT label, doc FROM snapshots WHERE language_id = ? ORDER BY id').all(L.id) as { label: string; doc: string }[];
  return { app, db, L, call, doc, version, history };
}

describe('connector write tools', () => {
  it('are listed, marked as changing things, and refused for a read-only key', async () => {
    const { app, call, version } = await setup();
    const list = (await app.inject({ method: 'POST', url: '/mcp', headers: { authorization: `Bearer ${READ}` }, payload: { jsonrpc: '2.0', id: 1, method: 'tools/list' } })).json().result.tools;
    const names = list.map((t: any) => t.name);
    expect(names).toEqual(expect.arrayContaining(['get_grammar', 'update_grammar', 'add_word', 'edit_word', 'delete_word', 'convert_infixes']));
    expect(list.find((t: any) => t.name === 'delete_word').annotations).toEqual({ readOnlyHint: false, destructiveHint: true });
    const r = await call(READ, 'add_word', { word: 'Tamo', meaning: 'house', part_of_speech: 'noun' });
    expect(r.error).toMatch(/This key can only read.*Allow changes/);
    expect(version()).toBe(3);
    expect((await call(READ, 'get_grammar', { part: 'categories' })).data.categories.length).toBe(3);
  });
  it('adds, edits and deletes words, each saved with a History entry', async () => {
    const { call, doc, version, history } = await setup();
    const dry = await call(WRITE, 'add_word', { word: 'Tamo', meaning: 'mother', part_of_speech: 'noun', dry_run: true });
    expect(dry.data).toMatchObject({ dryRun: true, word: 'tamo' });
    expect(version()).toBe(3);
    const add = await call(WRITE, 'add_word', { word: 'Tamo', meaning: 'mother', part_of_speech: 'noun' });
    expect(add.data).toMatchObject({ saved: true, version: 4, word: 'tamo', partOfSpeech: 'Noun' });
    const w = doc().words.find((x: any) => x.meanings[0].gloss === 'mother');
    expect(w).toMatchObject({ posId: 'noun', kinds: ['person'], auto: ['kinds'] });
    expect(history().at(-1)!.label).toBe('Before: add_word “tamo” (mother) (via connector, key “Claude”)');
    expect(JSON.parse(history().at(-1)!.doc).words).toHaveLength(6);
    const ed = await call(WRITE, 'edit_word', { word: 'mother', set: { meaning: 'mom', kinds: ['person', 'idea'] } });
    expect(ed.data.meanings).toEqual(['mom']);
    expect(doc().words.find((x: any) => x.id === w.id)).toMatchObject({ kinds: ['person', 'idea'] });
    expect(doc().words.find((x: any) => x.id === w.id).auto).toBeUndefined();
    expect((await call(WRITE, 'edit_word', { word: 'mom', set: { colour: 'red' } })).error).toMatch(/Can’t set colour/);
    await call(WRITE, 'delete_word', { word: 'mom' });
    expect(doc().words).toHaveLength(6);
    expect(version()).toBe(6);
  });
  it('sets definitions, the special word and "written joined to", and keeps definitions when meanings change', async () => {
    const { call, doc } = await setup();
    const add = await call(WRITE, 'add_word', { word: 'Tem', meanings: [{ meaning: 'who', definition: 'of people' }, 'which'], part_of_speech: 'noun', special: 'relative' });
    expect(add.error).toBeUndefined();
    expect(add.data.saved).toBe(true);
    const w = () => doc().words.find((x: any) => x.meanings[0]?.gloss === 'who');
    expect(w()).toMatchObject({ special: 'relative', meanings: [{ gloss: 'who', definition: 'of people' }, { gloss: 'which' }] });
    // a new list of meanings as plain strings keeps the definition that was there
    const ed = await call(WRITE, 'edit_word', { word: 'who', set: { meanings: ['who', 'which', 'that'], joined_to: 'before' } });
    expect(ed.data.meanings).toEqual([{ meaning: 'who', definition: 'of people' }, 'which', 'that']);
    expect(w()).toMatchObject({ clitic: 'before' });
    await call(WRITE, 'edit_word', { word: 'who', set: { definition: 'people only', special: null, joined_to: null } });
    expect(w().meanings[0].definition).toBe('people only');
    expect(w().special).toBeUndefined();
    expect(w().clitic).toBeUndefined();
    expect((await call(WRITE, 'edit_word', { word: 'who', set: { special: 'sometimes' } })).error).toMatch(/"special" is/);
  });
  it('changes the grammar by path, says which forms change, and refuses changes that don’t fit', async () => {
    const { call, doc, L } = await setup();
    const g = (await call(WRITE, 'get_grammar', { part: 'classes' })).data.classes;
    const rule = g[0].slots[0].rules.find((r: any) => r.when.case?.[0] === 'acc' && r.when.number?.[0] === 'sg');
    const path = `classes[id=${g[0].id}].slots[0].rules[id=${rule.id}].op.affix`;
    const dry = await call(WRITE, 'update_grammar', { changes: [{ path, value: '{X}z' }], dry_run: true });
    expect(dry.data).toMatchObject({ dryRun: true, formsChanged: expect.any(Number), examples: expect.any(Array) });
    expect(dry.data.examples[0]).toMatchObject({ word: expect.any(String), before: expect.any(String), after: expect.any(String) });
    const r = await call(WRITE, 'update_grammar', { changes: [{ path, value: '{X}z' }], summary: 'accusative -s → -z' });
    expect(r.data.saved).toBe(true);
    const M = doc();
    expect(spell(inflect(M, M.words.find((w: any) => w.id === 'brun'), { case: 'acc', number: 'sg' }).ipa, M.orthography)).toBe('brazun');
    expect(spell(inflect(L, L.words.find((w) => w.id === 'brun')!, { case: 'acc', number: 'sg' }).ipa, L.orthography)).toBe('brasun');
    expect((await call(WRITE, 'update_grammar', { changes: [{ path: 'classes[id=nope].name', value: 'x' }] })).error).toMatch(/Nothing in classes has id = nope\. It has: /);
    expect((await call(WRITE, 'update_grammar', { changes: [{ path: `classes[id=${g[0].id}].slots[0].rules[0].op`, value: { affix: 'a' } }] })).error).toMatch(/every rule needs op.type/);
    expect((await call(WRITE, 'update_grammar', { changes: [{ path: 'categories', value: 'x' }] })).error).toMatch(/must stay a list/);
  });
  it('converts infixes into a copy, leaving the language itself as it was', async () => {
    const { call, db, doc, L } = await setup();
    const dry = await call(WRITE, 'convert_infixes', { positions: ['beforeLastV'], dry_run: true });
    expect(dry.data).toMatchObject({ dryRun: true, rulesConverted: 56 });
    const r = await call(WRITE, 'convert_infixes', { name: 'Suffixed' });
    expect(r.data).toMatchObject({ saved: true, rulesConverted: 56 });
    const copy = JSON.parse((db.prepare('SELECT doc FROM languages WHERE id = ?').get(r.data.languageId) as { doc: string }).doc);
    expect(copy.name).toBe('Suffixed');
    expect(copy.words).toHaveLength(L.words.length);
    expect(spell(inflect(copy, copy.words.find((w: any) => w.id === 'brun'), { case: 'acc', number: 'sg' }).ipa, copy.orthography)).toBe('brunas');
    expect(doc().grammar).toEqual(L.grammar);
  });
});
