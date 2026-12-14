import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Download, FileJson, History, Printer, Trash2, Upload } from 'lucide-react';
import { migrate } from '../../engine';
import { api } from '../api';
import { toast, useLang, useStore } from '../store';
import { confirmDialog, download, pickFile } from '../components/ui';
import { BackupsCard } from '../components/Backups';

export default function ExportPage() {
  const lang = useLang();
  const nav = useNavigate();
  const replace = useStore((s) => s.replace);
  const loadProjects = useStore((s) => s.loadProjects);
  const [snaps, setSnaps] = useState<{ id: number; version: number; wordCount: number; created: number; label?: string | null }[]>([]);
  useEffect(() => {
    api.snapshots(lang.id).then(setSnaps).catch(() => {});
  }, [lang.id]);
  const fileName = lang.name.replace(/[^\w\- ]+/g, '_');

  return (
    <div className="content">
      <div className="page-head">
        <div>
          <h1>Export & history</h1>
          <p className="muted">Everything is saved automatically on your server. Exports are for backups and sharing.</p>
        </div>
      </div>
      <div className="grid">
        <section className="card stack">
          <div className="row">
            <FileJson style={{ width: 18 }} />
            <h2>JSON</h2>
          </div>
          <p className="hint">A complete copy you can import into any Omnes Res server.</p>
          <button className="btn" onClick={() => download(`${fileName}.omnes.json`, JSON.stringify({ format: 'omnes-res', formatVersion: 1, languages: [lang] }, null, 2))}>
            <Download /> This language
          </button>
          <a className="btn" href={api.exportUrl(lang.projectId, { language: lang.id, audio: true })}>
            <Download /> This language + recordings
          </a>
          <a className="btn" href={api.exportUrl(lang.projectId, { audio: true })}>
            <Download /> Whole project + recordings
          </a>
          <button
            className="btn ghost"
            onClick={async () => {
              const f = await pickFile('.json,application/json');
              if (!f) return;
              try {
                const res = await api.import(JSON.parse(await f.text()), lang.projectId);
                await loadProjects();
                toast(`Imported ${res.languageIds.length} language(s) into this project`);
                if (res.languageIds[0]) nav(`/l/${res.languageIds[0]}`);
              } catch (e) {
                toast('Import failed: ' + (e instanceof Error ? e.message : e));
              }
            }}
          >
            <Upload /> Import into this project
          </button>
        </section>
        <BackupsCard />
        <section className="card stack">
          <div className="row">
            <Printer style={{ width: 18 }} />
            <h2>Printable glossary</h2>
          </div>
          <p className="hint">A clean dictionary page in your alphabet order, with pronunciation and a grammar summary. Print it or save as PDF from the print dialog.</p>
          <Link className="btn primary" to={`/l/${lang.id}/print`} target="_blank">
            <Printer /> Open glossary
          </Link>
        </section>
        <section className="card stack">
          <div className="row">
            <History style={{ width: 18 }} />
            <h2>History</h2>
          </div>
          <p className="hint">A snapshot is kept every 10 minutes while you work, and whenever a sync replaces this language with a newer edit. Restoring can be undone.</p>
          <div className="stack tight" style={{ maxHeight: 340, overflow: 'auto' }}>
            {snaps.map((s) => (
              <div key={s.id} className="row between" style={{ borderBottom: '1px solid var(--line)', paddingBottom: 6 }}>
                <span className="small">
                  {new Date(s.created).toLocaleString()} <span className="faint">· {s.wordCount} words</span>
                  {s.label && <div className="tiny muted">{s.label}</div>}
                </span>
                <button
                  className="btn sm"
                  onClick={async () => {
                    if (!(await confirmDialog('Restore this version? Your current version stays in the history and you can undo.', { ok: 'Restore' }))) return;
                    const doc = await api.snapshot(s.id);
                    replace(migrate({ ...doc, id: lang.id, projectId: lang.projectId }), 'Version restored');
                  }}
                >
                  Restore
                </button>
              </div>
            ))}
            {snaps.length === 0 && <span className="hint">No snapshots yet.</span>}
          </div>
        </section>
        <section className="card stack">
          <h2>Delete</h2>
          <p className="hint">Moves this language, its recordings and quiz progress to Recently deleted on the Projects page, where you can restore it for 90 days.</p>
          <button
            className="btn danger"
            onClick={async () => {
              if (!(await confirmDialog(`Delete “${lang.name}”? You can restore it from Recently deleted on the Projects page.`, { danger: true, ok: 'Delete' }))) return;
              await api.deleteLanguage(lang.id);
              useStore.getState().closeLanguage();
              await loadProjects();
              nav('/');
            }}
          >
            <Trash2 /> Delete language
          </button>
        </section>
      </div>
    </div>
  );
}
