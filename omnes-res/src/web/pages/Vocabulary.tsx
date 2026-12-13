import { useMemo, useState } from 'react';
import { Check, FileUp, Plus, RotateCcw, Save, Trash2, X } from 'lucide-react';
import { CORE_LISTS, coreCoverage, coreGloss, findGaps, uid, type GapWord, type LanguageDoc } from '../../engine';
import { toast, update, useLang } from '../store';
import { Empty, Seg, pickFile, useDebounced } from '../components/ui';
import { QuickAdd, type QuickAddItem } from '../components/QuickAdd';

type Tab = 'text' | 'core' | 'ignored';
type CoreKey = keyof typeof CORE_LISTS;

/** Find the part of speech in this language matching an English guess like "verb". */
function posFor(lang: LanguageDoc, guess: string): string | undefined {
  if (!guess) return undefined;
  const g = guess.slice(0, 3).toLowerCase();
  return lang.grammar.partsOfSpeech.find((p) => p.name.toLowerCase().startsWith(g) || p.abbr.toLowerCase().startsWith(g))?.id;
}

const ignore = (word: string) =>
  update((d) => {
    d.vocab ??= { ignored: [], sources: [] };
    const w = word.toLowerCase();
    if (!d.vocab.ignored.includes(w)) d.vocab.ignored.push(w);
  });

const unignore = (word: string) =>
  update((d) => {
    if (d.vocab) d.vocab.ignored = d.vocab.ignored.filter((x) => x !== word);
  });

/** The example sentence with the word's forms in bold. */
function Example({ text, forms }: { text: string; forms: string[] }) {
  const re = new RegExp(`\\b(${forms.map((f) => f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`, 'g');
  const parts = text.split(re);
  return (
    <span className="small muted">
      {parts.map((p, i) => (forms.includes(p) ? <b key={i}>{p}</b> : p))}
    </span>
  );
}

function GapRow({ w, onAdd }: { w: GapWord; onAdd: (w: GapWord) => void }) {
  return (
    <div className="gap-row">
      <div className="grow stack tight">
        <div className="row">
          <b>{w.base}</b>
          {w.forms.some((f) => f.toLowerCase() !== w.base.toLowerCase()) && <span className="faint small">{w.forms.join(', ')}</span>}
          <span className="badge">{w.count}×</span>
          {w.pos && <span className="badge accent">{w.pos}?</span>}
        </div>
        <Example text={w.example} forms={w.forms} />
      </div>
      <div className="row nowrap">
        <button className="btn sm primary" onClick={() => onAdd(w)}>
          <Plus /> Add
        </button>
        <button className="btn sm ghost" onClick={() => ignore(w.base)} title="I don't need a word for this">
          <X /> Not needed
        </button>
      </div>
    </div>
  );
}

