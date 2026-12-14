import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FolderPlus, Plus, Upload, Trash2, Pencil, Languages, BookOpen, ArchiveRestore } from 'lucide-react';
import { emptyLanguage, sampleLanguage } from '../../engine';
import { api } from '../api';
import { toast, useStore } from '../store';
import { confirmDialog, Empty, Modal, pickFile } from '../components/ui';

export default function Home() {
  const projects = useStore((s) => s.projects);
  const loadProjects = useStore((s) => s.loadProjects);
  const closeLanguage = useStore((s) => s.closeLanguage);
  const nav = useNavigate();
  const [newLang, setNewLang] = useState<string | null>(null);
  const [langName, setLangName] = useState('');
  const [rename, setRename] = useState<{ id: string; name: string } | null>(null);

  useEffect(() => {
    closeLanguage();
    loadProjects().catch((e) => toast(String(e)));
  }, [loadProjects, closeLanguage]);

  const createProject = async () => {
    const p = await api.createProject('New project');
    await loadProjects();
    setRename({ id: p.id, name: '' });
  };

  const createLanguage = async (projectId: string, kind: 'blank' | 'sample') => {
    const doc = kind === 'sample' ? sampleLanguage(projectId) : emptyLanguage(projectId, langName.trim() || 'New language');
    const { id } = await api.createLanguage(doc);
    setNewLang(null);
    setLangName('');
    await loadProjects();
    nav(`/l/${id}`);
  };

  const importFile = async (projectId?: string) => {
    const f = await pickFile('.json,application/json');
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      const res = await api.import(data, projectId);
      await loadProjects();
      toast(`Imported ${res.languageIds.length} language(s)`);
    } catch (e) {
      toast('Import failed: ' + (e instanceof Error ? e.message : e));
    }
  };

  return (
    <div className="content">
      <div className="page-head">
        <div>
          <h1>Projects</h1>
          <p className="muted">Each project holds one or more languages — a world, a family, a story.</p>
        </div>
        <div className="row">
          <button className="btn" onClick={() => importFile()}>
            <Upload /> Import
          </button>
          <button className="btn primary" onClick={createProject}>
            <FolderPlus /> New project
          </button>
        </div>
      </div>

      {projects && projects.length === 0 && (
        <div className="card">
          <Empty icon={<Languages />} title="Start your first project">
            <p className="muted small" style={{ maxWidth: 440 }}>
              Create a project, then add a language. The sample language <b>Velisi</b> shows how sounds, grammar, the dictionary and glossing connect.
            </p>
            <div className="row" style={{ justifyContent: 'center' }}>
              <button className="btn primary" onClick={createProject}>
                <FolderPlus /> New project
              </button>
              <button
                className="btn"
                onClick={async () => {
                  const p = await api.createProject('Example world');
                  await createLanguage(p.id, 'sample');
                }}
              >
                <BookOpen /> Explore the sample
              </button>
            </div>
          </Empty>
        </div>
      )}

      <div className="stack loose">
        {projects?.map((p) => (
          <section key={p.id} className="card">
            <div className="card-head">
              <div className="row">
                <h2>{p.name}</h2>
                <button className="btn ghost icon sm" onClick={() => setRename({ id: p.id, name: p.name })} aria-label="Rename project">
                  <Pencil />
                </button>
              </div>
              <div className="row">
                <button className="btn sm ghost" onClick={() => importFile(p.id)}>
                  <Upload /> Import here
                </button>
                <button className="btn sm" onClick={() => setNewLang(p.id)}>
                  <Plus /> Language
                </button>
                <button
                  className="btn sm ghost danger"
                  aria-label="Delete project"
                  onClick={async () => {
                    if (await confirmDialog(`Delete “${p.name}” and all ${p.languages.length} of its languages? You can restore it from Recently deleted below.`, { danger: true, ok: 'Delete' })) {
                      await api.deleteProject(p.id);
                      await loadProjects();
                      window.dispatchEvent(new Event('omnes:trash'));
                    }
                  }}
                >
                  <Trash2 />
                </button>
              </div>
            </div>
            {p.languages.length === 0 ? (
              <p className="muted small">No languages yet.</p>
            ) : (
              <div className="grid sm">
                {p.languages.map((l) => (
                  <Link key={l.id} to={`/l/${l.id}`} className="card flat" style={{ textDecoration: 'none', color: 'inherit', padding: 14 }}>
                    <div className="lang" style={{ fontSize: '1.25rem', fontWeight: 700 }}>
                      {l.name}
                    </div>
                    <div className="muted small">
                      {l.wordCount} words · edited {new Date(l.updated).toLocaleDateString()}
                    </div>
                    {l.parentId && <div className="faint tiny">descends from {p.languages.find((x) => x.id === l.parentId)?.name ?? 'another language'}</div>}
                  </Link>
                ))}
              </div>
            )}
          </section>
        ))}
      </div>

      <RecentlyDeleted onRestore={() => loadProjects()} />

      {newLang && (
        <Modal
          title="New language"
          onClose={() => setNewLang(null)}
          footer={
            <>
              <button className="btn" onClick={() => createLanguage(newLang, 'sample')}>
                Use sample (Velisi)
              </button>
              <button className="btn primary" onClick={() => createLanguage(newLang, 'blank')}>
                Create
              </button>
            </>
          }
        >
          <div className="field">
            <label>Name</label>
            <input className="input" autoFocus value={langName} onChange={(e) => setLangName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && createLanguage(newLang, 'blank')} placeholder="e.g. High Ellarin" />
            <div className="hint">Starts with a small set of sounds and simple syllables you can change.</div>
          </div>
        </Modal>
      )}
      {rename && (
        <Modal
          title="Project name"
          onClose={() => setRename(null)}
          footer={
            <button
              className="btn primary"
              onClick={async () => {
                await api.updateProject(rename.id, { name: rename.name.trim() || 'Untitled project' });
                setRename(null);
                loadProjects();
              }}
            >
              Save
            </button>
          }
        >
          <input className="input" autoFocus value={rename.name} placeholder="e.g. The Shattered Coast" onChange={(e) => setRename({ ...rename, name: e.target.value })} />
        </Modal>
      )}
    </div>
  );
}

