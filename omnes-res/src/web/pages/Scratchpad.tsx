import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Copy, Plus, ScrollText, Trash2, Search, Table2, X } from 'lucide-react';
import { PTCP, effectiveLemma, glossLines, glossText, lemmaContext, passageReadings, pickReading, primaryGloss, readingLabel, searchDictionary, spell, uid, type GlossToken, type LanguageDoc } from '../../engine';
import { ParadigmTable } from '../components/Paradigm';
import { toast, update, useEngineLang, useLang, useStore } from '../store';
import { confirmDialog, Empty, TextInput, useDebounced } from '../components/ui';
import { insertText, ScriptText } from '../components/lang';
import { AskModel } from '../components/AskModel';
import { CorpusControls, SentenceIssues } from '../components/AiPanels';
import { StructureView, UnderlineBar } from '../components/Structure';
import { QuickAdd } from '../components/QuickAdd';
import { ConlangSuggestion, EnglishCheck, markedCount, TranslationField, useConlangSuggestion, usePassage } from '../components/EnglishAssist';

interface Row {
  tokens: { tok: GlossToken; index: number }[];
}

function lineToRows(lang: LanguageDoc, body: string): Row[] {
  let index = 0;
  return body.split('\n').map((line) => ({
    tokens: glossText(lang, line)
      .filter((t) => t.text)
      .map((tok) => ({ tok, index: index++ })),
  }));
}

function plainGloss(lang: LanguageDoc, rows: Row[], readingAt: (tok: GlossToken, index: number) => number): string {
  const byId = new Map(lang.words.map((w) => [w.id, w]));
  return rows
    .filter((r) => r.tokens.length)
    .map((r) => {
      const cols = r.tokens.map(({ tok, index }) => {
        const reading = tok.readings[readingAt(tok, index)];
        const l = glossLines(lang, tok, reading, reading ? byId.get(reading.wordId) : undefined);
        return [tok.text + tok.trail.trim(), l.morphs, l.gloss];
      });
      const widths = cols.map((c) => Math.max(...c.map((x) => [...x].length)) + 2);
      return [0, 1, 2].map((li) => cols.map((c, i) => c[li].padEnd(widths[i])).join('').trimEnd()).join('\n');
    })
    .join('\n\n');
}

/** A word's forms table, shown beside the text so its endings can be checked without leaving the page. */
function FormsPreview({ lang, wordId, onClose }: { lang: LanguageDoc; wordId: string; onClose: () => void }) {
  const ctx = useMemo(() => lemmaContext(lang), [lang]);
  const prefs = useStore((s) => s.prefs);
  const w = ctx.byId.get(wordId);
  if (!w) return null;
  const dictId = wordId.split(PTCP)[0];
  return (
    <div className="card stack forms-preview" aria-label="Forms preview">
      <div className="row nowrap">
        <div className="grow">
          <h3>
            <span className="lang">{spell(effectiveLemma(w, ctx), lang.orthography)}</span> <span className="muted" style={{ fontWeight: 400 }}>“{primaryGloss(w)}”</span>
          </h3>
          <Link className="small" to={`/l/${lang.id}/dictionary/${dictId}`}>
            Open in dictionary
          </Link>
        </div>
        <button className="btn ghost icon" aria-label="Close forms" onClick={onClose}>
          <X />
        </button>
      </div>
      <div className="scroll-x">
        <ParadigmTable lang={lang} word={w} showIpa={false} checkPhonology={false} hideBlank={prefs.hideBlank} />
      </div>
    </div>
  );
}

const NO_TEXT = { id: '', title: '', body: '', translation: '', updated: 0 };