function FromText({ lang, onAdd }: { lang: LanguageDoc; onAdd: (items: QuickAddItem[]) => void }) {
  const sources = lang.vocab?.sources ?? [];
  const [srcId, setSrcId] = useState<string>(sources[0]?.id ?? '');
  const [draft, setDraft] = useState('');
  const [hideCommon, setHideCommon] = useState(true);
  const [hideNames, setHideNames] = useState(true);
  const [limit, setLimit] = useState(100);
  const src = sources.find((s) => s.id === srcId);
  const text = src ? src.text : draft;
  const setText = (t: string) => {
    if (!src) return setDraft(t);
    update((d) => {
      const s = d.vocab?.sources.find((x) => x.id === srcId);
      if (s) s.text = t;
    }, 'vsrc' + srcId);
  };
  const debounced = useDebounced(text, 300);
  const report = useMemo(() => findGaps(lang, debounced), [lang.words, lang.vocab?.ignored, debounced]);
  const shown = report.words.filter((w) => !w.isName && !(hideCommon && w.isFunction));
  const names = report.words.filter((w) => w.isName);
  const covered = report.distinct ? Math.round((report.knownDistinct / report.distinct) * 100) : 0;

  const keep = (title: string, body: string) => {
    const id = uid('vs_');
    update((d) => {
      d.vocab ??= { ignored: [], sources: [] };
      d.vocab.sources.push({ id, title, text: body, added: Date.now() });
    });
    setSrcId(id);
    setDraft('');
    toast('Text saved');
  };
  const open = async () => {
    const f = await pickFile('.txt,.md,text/plain');
    if (f) keep(f.name.replace(/\.[^.]+$/, ''), await f.text());
  };
  const add = (w: GapWord) => onAdd([{ ipa: '', gloss: w.base, posId: posFor(lang, w.pos) }]);

  return (
    <div className="stack">
      <section className="card stack">
        <div className="row between">
          <div className="row">
            <select className="input sm" style={{ width: 'auto' }} value={srcId} onChange={(e) => setSrcId(e.target.value)} aria-label="Saved texts">
              <option value="">New text…</option>
              {sources.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
            {src && (
              <button
                className="btn ghost icon sm"
                aria-label="Delete saved text"
                onClick={() => {
                  update((d) => {
                    if (d.vocab) d.vocab.sources = d.vocab.sources.filter((s) => s.id !== srcId);
                  });
                  setSrcId('');
                }}
              >
                <Trash2 />
              </button>
            )}
          </div>
          <div className="row">
            {!src && draft.trim() && (
              <button className="btn sm" onClick={() => keep(draft.trim().split(/\s+/).slice(0, 5).join(' ') + '…', draft)}>
                <Save /> Keep this text
              </button>
            )}
            <button className="btn sm" onClick={open}>
              <FileUp /> Open .txt
            </button>
          </div>
        </div>
        <textarea className="input" rows={6} value={text} placeholder="Paste English text here: a story, an article, a chapter…" onChange={(e) => setText(e.target.value)} />
        {report.tokens > 0 && (
          <div className="stack tight">
            <div className="row between small">
              <span>
                <b>{report.knownDistinct}</b> of {report.distinct} different words covered ({covered}%) · {report.knownTokens} of {report.tokens} words in the text
              </span>
            </div>
            <div className="progress">
              <div style={{ width: covered + '%' }} />
            </div>
          </div>
        )}
      </section>

      {report.tokens > 0 && (
        <section className="card stack">
          <div className="row between">
            <h2>Missing words ({shown.length})</h2>
            <div className="row">
              <label className="check">
                <input type="checkbox" checked={hideCommon} onChange={(e) => setHideCommon(e.target.checked)} /> Hide common words (the, of, to…)
              </label>
              <label className="check">
                <input type="checkbox" checked={hideNames} onChange={(e) => setHideNames(e.target.checked)} /> Put names in their own group
              </label>
            </div>
          </div>
          {!hideNames &&
            names.map((w) => <GapRow key={'n' + w.base} w={w} onAdd={add} />)}
          {shown.length === 0 && <p className="muted">Every word in this text has a dictionary entry. 🎉</p>}
          {shown.slice(0, limit).map((w) => (
            <GapRow key={w.base} w={w} onAdd={add} />
          ))}
          {shown.length > limit && (
            <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => setLimit(limit + 200)}>
              Show more ({shown.length - limit} left)
            </button>
          )}
          {hideNames && names.length > 0 && (
            <details className="names-group">
              <summary>
                Names ({names.length}): {names.slice(0, 6).map((n) => n.base).join(', ')}
                {names.length > 6 ? '…' : ''}
              </summary>
              <div className="stack tight" style={{ marginTop: 8 }}>
                {names.map((w) => (
                  <GapRow key={'n' + w.base} w={w} onAdd={add} />
                ))}
              </div>
            </details>
          )}
        </section>
      )}
    </div>
  );
}

