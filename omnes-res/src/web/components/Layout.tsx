import { Component, useEffect, useState, type ReactNode } from 'react';
import { VERSION } from '../../version';
import { Link, NavLink, Outlet, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  AudioLines, BookOpen, Boxes, Dices, Download, FolderOpen, GitBranch, Grid3x3, LayoutDashboard, Menu, PenTool,
  Redo2, ScrollText, Sparkles, Undo2, Moon, Sun, Type, LogOut,
  Shuffle, Network, Bot, ListChecks, Settings as SettingsIcon,
} from 'lucide-react';
import { useStore } from '../store';
import { api } from '../api';
import { CharPaletteButton } from './lang';
import { Modal } from './ui';
import { desktop, SYNC_LABEL, type DesktopStatus } from '../desktop';

const SECTIONS = [
  { path: '', label: 'Overview', icon: LayoutDashboard },
  { path: 'phonology', label: 'Sounds & spelling', icon: AudioLines },
  { path: 'generator', label: 'Word generator', icon: Sparkles },
  { path: 'grammar', label: 'Grammar', icon: Grid3x3 },
  { path: 'word-building', label: 'Word-building', icon: GitBranch },
  { path: 'dictionary', label: 'Dictionary', icon: BookOpen },
  { path: 'vocabulary', label: 'Vocabulary gaps', icon: ListChecks },
  { path: 'scratchpad', label: 'Translation', icon: ScrollText },
  { path: 'sound-changes', label: 'Sound changes', icon: Shuffle },
  { path: 'family', label: 'Family tree', icon: Network },
  { path: 'scripts', label: 'Scripts', icon: PenTool },
  { path: 'ai', label: 'AI & corpus', icon: Bot },
  { path: 'quiz', label: 'Quiz', icon: Dices },
  { path: 'export', label: 'Export & history', icon: Download },
];
const MOBILE_TABS = ['dictionary', 'grammar', 'generator', 'scratchpad'];

function SaveIndicator() {
  const s = useStore((x) => x.saveState);
  const saveNow = useStore((x) => x.saveNow);
  const reload = useStore((x) => x.reloadFromServer);
  const label = { saved: 'Saved', dirty: 'Unsaved', saving: 'Saving…', error: 'Save failed', conflict: 'Changed elsewhere', offline: 'Offline — retrying' }[s];
  return (
    <span className={'save-state ' + s}>
      <span className="dot" />
      <span className="hide-mobile">{label}</span>
      {s === 'error' && (
        <button className="btn sm" onClick={() => saveNow()}>
          Retry
        </button>
      )}
      {s === 'conflict' && (
        <>
          <button className="btn sm" onClick={() => reload()}>
            Load theirs
          </button>
          <button className="btn sm" onClick={() => saveNow(true)}>
            Keep mine
          </button>
        </>
      )}
    </span>
  );
}

/** In the Windows app: how the sync with the server is doing. Reloads an open language the sync changed. */
function SyncIndicator() {
  const [st, setSt] = useState<DesktopStatus | null>(null);
  useEffect(() => {
    const d = desktop();
    if (!d) return;
    d.status().then(setSt);
    return d.onStatus((s) => {
      setSt(s);
      const { lang, saveState, reloadFromServer, toast } = useStore.getState();
      if (lang && s.changed?.includes(lang.id) && saveState === 'saved') reloadFromServer();
      if (s.merged) toast(s.merged);
    });
  }, []);
  if (!st || st.state === 'off') return null;
  return (
    <Link to="/settings" className="save-state" title={st.message ? `${SYNC_LABEL[st.state]}: ${st.message}` : SYNC_LABEL[st.state]} style={{ textDecoration: 'none' }}>
      <span className={'sync-dot ' + st.state} />
      <span className="hide-mobile">{SYNC_LABEL[st.state]}</span>
    </Link>
  );
}

/** An open language changed elsewhere (another browser, a connector) while nothing here is unsaved: load the new version. */
function FollowChanges() {
  useEffect(() => {
    const check = async () => {
      const { lang, langId, version, saveState, reloadFromServer, toast } = useStore.getState();
      if (!lang || !langId || saveState !== 'saved' || document.visibilityState !== 'visible') return;
      try {
        const r = await fetch(`/api/languages/${langId}/version`, { cache: 'no-store', credentials: 'same-origin' });
        if (!r.ok) return;
        const v = ((await r.json()) as { version: number }).version;
        const now = useStore.getState();
        if (v > version && now.langId === langId && now.saveState === 'saved') {
          await reloadFromServer();
          toast('Updated with a change made elsewhere');
        }
      } catch {
        /* offline: next time */
      }
    };
    const t = setInterval(check, 15_000);
    window.addEventListener('focus', check);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', check);
    };
  }, []);
  return null;
}

