import { useEffect, useState } from 'react';
import { Archive, CheckCircle2, AlertTriangle } from 'lucide-react';
import { api, type BackupInfo, type BackupSettings } from '../api';
import { toast } from '../store';
import { NumberInput } from './ui';

const size = (n: number) => (n > 1e9 ? (n / 1e9).toFixed(1) + ' GB' : n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB');
const hourLabel = (h: number) => (h === 0 ? '12 am' : h < 12 ? `${h} am` : h === 12 ? '12 pm' : `${h - 12} pm`);

/** Settings and status for automatic backups to the server's backup folder. */
export function BackupsCard() {
  const [info, setInfo] = useState<BackupInfo | null>(null);
  const [err, setErr] = useState('');
  const [running, setRunning] = useState(false);
  const load = () =>
    api
      .backups()
      .then(setInfo)
      .catch((e) => setErr(e instanceof Error ? e.message : String(e)));
  useEffect(() => {
    void load();
  }, []);
  const save = async (patch: Partial<BackupSettings>) => {
    if (!info) return;
    setInfo({ ...info, settings: { ...info.settings, ...patch } });
    try {
      await api.setBackupSettings(patch);
    } catch (e) {
      toast('Couldn’t save: ' + (e instanceof Error ? e.message : e));
      void load();
    }
  };
  const runNow = async () => {
    setRunning(true);
    try {
      const r = await api.runBackup();
      toast(r.ok ? 'Backup done' : 'Backup failed');
    } finally {
      setRunning(false);
      void load();
    }
  };
  if (err) return <section className="card"><p className="err">Couldn’t load backup settings: {err}</p></section>;
  if (!info) return <section className="card muted">Loading backups…</section>;
  const s = info.settings;
  const st = info.status;
  return (
    <section className="card stack">
      <div className="row">
        <Archive style={{ width: 18 }} />
        <h2>Automatic backups</h2>
      </div>
      <p className="hint">
        Copies of all projects (an importable file per project plus the whole database) saved to <span className="mono">{info.folder}</span> on the server.
      </p>
      {info.problem && <div className="banner bad">{info.problem}</div>}
      <label className="check">
        <input type="checkbox" checked={s.enabled} onChange={(e) => save({ enabled: e.target.checked })} /> Back up automatically
      </label>
      <div className="fields">
        <div className="field">
          <label>How often</label>
          <select className="input" value={s.frequency} disabled={!s.enabled} onChange={(e) => save({ frequency: e.target.value as BackupSettings['frequency'] })}>
            <option value="6h">Every 6 hours</option>
            <option value="12h">Every 12 hours</option>
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
          </select>
        </div>
        {(s.frequency === 'daily' || s.frequency === 'weekly') && (
          <div className="field">
            <label>At</label>
            <select className="input" value={s.hour} disabled={!s.enabled} onChange={(e) => save({ hour: Number(e.target.value) })}>
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>
                  {hourLabel(h)}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="field">
          <label>Keep the newest</label>
          <NumberInput value={s.keep} min={1} max={1000} onChange={(v) => save({ keep: Math.round(v) })} />
        </div>
      </div>
      <label className="check">
        <input type="checkbox" checked={s.recordings} onChange={(e) => save({ recordings: e.target.checked })} /> Include recordings
      </label>
      <p className="hint">Server time: {info.serverTime.replace(/ GMT.*$/, '')} (set the TZ variable on the app to change it).</p>
      <div className="row">
        <button className="btn primary" onClick={runNow} disabled={running || !!info.problem}>
          <Archive /> {running ? 'Backing up…' : 'Back up now'}
        </button>
      </div>
      {st && (
        <div className="small row nowrap top" style={{ gap: 6 }}>
          {st.ok ? <CheckCircle2 style={{ width: 15, flex: 'none', marginTop: 2, color: 'var(--ok)' }} /> : <AlertTriangle style={{ width: 15, flex: 'none', marginTop: 2, color: 'var(--bad)' }} />}
          <span>
            Last {st.manual ? 'manual ' : ''}backup {new Date(st.at).toLocaleString()}: {st.message}
            {st.bytes ? ` (${size(st.bytes)})` : ''}
          </span>
        </div>
      )}
      {info.backups.length > 0 && (
        <details>
          <summary className="small">
            {info.backups.length} {info.backups.length === 1 ? 'backup' : 'backups'} in the folder, {size(info.backups.reduce((a, b) => a + b.bytes, 0))} in all
          </summary>
          <ul className="small mono" style={{ margin: '6px 0 0', paddingLeft: 18 }}>
            {info.backups.map((b) => (
              <li key={b.name}>
                {b.name} · {size(b.bytes)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
