import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight } from 'lucide-react';
import { dictionaryEntries, inventory, validate } from '../../engine';
import { update, useLang } from '../store';
import { TextInput } from '../components/ui';

export default function Overview() {
  const lang = useLang();
  const stats = useMemo(() => {
    const entries = dictionaryEntries(lang);
    const inv = inventory(lang);
    const issues = entries.filter((e) => validate(e.lemma, lang, inv).length > 0);
    const byPos = lang.grammar.partsOfSpeech.map((p) => ({ p, n: lang.words.filter((w) => w.posId === p.id).length }));
    return { issues, byPos, recent: [...lang.words].sort((a, b) => b.updated - a.updated).slice(0, 8) };
  }, [lang]);
  const base = `/l/${lang.id}`;
  const steps = [
    { done: lang.phonology.phonemes.length > 5, to: 'phonology', text: 'Choose your sounds and how they’re spelled' },
    { done: lang.phonotactics.patterns.length > 0, to: 'generator', text: 'Shape syllables and generate words' },
    { done: lang.grammar.categories.length > 0, to: 'grammar', text: 'Define grammar categories and inflection' },
    { done: lang.words.length > 0, to: 'dictionary', text: 'Add words to the dictionary' },
    { done: lang.texts.length > 0, to: 'scratchpad', text: 'Translate a sentence' },
  ];
  return (
    <div className="content">
      <div className="page-head">
        <div className="stack tight grow">
          <TextInput className="lang" value={lang.name} onChange={(v) => update((d) => void (d.name = v.trim() || d.name))} ariaLabel="Language name" />
        </div>
      </div>
      <div className="split even">
        <div className="stack">
          <div className="card stack">
            <div className="fields">
              <div className="field">
                <label>Native name (in the language)</label>
                <TextInput className="lang" value={lang.autonym ?? ''} onChange={(v) => update((d) => void (d.autonym = v))} placeholder="optional" />
              </div>
            </div>
            <div className="field">
              <label>Description and notes</label>
              <TextInput multiline value={lang.description ?? ''} onChange={(v) => update((d) => void (d.description = v))} placeholder="Who speaks it, where, its history…" />
            </div>
          </div>
          <div className="card">
            <div className="grid sm" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))' }}>
              <div className="stat">
                <span className="n">{lang.words.length}</span>
                <span className="muted small">words</span>
              </div>
              <div className="stat">
                <span className="n">{lang.phonology.phonemes.length}</span>
                <span className="muted small">sounds</span>
              </div>
              <div className="stat">
                <span className="n">{lang.grammar.classes.length}</span>
                <span className="muted small">inflection classes</span>
              </div>
              <div className="stat">
                <span className="n">{lang.texts.length}</span>
                <span className="muted small">texts</span>
              </div>
            </div>
            <div className="divider" style={{ margin: '14px 0' }} />
            <div className="chips">
              {stats.byPos.map(({ p, n }) => (
                <Link key={p.id} to={`${base}/dictionary?pos=${p.id}`} className="chip" style={{ textDecoration: 'none' }}>
                  {p.name} <b>{n}</b>
                </Link>
              ))}
            </div>
          </div>
        </div>
        <div className="stack">
          {!lang.hideGettingStarted && !steps.every((s) => s.done) && (
          <div className="card stack tight">
            <div className="row between">
              <h3>Getting started</h3>
              <label className="check small" title="Hide this card for this language">
                <input type="checkbox" aria-label="Hide getting started" onChange={(e) => e.target.checked && update((d) => void (d.hideGettingStarted = true))} /> Hide
              </label>
            </div>
            {steps.map((s) => (
              <Link key={s.to} to={`${base}/${s.to}`} className="row nowrap" style={{ textDecoration: 'none', color: s.done ? 'var(--text-3)' : 'var(--text)', padding: '4px 0' }}>
                <span className={'chip ' + (s.done ? 'ok' : '')} style={{ width: 26, justifyContent: 'center', padding: 0 }}>
                  {s.done ? '✓' : '·'}
                </span>
                <span className="grow" style={{ textDecoration: s.done ? 'line-through' : 'none' }}>
                  {s.text}
                </span>
                <ArrowRight style={{ width: 15 }} />
              </Link>
            ))}
          </div>
          )}
          {stats.issues.length > 0 && (
            <div className="card stack tight">
              <div className="row">
                <AlertTriangle style={{ width: 17, color: 'var(--warn)' }} />
                <h3>{stats.issues.length} words break your sound rules</h3>
              </div>
              <div className="chips">
                {stats.issues.slice(0, 20).map((e) => (
                  <Link key={e.word.id} className="chip warn lang" to={`${base}/dictionary/${e.word.id}`} style={{ textDecoration: 'none' }}>
                    {e.spelling}
                  </Link>
                ))}
              </div>
            </div>
          )}
          {stats.recent.length > 0 && (
            <div className="card stack tight">
              <h3>Recently edited</h3>
              <div className="chips">
                {stats.recent.map((w) => (
                  <Link key={w.id} className="chip" to={`${base}/dictionary/${w.id}`} style={{ textDecoration: 'none' }}>
                    <span className="lang">{dictionaryEntries(lang).find((e) => e.word.id === w.id)?.spelling}</span>
                    <span className="faint">{w.meanings[0]?.gloss}</span>
                  </Link>
                ))}
              </div>
            </div>
          )}
          {lang.hideGettingStarted && !steps.every((s) => s.done) && (
            <button className="btn ghost sm" style={{ alignSelf: 'flex-start' }} onClick={() => update((d) => void delete d.hideGettingStarted)}>
              Show getting started
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
