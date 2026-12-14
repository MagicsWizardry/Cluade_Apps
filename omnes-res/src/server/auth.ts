// Login cookie + API token gate for /api/*.
//
// The login cookie works everywhere. An API token (Authorization: Bearer …) only
// opens the read-only routes listed in TOKEN_ROUTES — never anything that writes.

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { tokenValid } from './ai';

const COOKIE = 'omnes_session';
const YEAR = 60 * 60 * 24 * 365;

/** Route patterns (as registered) that an API token may call. */
const TOKEN_ROUTES = ['/api/ai/tools', '/api/check/'];
const OPEN = ['/api/session', '/api/login', '/api/health'];

export function tokenRoute(pattern: string | undefined): boolean {
  return !!pattern && TOKEN_ROUTES.some((p) => pattern === p || pattern.startsWith(p.endsWith('/') ? p : p + '/'));
}

export function installAuth(app: FastifyInstance, db: DatabaseSync, opts: { password: string; secret: string; allow?: (req: FastifyRequest, pattern: string | undefined) => boolean }) {
  const sessionToken = () => createHmac('sha256', opts.secret).update('session:' + opts.password).digest('hex');

  function authed(req: FastifyRequest): boolean {
    if (!opts.password) return true;
    const c = req.cookies[COOKIE];
    if (!c) return false;
    const a = Buffer.from(c);
    const b = Buffer.from(sessionToken());
    return a.length === b.length && timingSafeEqual(a, b);
  }

  function setCookie(req: FastifyRequest, reply: FastifyReply) {
    reply.setCookie(COOKIE, sessionToken(), { path: '/', httpOnly: true, sameSite: 'lax', maxAge: YEAR, secure: req.protocol === 'https' });
  }

  /** Sliding expiry: each time the app opens (it asks /api/session first), the year starts again. */
  function renew(req: FastifyRequest, reply: FastifyReply) {
    if (opts.password && authed(req)) setCookie(req, reply);
  }

  app.addHook('onRequest', async (req, reply) => {
    if (!req.url.startsWith('/api/')) return;
    const pattern = req.routeOptions?.url;
    if (pattern && OPEN.includes(pattern)) return;
    if (tokenRoute(pattern) && tokenValid(db, req)) return;
    if (opts.allow?.(req, pattern)) return;
    if (!authed(req)) return reply.code(401).send({ error: 'Login required' });
  });

  let lastFail = 0;
  app.post('/api/login', async (req, reply) => {
    const { password } = (req.body ?? {}) as { password?: string };
    if (!opts.password) return { ok: true };
    if (Date.now() - lastFail < 1500) await new Promise((r) => setTimeout(r, 1500));
    const a = Buffer.from(String(password ?? ''));
    const b = Buffer.from(opts.password);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      lastFail = Date.now();
      return reply.code(401).send({ error: 'Wrong password' });
    }
    setCookie(req, reply);
    return { ok: true };
  });
  app.post('/api/logout', async (_req, reply) => {
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });

  return { authed, renew, setLoginCookie: setCookie };
}
