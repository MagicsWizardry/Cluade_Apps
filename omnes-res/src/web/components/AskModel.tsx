// "Ask a model" on the Translation page: what the app knows of the English by itself (word types, constructions that
// fit), and a conversation with the author's own model about the text.
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Bot, CheckCircle2, RotateCcw, Send } from 'lucide-react';
import { create } from 'zustand';
import { englishWordTypes, fittingConstructions, type Construction, type LanguageDoc, type Text, type WordType } from '../../engine';
import { api, ApiError, type ModelReply } from '../api';
import { loadEnglish, toast, useEngineLang, useEnglish } from '../store';
import { usePassage } from './EnglishAssist';

type Edit = (fn: (t: Text) => void, key?: string) => void;
interface Turn { question: string; answer?: ModelReply; error?: string }

/** One conversation for each text, while the app is open. */
const useTalks = create<{ talks: Record<string, Turn[]>; busy: Record<string, boolean> }>(() => ({ talks: {}, busy: {} }));
const setTalk = (id: string, fn: (t: Turn[]) => Turn[]) => useTalks.setState((s) => ({ talks: { ...s.talks, [id]: fn(s.talks[id] ?? []) } }));
const setBusy = (id: string, on: boolean) => useTalks.setState((s) => ({ busy: { ...s.busy, [id]: on } }));
const NONE: Turn[] = [];

/** Where a question goes, in words. */
const hostOf = (url: string) => { try { return new URL(url).host; } catch { return url; } };

/** What each English word is, and which constructions of the grammar fit: from the app, with no model. */
function AboutTheEnglish({ english }: { english: string }) {
  const lang = useEngineLang();
  const parser = useEnglish();
  const [open, setOpen] = useState(false);
  const [ways, setWays] = useState<{ of: string; lang: LanguageDoc; list: Construction[] } | null>(null);
  const [working, setWorking] = useState(false);
  // (with the setting on Old nothing else fetches the parser)
  useEffect(() => { if (open || working) void loadEnglish(); }, [open, working]);
  const types = useMemo(() => (open && parser === 'ready' ? englishWordTypes(lang, english) : []), [open, parser, lang, english]);
  // (after a moment, so that "Looking…" is seen: the examples are built and read back one by one)
  useEffect(() => {
    if (!working || parser !== 'ready') { if (parser === 'failed') setWorking(false); return; }
    const t = setTimeout(() => { setWays({ of: english, lang, list: fittingConstructions(lang, english) }); setWorking(false); }, 30);
    return () => clearTimeout(t);
  }, [working, parser, lang, english]);
  const shown = ways && ways.of === english && ways.lang === lang ? ways.list : null;
  const several = types.some((t) => t.sentence > 0);
  if (!english.trim()) return <p className="hint">Type the English (or a text) to see what its words are and which constructions fit.</p>;
  return (
    <div className="stack tight">
      <div className="row">
        <button className="btn sm" aria-expanded={open} onClick={() => setOpen(!open)}>
          What are these words?
        </button>
        <button className="btn sm" disabled={working} onClick={() => setWorking(true)}>
          What could I use here?
        </button>
      </div>
      {parser === 'failed' && <p className="err small">The part of the app that reads English couldn’t be loaded. Try again when the server can be reached.</p>}
      {open && parser === 'loading' && <p className="hint">Loading the English reader…</p>}
      {open && types.length > 0 && (
        <ul className="word-types" aria-label="Word types">
          {types.map((t, i) => (
            <WordTypeLine key={i} t={t} first={several && t.sentence !== types[i - 1]?.sentence} />
          ))}
        </ul>
      )}
      {working && <p className="hint">Looking through your grammar…</p>}
      {shown && (
        <div className="stack tight" aria-label="Constructions that fit">
          {shown.length === 0 && <p className="hint">Nothing beyond plain sentences found in this English.</p>}
          {shown.map((c) => (
            <div key={c.id} className="small">
              <b>{c.name}</b>: {c.what}. <span className="muted">Here: “{c.from}”.</span>
              {c.example && (
                <div>
                  <span className="lang">{c.example.text}</span> <span className="muted">“{c.example.english}”</span>
                </div>
              )}
              {c.form && (
                <div>
                  <span className="lang">{c.form.text}</span> <span className="muted">({c.form.english})</span>
                </div>
              )}
              {c.setting && (
                <div className="muted">
                  Your grammar has no way for this yet. It needs {c.setting.needs}. Set it at: {c.setting.where}.
                </div>
              )}
              {!c.example && !c.form && !c.setting && <div className="muted">Your grammar has it, but no example came out right with your words.</div>}
            </div>
          ))}
          {shown.some((c) => c.example) && <p className="hint">Each example was built by the app with your words and read back.</p>}
        </div>
      )}
    </div>
  );
}