export default function Scratchpad() {
  // the checker's copy of the language stays the same while a text is typed; the texts come from the live one
  const lang = useEngineLang();
  const texts = useLang().texts;
  const { textId } = useParams();
  const nav = useNavigate();
  const prefs = useStore((s) => s.prefs);
  const setPrefs = useStore((s) => s.setPrefs);
  const text = texts.find((t) => t.id === textId) ?? (textId ? undefined : texts[0]);
  const [adding, setAdding] = useState<{ ipa: string } | null>(null);
  const [lookup, setLookup] = useState('');
  const [preview, setPreview] = useState<string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const body = useDebounced(text?.body ?? '', 150);
  const rows = useMemo(() => (text ? lineToRows(lang, body) : []), [lang, body, text?.id]);
  const byId = useMemo(() => new Map(lang.words.map((w) => [w.id, w])), [lang.words]);
  const script = lang.scripts.find((s) => s.id === prefs.glossScriptId);
  const unknown = rows.flatMap((r) => r.tokens.filter((t) => t.tok.readings.length === 0));
  const passage = usePassage(text ?? NO_TEXT, 150);
  const structures = passage.slice(0, 40).map((p) => ({ s: p.conlang, r: p.result }));
  // the menus under the gloss show the reading the checker used, and picking one there is the same pick as "could also be"
  const placed = useMemo(() => passageReadings(passage, rows.flatMap((r) => r.tokens.map((t) => t.tok))), [passage, rows]);
  const readingAt = (tok: GlossToken, index: number) => Math.min(placed[index]?.reading ?? 0, Math.max(0, tok.readings.length - 1));
  const suggestion = useConlangSuggestion(text ?? NO_TEXT);
  const [onlyMarked, setOnlyMarked] = useState(false);
  const shownTexts = onlyMarked ? texts.filter((t) => markedCount(t) > 0 || t.id === text?.id) : texts;
  const lookupHits = useMemo(() => (lookup.trim() ? searchDictionary(lang, { query: lookup, direction: 'english' }).slice(0, 8) : []), [lang, lookup]);

  const editText = (fn: (t: NonNullable<typeof text>) => void, key?: string) =>
    update((d) => {
      const t = d.texts.find((x) => x.id === text!.id);
      if (t) {
        fn(t);
        t.updated = Date.now();
      }
    }, key);

  const pick = (sentence: string, at: number, option: number) =>
    editText((t) => {
      t.parseChoices = { ...(t.parseChoices ?? {}), [sentence]: pickReading(t.parseChoices?.[sentence], at, option) };
    });

  const newText = () => {
    const id = uid('txt_');
    update((d) => void d.texts.unshift({ id, title: 'Untitled', body: '', translation: '', updated: Date.now() }));
    nav(`/l/${lang.id}/scratchpad/${id}`);
  };

  return (
    <div className="content wide">
      <div className="page-head">
        <div>
          <h1>Translation</h1>
          <p className="muted">Type in your language: each word is looked up in the dictionary and glossed through your grammar.</p>
        </div>
        <div className="row">
          <select className="input sm" style={{ width: 'auto' }} value={text?.id ?? ''} onChange={(e) => nav(`/l/${lang.id}/scratchpad/${e.target.value}`)} aria-label="Text">
            {shownTexts.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title || 'Untitled'}
                {markedCount(t) ? ` · ${markedCount(t)} marked as intended` : ''}
              </option>
            ))}
          </select>
          <label className="check small" title="List only texts with English differences marked as intended">
            <input type="checkbox" checked={onlyMarked} onChange={(e) => setOnlyMarked(e.target.checked)} /> Marked as intended
          </label>
          <button className="btn primary sm" onClick={newText}>
            <Plus /> New text
          </button>
        </div>
      </div>
      {!text ? (
        <div className="card">
          <Empty icon={<ScrollText />} title="No texts yet">
            <button className="btn primary" onClick={newText}>
              <Plus /> Start translating
            </button>
          </Empty>
        </div>
      ) : (
        <div className="split scratch">
            <div className="card stack">
              <div className="row nowrap">
                <div className="grow">
                  <TextInput value={text.title} onChange={(v) => editText((t) => void (t.title = v))} ariaLabel="Title" />
                </div>
                <button
                  className="btn ghost icon"
                  aria-label="Delete text"
                  onClick={async () => {
                    if (await confirmDialog('Delete this text?', { danger: true, ok: 'Delete' })) {
                      update((d) => void (d.texts = d.texts.filter((t) => t.id !== text.id)));
                      nav(`/l/${lang.id}/scratchpad`);
                    }
                  }}
                >
                  <Trash2 />
                </button>
              </div>
              <div className="field">
                <label>{lang.name}</label>
                <textarea
                  ref={area}
                  className="input lang"
                  style={{ minHeight: 120, fontSize: '1.1rem' }}
                  value={text.body}
                  spellCheck={false}
                  placeholder={suggestion?.text || 'Type a sentence…'}
                  onChange={(e) => editText((t) => void (t.body = e.target.value), 'body' + text.id)}
                />
                <ConlangSuggestion text={text} edit={editText} />
              </div>
              <TranslationField text={text} edit={editText} />
              <SentenceIssues text={text} edit={editText} />
              <EnglishCheck text={text} edit={editText} />
              <CorpusControls text={text} edit={editText} />
            </div>
          <div className="gloss-col"><div className="card stack sticky-col">
            <div className="card-head">
              <h2>Interlinear gloss</h2>
              <div className="row">
                <label className="check small">
                  <input type="checkbox" checked={prefs.showIpaInGloss} onChange={(e) => setPrefs({ showIpaInGloss: e.target.checked })} /> IPA
                </label>
                {lang.scripts.length > 0 && (
                  <select className="input sm" style={{ width: 'auto' }} value={prefs.glossScriptId} onChange={(e) => setPrefs({ glossScriptId: e.target.value })} aria-label="Script">
                    <option value="">No script</option>
                    {lang.scripts.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  className="btn sm"
                  onClick={async () => {
                    await navigator.clipboard.writeText(plainGloss(lang, rows, readingAt) + (text.translation ? `\n‘${text.translation}’` : ''));
                    toast('Gloss copied as text');
                  }}
                >
                  <Copy /> Copy
                </button>
              </div>
            </div>
            {unknown.length > 0 && (
              <div className="banner bad">
                {unknown.length} unknown {unknown.length === 1 ? 'word' : 'words'} — tap one to add it.
              </div>
            )}
            {rows.every((r) => r.tokens.length === 0) && <p className="hint">The gloss appears here as you type.</p>}
            {rows.map((r, ri) =>
              r.tokens.length === 0 ? null : (
                <div key={ri} className="stack tight" style={{ paddingBottom: 12, borderBottom: '1px solid var(--line)' }}>
                  {script && (
                    <div className="scroll-x">
                      <ScriptText script={script} text={r.tokens.map((t) => t.tok.text).join(' ')} lang={lang} size={34} />
                    </div>
                  )}
                  <div className="interlinear">
                    {r.tokens.map(({ tok, index }) => {
                      const ci = readingAt(tok, index);
                      const at = placed[index];
                      const reading = tok.readings[ci];
                      const word = reading ? byId.get(reading.wordId) : undefined;
                      const l = glossLines(lang, tok, reading, word);
                      const cls = 'il-word' + (!reading ? ' unknown' : tok.readings.length > 1 ? ' ambiguous' : '');
                      return (
                        <div key={index} className={cls}>
                          {reading ? (
                            <button
                              className="w"
                              style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', textAlign: 'left', color: 'inherit', font: 'inherit', fontWeight: 600 }}
                              onClick={() => setPreview(reading.wordId)}
                              title={`${readingLabel(lang, reading)} · show its forms`}
                            >
                              {tok.clitic === 'before' ? '-' + tok.text : tok.clitic === 'after' ? tok.text + '-' : tok.text}
                              <span className="faint" style={{ fontWeight: 400 }}>
                                {tok.trail.trim()}
                              </span>
                            </button>
                          ) : (
                            <button className="w" style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', textAlign: 'left', color: 'var(--bad)' }} onClick={() => setAdding({ ipa: tok.ipa })} title="Add this word">
                              {tok.text}
                            </button>
                          )}
                          <span className="m">{l.morphs}</span>
                          <span className="g">{l.gloss}</span>
                          {prefs.showIpaInGloss && <span className="p">/{l.ipa}/</span>}
                          {tok.readings.length > 1 && at && (
                            <select
                              className="input sm"
                              style={{ height: 24, fontSize: '0.75rem', padding: '0 4px', width: 'auto' }}
                              value={ci}
                              onChange={(e) => pick(passage[at.sentence].conlang, -(at.token + 1), Number(e.target.value))}
                              aria-label="Choose reading"
                            >
                              {tok.readings.map((rd, i) => (
                                <option key={i} value={i}>
                                  {byId.get(rd.wordId)?.meanings[0]?.gloss} · {readingLabel(lang, rd)}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ),
            )}
            {text.translation && <p style={{ fontStyle: 'italic' }}>‘{text.translation}’</p>}
          {structures.length > 0 && (
            <div className="stack" style={{ borderTop: '1px solid var(--line)', paddingTop: 12 }}>
              <div className="card-head">
                <div>
                  <h2>Sentence structure</h2>
                  <p className="hint">How the checker reads each sentence: arcs point from a word to the word it belongs to.</p>
                </div>
              </div>
              <UnderlineBar lang={lang} />
              {structures.map(({ s, r }, k) => (
                <StructureView
                  key={k + s}
                  lang={lang}
                  result={r}
                  onChoose={(clause, option) => pick(s, clause, option)}
                />
              ))}
            </div>
          )}
          </div></div>
            <div className="stack scratch-rest">
            {preview && <FormsPreview lang={lang} wordId={preview} onClose={() => setPreview(null)} />}
            <div className="card stack">
              <div className="row">
                <Search style={{ width: 16, color: 'var(--text-3)' }} />
                <h3>Find a word in English</h3>
              </div>
              <input className="input" value={lookup} onChange={(e) => setLookup(e.target.value)} placeholder="e.g. river" />
              {lookupHits.map((h) => (
                <div key={h.entry.word.id} className="word-row" style={{ padding: '6px 4px' }} onMouseDown={(e) => e.preventDefault()} onClick={() => {
                  if (!insertText(h.entry.spelling + ' ', area.current)) editText((t) => void (t.body += (t.body && !t.body.endsWith(' ') ? ' ' : '') + h.entry.spelling));
                }}>
                  <span className="head">{h.entry.spelling}</span>
                  <span className="gloss">{h.entry.word.meanings.map((m) => m.gloss).join('; ')}</span>
                  <span className="hint">insert</span>
                  <button
                    className="btn ghost icon sm"
                    aria-label={`Forms of ${h.entry.spelling}`}
                    title="Show its forms"
                    onClick={(e) => {
                      e.stopPropagation();
                      setPreview(h.entry.word.id);
                    }}
                  >
                    <Table2 />
                  </button>
                </div>
              ))}
              {lookup && lookupHits.length === 0 && <p className="hint">No word for “{lookup}” yet.</p>}
            </div>
            <AskModel text={text} edit={editText} lang={lang} />
            </div>
        </div>
      )}
      {adding && <QuickAdd items={[{ ipa: adding.ipa }]} onClose={() => setAdding(null)} />}
    </div>
  );
}
