// Omnes Res for Windows: runs the same Omnes Res server on this PC (data in %APPDATA%\Omnes Res),
// shows it in a window, and keeps it in agreement with your own server.

import { app, BrowserWindow, ipcMain, safeStorage, shell, dialog } from 'electron';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdirSync, readFileSync, writeFileSync, createWriteStream, renameSync, rmSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { autoUpdater } from 'electron-updater';
import { httpSide, sync, type BaseStore, type SyncState } from '../../src/sync/engine';
import { Reconnect, UpdateFlow } from './policy';

type State = 'off' | 'synced' | 'syncing' | 'offline' | 'signin' | 'error';
interface Status {
  state: State;
  server?: string;
  device?: string;
  lastSync?: number;
  message?: string;
  changed?: string[];
  /** a one-time notice: a language was edited in both places and merged */
  merged?: string;
  version: string;
}
interface Config {
  server?: string;
  device?: string;
  /** the device key, encrypted with Windows' own protection (safeStorage) */
  token?: string;
  tokenPlain?: boolean;
  bounds?: { x?: number; y?: number; width: number; height: number; maximized?: boolean };
}

const SMOKE = process.env.OMNES_SMOKE === '1';
if (process.env.OMNES_USER_DATA) app.setPath('userData', process.env.OMNES_USER_DATA);
const USER = app.getPath('userData');
const DATA = join(USER, 'data');
/** main.cjs sits next to the server bundle, the web page, the preload and the icon */
const RES = __dirname;
const files = { config: join(USER, 'config.json'), state: join(USER, 'sync-state.json'), log: join(USER, 'server.log') };
const SYNC_EVERY = 5 * 60_000;
// each language as it was at the last sync, so edits made here and on the server are merged word by word
const BASES = join(USER, 'sync-bases');
const bases: BaseStore = {
  async get(id) {
    try {
      return JSON.parse(readFileSync(join(BASES, encodeURIComponent(id) + '.json'), 'utf8'));
    } catch {
      return undefined;
    }
  },
  async set(id, doc) {
    mkdirSync(BASES, { recursive: true });
    const f = join(BASES, encodeURIComponent(id) + '.json');
    writeFileSync(f + '.tmp', JSON.stringify(doc));
    renameSync(f + '.tmp', f);
  },
};
const AFTER_EDIT = 4_000;

const readJson = <T>(f: string, d: T): T => {
  try {
    return JSON.parse(readFileSync(f, 'utf8')) as T;
  } catch {
    return d;
  }
};
const writeJson = (f: string, v: unknown) => {
  writeFileSync(f + '.tmp', JSON.stringify(v, null, 1));
  renameSync(f + '.tmp', f);
};

let config: Config = {};
let syncState: SyncState = { items: {} };
let status: Status = { state: 'off', version: app.getVersion() };
let win: BrowserWindow | null = null;
let server: ChildProcess | null = null;
let base = '';

// ------------------------------------------------------------------ server

async function freePort(prefer: number): Promise<number> {
  const tryPort = (p: number) =>
    new Promise<number>((res, rej) => {
      const s = createServer();
      s.once('error', rej);
      s.listen(p, '127.0.0.1', () => {
        const port = (s.address() as { port: number }).port;
        s.close(() => res(port));
      });
    });
  // the same port each time keeps the page's own settings (theme, etc.), which are stored per address
  return tryPort(prefer).catch(() => tryPort(0));
}

