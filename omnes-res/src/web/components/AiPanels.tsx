import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, BadgeCheck, Bot, CheckCircle2, Send, Undo2 } from 'lucide-react';
import { checkCorpusText, checkSentence, corpusLines, grammarHash, type LanguageDoc, type SentenceIssue, type SentenceType, type Text } from '../../engine';
import { api, ApiError } from '../api';
import { toast, update, useLang } from '../store';
import { useDebounced } from './ui';

export const SENTENCE_TYPES: { value: SentenceType; label: string }[] = [
  { value: 'narration', label: 'Narration' },
  { value: 'description', label: 'Description' },
  { value: 'dialogue', label: 'Dialogue' },
  { value: 'question', label: 'Question' },
  { value: 'command', label: 'Command' },
  { value: 'other', label: 'Other' },
];

type Edit = (fn: (t: Text) => void, key?: string) => void;

export function sentences(body: string): string[] {
  return body
    .split(/\n+/)
    .flatMap((l) => l.match(/[^.!?…]+[.!?…]*["”’)]*/g) ?? [])
    .map((s) => s.trim())
    .filter((s) => /\p{L}/u.test(s));
}

const setMark = (key: string, v: 'ok' | 'wrong' | undefined) =>
  update((d) => {
    d.meaningMarks ??= {};
    if (v) d.meaningMarks[key] = v;
    else delete d.meaningMarks[key];
  });

/** Buttons on a meaning flag. The choice is kept for that verb and noun everywhere. */
function MeaningMark({ m }: { m: NonNullable<SentenceIssue['meaning']> }) {
  const btn = { padding: '0 8px', minHeight: 24 };
  if (m.marked === 'wrong')
    return (
      <button className="btn sm ghost" style={btn} onClick={() => setMark(m.key, undefined)} title="Remove your mark">
        Undo mark
      </button>
    );
  return (
    <span className="row" style={{ display: 'inline-flex', gap: 4 }}>
      <button className="btn sm" style={btn} onClick={() => setMark(m.key, 'ok')} title="Stop flagging this pairing (everywhere)">
        That’s what I meant
      </button>
      <button className="btn sm ghost" style={btn} onClick={() => setMark(m.key, 'wrong')} title="Keep it flagged as a mistake">
        It’s a mistake
      </button>
    </span>
  );
}

/** Live grammar check of the text: unknown words, word order, agreement. */
export function SentenceIssues({ text, edit }: { text: Text; edit: Edit }) {
  const lang = useLang();
  const body = useDebounced(text.body, 300);
  const results = useMemo(() => sentences(body).map((s) => ({ s, r: checkSentence(lang, s, text.parseChoices?.[s]) })), [lang, body, text.parseChoices]);
  const problems = results.flatMap(({ s, r }) => r.issues.filter((i) => !i.message.includes('isn’t in the dictionary')).map((i) => ({ s, r, i })));
  if (!body.trim()) return null;
  return (
    <div className="stack tight">
      <span className="label">Grammar check</span>
      {problems.length === 0 ? (
        <span className="small row" style={{ gap: 6 }}>
          <CheckCircle2 style={{ width: 15, color: 'var(--ok)' }} /> No word-order, agreement or meaning problems found.
        </span>
      ) : (
        problems.map(({ s, r, i }, k) => {
          const tok = i.token >= 0 ? r.tokens[i.token]?.text : undefined;
          return (
            <div key={k} className="small" style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
              <AlertTriangle style={{ width: 15, flex: 'none', marginTop: 2, color: i.severity === 'error' ? 'var(--bad)' : i.severity === 'note' ? 'var(--text-3)' : 'var(--warn, #b7791f)' }} />
              <span>
                <span className="lang muted">{s}</span> — {i.message}{' '}
                {i.suggestion && tok && (
                  <button
                    className="btn sm"
                    style={{ padding: '0 8px', minHeight: 24 }}
                    onClick={() =>
                      edit((t) => {
                        const re = new RegExp(`(^|[^\\p{L}])${tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[^\\p{L}])`, 'u');
                        const sug = tok[0] === tok[0].toUpperCase() ? i.suggestion![0].toUpperCase() + i.suggestion!.slice(1) : i.suggestion!;
                        t.body = t.body.replace(re, (_m, pre) => pre + sug);
                      })
                    }
                  >
                    Use “{i.suggestion}”
                  </button>
                )}
                {i.meaning && <MeaningMark m={i.meaning} />}
              </span>
            </div>
          );
        })
      )}
    </div>
  );
}

/** Status, type and tags that make a text part of the training corpus. */
export function CorpusControls({ text, edit }: { text: Text; edit: Edit }) {
  const lang = useLang();
  const approved = text.status === 'approved' && text.approved;
  const check = useMemo(() => (approved ? checkCorpusText(lang, text) : null), [lang, text, approved]);
  const current = useMemo(() => (approved ? corpusLines(lang, text).map((l) => l.conlang).join('\n') : ''), [lang, text, approved]);
  const edited = approved && current !== text.approved!.lines.map((l) => l.conlang).join('\n');
  const approve = () =>
    edit((t) => {
      t.status = 'approved';
      t.source ??= 'author';
      t.approved = { at: Date.now(), lines: corpusLines(lang, t), grammarHash: grammarHash(lang) };
    });
  return (
    <div className="stack tight">
      <span className="label">Training corpus</span>
      <div className="row">
        {approved ? (
          <>
            <span className="chip ok">
              <BadgeCheck /> Approved · {text.approved!.lines.length} {text.approved!.lines.length === 1 ? 'line' : 'lines'}
            </span>
            {(edited || (check?.staleLines.length ?? 0) > 0) && (
              <button className="btn sm" onClick={approve}>
                Approve again
              </button>
            )}
            <button className="btn ghost sm" onClick={() => edit((t) => void (t.status = 'draft'))}>
              <Undo2 /> Back to draft
            </button>
          </>
        ) : (
          <button className="btn sm" onClick={approve} disabled={!text.body.trim() || !text.translation.trim()} title={!text.translation.trim() ? 'Add a translation first' : undefined}>
            <BadgeCheck /> Approve for the corpus
          </button>
        )}
        <select className="input sm" style={{ width: 'auto' }} value={text.genre ?? ''} onChange={(e) => edit((t) => void (t.genre = (e.target.value || undefined) as SentenceType | undefined))} aria-label="Kind of text">
          <option value="">Kind of text…</option>
          {SENTENCE_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
        <select className="input sm" style={{ width: 'auto' }} value={text.source ?? 'author'} onChange={(e) => edit((t) => void (t.source = e.target.value as Text['source']))} aria-label="Written by">
          <option value="author">Written by me</option>
          <option value="ai">Drafted by AI, checked by me</option>
          <option value="generated">Generated</option>
        </select>
      </div>
      {lang.tags.length > 0 && (
        <div className="chips">
          {lang.tags.map((tg) => {
            const on = text.tagIds?.includes(tg.id);
            return (
              <button
                key={tg.id}
                className={'chip' + (on ? ' on' : '')}
                onClick={() => edit((t) => void (t.tagIds = on ? (t.tagIds ?? []).filter((x) => x !== tg.id) : [...(t.tagIds ?? []), tg.id]))}
              >
                <span className="tag-dot" style={{ background: tg.color }} /> {tg.name}
              </button>
            );
          })}
        </div>
      )}
      {approved && edited && <p className="hint">The text changed since you approved it. The corpus still has the approved version until you approve again.</p>}
      {approved && !edited && (check?.staleLines.length ?? 0) > 0 && (
        <p className="hint">The grammar changed since approval and {check!.staleLines.length} line(s) now read differently. Check them, then approve again.</p>
      )}
      {!approved && <p className="hint">Approved texts (with their translation) become training data for a model, and examples it sees when helping you.</p>}
    </div>
  );
}

/** Ask the configured model (LM Studio, Claude…) for a translation; it uses the dictionary and grammar tools. */
export function AskModel({ text, edit, lang }: { text: Text; edit: Edit; lang: LanguageDoc }) {
  const [model, setModel] = useState<{ baseUrl: string; model: string } | null | undefined>(undefined);
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ reply: string; trace: { tool: string; args: unknown; result: string; ok: boolean }[] } | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    api.aiModel().then((m) => setModel(m.baseUrl && m.model ? m : null), () => setModel(null));
  }, []);
  const lines = res ? res.reply.split('\n').filter((l) => l.trim().startsWith('»')).map((l) => l.replace(/^\s*»\s*/, '').trim()) : [];
  const ask = async (content: string) => {
    if (!content.trim()) return;
    setBusy(true);
    setErr('');
    setRes(null);
    try {
      setRes(await api.aiChat(lang.id, [{ role: 'user', content }]));
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card stack">
      <div className="row">
        <Bot style={{ width: 17, color: 'var(--text-3)' }} />
        <h3>Ask a model</h3>
      </div>
      {model === undefined ? null : model === null ? (
        <p className="hint">
          Connect a model (LM Studio on your PC, or any OpenAI-compatible service) under <Link to={`/l/${lang.id}/ai`}>AI &amp; corpus</Link>. It looks words up and builds and checks sentences
          with your grammar, so it never makes up forms.
        </p>
      ) : (
        <>
          <div className="row">
            <button className="btn sm" disabled={busy || !text.translation.trim()} onClick={() => ask(`Translate into ${lang.name}:\n${text.translation}`)}>
              Translate the English
            </button>
            <button className="btn sm" disabled={busy || !text.body.trim()} onClick={() => ask(`Check this ${lang.name} text, fix any grammar mistakes, and translate it into English:\n${text.body}`)}>
              Check my text
            </button>
          </div>
          <div className="row nowrap">
            <input className="input sm grow" value={prompt} onChange={(e) => setPrompt(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && ask(prompt)} placeholder={`Or ask anything, e.g. “How do I say ‘the singers will see the temple’?”`} />
            <button className="btn sm primary icon" aria-label="Send" disabled={busy || !prompt.trim()} onClick={() => ask(prompt)}>
              <Send />
            </button>
          </div>
          {busy && <p className="hint">Thinking with {model.model}… local models can take a minute.</p>}
          {err && <p className="err">{err}</p>}
          {res && (
            <div className="stack tight">
              <div style={{ whiteSpace: 'pre-wrap' }} className="small">
                {res.reply}
              </div>
              {lines.length > 0 && (
                <div className="row">
                  <button
                    className="btn sm"
                    onClick={() => {
                      edit((t) => {
                        t.body = (t.body.trim() ? t.body.trimEnd() + '\n' : '') + lines.join(' ');
                        t.source = t.source === 'author' && t.body !== lines.join(' ') ? t.source : 'ai';
                      });
                      toast('Added to your text — check it before approving');
                    }}
                  >
                    Add {lines.length === 1 ? 'the sentence' : `${lines.length} sentences`} to my text
                  </button>
                </div>
              )}
              {res.trace.length > 0 && (
                <details>
                  <summary className="hint" style={{ cursor: 'pointer' }}>
                    {res.trace.length} tool {res.trace.length === 1 ? 'call' : 'calls'}
                  </summary>
                  <div className="stack tight" style={{ marginTop: 6 }}>
                    {res.trace.map((t, i) => (
                      <div key={i} className="hint mono" style={{ whiteSpace: 'pre-wrap', fontSize: '0.75rem' }}>
                        {t.ok ? '✓' : '✗'} {t.tool} {JSON.stringify(t.args)}
                        {'\n'}→ {t.result.slice(0, 400)}
                      </div>
                    ))}
                  </div>
                </details>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
