// OAuth 2.1 sign-in for MCP connectors that can't send a token header (e.g. claude.ai custom
// connectors). Omnes Res is its own authorization server:
//   - discovery: /.well-known/oauth-protected-resource, /.well-known/oauth-authorization-server
//   - dynamic client registration: POST /oauth/register
//   - consent: GET/POST /oauth/authorize (password login if needed, then Allow / Deny)
//   - tokens: POST /oauth/token (authorization code + PKCE S256, refresh tokens that rotate)
// A connector's access token reaches exactly what an API token does: the read tools and checks, and the
// write tools only once the author turns on "Allow changes" for that app.
// Sign-in only works when OMNES_PASSWORD is set, so a stranger can't approve themselves.

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { DatabaseSync } from 'node:sqlite';
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

const ACCESS_TTL = 60 * 60 * 1000; // 1 hour
const REFRESH_TTL = 90 * 24 * 60 * 60 * 1000; // 90 days, renewed on use
const CODE_TTL = 2 * 60 * 1000;

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const b64url = (b: Buffer) => b.toString('base64url');

export function initOAuthTables(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS oauth_clients (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, redirect_uris TEXT NOT NULL, secret_hash TEXT, created INTEGER NOT NULL
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS oauth_tokens (
    id TEXT PRIMARY KEY, client_id TEXT NOT NULL, access_hash TEXT NOT NULL UNIQUE, access_expires INTEGER NOT NULL,
    refresh_hash TEXT NOT NULL UNIQUE, refresh_expires INTEGER NOT NULL, created INTEGER NOT NULL, last_used INTEGER
  )`);
  const cols = db.prepare('PRAGMA table_info(oauth_clients)').all() as { name: string }[];
  if (!cols.some((c) => c.name === 'can_write')) db.exec('ALTER TABLE oauth_clients ADD COLUMN can_write INTEGER NOT NULL DEFAULT 0');
}

/** The connected app behind a live access token: its name and whether it may change things. */
export function oauthCaller(db: DatabaseSync, token: string): { name: string; canWrite: boolean } | undefined {
  const row = db
    .prepare('SELECT c.name, c.can_write AS w, t.access_expires AS exp FROM oauth_tokens t JOIN oauth_clients c ON c.id = t.client_id WHERE t.access_hash = ?')
    .get(sha(token)) as { name: string; w: number; exp: number } | undefined;
  return row && row.exp >= Date.now() ? { name: row.name, canWrite: !!row.w } : undefined;
}

/** Is this bearer token a live connector access token? */
export function oauthTokenValid(db: DatabaseSync, token: string): boolean {
  const row = db.prepare('SELECT id, access_expires FROM oauth_tokens WHERE access_hash = ?').get(sha(token)) as { id: string; access_expires: number } | undefined;
  if (!row || row.access_expires < Date.now()) return false;
  db.prepare('UPDATE oauth_tokens SET last_used = ? WHERE id = ?').run(Date.now(), row.id);
  return true;
}

/** Connected apps, for the Access tokens list (id prefixed "oauth:"). */
export function connectedApps(db: DatabaseSync) {
  const rows = db
    .prepare(
      `SELECT c.id, c.name, c.can_write AS w, MIN(t.created) AS created, MAX(t.last_used) AS lastUsed FROM oauth_clients c
       JOIN oauth_tokens t ON t.client_id = c.id WHERE t.refresh_expires > ? GROUP BY c.id ORDER BY created DESC`,
    )
    .all(Date.now()) as { id: string; name: string; w: number; created: number; lastUsed: number | null }[];
  return rows.map((r) => ({ id: 'oauth:' + r.id, name: `${r.name} (connected app)`, created: r.created, lastUsed: r.lastUsed, canWrite: !!r.w }));
}

export function revokeApp(db: DatabaseSync, id: string) {
  db.prepare('DELETE FROM oauth_tokens WHERE client_id = ?').run(id);
  db.prepare('DELETE FROM oauth_clients WHERE id = ?').run(id);
}

interface Code {
  clientId: string;
  redirectUri: string;
  challenge: string;
  expires: number;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function page(title: string, body: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · Omnes Res</title><link rel="icon" href="/icon.svg">
<style>
body{font-family:system-ui,sans-serif;background:#f7f6f3;color:#1d1b16;display:grid;place-items:center;min-height:100vh;margin:0;padding:16px;box-sizing:border-box}
@media (prefers-color-scheme:dark){body{background:#17161a;color:#eceaf2}.card{background:#211f26!important;border-color:#34313b!important}input{background:#17161a;color:inherit;border-color:#45414e!important}}
.card{background:#fff;border:1px solid #e4e1da;border-radius:14px;padding:24px;max-width:420px;width:100%;box-sizing:border-box}
h1{font-size:1.25rem;margin:0 0 12px;display:flex;gap:10px;align-items:center}p{line-height:1.5;margin:8px 0}.muted{opacity:.7;font-size:.9rem}
input{width:100%;box-sizing:border-box;padding:10px;border:1px solid #d8d4cc;border-radius:8px;font-size:1rem;margin:6px 0 12px}
.row{display:flex;flex-direction:row-reverse;gap:8px;justify-content:flex-start;margin-top:16px}button{font:inherit;padding:9px 16px;border-radius:8px;border:1px solid #d8d4cc;background:transparent;color:inherit;cursor:pointer}
button.primary{background:#4b3fd1;border-color:#4b3fd1;color:#fff}label.check{display:flex;gap:8px;align-items:center;margin:8px 0}label.check input{width:auto;margin:0}.err{color:#c0392b}code{word-break:break-all}
</style></head><body><div class="card"><h1><img src="/icon.svg" width="28" height="28" alt="">${esc(title)}</h1>${body}</div></body></html>`;
}

export function registerOAuth(
  app: FastifyInstance,
  db: DatabaseSync,
  opts: { password: string; secret: string; cookieAuthed: (req: FastifyRequest) => boolean; setLoginCookie: (req: FastifyRequest, reply: FastifyReply) => void; publicUrl?: string },
) {
  initOAuthTables(db);
  const codes = new Map<string, Code>();
  const origin = (req: FastifyRequest) => (opts.publicUrl || `${req.protocol}://${req.host}`).replace(/\/+$/, '');

  // Form posts (the consent page, and token requests from most clients).
  if (!app.hasContentTypeParser('application/x-www-form-urlencoded'))
    app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_req, body, done) =>
      done(null, Object.fromEntries(new URLSearchParams(body as string))),
    );

  // ---- discovery
  const resourceMeta = (req: FastifyRequest) => ({
    resource: `${origin(req)}/mcp`,
    authorization_servers: [origin(req)],
    scopes_supported: ['read'],
    bearer_methods_supported: ['header'],
    resource_name: 'Omnes Res',
  });
  app.get('/.well-known/oauth-protected-resource', async (req) => resourceMeta(req));
  app.get('/.well-known/oauth-protected-resource/mcp', async (req) => resourceMeta(req));
  const serverMeta = (req: FastifyRequest) => {
    const o = origin(req);
    return {
      issuer: o,
      authorization_endpoint: `${o}/oauth/authorize`,
      token_endpoint: `${o}/oauth/token`,
      registration_endpoint: `${o}/oauth/register`,
      revocation_endpoint: `${o}/oauth/revoke`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
      scopes_supported: ['read'],
    };
  };
  app.get('/.well-known/oauth-authorization-server', async (req) => serverMeta(req));
  app.get('/.well-known/oauth-authorization-server/mcp', async (req) => serverMeta(req));

  // ---- dynamic client registration (RFC 7591)
  app.post('/oauth/register', async (req, reply) => {
    const b = (req.body ?? {}) as { redirect_uris?: unknown; client_name?: unknown; token_endpoint_auth_method?: unknown };
    const uris = Array.isArray(b.redirect_uris) ? b.redirect_uris.filter((u): u is string => typeof u === 'string') : [];
    const okUri = (u: string) => {
      try {
        const x = new URL(u);
        return x.protocol === 'https:' || ((x.protocol === 'http:') && (x.hostname === 'localhost' || x.hostname === '127.0.0.1'));
      } catch {
        return false;
      }
    };
    if (!uris.length || !uris.every(okUri) || uris.length > 10)
      return reply.code(400).send({ error: 'invalid_redirect_uri', error_description: 'Give redirect_uris: https addresses (or http on localhost).' });
    const name = typeof b.client_name === 'string' && b.client_name.trim() ? b.client_name.trim().slice(0, 80) : new URL(uris[0]).hostname;
    const method = b.token_endpoint_auth_method === 'client_secret_post' || b.token_endpoint_auth_method === 'client_secret_basic' ? b.token_endpoint_auth_method : 'none';
    const id = 'omc_' + b64url(randomBytes(12));
    const secret = method === 'none' ? undefined : 'omcs_' + b64url(randomBytes(24));
    db.prepare('INSERT INTO oauth_clients (id, name, redirect_uris, secret_hash, created) VALUES (?, ?, ?, ?, ?)').run(id, name, JSON.stringify(uris), secret ? sha(secret) : null, Date.now());
    return reply.code(201).send({
      client_id: id,
      ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
      client_id_issued_at: Math.floor(Date.now() / 1000),
      client_name: name,
      redirect_uris: uris,
      token_endpoint_auth_method: method,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    });
  });

  const client = (id: unknown) =>
    typeof id === 'string' ? (db.prepare('SELECT id, name, redirect_uris, secret_hash FROM oauth_clients WHERE id = ?').get(id) as { id: string; name: string; redirect_uris: string; secret_hash: string | null } | undefined) : undefined;

  // ---- consent
  type AuthParams = { client_id?: string; redirect_uri?: string; state?: string; code_challenge?: string; code_challenge_method?: string; response_type?: string; scope?: string; resource?: string; can_write?: string };
  const csrf = (p: AuthParams) => createHmac('sha256', opts.secret).update(`consent:${p.client_id}|${p.redirect_uri}|${p.code_challenge}|${p.state ?? ''}`).digest('hex');

  /** Checks the request; returns an error page, or the client and its redirect address. */
  const check = (p: AuthParams) => {
    const c = client(p.client_id);
    if (!c) return { error: 'This app isn’t registered with Omnes Res. Try connecting again from the app.' };
    const uris = JSON.parse(c.redirect_uris) as string[];
    const redirect = p.redirect_uri ?? (uris.length === 1 ? uris[0] : undefined);
    if (!redirect || !uris.includes(redirect)) return { error: 'The return address doesn’t match the one the app registered.' };
    if (p.response_type !== 'code') return { error: 'Unsupported response_type (only "code").', redirect, client: c };
    if (!p.code_challenge || p.code_challenge_method !== 'S256') return { error: 'The app must use PKCE (S256).', redirect, client: c };
    return { client: c, redirect };
  };

  const consentPage = (p: AuthParams, name: string, redirect: string, needPassword: boolean, error?: string) => {
    const hidden = (['client_id', 'redirect_uri', 'state', 'code_challenge', 'code_challenge_method', 'response_type', 'scope', 'resource'] as const)
      .filter((k) => p[k] !== undefined)
      .map((k) => `<input type="hidden" name="${k}" value="${esc(String(p[k]))}">`)
      .join('');
    return page(
      'Allow access?',
      `<p><b>${esc(name)}</b> wants to read your Omnes Res languages.</p>
<p class="muted">It can look up words, build and check sentences. It can only change your grammar and words if you allow that below (each change is kept in Export &amp; history, so it can be undone). You can change this or revoke it on this server under AI &amp; corpus → Access tokens.</p>
<p class="muted">You’ll be sent back to <code>${esc(new URL(redirect).origin)}</code>.</p>
<form method="post" action="/oauth/authorize">${hidden}<input type="hidden" name="csrf" value="${csrf(p)}">
${needPassword ? `<label>Omnes Res password<input type="password" name="password" autofocus autocomplete="current-password"></label>` : ''}
<label class="check"><input type="checkbox" name="can_write" value="1"${p.can_write ? ' checked' : ''}> Allow changes too (grammar, words), when you ask it to</label>
${error ? `<p class="err">${esc(error)}</p>` : ''}
<div class="row"><button class="primary" name="decision" value="allow">Allow</button><button name="decision" value="deny">Deny</button></div></form>`,
    );
  };

  const back = (redirect: string, params: Record<string, string | undefined>) => {
    const u = new URL(redirect);
    for (const [k, v] of Object.entries(params)) if (v !== undefined) u.searchParams.set(k, v);
    return u.toString();
  };

  app.get('/oauth/authorize', async (req, reply) => {
    const p = req.query as AuthParams;
    reply.header('Cache-Control', 'no-store').header('X-Frame-Options', 'DENY').type('text/html');
    if (!opts.password)
      return page('Set a password first', `<p>Connecting apps by sign-in needs a password on this Omnes Res server, so that only you can approve them.</p><p class="muted">Set <code>OMNES_PASSWORD</code> in the app’s settings, restart it, and connect again. (Local apps can use an access token instead.)</p>`);
    const r = check(p);
    if (r.error) {
      if (r.redirect && r.client) return reply.redirect(back(r.redirect, { error: 'invalid_request', error_description: r.error, state: p.state }));
      return reply.code(400).send(page('Can’t connect', `<p>${esc(r.error)}</p>`));
    }
    return consentPage(p, r.client!.name, r.redirect!, !opts.cookieAuthed(req));
  });

  let lastFail = 0;
  app.post('/oauth/authorize', async (req, reply) => {
    const p = (req.body ?? {}) as AuthParams & { csrf?: string; decision?: string; password?: string; can_write?: string };
    reply.header('Cache-Control', 'no-store').header('X-Frame-Options', 'DENY').type('text/html');
    if (!opts.password) return reply.code(403).send(page('Set a password first', '<p>Set OMNES_PASSWORD to connect apps by sign-in.</p>'));
    const r = check(p);
    if (r.error || !r.client || !r.redirect) return reply.code(400).send(page('Can’t connect', `<p>${esc(r.error ?? 'Invalid request')}</p>`));
    const want = Buffer.from(csrf(p));
    const got = Buffer.from(String(p.csrf ?? ''));
    if (want.length !== got.length || !timingSafeEqual(want, got)) return reply.code(400).send(page('Can’t connect', '<p>This form expired. Start again from the app.</p>'));
    if (p.decision !== 'allow') return reply.redirect(back(r.redirect, { error: 'access_denied', state: p.state }));
    if (!opts.cookieAuthed(req)) {
      if (Date.now() - lastFail < 1500) await new Promise((res) => setTimeout(res, 1500));
      const a = Buffer.from(String(p.password ?? ''));
      const b = Buffer.from(opts.password);
      if (a.length !== b.length || !timingSafeEqual(a, b)) {
        lastFail = Date.now();
        return reply.code(401).send(consentPage(p, r.client.name, r.redirect, true, 'Wrong password.'));
      }
      opts.setLoginCookie(req, reply);
    }
    // "Allow changes too" at sign-in: the app may use the write tools (also switchable later under Access tokens)
    if (p.can_write === '1') db.prepare('UPDATE oauth_clients SET can_write = 1 WHERE id = ?').run(r.client.id);
    const code = b64url(randomBytes(24));
    for (const [k, v] of codes) if (v.expires < Date.now()) codes.delete(k);
    codes.set(sha(code), { clientId: r.client.id, redirectUri: r.redirect, challenge: p.code_challenge!, expires: Date.now() + CODE_TTL });
    return reply.redirect(back(r.redirect, { code, state: p.state }));
  });

  // ---- tokens
  const tokenError = (reply: FastifyReply, error: string, description: string, status = 400) =>
    reply.code(status).header('Cache-Control', 'no-store').send({ error, error_description: description });

  /** Client authentication: public clients send only client_id; confidential ones also the secret. */
  const authClient = (req: FastifyRequest, b: Record<string, string | undefined>) => {
    let id = b.client_id;
    let secret = b.client_secret;
    const basic = /^Basic\s+(.+)$/i.exec(req.headers.authorization ?? '');
    if (basic) {
      const [u, s] = Buffer.from(basic[1], 'base64').toString().split(':');
      id = decodeURIComponent(u ?? '');
      secret = decodeURIComponent(s ?? '');
    }
    const c = client(id);
    if (!c) return undefined;
    if (c.secret_hash && (!secret || sha(secret) !== c.secret_hash)) return undefined;
    return c;
  };

  const issue = (clientId: string, replaceId?: string) => {
    const access = 'omo_' + b64url(randomBytes(32));
    const refresh = 'omrf_' + b64url(randomBytes(32));
    const now = Date.now();
    if (replaceId) db.prepare('DELETE FROM oauth_tokens WHERE id = ?').run(replaceId);
    db.prepare('INSERT INTO oauth_tokens (id, client_id, access_hash, access_expires, refresh_hash, refresh_expires, created) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      randomUUID(), clientId, sha(access), now + ACCESS_TTL, sha(refresh), now + REFRESH_TTL, now,
    );
    return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_TTL / 1000, refresh_token: refresh, scope: 'read' };
  };

  app.post('/oauth/token', async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, string | undefined>;
    const c = authClient(req, b);
    if (!c) return tokenError(reply, 'invalid_client', 'Unknown client or wrong secret.', 401);
    reply.header('Cache-Control', 'no-store');
    if (b.grant_type === 'authorization_code') {
      const key = sha(String(b.code ?? ''));
      const entry = codes.get(key);
      codes.delete(key); // single use, even when the rest fails
      if (!entry || entry.expires < Date.now() || entry.clientId !== c.id) return tokenError(reply, 'invalid_grant', 'The code is invalid, used or expired.');
      if (b.redirect_uri && b.redirect_uri !== entry.redirectUri) return tokenError(reply, 'invalid_grant', 'redirect_uri doesn’t match.');
      const verifier = String(b.code_verifier ?? '');
      if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier) || b64url(createHash('sha256').update(verifier).digest()) !== entry.challenge)
        return tokenError(reply, 'invalid_grant', 'PKCE verification failed.');
      return issue(c.id);
    }
    if (b.grant_type === 'refresh_token') {
      const row = db.prepare('SELECT id, client_id, refresh_expires FROM oauth_tokens WHERE refresh_hash = ?').get(sha(String(b.refresh_token ?? ''))) as
        | { id: string; client_id: string; refresh_expires: number }
        | undefined;
      if (!row || row.client_id !== c.id || row.refresh_expires < Date.now()) return tokenError(reply, 'invalid_grant', 'The refresh token is invalid or expired.');
      return issue(c.id, row.id);
    }
    return tokenError(reply, 'unsupported_grant_type', 'Use authorization_code or refresh_token.');
  });

  app.post('/oauth/revoke', async (req, reply) => {
    const b = (req.body ?? {}) as Record<string, string | undefined>;
    const t = sha(String(b.token ?? ''));
    db.prepare('DELETE FROM oauth_tokens WHERE access_hash = ? OR refresh_hash = ?').run(t, t);
    return reply.code(200).send({});
  });

  return { resourceMetadataUrl: (req: FastifyRequest) => `${origin(req)}/.well-known/oauth-protected-resource` };
}