function WordTypeLine({ t, first }: { t: WordType; first: boolean }) {
  return (
    <>
      {first && <li className="hint">Sentence {t.sentence + 1}</li>}
      <li className="small">
        <b>{t.word}</b>: {t.type}
        {t.does && <>, {t.does}</>}
        {t.entry && <span className="lang muted"> {t.entry}</span>}
        {t.note && <span className="muted"> ({t.note})</span>}
      </li>
    </>
  );
}

/** The sentences of an answer, as the checker sees them. */
function CheckedSentences({ answer, lang, edit }: { answer: ModelReply; lang: LanguageDoc; edit: Edit }) {
  if (!answer.checked.length) return null;
  const add = (lines: string[]) => {
    edit((t) => {
      const added = lines.join(' ');
      const had = t.body.trim();
      t.body = (had ? t.body.trimEnd() + '\n' : '') + added;
      if (!had) t.source = 'ai';
    });
    toast('Added to your text — check it before approving');
  };
  return (
    <div className="stack tight checked-sentences" aria-label="Checked by the app">
      <span className="label">{lang.name} in this answer, checked by the app</span>
      {answer.checked.map((c, i) => (
        <div key={i} className="small" style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
          {c.ok ? <CheckCircle2 style={{ width: 15, flex: 'none', marginTop: 2, color: 'var(--ok)' }} /> : <AlertTriangle style={{ width: 15, flex: 'none', marginTop: 2, color: 'var(--warn)' }} />}
          <span className="grow">
            <span className="lang">{c.text}</span>
            {c.reads && <span className="muted"> reads: “{c.reads}”</span>}
            {c.problems.map((p, k) => (
              <span key={k} style={{ display: 'block', color: p.severity === 'note' ? 'var(--text-3)' : p.severity === 'error' ? 'var(--bad)' : 'var(--warn)' }}>
                {p.message}
                {p.suggestion && <> Suggested: “{p.suggestion}”.</>}
              </span>
            ))}
          </span>
          <button className="btn ghost sm" style={{ padding: '0 8px', minHeight: 24 }} onClick={() => add([c.text])} aria-label={`Add “${c.text}” to my text`}>
            Add
          </button>
        </div>
      ))}
    </div>
  );
}

