import { useMemo, useState } from 'react';
import { AlertTriangle, Check, Languages, Undo2 } from 'lucide-react';
import { buildPassage, checkEnglish, checkPassage, intentionKey, sentenceSpans, type EnglishDifferences, type EnglishIssue, type PassageSentence, type Text } from '../../engine';
import { useEngineLang } from '../store';
import { useDebounced } from './ui';

type Edit = (fn: (t: Text) => void, key?: string) => void;

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export interface EnglishPair {
  conlang: string;
  english?: { start: number; end: number; text: string };
  rendered: string;
  leftOut: string[];
  issues: EnglishIssue[];
}

/** The text's sentences as the checker reads them: one reading of each, for every panel of the page. */
export function usePassage(text: Text, ms = 300): PassageSentence[] {
  const lang = useEngineLang();
  const body = useDebounced(text.body, ms);
  const tr = useDebounced(text.translation, ms);
  // (the picks are per sentence; the text itself is a new object at every letter)
  const picks = text.parseChoices;
  return useMemo(() => checkPassage(lang, body, tr, picks), [lang, body, tr, picks]);
}

/** Each sentence with its English (when the counts match), the checker's reading and what differs. */
export function useEnglishPairs(text: Text): EnglishPair[] {
  const lang = useEngineLang();
  const passage = usePassage(text);
  return useMemo(() => passage.map((p) => ({ conlang: p.conlang, english: p.english, rendered: p.rendered, leftOut: p.leftOut, issues: p.english ? checkEnglish(lang, p.result, p.english.text) : [] })), [lang, passage]);
}