async function startServer(): Promise<string> {
  mkdirSync(DATA, { recursive: true });
  mkdirSync(join(USER, 'backups'), { recursive: true });
  const port = await freePort(47615);
  const log = createWriteStream(files.log, { flags: 'a' });
  server = spawn(process.execPath, [join(RES, 'server', 'index.mjs')], {
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      NODE_NO_WARNINGS: '1',
      NODE_ENV: 'production',
      DATA_DIR: DATA,
      BACKUP_DIR: join(USER, 'backups'),
      WEB_DIR: join(RES, 'web'),
      HOST: '127.0.0.1',
      PORT: String(port),
      OMNES_PASSWORD: '',
      OMNES_DESKTOP: '1',
      LOG_LEVEL: 'warn',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  server.stdout?.pipe(log);
  server.stderr?.pipe(log);
  server.on('exit', (code) => {
    if (!quitting) dialog.showErrorBox('Omnes Res', `The Omnes Res engine stopped (code ${code}). Details are in ${files.log}.`);
  });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 200; i++) {
    try {
      if ((await fetch(url + '/api/health')).ok) return url;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('The Omnes Res engine did not start. Details are in ' + files.log);
}

// -------------------------------------------------------------------- sync

const token = (): string | undefined => {
  if (!config.token) return undefined;
  if (config.tokenPlain) return config.token;
  try {
    return safeStorage.decryptString(Buffer.from(config.token, 'base64'));
  } catch {
    return undefined;
  }
};
const saveToken = (t: string) => {
  if (safeStorage.isEncryptionAvailable()) {
    config.token = safeStorage.encryptString(t).toString('base64');
    config.tokenPlain = false;
  } else {
    config.token = t; // no keychain (only on some Linux test machines)
    config.tokenPlain = true;
  }
};

function setStatus(s: Partial<Status>) {
  status = { ...status, changed: undefined, merged: undefined, ...s, server: config.server, device: config.device, version: app.getVersion() };
  win?.webContents.send('sync:status', status);
}

const localSide = () => httpSide(base, config.device || 'this PC');
const remoteSide = () => httpSide(config.server!, 'the server', { authorization: `Bearer ${token()}` });

let running: Promise<void> | null = null;
let again = false;
let seen = { local: 0, remote: 0 };
const stampOf = async (url: string, headers: Record<string, string> = {}) =>
  ((await (await fetch(url + '/api/sync/stamp', { headers, signal: AbortSignal.timeout(20_000) })).json()) as { stamp: number }).stamp;
const reconnect = new Reconnect();
let retryTimer: NodeJS.Timeout | null = null;

function syncNow(): Promise<void> {
  if (!config.server || !token()) return Promise.resolve();
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      // while quietly reconnecting, the status stays as it was
      if (!reconnect.reconnecting) setStatus({ state: 'syncing' });
      try {
        const res = await sync(localSide(), remoteSide(), syncState, bases);
        syncState = res.state;
        writeJson(files.state, { server: config.server, ...syncState });
        seen = { local: await stampOf(base), remote: await stampOf(config.server!, { authorization: `Bearer ${token()}` }).catch(() => seen.remote) };
        const msg = res.errors.length ? `${res.errors.length} item(s) could not be synced: ${res.errors[0]}` : undefined;
        reconnect.succeeded();
        if (retryTimer) clearTimeout(retryTimer);
        retryTimer = null;
        // say when a language was edited in both places, and which words were changed in both
        const both = res.merged.filter((m) => m.both).map((m) => m.both);
        const note = res.merged.length ? (both.length ? `Merged edits from both places. ${both.join('; ')} changed in both: the newer edit is kept, the other is in History.` : 'Merged edits made here and on the server; both are kept.') : undefined;
        setStatus({ state: res.errors.length ? 'error' : 'synced', lastSync: Date.now(), message: msg ?? note, changed: res.changedLocal, ...(note ? { merged: note } : {}) });
      } catch (e) {
        const m = (e as Error).message;
        if (/Not signed in/.test(m)) setStatus({ state: 'signin', message: undefined });
        else {
          // a brief drop: try again quietly; only a long outage is shown
          const d = reconnect.failed(Date.now());
          if (d.showOffline) setStatus({ state: 'offline', message: `Can’t reach ${config.server}. Your work is safe on this PC and syncs when the server is back.` });
          else if (status.state === 'syncing') setStatus({ state: status.lastSync ? 'synced' : 'syncing', message: 'Reconnecting…' });
          if (retryTimer) clearTimeout(retryTimer);
          retryTimer = setTimeout(() => {
            retryTimer = null;
            void syncNow();
          }, d.retryIn);
        }
      }
    } while (again);
  })().finally(() => (running = null));
  return running;
}