function CoreLists({ lang, onAdd }: { lang: LanguageDoc; onAdd: (items: QuickAddItem[]) => void }) {
  const [key, setKey] = useState<CoreKey>('swadesh');
  const [missingOnly, setMissingOnly] = useState(true);
  const list = CORE_LISTS[key];
  const cov = useMemo(() => coreCoverage(lang, list.items), [lang.words, lang.vocab?.ignored, key]);
  const done = cov.filter((c) => c.covered).length;
  const pct = Math.round((done / cov.length) * 100);
  const rows = cov.filter((c) => !missingOnly || (!c.covered && !c.ignored));
  const missing = cov.filter((c) => !c.covered && !c.ignored);
  return (
    <section className="card stack">
      <div className="row between">
        <Seg value={key} options={(Object.keys(CORE_LISTS) as CoreKey[]).map((k) => ({ value: k, label: CORE_LISTS[k].name }))} onChange={setKey} />
        <label className="check">
          <input type="checkbox" checked={missingOnly} onChange={(e) => setMissingOnly(e.target.checked)} /> Missing only
        </label>
      </div>
      <p className="hint">
        {key === 'swadesh'
          ? 'The Swadesh list: basic meanings nearly every language has a word for.'
          : 'The Leipzig–Jakarta list: the 100 meanings least often borrowed from other languages.'}
      </p>
      <div className="stack tight">
        <span className="small">
          <b>{done}</b> of {cov.length} covered ({pct}%)
        </span>
        <div className="progress">
          <div style={{ width: pct + '%' }} />
        </div>
      </div>
      {missing.length > 1 && (
        <button
          className="btn sm"
          style={{ alignSelf: 'flex-start' }}
          onClick={() => onAdd(missing.slice(0, 10).map((c) => ({ ipa: '', gloss: coreGloss(c.item), posId: posFor(lang, c.item.pos) })))}
        >
          <Plus /> Add the next {Math.min(10, missing.length)} at once
        </button>
      )}
      <div className="core-grid">
        {rows.map(({ item, covered, ignored }) => (
          <div key={item.english} className={'core-item' + (covered ? ' done' : '')}>
            <span className="grow">
              {covered && <Check className="ok-icon" />} {item.english} <span className="faint tiny">{item.pos}</span>
            </span>
            {!covered && !ignored && (
              <>
                <button className="btn ghost icon sm" aria-label={'Add ' + item.english} title="Add" onClick={() => onAdd([{ ipa: '', gloss: coreGloss(item), posId: posFor(lang, item.pos) }])}>
                  <Plus />
                </button>
                <button className="btn ghost icon sm" aria-label={'Not needed: ' + item.english} title="Not needed" onClick={() => ignore(coreGloss(item))}>
                  <X />
                </button>
              </>
            )}
            {ignored && !covered && <span className="faint tiny">not needed</span>}
          </div>
        ))}
      </div>
    </section>
  );
}

function Ignored({ lang }: { lang: LanguageDoc }) {
  const list = [...(lang.vocab?.ignored ?? [])].sort();
  if (!list.length)
    return (
      <Empty title="Nothing here yet">
        Words you mark <b>Not needed</b> stop showing up as missing. They're listed here so you can bring them back.
      </Empty>
    );
  return (
    <section className="card stack">
      <p className="hint">These won't be listed as missing. Tap one to bring it back.</p>
      <div className="chips">
        {list.map((w) => (
          <button key={w} className="chip" onClick={() => unignore(w)} title="Bring back">
            {w} <RotateCcw />
          </button>
        ))}
      </div>
    </section>
  );
}

export default function Vocabulary() {
  const lang = useLang();
  const [tab, setTab] = useState<Tab>('text');
  const [adding, setAdding] = useState<QuickAddItem[] | null>(null);
  const nIgnored = lang.vocab?.ignored.length ?? 0;
  return (
    <div className="content">
      <div className="page-head">
        <div>
          <h1>Vocabulary gaps</h1>
          <p className="muted">Find English words your language doesn't have yet, from your own texts or standard core lists.</p>
        </div>
      </div>
      <div className="stack">
        <Seg
          value={tab}
          options={[
            { value: 'text', label: 'From a text' },
            { value: 'core', label: 'Core lists' },
            { value: 'ignored', label: `Not needed (${nIgnored})` },
          ]}
          onChange={setTab}
        />
        {tab === 'text' && <FromText lang={lang} onAdd={setAdding} />}
        {tab === 'core' && <CoreLists lang={lang} onAdd={setAdding} />}
        {tab === 'ignored' && <Ignored lang={lang} />}
      </div>
      {adding && <QuickAdd items={adding} suggest onClose={() => setAdding(null)} />}
    </div>
  );
}
