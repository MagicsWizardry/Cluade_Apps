import { describe, it, expect, afterAll } from 'vitest';
import Fastify from 'fastify';
import fastifyCookie from '@fastify/cookie';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from './db';
import { initAiTables, registerAi } from './ai';
import { installAuth } from './auth';
import { registerOAuth } from './oauth';
import { registerCheck } from './check';

const root = mkdtempSync(join(tmpdir(), 'omr-oauth-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

async function setup(password = 'pw') {
  const db = openDb(join(mkdtempSync(join(root, 'case-')), 'data'));
  initAiTables(db);
  const app = Fastify();
  await app.register(fastifyCookie);
  const auth = installAuth(app, db, { password, secret: 'secret' });
  const oauth = registerOAuth(app, db, { password, secret: 'secret', cookieAuthed: auth.authed, setLoginCookie: auth.setLoginCookie, publicUrl: 'https://omnes.example' });
  registerAi(app, db, { cookieAuthed: auth.authed, resourceMetadataUrl: oauth.resourceMetadataUrl });
  registerCheck(app, db);
  app.put('/api/languages/:id', async () => ({ ok: true }));
  await app.ready();
  return app;
}

const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
const form = (o: Record<string, string>) => ({ headers: { 'content-type': 'application/x-www-form-urlencoded' }, payload: new URLSearchParams(o).toString() });
const pkce = () => {
  const verifier = randomBytes(32).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
};

describe('OAuth sign-in for connectors', async () => {
  const app = await setup();
  let clientId = '';

  /** Run the consent step; returns the redirect Location. */
  const consent = async (challenge: string, decision = 'allow', password = 'pw', cookies?: Record<string, string>) => {
    const q = { response_type: 'code', client_id: clientId, redirect_uri: CALLBACK, code_challenge: challenge, code_challenge_method: 'S256', state: 'xyz', scope: 'read' };
    const page = await app.inject({ method: 'GET', url: '/oauth/authorize?' + new URLSearchParams(q), cookies });
    expect(page.statusCode).toBe(200);
    const csrf = /name="csrf" value="([^"]+)"/.exec(page.body)![1];
    const r = await app.inject({ method: 'POST', url: '/oauth/authorize', cookies, ...form({ ...q, csrf, decision, ...(cookies ? {} : { password }) }) });
    return r;
  };
  const exchange = (code: string, verifier: string) =>
    app.inject({ method: 'POST', url: '/oauth/token', ...form({ grant_type: 'authorization_code', code, code_verifier: verifier, client_id: clientId, redirect_uri: CALLBACK }) });

  it('advertises where to sign in', async () => {
    const r = await app.inject({ method: 'POST', url: '/mcp', payload: { jsonrpc: '2.0', id: 1, method: 'tools/list' } });
    expect(r.statusCode).toBe(401);
    expect(r.headers['www-authenticate']).toBe('Bearer resource_metadata="https://omnes.example/.well-known/oauth-protected-resource"');
    const meta = (await app.inject({ method: 'GET', url: '/.well-known/oauth-protected-resource' })).json();
    expect(meta).toMatchObject({ resource: 'https://omnes.example/mcp', authorization_servers: ['https://omnes.example'] });
    const as = (await app.inject({ method: 'GET', url: '/.well-known/oauth-authorization-server' })).json();
    expect(as).toMatchObject({ token_endpoint: 'https://omnes.example/oauth/token', code_challenge_methods_supported: ['S256'] });
  });

  it('registers a client', async () => {
    const bad = await app.inject({ method: 'POST', url: '/oauth/register', payload: { redirect_uris: ['http://evil.example/cb'] } });
    expect(bad.statusCode).toBe(400);
    const r = await app.inject({ method: 'POST', url: '/oauth/register', payload: { redirect_uris: [CALLBACK], client_name: 'Claude', token_endpoint_auth_method: 'none' } });
    expect(r.statusCode).toBe(201);
    clientId = r.json().client_id;
    expect(clientId).toMatch(/^omc_/);
  });

  it('asks for the password, then hands out a read-only token', async () => {
    const { verifier, challenge } = pkce();
    const wrong = await consent(challenge, 'allow', 'nope');
    expect(wrong.statusCode).toBe(401);
    const ok = await consent(challenge);
    expect(ok.statusCode).toBe(302);
    const loc = new URL(ok.headers.location as string);
    expect(loc.origin + loc.pathname).toBe(CALLBACK);
    expect(loc.searchParams.get('state')).toBe('xyz');
    const code = loc.searchParams.get('code')!;

    const t = await exchange(code, verifier);
    expect(t.statusCode).toBe(200);
    const tok = t.json();
    expect(tok).toMatchObject({ token_type: 'Bearer', expires_in: 3600 });
    const bearer = { authorization: `Bearer ${tok.access_token}` };

    const list = await app.inject({ method: 'POST', url: '/mcp', headers: bearer, payload: { jsonrpc: '2.0', id: 1, method: 'tools/list' } });
    expect(list.statusCode).toBe(200);
    expect(list.json().result.tools.length).toBeGreaterThan(3);
    expect((await app.inject({ method: 'GET', url: '/api/check/languages', headers: bearer })).statusCode).toBe(200);
    expect((await app.inject({ method: 'PUT', url: '/api/languages/x', headers: bearer, payload: {} })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/tokens', headers: bearer })).statusCode).toBe(401);

    // the code works once only
    expect((await exchange(code, verifier)).json().error).toBe('invalid_grant');

    // refresh rotates: the old refresh token stops working
    const r1 = await app.inject({ method: 'POST', url: '/oauth/token', ...form({ grant_type: 'refresh_token', refresh_token: tok.refresh_token, client_id: clientId }) });
    expect(r1.statusCode).toBe(200);
    expect(r1.json().access_token).not.toBe(tok.access_token);
    const again = await app.inject({ method: 'POST', url: '/oauth/token', ...form({ grant_type: 'refresh_token', refresh_token: tok.refresh_token, client_id: clientId }) });
    expect(again.json().error).toBe('invalid_grant');
    expect((await app.inject({ method: 'GET', url: '/api/check/languages', headers: bearer })).statusCode).toBe(401);

    // listed with the access tokens, and revocable there
    const login = await app.inject({ method: 'POST', url: '/api/login', payload: { password: 'pw' } });
    const cookies = { omnes_session: login.cookies.find((c) => c.name === 'omnes_session')!.value };
    const tokens = (await app.inject({ method: 'GET', url: '/api/tokens', cookies })).json() as { id: string; name: string }[];
    const conn = tokens.find((x) => x.id.startsWith('oauth:'))!;
    expect(conn.name).toBe('Claude (connected app)');
    await app.inject({ method: 'DELETE', url: `/api/tokens/${conn.id}`, cookies });
    const newBearer = { authorization: `Bearer ${r1.json().access_token}` };
    expect((await app.inject({ method: 'GET', url: '/api/check/languages', headers: newBearer })).statusCode).toBe(401);
  });

  it('grants changes at sign-in only when “Allow changes too” is ticked, and lists the switch', async () => {
    const connect = async (canWrite: boolean) => {
      const reg = await app.inject({ method: 'POST', url: '/oauth/register', payload: { redirect_uris: [CALLBACK], client_name: canWrite ? 'Claude W' : 'Claude R', token_endpoint_auth_method: 'none' } });
      const id = reg.json().client_id;
      const { verifier, challenge } = pkce();
      const q = { response_type: 'code', client_id: id, redirect_uri: CALLBACK, code_challenge: challenge, code_challenge_method: 'S256', state: 's' };
      const page = await app.inject({ method: 'GET', url: '/oauth/authorize?' + new URLSearchParams(q) });
      expect(page.body).toContain('Allow changes too');
      const csrf = /name="csrf" value="([^"]+)"/.exec(page.body)![1];
      const r = await app.inject({ method: 'POST', url: '/oauth/authorize', ...form({ ...q, csrf, decision: 'allow', password: 'pw', ...(canWrite ? { can_write: '1' } : {}) }) });
      const code = new URL(r.headers.location as string).searchParams.get('code')!;
      const t = await app.inject({ method: 'POST', url: '/oauth/token', ...form({ grant_type: 'authorization_code', code, code_verifier: verifier, client_id: id, redirect_uri: CALLBACK }) });
      return { id, bearer: { authorization: `Bearer ${t.json().access_token}` } };
    };
    const tryWrite = async (bearer: Record<string, string>) =>
      (await app.inject({ method: 'POST', url: '/mcp', headers: bearer, payload: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'add_word', arguments: { word: 'x', meaning: 'x', part_of_speech: 'noun', dry_run: true } } } })).json().result.content[0].text as string;
    const ro = await connect(false);
    expect(await tryWrite(ro.bearer)).toMatch(/This key can only read.*Allow changes too/);
    const rw = await connect(true);
    expect(await tryWrite(rw.bearer)).not.toMatch(/can only read/);
    // both listed with their switch; the switch turns changes on for the read-only one
    const login = await app.inject({ method: 'POST', url: '/api/login', payload: { password: 'pw' } });
    const cookies = { omnes_session: login.cookies.find((c) => c.name === 'omnes_session')!.value };
    const list = (await app.inject({ method: 'GET', url: '/api/tokens', cookies })).json() as { id: string; name: string; canWrite: boolean }[];
    expect(list.find((x) => x.name === 'Claude W (connected app)')!.canWrite).toBe(true);
    expect(list.find((x) => x.name === 'Claude R (connected app)')!.canWrite).toBe(false);
    await app.inject({ method: 'PUT', url: `/api/tokens/oauth:${ro.id}`, cookies, payload: { canWrite: true } });
    expect(await tryWrite(ro.bearer)).not.toMatch(/can only read/);
    // a connector can't flip its own switch
    expect((await app.inject({ method: 'PUT', url: `/api/tokens/oauth:${ro.id}`, headers: ro.bearer, payload: { canWrite: false } })).statusCode).not.toBe(200);
  });

  it('refuses a wrong PKCE verifier, a denial, and a forged form', async () => {
    const reg = await app.inject({ method: 'POST', url: '/oauth/register', payload: { redirect_uris: [CALLBACK], client_name: 'Claude' } });
    clientId = reg.json().client_id;
    const { challenge } = pkce();
    const ok = await consent(challenge);
    const code = new URL(ok.headers.location as string).searchParams.get('code')!;
    expect((await exchange(code, pkce().verifier)).json().error).toBe('invalid_grant');

    const denied = await consent(challenge, 'deny');
    expect(new URL(denied.headers.location as string).searchParams.get('error')).toBe('access_denied');

    const q = { response_type: 'code', client_id: clientId, redirect_uri: CALLBACK, code_challenge: challenge, code_challenge_method: 'S256', state: 's' };
    const forged = await app.inject({ method: 'POST', url: '/oauth/authorize', ...form({ ...q, csrf: 'x'.repeat(64), decision: 'allow', password: 'pw' }) });
    expect(forged.statusCode).toBe(400);
    const otherRedirect = await app.inject({ method: 'GET', url: '/oauth/authorize?' + new URLSearchParams({ ...q, redirect_uri: 'https://evil.example/cb' }) });
    expect(otherRedirect.statusCode).toBe(400);
  });

  it('skips the password when already logged in', async () => {
    const login = await app.inject({ method: 'POST', url: '/api/login', payload: { password: 'pw' } });
    const cookies = { omnes_session: login.cookies.find((c) => c.name === 'omnes_session')!.value };
    const q = { response_type: 'code', client_id: clientId, redirect_uri: CALLBACK, code_challenge: pkce().challenge, code_challenge_method: 'S256' };
    const page = await app.inject({ method: 'GET', url: '/oauth/authorize?' + new URLSearchParams(q), cookies });
    expect(page.body).not.toContain('type="password"');
    const r = await consent(q.code_challenge, 'allow', '', cookies);
    expect(r.statusCode).toBe(302);
  });

  it('needs a server password', async () => {
    const open = await setup('');
    const page = await open.inject({ method: 'GET', url: '/oauth/authorize?client_id=x' });
    expect(page.body).toContain('OMNES_PASSWORD');
    expect((await open.inject({ method: 'POST', url: '/oauth/authorize', ...form({ client_id: 'x' }) })).statusCode).toBe(403);
  });
});
