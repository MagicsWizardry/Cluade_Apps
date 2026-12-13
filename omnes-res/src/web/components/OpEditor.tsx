import type { InfixPosition, Operation, OpType, ReduplicatePart } from '../../engine';
import { useLang } from '../store';
import { SoundInput } from './lang';
import { RuleListEditor } from './RuleEditor';
import { splitRules } from '../../engine';

const OPS: { value: OpType; label: string }[] = [
  { value: 'suffix', label: 'add suffix' },
  { value: 'prefix', label: 'add prefix' },
  { value: 'circumfix', label: 'add circumfix' },
  { value: 'infix', label: 'add infix' },
  { value: 'reduplicate', label: 'reduplicate' },
  { value: 'change', label: 'change the stem' },
  { value: 'none', label: 'no change' },
];

export function OpEditor({ op, onChange }: { op: Operation; onChange: (op: Operation) => void }) {
  const lang = useLang();
  const set = (p: Partial<Operation>) => onChange({ ...op, ...p });
  return (
    <div className="row top" style={{ gap: 8 }}>
      <select className="input sm" style={{ width: 'auto' }} value={op.type} onChange={(e) => set({ type: e.target.value as OpType })} aria-label="Operation">
        {OPS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {(op.type === 'suffix' || op.type === 'prefix' || op.type === 'infix') && (
        <div style={{ flex: '1 1 140px', minWidth: 120 }}>
          <SoundInput size="sm" value={op.affix ?? ''} onChange={(v) => set({ affix: v })} placeholder={op.type} />
        </div>
      )}
      {op.type === 'circumfix' && (
        <>
          <div style={{ flex: '1 1 110px' }}>
            <SoundInput size="sm" value={op.affix ?? ''} onChange={(v) => set({ affix: v })} placeholder="before" />
          </div>
          <span className="faint" style={{ marginTop: 6 }}>
            …stem…
          </span>
          <div style={{ flex: '1 1 110px' }}>
            <SoundInput size="sm" value={op.affix2 ?? ''} onChange={(v) => set({ affix2: v })} placeholder="after" />
          </div>
        </>
      )}
      {op.type === 'infix' && (
        <select className="input sm" style={{ width: 'auto' }} value={op.position ?? 'afterFirstC'} onChange={(e) => set({ position: e.target.value as InfixPosition })} aria-label="Infix position">
          <option value="afterFirstC">after the first consonant</option>
          <option value="beforeFirstV">before the first vowel</option>
          <option value="afterFirstV">after the first vowel</option>
          <option value="beforeLastV">before the last vowel</option>
        </select>
      )}
      {op.type === 'reduplicate' && (
        <>
          <select className="input sm" style={{ width: 'auto' }} value={op.part ?? 'firstCV'} onChange={(e) => set({ part: e.target.value as ReduplicatePart })} aria-label="What to copy">
            <option value="firstCV">copy the first consonant + vowel</option>
            <option value="firstSyllable">copy the first syllable</option>
            <option value="whole">copy the whole stem</option>
          </select>
          <select className="input sm" style={{ width: 'auto' }} value={op.side ?? 'prefix'} onChange={(e) => set({ side: e.target.value as 'prefix' | 'suffix' })} aria-label="Where">
            <option value="prefix">in front</option>
            <option value="suffix">after</option>
          </select>
        </>
      )}
      {op.type === 'change' && (
        <div style={{ flex: '1 1 100%' }}>
          <RuleListEditor rules={splitRules(op.rule ?? '')} onChange={(r) => set({ rule: r.join('\n') })} lang={lang} placeholder="a becomes e (ablaut)" />
        </div>
      )}
    </div>
  );
}
