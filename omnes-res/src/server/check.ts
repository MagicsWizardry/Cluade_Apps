// Read-only checking API for writing apps (e.g. a word processor plugin).
// Reached with an API token (Authorization: Bearer omr_…) or the normal login.

import type { FastifyInstance, FastifyReply } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { checkText, knownWords, migrate, type LanguageDoc } from '../engine';

const MAX_TEXT = 2 * 1024 * 1024; // characters across one request
const MAX_PARAGRAPHS = 2000;
const MAX_WORDS = 20000;

type Row = { id: string; name: string; version: number; updated: number; projectId: string; projectName: string };

export function registerCheck(app: FastifyInstance, db: DatabaseSync) {
  const cache = new Map<string, { version: number; doc: LanguageDoc }>();
  const rows = () =>
    db
      .prepare('SELECT l.id, l.name, l.version, l.updated, p.id AS projectId, p.name AS projectName FROM languages l JOIN projects p ON p.id = l.project_id ORDER BY p.name, l.name')
      .all() as Row[];

  /** The language by id (or, failing that, by exact name), with its current version. */
  const load = (ref: unknown, reply: FastifyReply): { row: Row; doc: LanguageDoc } | null => {
    const all = rows();
    const key = typeof ref === 'string' ? ref.trim() : '';
    const row = key ? all.find((l) => l.id === key) ?? all.find((l) => l.name.toLowerCase() === key.toLowerCase()) : all.length === 1 ? all[0] : undefined;
    if (!row) {
      void reply.code(404).send({ error: key ? `No language “${key}”` : 'Give "language" (an id from /api/check/languages)' });
      return null;
    }
    const hit = cache.get(row.id);
    if (hit && hit.version === row.version) return { row, doc: hit.doc };
    const r = db.prepare('SELECT doc FROM languages WHERE id = ?').get(row.id) as { doc: string };
    const doc = migrate(JSON.parse(r.doc));
    cache.set(row.id, { version: row.version, doc });
    return { row, doc };
  };

  const choicesOf = (c: unknown): Record<number, Record<number, number>> => {
    const out: Record<number, Record<number, number>> = {};
    if (!c || typeof c !== 'object') return out;
    for (const [start, clauses] of Object.entries(c as Record<string, unknown>)) {
      if (!clauses || typeof clauses !== 'object') continue;
      const inner: Record<number, number> = {};
      for (const [k, v] of Object.entries(clauses as Record<string, unknown>)) if (Number.isInteger(Number(k)) && Number.isInteger(v)) inner[Number(k)] = v as number;
      if (Number.isInteger(Number(start))) out[Number(start)] = inner;
    }
    return out;
  };

  app.get('/api/check/languages', async () =>
    rows().map((r) => ({ id: r.id, name: r.name, projectId: r.projectId, projectName: r.projectName, version: r.version, updated: new Date(r.updated).toISOString() })),
  );

  app.post('/api/check/text', async (req, reply) => {
    const b = (req.body ?? {}) as { language?: unknown; text?: unknown; choices?: unknown };
    if (typeof b.text !== 'string') return reply.code(400).send({ error: '"text" must be a string' });
    if (b.text.length > MAX_TEXT) return reply.code(413).send({ error: `Text too long (over ${MAX_TEXT} characters); use /api/check/batch` });
    const l = load(b.language, reply);
    if (!l) return reply;
    return { language: l.row.id, version: l.row.version, sentences: checkText(l.doc, b.text, choicesOf(b.choices)) };
  });

  app.post('/api/check/batch', async (req, reply) => {
    const b = (req.body ?? {}) as { language?: unknown; paragraphs?: unknown };
    if (!Array.isArray(b.paragraphs)) return reply.code(400).send({ error: '"paragraphs" must be a list of { id?, text, choices? }' });
    if (b.paragraphs.length > MAX_PARAGRAPHS) return reply.code(413).send({ error: `At most ${MAX_PARAGRAPHS} paragraphs per request` });
    let total = 0;
    for (const p of b.paragraphs) {
      if (!p || typeof p !== 'object' || typeof (p as { text?: unknown }).text !== 'string') return reply.code(400).send({ error: 'Each paragraph needs a "text" string' });
      total += (p as { text: string }).text.length;
    }
    if (total > MAX_TEXT) return reply.code(413).send({ error: `Too much text in one request (over ${MAX_TEXT} characters)` });
    const l = load(b.language, reply);
    if (!l) return reply;
    return {
      language: l.row.id,
      version: l.row.version,
      results: (b.paragraphs as { id?: unknown; text: string; choices?: unknown }[]).map((p, i) => ({
        id: p.id ?? i,
        sentences: checkText(l.doc, p.text, choicesOf(p.choices)),
      })),
    };
  });

  app.post('/api/check/known', async (req, reply) => {
    const b = (req.body ?? {}) as { language?: unknown; words?: unknown };
    if (!Array.isArray(b.words) || b.words.some((w) => typeof w !== 'string')) return reply.code(400).send({ error: '"words" must be a list of strings' });
    if (b.words.length > MAX_WORDS) return reply.code(413).send({ error: `At most ${MAX_WORDS} words per request` });
    const l = load(b.language, reply);
    if (!l) return reply;
    return { language: l.row.id, version: l.row.version, words: knownWords(l.doc, b.words as string[]) };
  });
}