function LanguageSwitcher() {
  const projects = useStore((s) => s.projects);
  const loadProjects = useStore((s) => s.loadProjects);
  const lang = useStore((s) => s.lang);
  const nav = useNavigate();
  const loc = useLocation();
  useEffect(() => {
    if (!projects) loadProjects().catch(() => {});
  }, [projects, loadProjects]);
  if (!lang || !projects) return null;
  const project = projects.find((p) => p.id === lang.projectId);
  const section = loc.pathname.split('/')[3] ?? '';
  return (
    <select
      className="input sm lang-switch"
      value={lang.id}
      aria-label="Switch language"
      onChange={(e) => nav(`/l/${e.target.value}/${section === 'print' ? '' : section}`)}
    >
      {(project?.languages ?? [{ id: lang.id, name: lang.name }]).map((l) => (
        <option key={l.id} value={l.id}>
          {l.id === lang.id ? lang.name : l.name}
        </option>
      ))}
    </select>
  );
}

export function Layout() {
  const { langId } = useParams();
  const lang = useStore((s) => s.lang);
  const past = useStore((s) => s.past.length);
  const future = useStore((s) => s.future.length);
  const undo = useStore((s) => s.undo);
  const redo = useStore((s) => s.redo);
  const theme = useStore((s) => s.prefs.theme);
  const setPrefs = useStore((s) => s.setPrefs);
  const session = useStore((s) => s.session);
  const projects = useStore((s) => s.projects);
  const loc = useLocation();
  const [more, setMore] = useState(false);
  useEffect(() => setMore(false), [loc.pathname]);
  const inLang = !!langId && !!lang;
  const base = `/l/${langId}`;
  const current = SECTIONS.find((s) => s.path && loc.pathname.startsWith(`${base}/${s.path}`)) ?? (inLang ? SECTIONS[0] : null);
  const project = projects?.find((p) => p.id === lang?.projectId);
  const dark = document.documentElement.dataset.theme === 'dark';

  return (
    <div className="app">
      <aside className="sidebar">
        <Link to="/" className="brand">
          <img src="/icon.svg" alt="" /> Omnes Res
        </Link>
        <NavLink to="/" end className="nav-link">
          <FolderOpen /> Projects
        </NavLink>
        {inLang && (
          <>
            <div className="nav-section">{project?.name ?? 'Language'}</div>
            <LanguageSwitcher />
            {SECTIONS.map((s) => (
              <NavLink key={s.path} to={s.path ? `${base}/${s.path}` : base} end={!s.path} className="nav-link">
                <s.icon /> {s.label}
              </NavLink>
            ))}
          </>
        )}
        <div className="nav-section">Tools</div>
        <NavLink to={inLang ? `${base}/characters` : '/characters'} className="nav-link">
          <Type /> Characters
        </NavLink>
        <NavLink to="/settings" className="nav-link">
          <SettingsIcon /> Settings
        </NavLink>
        <div style={{ flex: 1 }} />
        <div className="row" style={{ padding: '0 6px' }}>
          <button className="btn ghost sm" onClick={() => setPrefs({ theme: dark ? 'light' : 'dark' })} title="Toggle dark mode">
            {dark ? <Sun /> : <Moon />} {dark ? 'Light' : 'Dark'}
          </button>
          {theme !== 'auto' && (
            <button className="btn ghost sm" onClick={() => setPrefs({ theme: 'auto' })}>
              Auto
            </button>
          )}
          {session?.authRequired && (
            <button className="btn ghost sm" onClick={() => api.logout().then(() => location.reload())} title="Log out">
              <LogOut />
            </button>
          )}
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <Link to={inLang ? base : '/'} className="show-mobile" aria-label="Home">
            <img src="/icon.svg" width={26} height={26} alt="" />
          </Link>
          <div className="title grow">
            {inLang ? (
              <>
                <span className="lang">{lang.name}</span>
                {loc.pathname === `${base}/characters` ? <span className="faint"> · Characters</span> : current && <span className="faint"> · {current.label}</span>}
              </>
            ) : loc.pathname === '/characters' ? (
              'Characters'
            ) : loc.pathname === '/settings' ? (
              'Settings'
            ) : (
              'Projects'
            )}
          </div>
          {inLang && (
            <>
              <button className="btn ghost icon" disabled={!past} onClick={undo} title="Undo (Ctrl+Z)" aria-label="Undo">
                <Undo2 />
              </button>
              <button className="btn ghost icon" disabled={!future} onClick={redo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo">
                <Redo2 />
              </button>
            </>
          )}
          <CharPaletteButton />
          {inLang && <SaveIndicator />}
          <SyncIndicator />
        </header>
        <UpdateBar />
        <FollowChanges />
        <PageErrorBoundary resetKey={loc.pathname}>
          <Outlet />
        </PageErrorBoundary>
      </div>
      {inLang && (
        <nav className="tabbar" aria-label="Sections">
          {MOBILE_TABS.map((p) => {
            const s = SECTIONS.find((x) => x.path === p)!;
            return (
              <NavLink key={p} to={`${base}/${p}`} className={({ isActive }) => (isActive ? 'active' : '')}>
                <s.icon />
                {s.label.split(' ')[0]}
              </NavLink>
            );
          })}
          <button onClick={() => setMore(true)} className={more ? 'active' : ''}>
            <Menu />
            More
          </button>
        </nav>
      )}
      {more && inLang && (
        <Modal title={lang.name} onClose={() => setMore(false)}>
          <div className="stack tight">
            <LanguageSwitcher />
            {SECTIONS.map((s) => (
              <NavLink key={s.path} to={s.path ? `${base}/${s.path}` : base} end={!s.path} className="nav-link">
                <s.icon /> {s.label}
              </NavLink>
            ))}
            <NavLink to={`${base}/characters`} className="nav-link">
              <Type /> Characters
            </NavLink>
            <NavLink to="/" end className="nav-link">
              <Boxes /> All projects
            </NavLink>
            <NavLink to="/settings" className="nav-link">
              <SettingsIcon /> Settings
            </NavLink>
            <button className="nav-link" style={{ border: 0, background: 'none', textAlign: 'left' }} onClick={() => setPrefs({ theme: dark ? 'light' : 'dark' })}>
              {dark ? <Sun /> : <Moon />} {dark ? 'Light mode' : 'Dark mode'}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/** Keeps a crash in one page from blanking the whole app: shows the error, keeps the sidebar. */
class PageErrorBoundary extends Component<{ resetKey: string; children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidUpdate(prev: { resetKey: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }
  componentDidCatch(error: Error) {
    console.error(error);
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="content">
        <div className="banner bad stack tight">
          <b>Something went wrong on this page.</b>
          <span className="small">{this.state.error.message}</span>
          <span className="small">Everything already saved is safe; changes on this page that weren’t saved or applied yet may be lost.</span>
          <div className="row">
            <button className="btn sm" onClick={() => this.setState({ error: null })}>
              Try again
            </button>
            <button className="btn sm" onClick={() => location.reload()}>
              Reload
            </button>
          </div>
        </div>
      </div>
    );
  }
}

/** Shows a bar when the server runs a newer version than this page (checked every few minutes and on return). */
function UpdateBar() {
  const [newer, setNewer] = useState<string | null>(null);
  useEffect(() => {
    let last = 0;
    const check = async () => {
      if (Date.now() - last < 30_000) return;
      last = Date.now();
      try {
        const r = await fetch('/api/health', { cache: 'no-store' });
        const v = ((await r.json()) as { version?: string }).version;
        if (v && v !== VERSION) setNewer(v);
      } catch {
        /* offline: try again later */
      }
    };
    const onVisible = () => document.visibilityState === 'visible' && check();
    const t = setInterval(check, 5 * 60_000);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  if (!newer) return null;
  return (
    <div className="banner info row" role="status" style={{ margin: '8px 16px 0', gap: 8 }}>
      <span className="grow">Omnes Res was updated (version {newer}). Reload to use it; unapplied grammar changes would be lost.</span>
      <button className="btn sm primary" onClick={() => location.reload()}>
        Reload
      </button>
      <button className="btn ghost sm" onClick={() => setNewer(null)}>
        Later
      </button>
    </div>
  );
}
