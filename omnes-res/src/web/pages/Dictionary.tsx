import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AlertTriangle, BookOpen, Plus, Search, Tags } from 'lucide-react';
import { dictionaryEntries, formKeyLabel, inventory, searchDictionary, validate, type Word } from '../../engine';
import { useLang } from '../store';
import { Empty, Seg, useDebounced } from '../components/ui';
import { PlayButton } from '../components/lang';
import { QuickAdd } from '../components/QuickAdd';
import { WordEditor } from './WordEditor';
import { MeaningMarker } from '../components/Meanings';

export default function Dictionary() {
  const lang = useLang();
  const { wordId } = useParams();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const dq = useDebounced(q, 120);
  const [dir, setDir] = useState<'both' | 'conlang' | 'english'>('both');
  const [forms, setForms] = useState(true);
  const [issuesOnly, setIssuesOnly] = useState(false);
  const [limit, setLimit] = useState(200);
  const [adding, setAdding] = useState(false);
  // N: add words, when not typing somewhere
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'n' || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (document.querySelector('.overlay')) return;
      e.preventDefault();
      setAdding(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const posId = params.get('pos') ?? '';
  const tagIds = params.getAll('tag');
  const inv = inventory(lang);

  const issueSet = useMemo(() => new Set(dictionaryEntries(lang).filter((e) => validate(e.lemma, lang, inv).length > 0).map((e) => e.word.id)), [lang, inv]);
  const hits = useMemo(
    () =>
      searchDictionary(lang, {
        query: dq,
        direction: dir,
        posId: posId || undefined,
        tagIds,
        includeForms: forms,
        issuesOnly,
        hasIssue: (w: Word) => issueSet.has(w.id),
      }),
    [lang, dq, dir, posId, tagIds.join(','), forms, issuesOnly, issueSet],
  );
  const word = wordId ? lang.words.find((w) => w.id === wordId) : undefined;
  const setParam = (k: string, v: string[] | string) => {
    const p = new URLSearchParams(params);
    p.delete(k);
    for (const x of Array.isArray(v) ? v : [v]) if (x) p.append(k, x);
    setParams(p, { replace: true });
  };
  const base = `/l/${lang.id}/dictionary`;

  const list = (
    <div className="stack">
      <div className="card stack" style={{ padding: 12 }}>
        <div className="row nowrap">
          <Search style={{ width: 17, color: 'var(--text-3)', flex: 'none' }} />
          <input className="input" type="search" value={q} placeholder="Search either language…" onChange={(e) => setQ(e.target.value)} aria-label="Search" autoComplete="off" autoCapitalize="off" />
          <button className="btn primary icon" onClick={() => setAdding(true)} aria-label="Add words" title="Add words (N)">
            <Plus />
          </button>
        </div>
        <div className="row">
          <Seg
            value={dir}
            onChange={setDir}
            options={[
              { value: 'both', label: 'Both' },
              { value: 'conlang', label: lang.name.slice(0, 14) },
              { value: 'english', label: 'English' },
            ]}
          />
          <label className="check small">
            <input type="checkbox" checked={forms} onChange={(e) => setForms(e.target.checked)} /> inflected forms
          </label>
        </div>
        <div className="row">
          <select className="input sm" style={{ width: 'auto' }} value={posId} onChange={(e) => setParam('pos', e.target.value)} aria-label="Part of speech">
            <option value="">All classes</option>
            {lang.grammar.partsOfSpeech.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          {lang.tags.map((t) => (
            <button key={t.id} className={'chip' + (tagIds.includes(t.id) ? ' on' : '')} onClick={() => setParam('tag', tagIds.includes(t.id) ? tagIds.filter((x) => x !== t.id) : [...tagIds, t.id])}>
              <span className="tag-dot" style={{ background: t.color }} />
              {t.name}
            </button>
          ))}
          <button className="chip" onClick={() => setParam('mark', '1')} title="What kind of thing each noun is, and who or what each verb is done by and to: filled in from the meanings, for you to review">
            <Tags /> Fill in categories
          </button>
          {issueSet.size > 0 && (
            <button className={'chip warn' + (issuesOnly ? ' on' : '')} onClick={() => setIssuesOnly(!issuesOnly)}>
              <AlertTriangle /> {issueSet.size} with problems
            </button>
          )}
        </div>
      </div>
      <div className="card pad-0">
        {hits.length === 0 ? (
          <Empty icon={<BookOpen />} title={lang.words.length ? 'No matches' : 'Your dictionary is empty'}>
            <button className="btn primary sm" onClick={() => setAdding(true)}>
              <Plus /> Add a word
            </button>
            {!lang.words.length && (
              <Link className="btn sm" to={`/l/${lang.id}/generator`}>
                Generate words
              </Link>
            )}
          </Empty>
        ) : (
          <div className="word-list">
            {hits.slice(0, limit).map((h) => {
              const w = h.entry.word;
              const pos = lang.grammar.partsOfSpeech.find((p) => p.id === w.posId);
              return (
                <Link key={w.id} to={`${base}/${w.id}${params.toString() ? '?' + params : ''}`} className={'word-row' + (w.id === wordId ? ' active' : '')}>
                  <div className="stack tight grow" style={{ gap: 0 }}>
                    <div className="row nowrap" style={{ gap: 8 }}>
                      <span className="head">{h.entry.spelling}</span>
                      <span className="faint tiny">{pos?.abbr}</span>
                      {issueSet.has(w.id) && <AlertTriangle style={{ width: 13, color: 'var(--warn)', flex: 'none' }} />}
                      {w.tags.map((t) => {
                        const tag = lang.tags.find((x) => x.id === t);
                        return tag ? <span key={t} className="tag-dot" title={tag.name} style={{ background: tag.color }} /> : null;
                      })}
                    </div>
                    <span className="gloss small">
                      {h.via && <span className="chip tiny" style={{ height: 18, marginRight: 4 }}>{formKeyLabel(lang, h.entry.word, h.via)}</span>}
                      {w.meanings.map((m) => m.gloss).filter(Boolean).join('; ') || <i className="faint">no meaning yet</i>}
                    </span>
                  </div>
                  <PlayButton ipa={h.entry.lemma} word={w} />
                </Link>
              );
            })}
            {hits.length > limit && (
              <button className="btn ghost" style={{ margin: 8 }} onClick={() => setLimit(limit + 300)}>
                Show more ({hits.length - limit})
              </button>
            )}
          </div>
        )}
      </div>
      <p className="hint">{hits.length} of {lang.words.length} words</p>
    </div>
  );

  if (params.get('mark'))
    return (
      <div className="content">
        <MeaningMarker lang={lang} onClose={() => setParam('mark', '')} />
      </div>
    );

  return (
    <div className="content wide">
      <div className="split side">
        <div className={word ? 'hide-mobile' : ''}>{list}</div>
        <div>
          {word ? (
            <WordEditor key={word.id} word={word} onBack={() => nav(`${base}${params.toString() ? '?' + params : ''}`)} />
          ) : wordId ? (
            <div className="card muted">This word no longer exists.</div>
          ) : (
            <div className="card hide-mobile">
              <Empty icon={<BookOpen />} title="Pick a word">
                <span className="small">Select a word to see its forms, meanings and pronunciation.</span>
              </Empty>
            </div>
          )}
        </div>
      </div>
      {adding && <QuickAdd items={[{ ipa: '' }]} onClose={() => setAdding(false)} quick />}
    </div>
  );
}
