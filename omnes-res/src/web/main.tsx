import { StrictMode, useEffect, useState, lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, createRoutesFromElements, Navigate, Route, RouterProvider, useParams, Outlet } from 'react-router-dom';
import './styles.css';
import { useStore } from './store';
import { api } from './api';
import { Layout } from './components/Layout';
import { ConfirmHost, Toasts } from './components/ui';
import Home from './pages/Home';
import Overview from './pages/Overview';
import Phonology from './pages/Phonology';
import Generator from './pages/Generator';
import Grammar from './pages/Grammar';
import WordBuilding from './pages/WordBuilding';
import Dictionary from './pages/Dictionary';
import Scratchpad from './pages/Scratchpad';
import SoundChanges from './pages/SoundChanges';
import Vocabulary from './pages/Vocabulary';
import Family from './pages/Family';
import AiCorpus from './pages/AiCorpus';
import Quiz from './pages/Quiz';
import ExportPage from './pages/Export';
import Characters from './pages/Characters';
import Settings from './pages/Settings';
import PrintGlossary from './pages/Print';

const Scripts = lazy(() => import('./pages/Scripts'));

function useTheme() {
  const theme = useStore((s) => s.prefs.theme);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'auto' && mq.matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);
}

function Login() {
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const loadSession = useStore((s) => s.loadSession);
  return (
    <div className="login">
      <form
        className="card stack"
        style={{ width: 'min(100%, 360px)' }}
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await api.login(pw);
            await loadSession();
          } catch (e) {
            setErr(e instanceof Error ? e.message : String(e));
          }
        }}
      >
        <div className="row">
          <img src="/icon.svg" width={32} height={32} alt="" />
          <h1>Omnes Res</h1>
        </div>
        <input className="input" type="password" autoFocus placeholder="Password" value={pw} onChange={(e) => setPw(e.target.value)} />
        {err && <div className="err">{err}</div>}
        <button className="btn primary" type="submit">
          Log in
        </button>
      </form>
    </div>
  );
}

function LanguageRoute() {
  const { langId } = useParams();
  const open = useStore((s) => s.openLanguage);
  const lang = useStore((s) => s.lang);
  const err = useStore((s) => s.loadError);
  useEffect(() => {
    if (langId) open(langId);
  }, [langId, open]);
  if (err)
    return (
      <div className="content">
        <div className="banner bad">Couldn’t open this language: {err}</div>
      </div>
    );
  if (!lang || lang.id !== langId) return <div className="content muted">Loading…</div>;
  return <Outlet />;
}

function App() {
  useTheme();
  const session = useStore((s) => s.session);
  const loadSession = useStore((s) => s.loadSession);
  useEffect(() => {
    loadSession();
    const onUnauth = () => loadSession();
    window.addEventListener('omnes:unauthorized', onUnauth);
    return () => window.removeEventListener('omnes:unauthorized', onUnauth);
  }, [loadSession]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return;
      const t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') return;
      e.preventDefault();
      if (e.shiftKey) useStore.getState().redo();
      else useStore.getState().undo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  if (!session) return null;
  if (session.authRequired && !session.authenticated) return <Login />;
  return (
    <>
      <RouterProvider router={router} />
      <Toasts />
      <ConfirmHost />
    </>
  );
}

// A data router, so pages can ask before leaving (Grammar's unapplied changes).
const router = createBrowserRouter(
  createRoutesFromElements(
    <>
        <Route path="/l/:langId/print" element={<LanguageRoute />}>
          <Route index element={<PrintGlossary />} />
        </Route>
        <Route element={<Layout />}>
          <Route path="/" element={<Home />} />
          <Route path="/characters" element={<Characters />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/l/:langId" element={<LanguageRoute />}>
            <Route index element={<Overview />} />
            <Route path="phonology" element={<Phonology />} />
            <Route path="generator" element={<Generator />} />
            <Route path="grammar" element={<Grammar />} />
            <Route path="word-building" element={<WordBuilding />} />
            <Route path="dictionary" element={<Dictionary />} />
            <Route path="dictionary/:wordId" element={<Dictionary />} />
            <Route path="scratchpad" element={<Scratchpad />} />
            <Route path="scratchpad/:textId" element={<Scratchpad />} />
            <Route
              path="scripts"
              element={
                <Suspense fallback={<div className="content muted">Loading…</div>}>
                  <Scripts />
                </Suspense>
              }
            />
            <Route path="sound-changes" element={<SoundChanges />} />
            <Route path="vocabulary" element={<Vocabulary />} />
            <Route path="family" element={<Family />} />
            <Route path="ai" element={<AiCorpus />} />
            <Route path="quiz" element={<Quiz />} />
            <Route path="export" element={<ExportPage />} />
            <Route path="characters" element={<Characters />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
    </>,
  ),
);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