export function AskModel({ text, edit, lang }: { text: Text; edit: Edit; lang: LanguageDoc }) {
  const [model, setModel] = useState<{ baseUrl: string; model: string } | null | undefined>(undefined);
  const [prompt, setPrompt] = useState('');
  const talk = useTalks((s) => s.talks[text.id]) ?? NONE;
  const busy = useTalks((s) => !!s.busy[text.id]);
  useEffect(() => {
    api.aiModel().then((m) => setModel(m.baseUrl && m.model ? m : null), () => setModel(null));
  }, []);
  const passage = usePassage(text);
  // with no English typed, the checker's reading stands in
  const english = text.translation.trim() || passage.map((p) => p.rendered).filter(Boolean).join(' ');
  const ask = async (question: string) => {
    if (!question.trim() || busy) return;
    const id = text.id;
    const before = talk.flatMap((t) => (t.answer ? [{ role: 'user' as const, content: t.question }, { role: 'assistant' as const, content: t.answer.reply }] : []));
    setPrompt('');
    setTalk(id, (t) => [...t, { question }]);
    setBusy(id, true);
    // (a conversation started over meanwhile doesn't get this answer)
    const put = (x: Partial<Turn>) => setTalk(id, (t) => t.map((y) => (y.question === question && !y.answer && !y.error ? { ...y, ...x } : y)));
    try {
      put({ answer: await api.aiChat(lang.id, [...before, { role: 'user', content: question }], { body: text.body, translation: text.translation, picks: text.parseChoices, intended: text.intended }) });
    } catch (e) {
      put({ error: e instanceof ApiError ? e.message : String(e) });
    } finally {
      setBusy(id, false);
    }
  };
  return (
    <div className="card stack">
      <div className="row nowrap">
        <Bot style={{ width: 17, color: 'var(--text-3)' }} />
        <h3 className="grow">Ask a model</h3>
        {talk.length > 0 && (
          <button className="btn ghost sm" disabled={busy} onClick={() => setTalk(text.id, () => [])} title="Forget this conversation">
            <RotateCcw /> Start over
          </button>
        )}
      </div>
      <AboutTheEnglish english={english} />
      {model === undefined ? null : model === null ? (
        <p className="hint">
          The two buttons above need no model. To ask questions in your own words, connect one (Ollama or LM Studio on your PC, or any OpenAI-compatible service) under <Link to={`/l/${lang.id}/ai`}>AI &amp; corpus</Link>.
        </p>
      ) : (
        <>
          {talk.map((t, i) => (
            <div key={i} className="stack tight ask-turn">
              <div className="small ask-question">{t.question}</div>
              {t.error && <p className="err">{t.error}</p>}
              {t.answer && (
                <>
                  <div style={{ whiteSpace: 'pre-wrap' }} className="small">
                    {t.answer.reply}
                  </div>
                  {t.answer.cut && <p className="hint">The answer stopped because there was no more room for it.</p>}
                  <CheckedSentences answer={t.answer} lang={lang} edit={edit} />
                  {t.answer.leftOut.length > 0 && <p className="hint">Didn’t fit in the model’s room ({t.answer.room.toLocaleString('en')} tokens), left out: {t.answer.leftOut.join('; ')}.</p>}
                  {t.answer.trace.length > 0 && (
                    <details>
                      <summary className="hint" style={{ cursor: 'pointer' }}>
                        Looked up {t.answer.trace.length} {t.answer.trace.length === 1 ? 'thing' : 'things'}
                      </summary>
                      <div className="stack tight" style={{ marginTop: 6 }}>
                        {t.answer.trace.map((x, k) => (
                          <div key={k} className="hint mono" style={{ whiteSpace: 'pre-wrap', fontSize: '0.75rem' }}>
                            {x.ok ? '✓' : '✗'} {x.tool} {JSON.stringify(x.args)}
                            {'\n'}→ {x.result.slice(0, 400)}
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                </>
              )}
            </div>
          ))}
          {busy && <p className="hint">Thinking with {model.model}… local models can take a minute.</p>}
          <div className="row">
            <button className="btn sm" disabled={busy || !text.translation.trim()} onClick={() => ask(`Translate my English into ${lang.name}.`)}>
              Translate the English
            </button>
            <button className="btn sm" disabled={busy || !text.body.trim()} onClick={() => ask(`Check my ${lang.name} text: explain each warning, and say how to put it right.`)}>
              Check my text
            </button>
          </div>
          <div className="row nowrap">
            <input
              className="input sm grow"
              value={prompt}
              aria-label="Your question"
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && ask(prompt)}
              placeholder={talk.length ? 'Ask on…' : 'Ask about this text, e.g. “Could I use a participle here?”'}
            />
            <button className="btn sm primary icon" aria-label="Send" disabled={busy || !prompt.trim()} onClick={() => ask(prompt)}>
              <Send />
            </button>
          </div>
          <p className="hint">This text, its warnings and parts of your grammar and dictionary go to the model at {hostOf(model.baseUrl)}.</p>
        </>
      )}
    </div>
  );
}
