import { useState } from 'react';
import { ArrowDown, ArrowUp, Check, Plus, Trash2 } from 'lucide-react';
import { applyRulesToString, cachedRule, inventory, spell, type LanguageDoc } from '../../engine';
import { TextInput } from './ui';
import { SoundInput } from './lang';

export function RuleStatus({ rule, lang }: { rule: string; lang: LanguageDoc }) {
  if (!rule.trim() || rule.trim().startsWith(';')) return null;
  const p = cachedRule(rule, lang, inventory(lang));
  if (!p.ok) return <div className="err">{p.error}</div>;
  return (
    <div className="hint row" style={{ gap: 4 }}>
      <Check style={{ width: 13, color: 'var(--ok)' }} />
      {p.notation !== rule.trim() ? <span className="mono">{p.notation}</span> : <span>OK</span>}
    </div>
  );
}

/** Edit an ordered list of sound-change rules with a test box. */
export function RuleListEditor({
  rules,
  onChange,
  lang,
  testDefault = '',
  placeholder = 't becomes tʃ before i',
  boundaryHint = false,
}: {
  rules: string[];
  onChange: (r: string[]) => void;
  lang: LanguageDoc;
  testDefault?: string;
  placeholder?: string;
  boundaryHint?: boolean;
}) {
  const [test, setTest] = useState(testDefault);
  const inv = inventory(lang);
  const res = test ? applyRulesToString(rules, test, lang, inv) : null;
  const move = (i: number, d: -1 | 1) => {
    const n = [...rules];
    const j = i + d;
    if (j < 0 || j >= n.length) return;
    [n[i], n[j]] = [n[j], n[i]];
    onChange(n);
  };
  return (
    <div className="stack">
      {rules.length === 0 && <p className="hint">No rules yet.</p>}
      {rules.map((r, i) => (
        <div key={i} className="rule-row">
          <div className="stack tight">
            <TextInput className="sm lang" value={r} placeholder={placeholder} onChange={(v) => onChange(rules.map((x, j) => (j === i ? v : x)))} />
            <RuleStatus rule={r} lang={lang} />
          </div>
          <div className="row nowrap" style={{ gap: 0 }}>
            <button className="btn ghost icon sm" onClick={() => move(i, -1)} aria-label="Move up">
              <ArrowUp />
            </button>
            <button className="btn ghost icon sm" onClick={() => move(i, 1)} aria-label="Move down">
              <ArrowDown />
            </button>
            <button className="btn ghost icon sm" onClick={() => onChange(rules.filter((_, j) => j !== i))} aria-label="Delete rule">
              <Trash2 />
            </button>
          </div>
        </div>
      ))}
      <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => onChange([...rules, ''])}>
        <Plus /> Add rule
      </button>
      <details>
        <summary className="hint" style={{ cursor: 'pointer' }}>
          How to write rules
        </summary>
        <div className="hint stack tight" style={{ marginTop: 6 }}>
          <span>
            Plain English: <span className="mono">t becomes tʃ before i</span>, <span className="mono">k becomes nothing at the end</span>, <span className="mono">p becomes b between vowels</span>,{' '}
            <span className="mono">e is inserted at the start before s</span>.
          </span>
          <span>
            Or notation: <span className="mono">t &gt; tʃ / _i</span> · <span className="mono">{'{p,t,k} > {b,d,g} / V_V'}</span> · <span className="mono">V &gt; ∅ / _#</span> · <span className="mono">s &gt; h ! _t</span> (! = except).
          </span>
          <span>
            <b>_</b> marks the sound, <b>#</b> the word edge, capitals are your sound groups.
            {boundaryHint && (
              <>
                {' '}
                <b>+</b> is the boundary between a stem and an affix; rules without + also apply across it.
              </>
            )}
          </span>
        </div>
      </details>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div style={{ flex: '1 1 180px' }}>
          <SoundInput value={test} onChange={setTest} placeholder="test a word" size="sm" hideHint />
        </div>
        {res && (
          <div className="stack tight" style={{ flex: '2 1 220px' }}>
            <div>
              <span className="lang" style={{ fontWeight: 700 }}>
                {spell(res.segs.join(''), lang.orthography)}
              </span>{' '}
              <span className="ipa small">/{res.segs.filter((s) => s !== '+').join('')}/</span>
            </div>
            {res.steps.map((s, i) => (
              <div key={i} className="hint">
                {s.before.replace(/\+/g, '-')} → {s.after.replace(/\+/g, '-')} <span className="faint">({s.rule})</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
