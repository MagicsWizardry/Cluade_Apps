import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import Fastify from 'fastify';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from './db';
import { initAiTables, registerAi } from './ai';

// A stand-in for Ollama's OpenAI-compatible server: one model, which classifies the words it is asked about.
let fake: Server;
let fakeUrl = '';
const seen: string[] = [];
beforeAll(async () => {
  fake = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: 'llama3.2:3b' }] }));
      if (req.url === '/v1/chat/completions') {
        const b = JSON.parse(body);
        seen.push(b.model);
        if (b.model !== 'llama3.2:3b') {
          res.statusCode = 404;
          return res.end(JSON.stringify({ error: { message: `model "${b.model}" not found, try pulling it first` } }));
        }
        const prompt: string = b.messages[0].content;
        const content = /single word/.test(prompt)
          ? 'ready'
          : 'Here you go:\n' + JSON.stringify({ w1: { kinds: ['animal', 'nonsense'] }, w2: { subject: ['agent'], takesObject: false, object: ['food'] } });
        return res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }));
      }
      res.statusCode = 404;
      res.end('{}');
    });
  });
  await new Promise<void>((r) => fake.listen(0, '127.0.0.1', () => r()));
  fakeUrl = `http://127.0.0.1:${(fake.address() as { port: number }).port}/v1`;
});
const root = mkdtempSync(join(tmpdir(), 'omr-ai-'));
afterAll(() => {
  fake.close();
  rmSync(root, { recursive: true, force: true });
});

async function setup() {
  const db = openDb(join(mkdtempSync(join(root, 'case-')), 'data'));
  initAiTables(db);
  const app = Fastify();
  registerAi(app, db, { cookieAuthed: () => true });
  await app.ready();
  const put = (m: object) => app.inject({ method: 'PUT', url: '/api/ai/model', payload: m });
  const test = async () => (await app.inject({ method: 'POST', url: '/api/ai/test' })).json();
  return { app, put, test };
}

describe('local AI', () => {
  it('says what to do when nothing is set up', async () => {
    const { test, put } = await setup();
    expect((await test()).error).toMatch(/localhost:11434\/v1/);
    await put({ baseUrl: fakeUrl });
    expect((await test()).error).toMatch(/Find models/);
  });
  it('tells a stopped Ollama and a model that isn’t downloaded apart', async () => {
    const { test, put } = await setup();
    await put({ baseUrl: 'http://127.0.0.1:9/v1', model: 'llama3.2:3b' });
    expect((await test()).error).toMatch(/Nothing answers at .*Is Ollama running/);
    await put({ baseUrl: fakeUrl, model: 'mistral' });
    expect((await test()).error).toBe('The model “mistral” isn’t downloaded. In a terminal, run: ollama pull mistral');
  });
  it('connects, lists models and keeps the category switch', async () => {
    const { app, test, put } = await setup();
    await put({ baseUrl: fakeUrl + '/', model: 'llama3.2:3b', categorize: true });
    const r = await test();
    expect(r).toMatchObject({ ok: true, model: 'llama3.2:3b', reply: 'ready' });
    expect((await app.inject({ method: 'GET', url: '/api/ai/models' })).json()).toEqual(['llama3.2:3b']);
    expect((await app.inject({ method: 'GET', url: '/api/ai/model' })).json()).toEqual({ baseUrl: fakeUrl, model: 'llama3.2:3b', hasKey: false, categorize: true, room: 16000 });
    await put({ model: 'llama3.2:3b' });
    expect((await app.inject({ method: 'GET', url: '/api/ai/model' })).json().categorize).toBe(true);
  });
  it('suggests categories, keeping only known kinds, and says whether a verb takes an object', async () => {
    const { app, put } = await setup();
    await put({ baseUrl: fakeUrl, model: 'llama3.2:3b' });
    const r = await app.inject({
      method: 'POST',
      url: '/api/ai/suggest-kinds',
      payload: {
        words: [
          { id: 'w1', gloss: 'wolf', pos: 'noun' },
          { id: 'w2', gloss: 'nap', pos: 'verb' },
        ],
        kinds: [
          { id: 'animal', name: 'animal' },
          { id: 'food', name: 'food' },
        ],
        groups: [{ id: 'agent', name: 'things that can act' }],
      },
    });
    expect(r.json()).toEqual({ suggestions: { w1: { kinds: ['animal'] }, w2: { subject: ['agent'], object: [], takesObject: false } } });
  });
});
