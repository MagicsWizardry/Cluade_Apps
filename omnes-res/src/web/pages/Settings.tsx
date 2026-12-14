import { useEffect, useState } from 'react';
import { Laptop, RefreshCw, Trash2 } from 'lucide-react';
import { VERSION } from '../../version';
import { api } from '../api';
import { desktop, SYNC_LABEL, WINDOWS_APP_URL, type DesktopStatus } from '../desktop';
import { toast } from '../store';
import { confirmDialog } from '../components/ui';

const when = (t?: number | null) => (t ? new Date(t).toLocaleString() : 'never');

/** In the Windows app: connect this PC to the server and watch the sync. */
function SyncCard() {
  const d = desktop()!;
  const [st, setSt] = useState<DesktopStatus | null>(null);
  const [server, setServer] = useState('');
  const [password, setPassword] = useState('');
  const [device, setDevice] = useState('Windows PC');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    d.status().then(setSt);
    return d.onStatus(setSt);
  }, [d]);
  if (!st) return <section className="card muted">Loading…</section>;

  const connect = async () => {
    setBusy(true);
    setErr('');
    const r = await d.connect(server.trim(), password, device.trim() || 'Windows PC');
    setBusy(false);
    if (r.ok) setPassword('');
    else setErr(r.error ?? 'Could not connect');
  };
  const connected = st.state !== 'off';

  return (
    <section className="card stack">
      <div className="row">
        <RefreshCw style={{ width: 18 }} />
        <h2>Sync with your server</h2>
      </div>
      <p className="hint">
        Everything is saved on this PC and works offline. When connected, projects, languages, recordings and quiz progress are copied to your server and back. If the
        same language was changed in both places, the newer edit wins and the older one is kept in History. Your password, API tokens, AI keys and backup settings stay
        separate on each side.
      </p>
      {connected && (
        <div className="stack tight">
          <div className="row">
            <span className={'sync-dot ' + st.state} />
            <b>{SYNC_LABEL[st.state]}</b>
            {st.message && <span className="muted small">{st.message}</span>}
          </div>
          <div className="small muted">
            Server: {st.server} · this PC: {st.device} · last synced {when(st.lastSync)}
          </div>
          <div className="row">
            <button className="btn primary" disabled={st.state === 'syncing'} onClick={() => d.syncNow()}>
              <RefreshCw /> Sync now
            </button>
            <button
              className="btn"
              onClick={async () => {
                if (await confirmDialog('Stop syncing this PC? Nothing is deleted on either side; you can connect again later.', { ok: 'Disconnect' })) await d.disconnect();
              }}
            >
              Disconnect
            </button>
          </div>
        </div>
      )}
      {(!connected || st.state === 'signin') && (
        <div className="stack tight">
          {st.state === 'signin' && <p className="err">The server no longer accepts this PC (the password or its access was changed). Sign in again.</p>}
          <div className="field">
            <label htmlFor="sync-server">Server address</label>
            <input id="sync-server" className="input" placeholder="e.g. http://truenas.local:8085" value={server} onChange={(e) => setServer(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="sync-pw">Password</label>
            <input id="sync-pw" className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && connect()} />
            <div className="hint">The server’s password. It is used once and not stored; this PC gets its own key, which you can remove on the server under Settings.</div>
          </div>
          <div className="field">
            <label htmlFor="sync-device">Name of this PC</label>
            <input id="sync-device" className="input" value={device} onChange={(e) => setDevice(e.target.value)} />
            <div className="hint">Shown in History, e.g. “Replaced by a newer edit from {device || 'Windows PC'}”.</div>
          </div>
          {err && <p className="err">{err}</p>}
          <div>
            <button className="btn primary" disabled={busy || !server.trim()} onClick={connect}>
              {busy ? 'Connecting…' : 'Connect and sync'}
            </button>
          </div>
        </div>
      )}
      <p className="faint tiny">Omnes Res for Windows {st.version} · updates install themselves when you close the app.</p>
    </section>
  );
}

/** On the server: get the Windows app, and see the computers that sync with it. */
function WindowsAppCard() {
  const [devices, setDevices] = useState<{ id: string; name: string; created: number; lastSeen: number | null }[] | null>(null);
  const reload = () => api.syncDevices().then(setDevices, () => setDevices([]));
  useEffect(() => {
    reload();
  }, []);
  return (
    <section className="card stack">
      <div className="row">
        <Laptop style={{ width: 18 }} />
        <h2>Windows app</h2>
      </div>
      <p className="hint">
        The Windows app keeps all your languages on your PC, works without a connection, and syncs with this server whenever it can. Connect it under Settings in the app
        with this server’s address and password.
      </p>
      <div>
        <a className="btn primary" href={WINDOWS_APP_URL}>
          Get the Windows app
        </a>
      </div>
      <p className="hint">
        The installer isn’t signed, so the first time Windows shows “Windows protected your PC”: click <b>More info</b>, then <b>Run anyway</b>.
      </p>
      <h3>Computers that sync with this server</h3>
      {devices === null ? (
        <span className="muted small">Loading…</span>
      ) : devices.length === 0 ? (
        <span className="muted small">None yet.</span>
      ) : (
        <div className="stack tight">
          {devices.map((d) => (
            <div key={d.id} className="row between" style={{ borderBottom: '1px solid var(--line)', paddingBottom: 6 }}>
              <span className="small">
                <b>{d.name}</b> <span className="faint">· connected {new Date(d.created).toLocaleDateString()} · last sync {when(d.lastSeen)}</span>
              </span>
              <button
                className="btn sm ghost danger"
                aria-label={`Remove ${d.name}`}
                onClick={async () => {
                  if (!(await confirmDialog(`Stop “${d.name}” from syncing? It keeps its own copy and can sign in again with the password.`, { danger: true, ok: 'Remove' }))) return;
                  await api.deleteSyncDevice(d.id);
                  toast('Removed');
                  reload();
                }}
              >
                <Trash2 />
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export default function Settings() {
  return (
    <div className="content" style={{ maxWidth: 760 }}>
      <div className="page-head">
        <div>
          <h1>Settings</h1>
          <p className="muted">Omnes Res {VERSION}</p>
        </div>
      </div>
      <div className="stack">{desktop() ? <SyncCard /> : <WindowsAppCard />}</div>
    </div>
  );
}
