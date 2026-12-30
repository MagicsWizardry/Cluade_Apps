import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import Fastify from 'fastify';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setEnglish } from '../engine';
import { englishFrom } from '../engine/sentence/english/load-node';
import { madeUp } from '../engine/sentence/lang.fixture';
import { openDb } from './db';
import { initAiTables, registerAi } from './ai';
import { checkReply, helperPrompt, sentencesIn, tokensIn } from './helper';

/** Stand-ins: an Ollama with its own connection, and a server that only knows /v1. They answer what the test tells them to. */
interface Asked { url: string; body: any }
const stand = async (ollama: boolean) => {
  const asked: Asked[] = [];
  let answers: any[] = [];
  const s: Server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      res.setHeader('content-type', 'application/json');
      if (req.url === '/api/version' && ollama) return res.end(JSON.stringify({ version: '0.0.0' }));
      const own = req.url === '/api/chat' && ollama, other = req.url === '/v1/chat/completions';
      if (!own && !other) { res.statusCode = 404; return res.end('{}'); }
      asked.push({ url: req.url!, body: JSON.parse(body) });
      const { cut, ...message } = answers.shift() ?? { content: 'ready' };
      const msg = { role: 'assistant', ...message };
      res.end(JSON.stringify(own ? { message: msg, done: true, done_reason: cut ? 'length' : 'stop' } : { choices: [{ message: msg, finish_reason: cut ? 'length' : 'stop' }] }));
    });
  });
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', () => r()));
  return { asked, close: () => s.close(), url: `http://127.0.0.1:${(s.address() as { port: number }).port}/v1`, say: (...a: any[]) => { answers = a; asked.length = 0; } };
};
let own: Awaited<ReturnType<typeof stand>>, other: Awaited<ReturnType<typeof stand>>;
const root = mkdtempSync(join(tmpdir(), 'omr-helper-'));
beforeAll(async () => {
  setEnglish(englishFrom(join(__dirname, '../../public/assets')));
  own = await stand(true);
  other = await stand(false);
});
afterAll(() => { own.close(); other.close(); rmSync(root, { recursive: true, force: true }); });