/** Deleted projects and languages, kept for 90 days. A restore syncs back like any edit. */
function RecentlyDeleted({ onRestore }: { onRestore: () => void }) {
  const [items, setItems] = useState<Awaited<ReturnType<typeof api.trash>>>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const load = () => api.trash().then(setItems, () => {});
    load();
    window.addEventListener('omnes:trash', load);
    return () => window.removeEventListener('omnes:trash', load);
  }, []);
  if (items.length === 0) return null;
  return (
    <section className="card stack" style={{ marginTop: 18 }}>
      <button className="row between" style={{ border: 0, background: 'none', padding: 0, cursor: 'pointer', color: 'inherit' }} onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="row">
          <Trash2 style={{ width: 18 }} />
          <h2>Recently deleted</h2>
          <span className="muted small">{items.length}</span>
        </span>
        <span className="muted small">{open ? 'Hide' : 'Show'}</span>
      </button>
      {open && (
        <div className="stack tight">
          <p className="hint">Kept for 90 days. Restoring brings back the recordings and quiz progress too.</p>
          {items.map((t) => (
            <div key={t.kind + t.id} className="row between" style={{ borderBottom: '1px solid var(--line)', paddingBottom: 6 }}>
              <span className="small">
                <b>{t.name || t.id}</b> <span className="faint">· {t.kind} · deleted {new Date(t.deletedAt).toLocaleString()}</span>
              </span>
              <button
                className="btn sm"
                onClick={async () => {
                  try {
                    await api.restoreTrash(t.kind, t.id);
                    toast(`Restored “${t.name || t.id}”`);
                    setItems(items.filter((x) => x !== t));
                    onRestore();
                  } catch (e) {
                    toast('Could not restore: ' + (e instanceof Error ? e.message : e));
                  }
                }}
              >
                <ArchiveRestore /> Restore
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