let editTimer: NodeJS.Timeout | null = null;
function startSyncLoop() {
  // an edit here: sync a few seconds later
  setInterval(async () => {
    if (!config.server || running) return;
    try {
      const s = await stampOf(base);
      if (s !== seen.local && !editTimer) {
        editTimer = setTimeout(() => {
          editTimer = null;
          syncNow();
        }, AFTER_EDIT);
      }
    } catch {}
  }, 2_000);
  // an edit on the server (from a browser or another PC): checked every 30 seconds
  setInterval(async () => {
    if (!config.server || running || status.state === 'signin') return;
    try {
      if ((await stampOf(config.server, { authorization: `Bearer ${token()}` })) !== seen.remote) syncNow();
    } catch {
      if (!retryTimer) void syncNow();
    }
  }, 30_000);
  setInterval(() => status.state !== 'signin' && syncNow(), SYNC_EVERY);
}

async function connect(server: string, password: string, device: string): Promise<{ ok: boolean; error?: string }> {
  let url = server.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(url)) url = 'http://' + url;
  let r: Response;
  try {
    r = await fetch(url + '/api/sync-connect', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password, name: device }) });
  } catch {
    return { ok: false, error: `Couldn’t reach ${url}. Check the address (including the port, e.g. :8085) and that the server is running.` };
  }
  if (r.status === 401) return { ok: false, error: 'Wrong password.' };
  if (r.status === 404) return { ok: false, error: 'That server runs an older Omnes Res. Update it to 1.0 or newer first (TrueNAS: Apps → Omnes Res → Edit → Save).' };
  if (!r.ok) return { ok: false, error: `The server answered ${r.status}.` };
  const { token: t } = (await r.json()) as { token: string };
  const same = config.server === url;
  config = { ...config, server: url, device };
  saveToken(t);
  writeJson(files.config, config);
  // a different server starts from scratch: everything on either side is copied to the other
  if (!same) {
    syncState = { items: {} };
    rmSync(BASES, { recursive: true, force: true });
  }
  void syncNow();
  return { ok: true };
}

function disconnect() {
  config = { ...config, token: undefined, tokenPlain: undefined };
  writeJson(files.config, config);
  setStatus({ state: 'off', message: undefined, lastSync: undefined });
}

// ------------------------------------------------------------------ window

function createWindow() {
  const b = config.bounds ?? { width: 1280, height: 860 };
  win = new BrowserWindow({
    ...b,
    minWidth: 380,
    minHeight: 500,
    show: false,
    autoHideMenuBar: true,
    title: 'Omnes Res',
    icon: join(RES, 'icon.png'),
    backgroundColor: '#1b1a1f',
    webPreferences: { preload: join(RES, 'preload.cjs'), contextIsolation: true, sandbox: true, spellcheck: false },
  });
  if (b.maximized) win.maximize();
  win.once('ready-to-show', () => !SMOKE && win?.show());
  // the window only shows this PC's Omnes Res; any other link opens in the normal browser
  const own = (u: string) => u.startsWith(base + '/') || u === base;
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (own(url)) return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, icon: join(RES, 'icon.png') } };
    if (/^https?:/i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!own(url)) {
      e.preventDefault();
      if (/^https?:/i.test(url)) void shell.openExternal(url);
    }
  });
  win.on('close', () => {
    if (!win) return;
    config.bounds = { ...win.getNormalBounds(), maximized: win.isMaximized() };
    writeJson(files.config, config);
  });
  win.on('closed', () => (win = null));
  void win.loadURL(base + '/');
}

ipcMain.handle('sync:status', () => status);
ipcMain.handle('sync:connect', (_e, s: string, p: string, d: string) => connect(s, p, d));
ipcMain.handle('sync:disconnect', () => disconnect());
ipcMain.handle('sync:now', () => syncNow());

// --------------------------------------------------------------- lifecycle