const L = madeUp();
async function setup(url: string, more: object = {}) {
  const db = openDb(join(mkdtempSync(join(root, 'case-')), 'data'));
  initAiTables(db);
  db.prepare('INSERT INTO projects (id, name, description, created, updated) VALUES (?, ?, ?, ?, ?)').run('p', 'P', '', 0, 0);
  db.prepare('INSERT INTO languages (id, project_id, name, parent_id, word_count, version, updated, doc) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(L.id, 'p', L.name, null, L.words.length, 1, 0, JSON.stringify(L));
  const app = Fastify();
  registerAi(app, db, { cookieAuthed: () => true });
  await app.ready();
  await app.inject({ method: 'PUT', url: '/api/ai/model', payload: { baseUrl: url, model: 'made-up:1b', ...more } });
  const ask = async (messages: { role: string; content: string }[], text?: object) => (await app.inject({ method: 'POST', url: '/api/ai/chat', payload: { language: L.id, messages, text } })).json();
  return { app, ask };
}
const Q = (content: string) => [{ role: 'user', content }];
const TEXT = { body: 'Kor bono monm puat. Tir gert.', translation: 'The good boy saw the king. The girl runs.' };

describe('asking a model about the text', () => {
  it('sends both boxes, the warnings, the word types and the grammar, with the room set, to Ollama itself', async () => {
    const { ask } = await setup(own.url);
    own.say({ content: '<think>hm</think>It is an adjective.' });
    const r = await ask(Q('What is “good”?'), { ...TEXT, body: 'Kor bono zog puat. Tir gert.' });
    expect(own.asked).toHaveLength(1);
    const { url, body } = own.asked[0];
    expect(url).toBe('/api/chat');
    expect(body.options.num_ctx).toBe(16384);
    const told: string = body.messages[0].content;
    expect(told).toContain('Kor bono zog puat.');
    expect(told).toContain('English: The good boy saw the king.');
    expect(told).toMatch(/Warning: /);
    expect(told).toContain('- good: adjective, describes “boy” [bon]');
    expect(told).toContain('# Outline of');
    expect(body.messages.at(-1)).toEqual({ role: 'user', content: 'What is “good”?' });
    expect(r).toMatchObject({ reply: 'It is an adjective.', leftOut: [], room: 16000, cut: false });
  });
  it('keeps to the room chosen, and to 8,000 with another kind of server', async () => {
    const a = await setup(own.url, { room: 32000 });
    own.say({ content: 'Yes.' });
    expect((await a.ask(Q('Is it right?'), TEXT)).room).toBe(32000);
    expect(own.asked[0].body.options.num_ctx).toBe(32768);
    const b = await setup(other.url, { room: 32000 });
    other.say({ content: 'Yes.' });
    expect((await b.ask(Q('Is it right?'), TEXT)).room).toBe(8000);
    expect(other.asked[0]).toMatchObject({ url: '/v1/chat/completions' });
    expect(other.asked[0].body.options).toBeUndefined();
  });
  it('sends the conversation so far', async () => {
    const { ask } = await setup(own.url);
    own.say({ content: 'Because.' });
    await ask([{ role: 'user', content: 'What is it?' }, { role: 'assistant', content: 'A noun.' }, { role: 'user', content: 'Why?' }], TEXT);
    expect(own.asked[0].body.messages.slice(1).map((m: any) => m.content)).toEqual(['What is it?', 'A noun.', 'Why?']);
  });
  it('lets the model look things up, on either kind of server', async () => {
    for (const s of [own, other]) {
      const { ask } = await setup(s.url);
      const args = { english: 'The boy saw the king.' };
      s.say(
        { content: '', tool_calls: [{ ...(s === other ? { id: 'c1', type: 'function' } : {}), function: { name: 'build', arguments: s === other ? JSON.stringify(args) : args } }] },
        { content: '» Kor monm puat.\nThe boy saw the king.' },
      );
      const r = await ask(Q('Say it.'), {});
      expect(r.trace).toHaveLength(1);
      expect(r.trace[0].result).toContain('Kor monm puat.');
      const back = s.asked[1].body.messages.at(-1);
      expect(back.role).toBe('tool');
      expect(s === other ? [back.tool_call_id, back.tool_name] : [back.tool_call_id, back.tool_name]).toEqual(s === other ? ['c1', undefined] : [undefined, 'build']);
      expect(r.checked).toEqual([{ text: 'Kor monm puat.', english: 'The boy saw the king.', reads: 'The boy saw the king.', ok: true, problems: [] }]);
    }
  });
  it('checks what the model writes in the language, and warns beside it', async () => {
    const { ask } = await setup(own.url);
    own.say({ content: 'Like this:\n» Kor mon puatz.\nThe boy saw the king.' });
    const [c] = (await ask(Q('Say it.'), {})).checked;
    expect(c).toMatchObject({ text: 'Kor mon puatz.', ok: false });
    expect(c.problems.map((p: any) => p.message).join(' ')).toMatch(/puatz/);
  });
  it('asks for an answer when the model only looks things up, and says when it was cut short', async () => {
    const { ask } = await setup(own.url);
    own.say(...Array.from({ length: 8 }, () => ({ content: '', tool_calls: [{ function: { name: 'lookup', arguments: { query: 'king' } } }] })), { content: 'So it', cut: true });
    const r = await ask(Q('What?'), TEXT);
    expect(own.asked.at(-1)!.body.tools).toBeUndefined();
    expect(r).toMatchObject({ reply: 'So it', cut: true });
  });
  it('tests the connection with the same room, so that the model isn’t loaded twice', async () => {
    const { app } = await setup(own.url, { room: 8000 });
    own.say({ content: 'ready' });
    expect((await app.inject({ method: 'POST', url: '/api/ai/test' })).json()).toMatchObject({ ok: true, room: 8000, ollama: true });
    expect(own.asked[0].body.options.num_ctx).toBe(8192);
  });
});

describe('fitting the room', () => {
  const talk = (n: number) => [...Array.from({ length: n * 2 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `${i}: ${'word '.repeat(120)}` })), ...Q('And now?')];
  const long = (n: number) => ({ body: Array(n).fill(TEXT.body).join(' '), translation: Array(n).fill(TEXT.translation).join(' ') });
  it('drops the oldest questions first, with their answers, and says so', () => {
    const p = helperPrompt(L, TEXT, talk(12), 8000);
    expect(p.leftOut).toHaveLength(1);
    expect(p.leftOut[0]).toMatch(/oldest questions and their answers/);
    expect(p.messages[1].role).toBe('user');
    expect(p.messages.at(-1)!.content).toBe('And now?');
    expect(p.messages[0].content).toContain('# Grammar details');
    expect(p.messages[0].content).toContain('Left out for lack of room');
  });
  it('then the grammar details; the text and its warnings stay', () => {
    const p = helperPrompt(L, long(30), talk(3), 8000);
    expect(p.leftOut[0]).toMatch(/oldest question/);
    expect(p.leftOut[1]).toMatch(/grammar details/);
    expect(p.messages[0].content).toContain('60. Tir gert.');
    for (const room of [8000, 16000]) expect(helperPrompt(L, long(60), talk(3), room).size).toBeLessThan(room * 0.65);
  });
  it('says when even the text is too long', () => {
    expect(helperPrompt(L, long(150), Q('What?'), 8000).leftOut.at(-1)).toMatch(/the end of your text \(only the first \d+ of 300 sentences fit\)/);
  });
  it('counts letters of other alphabets as more', () => {
    expect(tokensIn('ʃəŋɡ')).toBeGreaterThan(tokensIn('sheng'.slice(0, 4)));
  });
});

describe('finding the language in an answer', () => {
  it('takes marked lines, lines with their English beside them, and pieces in quotation marks', () => {
    expect(sentencesIn(L, '» Kor gert.\nThe boy runs.\n- Tir gert = The girl runs\nYou can also say “Mon monm puat” here, but not “the good king”.')).toEqual([
      { text: 'Kor gert.', english: 'The boy runs.' }, { text: 'Tir gert', english: 'The girl runs' }, { text: 'Mon monm puat' },
    ]);
  });
  it('checks a marked line even when no word of it is known', () => {
    expect(checkReply(L, '» Xub zrag.')[0]).toMatchObject({ text: 'Xub zrag.', ok: false });
  });
});
