/**
 * Phase 2: tools for AI models. The same tools are offered three ways:
 *  - a plain HTTP API under /api/ai/... (cookie login or an API token)
 *  - an MCP endpoint at /mcp (streamable HTTP, JSON responses), for LM Studio, Claude and others
 *  - a chat proxy (/api/ai/chat) for "Ask a model" (helper.ts), against Ollama or any OpenAI-compatible model (model.ts)
 * The model picks words and structure; the engine makes and checks every form.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { VERSION } from '../version';
import { connectedApps, initOAuthTables, oauthCaller, oauthTokenValid, revokeApp } from './oauth';
import { buildFrom, checkReply, checkSentences, forAnswer, grammarAbout, HELPER_TOOLS, helperPrompt, tokensIn, type PageText, type Said } from './helper';
import { askModel, DEFAULT_ROOM, isOllama, listModels, ModelError, roomOf, ROOMS, toolMessage, type Answer, type ModelSettings } from './model';
import { makeWriteTools, WriteError, type WriteCtx } from './writetools';
import {
  kindName,
  buildClause, checkSentence, effectiveLemma, fixedInfo, glossText, grammarSummary, inflect, lemmaContext, migrate, paradigm, posCategories, primaryGloss,
  readingLabel, searchDictionary, spell, bundleLabel, usableFirst, alternativeEnglish, checkPassage, englishSenses, formEnglish,
  type Bundle, type ClauseSpec, type LanguageDoc, type PhraseSpec, type Word,
} from '../engine';


// ------------------------------------------------------------------ tokens

const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');

export function initAiTables(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS api_tokens (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, created INTEGER NOT NULL, last_used INTEGER
  )`);
  const cols = db.prepare('PRAGMA table_info(api_tokens)').all() as { name: string }[];
  if (!cols.some((c) => c.name === 'can_write')) db.exec('ALTER TABLE api_tokens ADD COLUMN can_write INTEGER NOT NULL DEFAULT 0');
  initOAuthTables(db);
}

/** Who is calling a tool, and whether they may change things: the browser may; a key or app only with "Allow changes". */
export interface Caller {
  canWrite: boolean;
  via: string;
}
export function callerOf(db: DatabaseSync, req: FastifyRequest, cookieAuthed: boolean): Caller {
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? '');
  if (m) {
    const row = db.prepare('SELECT name, can_write AS w FROM api_tokens WHERE hash = ?').get(hashToken(m[1])) as { name: string; w: number } | undefined;
    if (row) return { canWrite: !!row.w, via: `connector, key “${row.name}”` };
    const app = oauthCaller(db, m[1]);
    if (app) return { canWrite: app.canWrite, via: `connector, ${app.name}` };
  }
  return cookieAuthed ? { canWrite: true, via: 'the browser' } : { canWrite: false, via: 'unknown' };
}

export function tokenValid(db: DatabaseSync, req: FastifyRequest): boolean {
  const h = req.headers.authorization ?? '';
  const m = /^Bearer\s+(\S+)$/i.exec(h);
  if (!m) return false;
  const row = db.prepare('SELECT id FROM api_tokens WHERE hash = ?').get(hashToken(m[1])) as { id: string } | undefined;
  if (!row) return oauthTokenValid(db, m[1]); // a connector signed in with OAuth: same reach as a token
  db.prepare('UPDATE api_tokens SET last_used = ? WHERE id = ?').run(Date.now(), row.id);
  return true;
}

// --------------------------------------------------------------- languages

class ToolError extends Error {}

function loader(db: DatabaseSync) {
  const cache = new Map<string, { version: number; doc: LanguageDoc }>();
  const list = () =>
    db.prepare('SELECT l.id, l.name, l.version, l.word_count AS words, l.parent_id AS parent, p.name AS project FROM languages l JOIN projects p ON p.id = l.project_id ORDER BY p.name, l.name').all() as {
      id: string; name: string; version: number; words: number; parent: string | null; project: string;
    }[];
  const load = (ref?: string): LanguageDoc => {
    const all = list();
    let row = ref ? all.find((l) => l.id === ref) ?? all.find((l) => l.name.toLowerCase() === ref.trim().toLowerCase()) : all.length === 1 ? all[0] : undefined;
    if (!row && ref) row = all.find((l) => l.name.toLowerCase().startsWith(ref.trim().toLowerCase()));
    if (!row) throw new ToolError(ref ? `No language called “${ref}”. Languages: ${all.map((l) => l.name).join(', ')}` : `Say which language. Languages: ${all.map((l) => l.name).join(', ')}`);
    const hit = cache.get(row.id);
    if (hit && hit.version === row.version) return hit.doc;
    const r = db.prepare('SELECT doc FROM languages WHERE id = ?').get(row.id) as { doc: string };
    const doc = migrate(JSON.parse(r.doc));
    cache.set(row.id, { version: row.version, doc });
    return doc;
  };
  return { list, load };
}

