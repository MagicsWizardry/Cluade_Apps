import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { spell, uid, validate, type Word } from '../../engine';
import { toast, update, useLang } from '../store';
import { Modal } from './ui';
import { SoundInput } from './lang';

export interface QuickAddItem {
  ipa: string;
  gloss?: string;
  posId?: string;
}

/** Add one or more words to the dictionary with a gloss and part of speech. */
export function QuickAdd({ items, onClose, onAdded, openAfter }: { items: QuickAddItem[]; onClose: () => void; onAdded?: (ids: string[]) => void; openAfter?: boolean }) {
  const lang = useLang();
  const nav = useNavigate();
  const firstPos = lang.grammar.partsOfSpeech[0]?.id ?? '';
  const [rows, setRows] = useState(items.map((i) => ({ ipa: i.ipa, gloss: i.gloss ?? '', posId: i.posId || firstPos })));
  const add = () => {
    const now = Date.now();
    const ids: string[] = [];
    update((d) => {
      for (const r of rows) {
        if (!r.ipa.trim()) continue;
        const cls = d.grammar.classes.find((c) => c.posId === r.posId);
        const w: Word = {
          id: uid('w_'),
          lemma: r.ipa,
          posId: r.posId,
          classId: cls?.id,
          meanings: [{ gloss: r.gloss.trim() }],
          tags: [],
          overrides: {},
          stems: {},
          origin: { type: 'root' },
          created: now,
          updated: now,
        };
        ids.push(w.id);
        d.words.push(w);
      }
    });
    toast(ids.length === 1 ? 'Word added' : `${ids.length} words added`);
    onAdded?.(ids);
    onClose();
    if (openAfter && ids.length === 1) nav(`/l/${lang.id}/dictionary/${ids[0]}`);
  };
  return (
    <Modal
      title={rows.length === 1 ? 'Add word' : `Add ${rows.length} words`}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={add} disabled={!rows.some((r) => r.ipa)}>
            Add to dictionary
          </button>
        </>
      }
    >
      <div className="stack">
        {rows.map((r, i) => {
          const issues = validate(r.ipa, lang);
          return (
            <div key={i} className="stack tight" style={{ paddingBottom: 10, borderBottom: i < rows.length - 1 ? '1px solid var(--line)' : undefined }}>
              <div className="fields">
                <div className="field">
                  <label>Word</label>
                  <SoundInput value={r.ipa} onChange={(v) => setRows(rows.map((x, j) => (j === i ? { ...x, ipa: v } : x)))} />
                </div>
                <div className="field">
                  <label>Meaning</label>
                  <input
                    className="input"
                    autoFocus={i === 0}
                    value={r.gloss}
                    placeholder="e.g. river"
                    onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, gloss: e.target.value } : x)))}
                    onKeyDown={(e) => e.key === 'Enter' && rows.length === 1 && add()}
                  />
                </div>
                <div className="field">
                  <label>Part of speech</label>
                  <select className="input" value={r.posId} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, posId: e.target.value } : x)))}>
                    {lang.grammar.partsOfSpeech.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {issues.map((x) => (
                <div key={x.message} className="err">
                  {spell(r.ipa, lang.orthography)}: {x.message}
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </Modal>
  );
}