/** The free-translation field with the checker's reading faded in, and the conlang suggested from English. */
export function TranslationField({ text, edit }: { text: Text; edit: Edit }) {
  const pairs = useEnglishPairs(text);
  const empty = !text.translation.trim();
  const reading = pairs.map((p) => p.rendered).filter(Boolean).join(' ');
  return (
    <div className="field">
      <label>Free translation</label>
      <textarea
        className="input"
        value={text.translation}
        onChange={(e) => edit((t) => void (t.translation = e.target.value), 'tr' + text.id)}
        placeholder={reading || 'What it means'}
        aria-label="Free translation"
      />
      {empty && reading && (
        <button className="ghost-line" onClick={() => edit((t) => void (t.translation = reading))} title="Use the checker’s reading as the translation">
          <Languages /> <span>{reading}</span> <span className="use">Use</span>
        </button>
      )}
      {!empty &&
        pairs.map((p, i) =>
          p.english && p.rendered && norm(p.rendered) !== norm(p.english.text) ? (
            <button
              key={i}
              className="ghost-line"
              title="Replace this sentence of your English with the checker’s reading"
              onClick={() =>
                edit((t) => {
                  const spans = sentenceSpans(t.translation);
                  const s = spans[i];
                  if (s) t.translation = t.translation.slice(0, s.start) + p.rendered + t.translation.slice(s.end);
                })
              }
            >
              <span className="muted">{p.english.text}</span> → <span>{p.rendered}</span> <span className="use">Use</span>
            </button>
          ) : null,
        )}
      {pairs.map((p, i) =>
        p.leftOut.length ? (
          <span key={'left' + i} className="hint">
            The reading “{p.rendered}” leaves out: {p.leftOut.map((w, k) => <span key={k}>{k ? ', ' : ''}<b className="lang">{w}</b></span>)}.
          </span>
        ) : null,
      )}
    </div>
  );
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();

/** A conlang sentence built from the English, shown when the English is filled and the conlang isn't. */
export function useConlangSuggestion(text: Text): { text: string; missing: string[]; notes: string[]; differences: { sentence: string; readBack: string; d: EnglishDifferences }[] } | null {
  const lang = useEngineLang();
  const tr = useDebounced(text.translation, 300);
  const hasBody = !!text.body.trim();
  return useMemo(() => {
    if (hasBody || !tr.trim()) return null;
    const from = buildPassage(lang, tr);
    const built = from.map((x) => x.built);
    const out = built.map((b) => b.text).filter(Boolean).join(' ');
    const missing = [...new Set(built.flatMap((b) => b.missing))];
    // nothing built: still say what's missing and why, rather than nothing at all
    if (!out && !missing.length) return null;
    const differences = built.flatMap((b, i) => (b.differences && b.readBack ? [{ sentence: from[i].text, readBack: b.readBack, d: b.differences }] : []));
    return { text: out, missing, notes: [...new Set(built.flatMap((b) => b.notes ?? []))], differences };
  }, [lang, tr, hasBody]);
}

export function ConlangSuggestion({ text, edit }: { text: Text; edit: Edit }) {
  const lang = useEngineLang();
  const s = useConlangSuggestion(text);
  if (!s) return null;
  return (
    <div className="stack tight">
      {s.text ? (
        <button className="ghost-line lang" onClick={() => edit((t) => void (t.body = s.text))} title="Use this as the text">
          <Languages /> <span>{s.text}</span> <span className="use">Use</span>
        </button>
      ) : (
        <span className="hint">Nothing could be built from this English yet.</span>
      )}
      {/* read back: shown only when it lost or changed something */}
      {s.differences.map((x) => (
        <span key={x.sentence} className="hint" style={{ color: 'var(--warn)' }}>
          Reads back as “{x.readBack}”
          {x.d.lost.length > 0 && <> · lost: {x.d.lost.map((w) => `“${w}”`).join(', ')}</>}
          {x.d.changed.length > 0 && <> · changed: {x.d.changed.map(([a, b]) => `“${a}” → “${b}”`).join(', ')}</>}
          {x.d.added.length > 0 && <> · added: {x.d.added.map((w) => `“${w}”`).join(', ')}</>}
        </span>
      ))}
      {s.notes.map((n) => (
        <span key={n} className="hint">
          {n}
        </span>
      ))}
      {s.missing.length > 0 && (
        <span className="hint">
          No {lang.name} word yet for: {s.missing.map((m) => `“${m}”`).join(', ')}.
        </span>
      )}
    </div>
  );
}

/** Where the English and the checker's reading differ in meaning, with a way to mark a difference as intended. */
export function EnglishCheck({ text, edit }: { text: Text; edit: Edit }) {
  const pairs = useEnglishPairs(text);
  const [showMarked, setShowMarked] = useState(false);
  const intended = new Set(text.intended ?? []);
  const rows = pairs.flatMap((p) => p.issues.map((i) => ({ p, i, key: intentionKey(p.conlang, p.english!.text, i.code) })));
  const open = rows.filter((r) => !intended.has(r.key));
  const marked = rows.filter((r) => intended.has(r.key));
  if (!text.body.trim() || !text.translation.trim()) return null;
  const counts = sentenceSpans(text.body).length !== sentenceSpans(text.translation).length;
  return (
    <div className="stack tight">
      <span className="label">English check</span>
      {counts ? (
        <span className="hint">Your English has a different number of sentences, so it isn’t checked sentence by sentence.</span>
      ) : open.length === 0 ? (
        <span className="small row" style={{ gap: 6 }}>
          <Check style={{ width: 15, color: 'var(--ok)' }} /> Your English means what the sentence says.
        </span>
      ) : (
        open.map(({ p, i, key }) => (
          <div key={key} className="small" style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
            <AlertTriangle style={{ width: 15, flex: 'none', marginTop: 2, color: 'var(--warn)' }} />
            <span>
              <span className="lang muted">{p.conlang}</span> — {cap(i.message)}{' '}
              <button className="btn sm" style={{ padding: '0 8px', minHeight: 24 }} onClick={() => edit((t) => void (t.intended = [...(t.intended ?? []).filter((k) => k !== key), key]))}>
                Mark as intended
              </button>
            </span>
          </div>
        ))
      )}
      {marked.length > 0 && (
        <button className="btn ghost sm" style={{ alignSelf: 'flex-start' }} onClick={() => setShowMarked((v) => !v)}>
          {marked.length} marked as intended {showMarked ? '▴' : '▾'}
        </button>
      )}
      {showMarked &&
        marked.map(({ p, i, key }) => (
          <div key={key} className="small faint" style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
            <Check style={{ width: 15, flex: 'none', marginTop: 2 }} />
            <span>
              <span className="lang">{p.conlang}</span> — {i.message}{' '}
              <button className="btn ghost sm" style={{ padding: '0 8px', minHeight: 24 }} onClick={() => edit((t) => void (t.intended = (t.intended ?? []).filter((k) => k !== key)))}>
                <Undo2 /> Unmark
              </button>
            </span>
          </div>
        ))}
    </div>
  );
}

/** How many marks in a text still apply: a mark lapses when its sentence or its English changes. */
export function markedCount(text: Text): number {
  if (!text.intended?.length) return 0;
  const cs = sentenceSpans(text.body);
  const es = sentenceSpans(text.translation);
  if (cs.length !== es.length) return 0;
  const live = new Set(cs.map((c, i) => `${c.text}\u0001${es[i].text}\u0001`));
  return text.intended.filter((k) => live.has(k.slice(0, k.lastIndexOf('\u0001') + 1))).length;
}