const norm = (s: string) => s.trim().toLowerCase();

/** Find a word by id, by its spelling, by its IPA, or by an English gloss. */
function findWord(lang: LanguageDoc, ref: string, posHint?: string): Word {
  const ctx = lemmaContext(lang);
  const r = norm(ref);
  const byId = lang.words.find((w) => w.id === ref);
  if (byId) return byId;
  const posOk = (w: Word) => !posHint || lang.grammar.partsOfSpeech.some((p) => p.id === w.posId && (norm(p.name) === norm(posHint) || norm(p.abbr) === norm(posHint)));
  // words tagged "Don't use when translating" only when nothing else fits (an archaic double)
  const cands = usableFirst(
    lang,
    lang.words.filter((w) => {
      const l = effectiveLemma(w, ctx);
      return norm(spell(l, lang.orthography)) === r || l === ref.trim();
    }),
  );
  const conlang = cands.filter(posOk)[0] ?? cands[0];
  if (conlang) return conlang;
  const eng = usableFirst(lang, lang.words.filter((w) => w.meanings.some((m) => norm(m.gloss) === r || norm(m.gloss) === 'to ' + r)));
  const e = eng.filter(posOk)[0] ?? eng[0];
  if (e) return e;
  throw new ToolError(`No word “${ref}” in ${lang.name}. Use lookup to find words, or ask the author to add it.`);
}

/** Turn {"number": "plural", "case": "acc"} into category/value ids, accepting names, ids or abbreviations. */
function resolveBundle(lang: LanguageDoc, w: Word, f: Record<string, string> | undefined): Bundle {
  if (!f) return {};
  const pos = lang.grammar.partsOfSpeech.find((p) => p.id === w.posId);
  const cats = posCategories(lang, pos);
  const out: Bundle = {};
  for (const [k, v] of Object.entries(f)) {
    const c = cats.find((c) => c.id === k || norm(c.name) === norm(k)) ?? lang.grammar.categories.find((c) => c.id === k || norm(c.name) === norm(k));
    if (!c) throw new ToolError(`“${k}” isn’t a category of ${pos?.name ?? 'this word'}. It has: ${cats.map((c) => c.name).join(', ') || 'no categories'}.`);
    const val = c.values.find((x) => x.id === v || norm(x.name) === norm(String(v)) || norm(x.abbr) === norm(String(v)));
    if (!val) throw new ToolError(`“${v}” isn’t a value of ${c.name}. Values: ${c.values.map((x) => `${x.name} (${x.abbr})`).join(', ')}.`);
    out[c.id] = val.id;
  }
  return out;
}

function describeWord(lang: LanguageDoc, w: Word) {
  const ctx = lemmaContext(lang);
  const pos = lang.grammar.partsOfSpeech.find((p) => p.id === w.posId);
  const lemma = effectiveLemma(w, ctx);
  return {
    id: w.id,
    word: spell(lemma, lang.orthography),
    ipa: lemma,
    partOfSpeech: pos?.name ?? '',
    meanings: w.meanings.map((m) => (m.definition ? `${m.gloss} — ${m.definition}` : m.gloss)),
    inflectsFor: posCategories(lang, pos).map((c) => ({ category: c.name, values: c.values.map((v) => v.name) })),
    ...Object.fromEntries(
      fixedInfo(lang, w, ctx).flatMap((f) => {
        const c = lang.grammar.categories.find((x) => x.id === f.categoryId);
        const v = c?.values.find((x) => x.id === f.valueId);
        return c && v ? [[c.name.toLowerCase(), v.name]] : [];
      }),
    ),
    ...(w.valency ? { valency: w.valency } : {}),
    ...(w.kinds?.length ? { kind: w.kinds.map((k) => kindName(lang, k)) } : {}),
    ...(w.subjectKinds?.length ? { doneBy: w.subjectKinds.map((k) => kindName(lang, k)) } : {}),
    ...(w.objectKinds?.length ? { doneTo: w.objectKinds.map((k) => kindName(lang, k)) } : {}),
    tags: w.tags.map((t) => lang.tags.find((x) => x.id === t)?.name ?? t),
  };
}

// ------------------------------------------------------------------- tools

