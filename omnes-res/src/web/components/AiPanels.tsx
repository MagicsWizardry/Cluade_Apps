import { useMemo } from 'react';
import { AlertTriangle, BadgeCheck, CheckCircle2, Undo2 } from 'lucide-react';
import { checkCorpusText, corpusLines, grammarHash, type SentenceIssue, type SentenceType, type Text } from '../../engine';
import { update, useEngineLang } from '../store';
import { usePassage } from './EnglishAssist';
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
  const passage = usePassage(text);
  const problems = passage.flatMap(({ conlang: s, result: r }) => r.issues.filter((i) => !i.message.includes('isn’t in the dictionary')).map((i) => ({ s, r, i })));
  if (!text.body.trim()) return null;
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
              <AlertTriangle style={{ width: 15, flex: 'none', marginTop: 2, color: i.severity === 'error' ? 'var(--bad)' : i.severity === 'note' ? 'var(--text-3)' : 'var(--warn)' }} />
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
  const lang = useEngineLang();
  const approved = text.status === 'approved' && text.approved;
  const settled = useDebounced(text, 300);
  const check = useMemo(() => (approved ? checkCorpusText(lang, settled) : null), [lang, settled, approved]);
  const current = useMemo(() => (approved ? corpusLines(lang, settled).map((l) => l.conlang).join('\n') : ''), [lang, settled, approved]);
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