let quitting = false;
if (!SMOKE && !app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
  app.whenReady().then(async () => {
    mkdirSync(USER, { recursive: true });
    config = readJson<Config>(files.config, {});
    if (!config.device) config.device = hostname() || 'Windows PC';
    const st = readJson<SyncState & { server?: string }>(files.state, { items: {} });
    syncState = st.server === config.server ? { items: st.items ?? {}, lastSync: st.lastSync } : { items: {} };
    try {
      base = await startServer();
    } catch (e) {
      dialog.showErrorBox('Omnes Res', (e as Error).message);
      app.exit(1);
      return;
    }
    if (config.server && token()) status = { ...status, state: 'syncing', server: config.server, device: config.device, lastSync: syncState.lastSync };
    createWindow();
    if (SMOKE) return smoke();
    void syncNow();
    startSyncLoop();
    if (app.isPackaged) startUpdates();
  });
}

app.on('window-all-closed', () => app.quit());

// ----------------------------------------------------------------- updates

const updates = new UpdateFlow();

/** Stop the engine and wait for it, so the installer can replace its files. */
function stopEngine(): Promise<void> {
  quitting = true;
  return new Promise((res) => {
    if (!server || server.exitCode !== null) return res();
    const t = setTimeout(res, 5_000);
    server.once('exit', () => {
      clearTimeout(t);
      res();
    });
    server.kill();
  });
}

/** The last sync, then the engine stops and the update installs. With `reopen`, the app starts again afterwards. */
async function installUpdate(reopen: boolean) {
  finalDone = true;
  quitting = true;
  try {
    if (config.server && token() && base && (await stampOf(base)) !== seen.local) await Promise.race([syncNow(), new Promise((r) => setTimeout(r, 8_000))]);
  } catch {}
  await stopEngine();
  autoUpdater.quitAndInstall(true, reopen);
}

function startUpdates() {
  // the app installs only when the person says so, or when they close it: never by itself
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.on('update-downloaded', async (info) => {
    if (!updates.downloaded(info.version)) return;
    const opts = {
      type: 'info' as const,
      title: 'Update ready',
      message: `Omnes Res ${info.version} is ready to install.`,
      detail: 'Restart now to update, or choose Later and it installs the next time you close Omnes Res.',
      buttons: ['Restart now', 'Later'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
    };
    const r = win ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts);
    if (updates.choose(r.response === 0 ? 'now' : 'later') === 'restart') void installUpdate(true);
  });
  // problems checking or downloading never show as the server being down
  autoUpdater.on('error', () => {});
  const check = () => autoUpdater.checkForUpdates().catch(() => {});
  check();
  setInterval(check, 6 * 3600_000);
}

// a last sync on the way out, so edits made just before closing reach the server
let finalDone = false;
app.on('before-quit', (e) => {
  quitting = true;
  // an update waiting ("Later", or no answer yet): install it quietly now, without reopening
  if (!finalDone && !SMOKE && updates.onClose() === 'install') {
    e.preventDefault();
    void installUpdate(false);
    return;
  }
  if (finalDone || SMOKE || !config.server || !token() || !base) return;
  e.preventDefault();
  finalDone = true;
  const t = setTimeout(() => app.quit(), 8_000);
  (async () => {
    try {
      if ((await stampOf(base)) !== seen.local) await syncNow();
    } catch {}
    clearTimeout(t);
    app.quit();
  })();
});
app.on('will-quit', () => server?.kill());

/** OMNES_SMOKE=1: start, load the page, check it rendered, quit. Used by the installer test in CI. */
async function smoke() {
  const ok = await new Promise<boolean>((res) => {
    const deadline = setTimeout(() => res(false), 60_000);
    const poll = async () => {
      try {
        const r = await win!.webContents.executeJavaScript(`!!document.querySelector('.brand') && typeof window.omnesDesktop?.status === 'function'`);
        if (r) {
          clearTimeout(deadline);
          return res(true);
        }
      } catch {}
      setTimeout(poll, 300);
    };
    poll();
  });
  const health = await fetch(base + '/api/health').then((r) => r.json()).catch(() => null);
  const line = `SMOKE ${ok ? 'OK' : 'FAILED'} ${JSON.stringify(health)}`;
  console.log(line);
  if (process.env.OMNES_SMOKE_OUT) writeFileSync(process.env.OMNES_SMOKE_OUT, line);
  quitting = true;
  server?.kill();
  app.exit(ok ? 0 : 1);
}