interface ToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  run: (args: any, ctx: WriteCtx) => unknown;
  /** changes the language: needs a caller that may write */
  write?: boolean;
}

const langProp = { language: { type: 'string', description: 'Language name or id. Optional when there is only one language.' } };
const featuresProp = {
  type: 'object',
  additionalProperties: { type: 'string' },
  description: 'Grammatical features by category name, e.g. {"number": "plural", "tense": "past"}. Names or abbreviations both work.',
};
const phraseSchema = {
  type: 'object',
  properties: {
    word: { type: 'string', description: 'The word: its spelling, its English gloss, or its id.' },
    features: featuresProp,
    adjectives: { type: 'array', items: { type: 'string' }, description: 'Adjectives describing this noun (spelling or English gloss).' },
    possessor: { type: 'object', description: 'A noun phrase that owns this one, same shape as this object.' },
  },
  required: ['word'],
};

export function makeTools(db: DatabaseSync, L = loader(db)): ToolDef[] {
  const phrase = (lang: LanguageDoc, p: any, posHint?: string): PhraseSpec | undefined => {
    if (!p) return undefined;
    if (typeof p === 'string') p = { word: p };
    const w = findWord(lang, String(p.word), posHint);
    return {
      wordId: w.id,
      bundle: resolveBundle(lang, w, p.features),
      modifiers: (p.adjectives ?? []).map((a: string) => ({ wordId: findWord(lang, a, 'adj').id })),
      possessor: phrase(lang, p.possessor, 'n'),
    };
  };
  return [
    {
      name: 'list_languages',
      description: 'List the constructed languages on this server.',
      inputSchema: { type: 'object', properties: {} },
      run: () => L.list().map((l) => ({ id: l.id, name: l.name, project: l.project, words: l.words, parent: l.parent ?? undefined })),
    },
    {
      name: 'language_overview',
      description: 'A compact grammar summary: spelling, parts of speech and their categories, word order, case and agreement, style notes, vocabulary and example texts. Read this first.',
      inputSchema: { type: 'object', properties: { ...langProp, maxWords: { type: 'number', description: 'How many vocabulary entries to include (default 300).' } } },
      run: (a) => grammarSummary(L.load(a.language), { maxWords: a.maxWords ?? 300 }),
    },
    {
      name: 'lookup',
      description: 'Search the dictionary in English or in the language. Also finds inflected forms.',
      inputSchema: {
        type: 'object',
        properties: {
          ...langProp,
          query: { type: 'string' },
          direction: { type: 'string', enum: ['both', 'english', 'conlang'], description: 'english = query is English; conlang = query is in the language.' },
          limit: { type: 'number' },
        },
        required: ['query'],
      },
      run: (a) => {
        const lang = L.load(a.language);
        return searchDictionary(lang, { query: String(a.query), direction: a.direction ?? 'both', includeForms: true })
          .slice(0, a.limit ?? 12)
          .map((h) => ({ ...describeWord(lang, h.entry.word), ...(h.via ? { matchedForm: h.via } : {}) }));
      },
    },
    {
      name: 'inflect',
      description: 'Get the correct form of a word for given features, e.g. the plural accusative of "river".',
      inputSchema: { type: 'object', properties: { ...langProp, word: { type: 'string' }, features: featuresProp }, required: ['word'] },
      run: (a) => {
        const lang = L.load(a.language);
        const w = findWord(lang, String(a.word));
        const b = resolveBundle(lang, w, a.features);
        const f = inflect(lang, w, b);
        if (f.missing) return { word: describeWord(lang, w).word, features: bundleLabel(lang, b, 'name'), form: null, note: f.gap ?? 'This form does not exist.' };
        return { word: describeWord(lang, w).word, features: bundleLabel(lang, b, 'name'), form: spell(f.ipa, lang.orthography), ipa: f.ipa, irregular: f.overridden, gloss: f.morphemes.map((m) => m.gloss).join('-') };
      },
    },
    {
      name: 'paradigm',
      description: 'Every inflected form of a word.',
      inputSchema: { type: 'object', properties: { ...langProp, word: { type: 'string' } }, required: ['word'] },
      run: (a) => {
        const lang = L.load(a.language);
        const w = findWord(lang, String(a.word));
        return { ...describeWord(lang, w), forms: paradigm(lang, w).map((c) => ({ features: bundleLabel(lang, c.bundle, 'name') || 'base', form: c.form.missing ? null : spell(c.form.ipa, lang.orthography) })) };
      },
    },
    {
      name: 'analyze',
      description: 'Gloss a text word by word: every possible reading of each word, with Leipzig glosses. Unknown words are marked.',
      inputSchema: { type: 'object', properties: { ...langProp, text: { type: 'string' } }, required: ['text'] },
      run: (a) => {
        const lang = L.load(a.language);
        const ctx = lemmaContext(lang);
        return glossText(lang, String(a.text))
          .filter((t) => t.text)
          .map((t) => ({
            word: t.text,
            known: t.readings.length > 0,
            readings: t.readings.map((r) => {
              const w = ctx.byId.get(r.wordId);
              return { dictionaryForm: w ? spell(effectiveLemma(w, ctx), lang.orthography) : '?', meaning: w ? primaryGloss(w) : '?', form: readingLabel(lang, r), gloss: r.morphemes.map((m) => m.gloss).join('-') };
            }),
          }));
      },
    },
    {
      name: 'check_sentence',
      description: 'Check a sentence against the dictionary and grammar: unknown words, word order, case, agreement. Returns problems with suggested corrections, a gloss, how it reads in English, words the English says nothing of (notInTheEnglish), and where it could be read another way (readings, couldAlsoBe). Several sentences are read one by one. Always check sentences before giving them to the user, and mention any couldAlsoBe that matters.',
      inputSchema: { type: 'object', properties: { ...langProp, text: { type: 'string' }, english: { type: 'string', description: 'What the sentence should mean, in English (optional). Settles words that could be read more than one way.' } }, required: ['text'] },
      run: (a) => {
        const lang = L.load(a.language);
        // (several sentences are read one by one, each with the one before it)
        const read = checkPassage(lang, String(a.text), String(a.english ?? ''));
        // say where the sentence could be read another way, so the model can ask or reword instead of guessing
        const couldAlsoBe = read.flatMap(({ result: r }) => r.tokens.flatMap((t, i) => {
          const senses = englishSenses(lang, r, i);
          if (senses.length > 1) return [{ word: t.text, readAs: senses.find((x) => x.chosen)?.text ?? senses[0].text, couldAlsoBe: senses.filter((x) => !x.chosen).map((x) => x.text) }];
          const alts = alternativeEnglish(lang, r, i);
          return alts.length ? [{ word: t.text, readAs: formEnglish(lang, t.wordId!, t.bundle ?? {}, t.role === 'object' || t.role === 'indirect'), couldAlsoBe: alts.map((x) => x.text) }] : [];
        }));
        const leftOut = read.flatMap((x) => x.leftOut);
        const readings = read.flatMap(({ result: r }) => r.ambiguities.map((x) => ({ options: x.options.map((o) => o.summary), chosen: x.chosen })));
        return {
          ok: read.length > 0 && read.every((x) => x.result.ok),
          gloss: read.map((x) => x.result.gloss).join(' '),
          english: read.map((x) => x.rendered).filter(Boolean).join(' '),
          problems: read.flatMap(({ result: r, conlang }) => r.issues.map((i) => ({ severity: i.severity, word: i.token >= 0 ? r.tokens[i.token]?.text : undefined, message: i.message, suggestion: i.suggestion, ...(read.length > 1 ? { sentence: conlang } : {}) }))),
          ...(readings.length ? { readings } : {}),
          ...(leftOut.length ? { notInTheEnglish: leftOut } : {}),
          ...(couldAlsoBe.length ? { couldAlsoBe } : {}),
        };
      },
    },
    {
      name: 'build_sentence',
      description:
        'Build a correct clause from words and roles. The engine applies word order, case, agreement and question/command/negation forms. Words can be given by spelling or English gloss. Example: {"verb": {"word": "see", "features": {"tense": "past"}}, "subject": {"word": "singer"}, "object": {"word": "river", "features": {"number": "plural"}, "adjectives": ["bright"]}}',
      inputSchema: {
        type: 'object',
        properties: {
          ...langProp,
          verb: phraseSchema,
          subject: { ...phraseSchema, description: 'Leave out to drop the subject (the verb features then carry person).' },
          object: phraseSchema,
          indirect: phraseSchema,
          location: phraseSchema,
          instrument: phraseSchema,
          adverbs: { type: 'array', items: { type: 'string' } },
          negative: { type: 'boolean' },
          mood: { type: 'string', enum: ['statement', 'question', 'command'] },
        },
        required: ['verb'],
      },
      run: (a) => {
        const lang = L.load(a.language);
        const spec: ClauseSpec = {
          verb: phrase(lang, a.verb, 'v')!,
          subject: phrase(lang, a.subject, 'n'),
          object: phrase(lang, a.object, 'n'),
          indirect: phrase(lang, a.indirect, 'n'),
          location: phrase(lang, a.location, 'n'),
          instrument: phrase(lang, a.instrument, 'n'),
          adverbs: (a.adverbs ?? []).map((x: string) => ({ wordId: findWord(lang, x, 'adv').id })),
          negative: !!a.negative,
          mood: a.mood ?? 'statement',
        };
        const b = buildClause(lang, spec);
        return { sentence: b.text, ipa: b.ipa, morphemes: b.morphs, gloss: b.gloss, ...(b.errors.length ? { errors: b.errors } : {}) };
      },
    },
    ...makeWriteTools(db, { load: L.load, findWord }),
  ];
}

