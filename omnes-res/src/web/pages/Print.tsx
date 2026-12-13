import { Fragment, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { dictionaryEntries, inventory, pronounce, spell, type InflectionRule, type LanguageDoc, type Operation } from '../../engine';
import { useLang } from '../store';
import { ScriptText } from '../components/lang';

function opText(op: Operation, lang: LanguageDoc): string {
  const s = (x?: string) => spell(x ?? '', lang.orthography);
  switch (op.type) {
    case 'suffix':
      return `-${s(op.affix)}`;
    case 'prefix':
      return `${s(op.affix)}-`;
    case 'circumfix':
      return `${s(op.affix)}-…-${s(op.affix2)}`;
    case 'infix':
      return `<${s(op.affix)}>`;
    case 'reduplicate':
      return 'reduplication';
    case 'change':
      return (op.rule ?? '').split('\n').join('; ');
    default:
      return '∅';
  }
}

function ruleText(r: InflectionRule, lang: LanguageDoc): string {
  const when = Object.entries(r.when)
    .filter(([, v]) => v?.length)
    .map(([cid, vals]) => {
      const c = lang.grammar.categories.find((x) => x.id === cid);
      return vals.map((v) => c?.values.find((x) => x.id === v)?.name).join('/');
    })
    .join(' ');
  const cond = r.condition ? ` (when ${r.condition === 'V#' ? 'ending in a vowel' : r.condition === 'C#' ? 'ending in a consonant' : r.condition})` : '';
  return `${when || 'all'}: ${opText(r.op, lang)}${cond}`;
}

export default function PrintGlossary() {
  const lang = useLang();
  const [ipa, setIpa] = useState(true);
  const [grammar, setGrammar] = useState(true);
  const [english, setEnglish] = useState(true);
  const [scriptId, setScriptId] = useState('');
  const script = lang.scripts.find((s) => s.id === scriptId);
  const entries = dictionaryEntries(lang);
  const inv = inventory(lang);
  const groups = useMemo(() => {
    const out: { letter: string; items: typeof entries }[] = [];
    for (const e of entries) {
      const first = lang.orthography.entries[e.key[0]]?.spelling ?? e.spelling[0] ?? '?';
      const letter = first.toUpperCase();
      if (out[out.length - 1]?.letter !== letter) out.push({ letter, items: [] });
      out[out.length - 1].items.push(e);
    }
    return out;
  }, [entries, lang.orthography]);
  const englishIndex = useMemo(
    () =>
      entries
        .flatMap((e) => e.word.meanings.filter((m) => m.gloss.trim()).map((m) => ({ en: m.gloss.trim(), e })))
        .sort((a, b) => a.en.localeCompare(b.en)),
    [entries],
  );
  const posName = (id: string) => lang.grammar.partsOfSpeech.find((p) => p.id === id)?.abbr ?? '';

  return (
    <div className="print-page">
      <div className="no-print row" style={{ marginBottom: 20, fontFamily: 'var(--ui)', gap: 12 }}>
        <Link to={`/l/${lang.id}/export`} className="btn sm">
          ← Back
        </Link>
        <label className="check">
          <input type="checkbox" checked={ipa} onChange={(e) => setIpa(e.target.checked)} /> IPA
        </label>
        <label className="check">
          <input type="checkbox" checked={grammar} onChange={(e) => setGrammar(e.target.checked)} /> Grammar summary
        </label>
        <label className="check">
          <input type="checkbox" checked={english} onChange={(e) => setEnglish(e.target.checked)} /> English index
        </label>
        {lang.scripts.length > 0 && (
          <select className="input sm" style={{ width: 'auto' }} value={scriptId} onChange={(e) => setScriptId(e.target.value)}>
            <option value="">No script</option>
            {lang.scripts.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        )}
        <button className="btn primary sm" onClick={() => window.print()}>
          Print / save PDF
        </button>
      </div>

      <h1>{lang.name}</h1>
      {lang.autonym && <p style={{ fontStyle: 'italic', fontSize: '1.2rem' }}>{lang.autonym}</p>}
      {lang.description && <p style={{ margin: '8px 0 16px' }}>{lang.description}</p>}

      {grammar && (
        <section style={{ margin: '16px 0 24px', fontSize: '0.92rem' }}>
          <h2 style={{ fontSize: '1.2rem', margin: '12px 0 6px' }}>Sounds and spelling</h2>
          <p>
            {lang.orthography.entries
              .filter((e) => e.ipa)
              .map((e, i) => (
                <Fragment key={i}>
                  {i > 0 && ' · '}
                  <b>{e.spelling}</b> /{e.ipa}/
                </Fragment>
              ))}
          </p>
          {lang.grammar.classes.length > 0 && <h2 style={{ fontSize: '1.2rem', margin: '14px 0 6px' }}>Inflection</h2>}
          {lang.grammar.classes.map((c) => (
            <div key={c.id} style={{ marginBottom: 8 }}>
              <b>{c.name}</b> ({lang.grammar.partsOfSpeech.find((p) => p.id === c.posId)?.name})
              {c.notes && <span> — {c.notes}</span>}
              {c.slots.map((s) => (
                <div key={s.id} style={{ marginLeft: 16 }}>
                  <i>{s.name}:</i> {s.rules.map((r) => ruleText(r, lang)).join('; ')}
                </div>
              ))}
            </div>
          ))}
          {lang.grammar.derivations.length > 0 && (
            <>
              <h2 style={{ fontSize: '1.2rem', margin: '14px 0 6px' }}>Word-building</h2>
              {lang.grammar.derivations.map((d) => (
                <div key={d.id}>
                  <b>{d.name}</b>: {opText(d.op, lang)} — “{d.meaning.replace('{}', '…')}”
                </div>
              ))}
            </>
          )}
        </section>
      )}

      <h2 style={{ fontSize: '1.3rem', margin: '18px 0 4px' }}>Dictionary</h2>
      <div className="print-entries">
        {groups.map((g) => (
          <Fragment key={g.letter}>
            <div className="print-letter">{g.letter}</div>
            {g.items.map((e) => (
              <p key={e.word.id} className="print-entry">
                <span className="hw">{e.spelling}</span>
                {script && (
                  <>
                    {' '}
                    <ScriptText script={script} ipa={e.lemma} lang={lang} size={18} />
                  </>
                )}
                {ipa && <span style={{ color: '#555' }}> /{pronounce(e.lemma, lang, inv).text}/</span>} <i>{posName(e.word.posId)}</i> {e.word.meanings.map((m, i) => (
                  <span key={i}>
                    {e.word.meanings.length > 1 && <b>{i + 1}. </b>}
                    {m.gloss}
                    {m.definition && <span style={{ color: '#555' }}> ({m.definition})</span>}
                    {i < e.word.meanings.length - 1 ? '; ' : ''}
                  </span>
                ))}
                {e.word.tags.length > 0 && <span style={{ color: '#777', fontSize: '0.85em' }}> [{e.word.tags.map((t) => lang.tags.find((x) => x.id === t)?.name).join(', ')}]</span>}
              </p>
            ))}
          </Fragment>
        ))}
      </div>
      {english && englishIndex.length > 0 && (
        <>
          <h2 style={{ fontSize: '1.3rem', margin: '24px 0 4px', breakBefore: 'page' }}>English index</h2>
          <div className="print-entries">
            {englishIndex.map(({ en, e }, i) => (
              <p key={i} className="print-entry">
                {en} — <span className="hw">{e.spelling}</span>
              </p>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