function runTool(tools: ToolDef[], name: string, args: unknown, caller: Caller = { canWrite: false, via: 'unknown' }): { ok: boolean; result: unknown } {
  const t = tools.find((x) => x.name === name);
  if (!t) return { ok: false, result: `Unknown tool ${name}` };
  if (t.write && !caller.canWrite)
    return {
      ok: false,
      result:
        'This key can only read. To let it make changes, turn on “Allow changes” for it under AI & corpus → Connect a model → Access tokens, on the Omnes Res this connector talks to (open that server’s address in a browser: the Windows app keeps its own, separate list). A connector added by sign-in can also be removed and added again, ticking “Allow changes too” on the Allow page.',
    };
  try {
    return { ok: true, result: t.run(args ?? {}, { via: caller.via }) };
  } catch (e) {
    return { ok: false, result: e instanceof ToolError || e instanceof WriteError ? e.message : `Error: ${(e as Error).message}` };
  }
}

const asText = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v, null, 1));

// ------------------------------------------------------------------ routes

const GONE = '(left out: no more room)';
const LOOKED_UP = 'some of what the model looked up';

const INSTRUCTIONS =
  'Tools for writing in constructed languages made with Omnes Res. Start with language_overview. Choose words with lookup, build clauses with build_sentence (it applies word order, case and agreement), and run check_sentence on anything you write before showing it. Never invent words: if a word is missing, say so and suggest an English gloss the author could add. ' +
  'Changing things (only when the author asks, and only if their key allows changes): get_grammar shows the grammar as stored; update_grammar, add_word, edit_word, delete_word and convert_infixes change it. Run them with dry_run first for anything bigger than one word and show the author what would change. Each change is kept in History so it can be undone.';

export function registerAi(app: FastifyInstance, db: DatabaseSync, opts: { cookieAuthed: (req: FastifyRequest) => boolean; resourceMetadataUrl?: (req: FastifyRequest) => string }) {
  initAiTables(db);
  const langs = loader(db);
  const tools = makeTools(db, langs);
  const allowed = (req: FastifyRequest) => opts.cookieAuthed(req) || tokenValid(db, req);

  // ---- tokens (browser only)
  app.get('/api/tokens', async () => [
    ...connectedApps(db),
    ...(db.prepare('SELECT id, name, created, last_used AS lastUsed, can_write AS w FROM api_tokens ORDER BY created DESC').all() as any[]).map(({ w, ...t }) => ({ ...t, canWrite: !!w })),
  ]);
  app.put('/api/tokens/:id', async (req, reply) => {
    if (!opts.cookieAuthed(req)) return reply.code(403).send({ error: 'Only from the app itself' });
    const id = (req.params as { id: string }).id;
    const w = (req.body as { canWrite?: boolean })?.canWrite ? 1 : 0;
    if (id.startsWith('oauth:')) db.prepare('UPDATE oauth_clients SET can_write = ? WHERE id = ?').run(w, id.slice(6));
    else db.prepare('UPDATE api_tokens SET can_write = ? WHERE id = ?').run(w, id);
    return { ok: true };
  });
  app.post('/api/tokens', async (req) => {
    const { name } = (req.body ?? {}) as { name?: string };
    const token = 'omr_' + randomBytes(24).toString('base64url');
    const id = randomUUID();
    db.prepare('INSERT INTO api_tokens (id, name, hash, created) VALUES (?, ?, ?, ?)').run(id, String(name || 'Model').slice(0, 80), hashToken(token), Date.now());
    return { id, token };
  });
  app.delete('/api/tokens/:id', async (req) => {
    const id = (req.params as { id: string }).id;
    if (id.startsWith('oauth:')) revokeApp(db, id.slice(6));
    else db.prepare('DELETE FROM api_tokens WHERE id = ?').run(id);
    return { ok: true };
  });

  // ---- plain HTTP tools
  app.get('/api/ai/tools', async () => tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })));
  app.post('/api/ai/tools/:name', async (req, reply) => {
    const r = runTool(tools, (req.params as { name: string }).name, req.body, callerOf(db, req, opts.cookieAuthed(req)));
    if (!r.ok) return reply.code(400).send({ error: r.result });
    return r.result;
  });

  // ---- MCP (streamable HTTP, JSON responses)
  const mcp = async (req: FastifyRequest, reply: FastifyReply) => {
    if (!allowed(req)) {
      // resource_metadata tells OAuth clients (claude.ai connectors) where to sign in.
      const meta = opts.resourceMetadataUrl?.(req);
      return reply
        .code(401)
        .header('WWW-Authenticate', meta ? `Bearer resource_metadata="${meta}"` : 'Bearer')
        .send({ error: 'Sign in (OAuth), or send an API token: Authorization: Bearer omr_…' });
    }
    const body = req.body as any;
    const caller = callerOf(db, req, opts.cookieAuthed(req));
    const handle = (m: any) => {
      if (!m || typeof m !== 'object') return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } };
      if (m.id === undefined || m.id === null) return null; // notification
      const ok = (result: unknown) => ({ jsonrpc: '2.0', id: m.id, result });
      switch (m.method) {
        case 'initialize': {
          const supported = ['2025-06-18', '2025-03-26', '2024-11-05'];
          const asked = m.params?.protocolVersion;
          return ok({
            protocolVersion: supported.includes(asked) ? asked : supported[0],
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: 'omnes-res', title: 'Omnes Res', version: VERSION },
            instructions: INSTRUCTIONS,
          });
        }
        case 'ping':
          return ok({});
        case 'tools/list':
          return ok({ tools: tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema, ...(t.write ? { annotations: { readOnlyHint: false, destructiveHint: t.name === 'delete_word' } } : { annotations: { readOnlyHint: true } }) })) });
        case 'tools/call': {
          const r = runTool(tools, m.params?.name, m.params?.arguments, caller);
          return ok({ content: [{ type: 'text', text: asText(r.result) }], isError: !r.ok });
        }
        case 'resources/list':
          return ok({ resources: [] });
        case 'prompts/list':
          return ok({ prompts: [] });
        default:
          return { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: `Method not found: ${m.method}` } };
      }
    };
    const out = Array.isArray(body) ? body.map(handle).filter(Boolean) : handle(body);
    if (!out || (Array.isArray(out) && out.length === 0)) return reply.code(202).send();
    reply.header('Mcp-Session-Id', (req.headers['mcp-session-id'] as string) || randomUUID());
    return reply.type('application/json').send(out);
  };
  app.post('/mcp', mcp);
  app.get('/mcp', async (_req, reply) => reply.code(405).header('Allow', 'POST').send());
  app.delete('/mcp', async (_req, reply) => reply.code(200).send());

  // ---- model settings and chat proxy
  const getModel = (): ModelSettings => {
    const row = db.prepare("SELECT value FROM meta WHERE key = 'ai_model'").get() as { value: string } | undefined;
    return row ? (JSON.parse(row.value) as ModelSettings) : { baseUrl: '', model: '' };
  };
  app.get('/api/ai/model', async () => {
    const m = getModel();
    return { baseUrl: m.baseUrl, model: m.model, hasKey: !!m.apiKey, categorize: !!m.categorize, room: m.room ?? DEFAULT_ROOM };
  });
  // One tiny question, to say plainly whether the model works and what to do if not.
  app.post('/api/ai/test', async () => {
    const m = getModel();
    if (!m.baseUrl) return { ok: false, error: 'Fill in the address first (for Ollama on this PC: http://localhost:11434/v1).' };
    if (!m.model) return { ok: false, error: 'Choose a model first: press “Find models”, or type its name (e.g. llama3.2:3b).' };
    const t0 = Date.now();
    let reply: string;
    try {
      reply = (await askModel(m, { messages: [{ role: 'user', content: 'Reply with the single word: ready' }], temperature: 0, longest: 5, timeout: 120_000 })).content;
    } catch (e) {
      if (!(e instanceof ModelError)) throw e;
      const msg = e.message;
      if (!e.reached && /ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|fetch failed/i.test(msg))
        return { ok: false, error: `Nothing answers at ${m.baseUrl}. Is Ollama running? (Start it from the Start menu; on another PC it must listen on the network: OLLAMA_HOST=0.0.0.0.)` };
      if (!e.reached && /timeout|abort/i.test(msg)) return { ok: false, error: `${m.baseUrl} took over 2 minutes to answer. The model may still be loading; try again in a minute.` };
      if (!e.reached) return { ok: false, error: `Couldn’t reach ${m.baseUrl}: ${msg}` };
      if (e.status === 404 && /model/i.test(e.body)) return { ok: false, error: `The model “${m.model}” isn’t downloaded. In a terminal, run: ollama pull ${m.model}` };
      if (msg === 'not JSON') return { ok: false, error: `${m.baseUrl} answered, but not like an OpenAI-compatible server. For Ollama the address ends in /v1.` };
      return { ok: false, error: msg };
    }
    return { ok: true, model: m.model, ms: Date.now() - t0, reply: reply.trim().slice(0, 40), room: await roomOf(m), ollama: await isOllama(m) };
  });
  app.put('/api/ai/model', async (req) => {
    const b = (req.body ?? {}) as { baseUrl?: string; model?: string; apiKey?: string | null; categorize?: boolean; room?: number };
    const cur = getModel();
    const next = {
      baseUrl: String(b.baseUrl ?? cur.baseUrl).trim().replace(/\/+$/, ''),
      model: String(b.model ?? cur.model).trim(),
      apiKey: b.apiKey === null ? undefined : b.apiKey ? String(b.apiKey) : cur.apiKey,
      categorize: b.categorize ?? cur.categorize,
      room: ROOMS.includes(Number(b.room)) ? Number(b.room) : cur.room,
    };
    db.prepare("INSERT INTO meta (key, value) VALUES ('ai_model', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(next));
    return { ok: true };
  });
  app.get('/api/ai/models', async (_req, reply) => {
    const m = getModel();
    if (!m.baseUrl) return reply.code(400).send({ error: 'Set the model address first' });
    try {
      return await listModels(m);
    } catch (e) {
      return reply.code(502).send({ error: `Couldn’t reach ${m.baseUrl}: ${(e as Error).message}` });
    }
  });

  // The helper on the Translation page: it gets both text boxes with what the app worked out, as much as there is room for.
  app.post('/api/ai/chat', async (req, reply) => {
    const { language, messages, text } = (req.body ?? {}) as { language?: string; messages?: Said[]; text?: PageText };
    const m = getModel();
    if (!m.baseUrl || !m.model) return reply.code(400).send({ error: 'Choose a model under AI & corpus first' });
    const asked = (messages ?? []).filter((x) => (x.role === 'user' || x.role === 'assistant') && typeof x.content === 'string' && x.content.trim()).map(({ role, content }) => ({ role, content }));
    if (asked[asked.length - 1]?.role !== 'user') return reply.code(400).send({ error: 'Nothing was asked' });
    let lang: LanguageDoc;
    try {
      lang = langs.load(language);
    } catch (e) {
      return reply.code(400).send({ error: (e as Error).message });
    }
    const room = await roomOf(m), ollama = await isOllama(m);
    const prompt = helperPrompt(lang, text ?? {}, asked, room);
    const leftOut = [...prompt.leftOut];
    const convo: Record<string, unknown>[] = prompt.messages.map((x) => ({ ...x }));
    const trace: { tool: string; args: unknown; result: string; ok: boolean }[] = [];
    const run = (name: string, args: any): { ok: boolean; result: unknown } => {
      if (name === 'build') return { ok: true, result: buildFrom(lang, String(args?.english ?? '')) };
      if (name === 'grammar') return { ok: true, result: grammarAbout(lang, String(args?.about ?? '')) };
      if (name === 'check') return { ok: true, result: checkSentences(lang, String(args?.text ?? ''), String(args?.english ?? '')) };
      return runTool(tools, name, { ...args, language: lang.id, ...(name === 'lookup' ? { limit: 6 } : {}) });
    };
    const used = () => tokensIn(JSON.stringify(HELPER_TOOLS)) + convo.reduce((n, x) => n + tokensIn(JSON.stringify(x)), 0);
    const full = () => used() > room - forAnswer(room);
    for (let round = 0; ; round++) {
      // what was looked up first goes first; the text and the question stay
      for (const x of convo) if (full() && x.role === 'tool' && x.content !== GONE) { x.content = GONE; if (!leftOut.includes(LOOKED_UP)) leftOut.push(LOOKED_UP); }
      const last = round >= 8 || full();
      let a: Answer;
      try {
        a = await askModel(m, { messages: last && round ? [...convo, { role: 'user', content: 'Answer now with what you have, without tools.' }] : convo, tools: last ? undefined : HELPER_TOOLS, temperature: 0.3, ...(ollama ? { longest: forAnswer(room) } : {}) });
      } catch (e) {
        if (!(e instanceof ModelError)) throw e;
        return reply.code(502).send({ error: e.reached ? (e.message === 'not JSON' ? `${m.baseUrl} answered, but not like a model server.` : e.message) : `Couldn’t reach the model at ${m.baseUrl}: ${e.message}`, trace });
      }
      if (last || !a.calls.length) {
        const answer = a.content || 'The model gave no answer. Ask again, or try a simpler question.';
        return { reply: answer, trace, checked: checkReply(lang, answer), leftOut, room, cut: a.cut };
      }
      convo.push(a.message);
      for (const c of a.calls) {
        const r = run(c.name, c.args);
        const longest = Math.round(room * 0.4); // (letters: about an eighth of the room)
        const whole = typeof r.result === 'string' ? r.result : JSON.stringify(r.result);
        const content = whole.length > longest ? `${whole.slice(0, longest)} … (cut: ask for something narrower)` : whole;
        trace.push({ tool: c.name, args: c.args, result: whole.slice(0, 2000), ok: r.ok });
        convo.push(toolMessage(c, content));
      }
    }
  });

  // Suggest noun kinds / verb requirements. Nothing is saved here; the page shows them for review.
  app.post('/api/ai/suggest-kinds', async (req, reply) => {
    const { words, kinds, groups } = (req.body ?? {}) as {
      words?: { id: string; gloss: string; pos: 'noun' | 'verb'; transitive?: boolean }[];
      kinds?: { id: string; name: string }[];
      groups?: { id: string; name: string }[];
    };
    const m = getModel();
    if (!m.baseUrl || !m.model) return reply.code(400).send({ error: 'Choose a model under AI & corpus first' });
    if (!words?.length || !kinds?.length) return reply.code(400).send({ error: 'No words to suggest for' });
    const list = words.slice(0, 60);
    const kindIds = new Set(kinds.map((k) => k.id));
    const reqIds = new Set([...kindIds, ...(groups ?? []).map((g) => g.id)]);
    const prompt = [
      'Classify dictionary words by meaning. Answer with JSON only, no prose.',
      `Noun kinds (use these ids): ${kinds.map((k) => `${k.id} = ${k.name}`).join('; ')}.`,
      `Groups for verbs (also allowed): ${(groups ?? []).map((g) => `${g.id} = ${g.name}`).join('; ')}.`,
      'For each noun give "kinds": one or two kind ids. For each verb give "subject": who or what can do it, "takesObject": true or false, and, if it takes an object, "object": what it can be done to. Use [] for "anything".',
      'Format: {"<word id>": {"kinds": [...]}, "<verb id>": {"subject": [...], "takesObject": true, "object": [...]}}',
      'Words:',
      ...list.map((w) => `${w.id}: ${w.pos} "${w.gloss}"${w.pos === 'verb' && w.transitive === false ? ' (no object)' : ''}`),
    ].join('\n');
    let content: string;
    try {
      content = (await askModel(m, { messages: [{ role: 'user', content: prompt }], temperature: 0.1 })).content;
    } catch (e) {
      if (!(e instanceof ModelError)) throw e;
      return reply.code(502).send({ error: e.reached ? e.message : `Couldn’t reach the model at ${m.baseUrl}: ${e.message}` });
    }
    const json = content.slice(content.indexOf('{'), content.lastIndexOf('}') + 1);
    let parsed: Record<string, { kinds?: unknown; subject?: unknown; object?: unknown; takesObject?: unknown }>;
    try {
      parsed = JSON.parse(json);
    } catch {
      return reply.code(502).send({ error: 'The model didn’t answer with readable JSON. Try again or use a larger model.', raw: content.slice(0, 600) });
    }
    const clean = (v: unknown, allowed: Set<string>) => (Array.isArray(v) ? [...new Set(v.map(String).filter((x) => allowed.has(x)))] : undefined);
    const out: Record<string, { kinds?: string[]; subject?: string[]; object?: string[]; takesObject?: boolean }> = {};
    for (const w of list) {
      const p = parsed[w.id];
      if (!p || typeof p !== 'object') continue;
      out[w.id] =
        w.pos === 'noun'
          ? { kinds: clean(p.kinds, kindIds) }
          : { subject: clean(p.subject, reqIds), object: p.takesObject === false ? [] : clean(p.object, reqIds), ...(typeof p.takesObject === 'boolean' ? { takesObject: p.takesObject } : {}) };
    }
    return { suggestions: out };
  });
}
