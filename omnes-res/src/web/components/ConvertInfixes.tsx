import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  convertInfixes,
  formKeyLabel,
  INFIX_POSITION_LABEL,
  infixPositionsUsed,
  previewConversion,
  spell,
  type Grammar,
  type InfixPosition,
  type LanguageDoc,
} from '../../engine';
import { api } from '../api';
import { toast } from '../store';
import { Field, Modal, Seg } from './ui';

/**
 * Infixes → suffixes, for someone moving away from endings inside the word: the same endings at the end
 * of the word. Into a copy of the language (the original stays as it is), or into this language's
 * grammar draft, to review and apply like any other grammar change.
 */
export function ConvertInfixes({ lang, onClose, onDraft }: { lang: LanguageDoc; onClose: () => void; onDraft: (g: Grammar) => void }) {
  const nav = useNavigate();
  const [posId, setPosId] = useState('');
  const used = useMemo(() => infixPositionsUsed(lang, posId || undefined), [lang, posId]);
  const usedPositions = Object.keys(used) as InfixPosition[];
  const [positions, setPositions] = useState<InfixPosition[]>(() => Object.keys(infixPositionsUsed(lang)) as InfixPosition[]);
  const [target, setTarget] = useState<'copy' | 'this'>('copy');
  const [name, setName] = useState(`${lang.name} (suffixes)`);
  const [busy, setBusy] = useState(false);
  const chosen = positions.filter((p) => usedPositions.includes(p));
  const conv = useMemo(() => convertInfixes(lang, { posId: posId || undefined, positions: chosen }), [lang, posId, chosen.join()]);
  const preview = useMemo(() => previewConversion(lang, conv, { posId: posId || undefined, perPos: 3, formsPerWord: 6 }), [lang, conv, posId]);
  const sp = (ipa: string) => (ipa === '—' ? ipa : spell(ipa, lang.orthography));
  const posWithInfixes = lang.grammar.partsOfSpeech.filter((p) => Object.keys(infixPositionsUsed(lang, p.id)).length);

  const go = async () => {
    if (target === 'this') {
      onDraft(conv.grammar);
      toast('Converted in the draft: review and apply it, or discard it');
      onClose();
      return;
    }
    setBusy(true);
    try {
      const copy: LanguageDoc = { ...structuredClone(lang), name: name.trim() || `${lang.name} (suffixes)`, grammar: conv.grammar };
      delete copy.branch;
      const { id } = await api.createLanguage(copy);
      toast(`Made “${copy.name}” with ${conv.rules.length} suffixes`);
      onClose();
      nav(`/l/${id}/grammar?tab=classes`);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Convert infixes to suffixes"
      wide
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={go} disabled={busy || !conv.rules.length}>
            {target === 'copy' ? `Make the copy (${conv.rules.length} rules)` : `Put it in the draft (${conv.rules.length} rules)`}
          </button>
        </>
      }
    >
      <div className="stack" aria-label="Convert infixes">
        <p className="hint">The same endings, put at the end of the word instead of inside it. Affixes keep their text, {'{X}'} and {'{V}'} included; only their place changes.</p>
        <div className="fields">
          <Field label="Which words">
            <select className="input sm" value={posId} onChange={(e) => setPosId(e.target.value)} aria-label="Part of speech to convert">
              <option value="">all parts of speech</option>
              {posWithInfixes.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Which infixes">
            <div className="stack tight">
              {usedPositions.length === 0 && <span className="hint">No infixes here.</span>}
              {usedPositions.map((p) => (
                <label key={p} className="check small">
                  <input type="checkbox" checked={positions.includes(p)} onChange={(e) => setPositions((x) => (e.target.checked ? [...x, p] : x.filter((y) => y !== p)))} /> {INFIX_POSITION_LABEL[p]} ({used[p]}{' '}
                  {used[p] === 1 ? 'rule' : 'rules'})
                </label>
              ))}
            </div>
          </Field>
        </div>
        <Field label="Where the result goes">
          <Seg
            value={target}
            onChange={setTarget}
            options={[
              { value: 'copy', label: 'A copy of this language' },
              { value: 'this', label: 'This language (as a draft to review)' },
            ]}
          />
        </Field>
        {target === 'copy' ? (
          <Field label="Name of the copy" hint="Words, texts and settings are copied. The original stays exactly as it is.">
            <input className="input sm" value={name} onChange={(e) => setName(e.target.value)} aria-label="Name of the copy" />
          </Field>
        ) : (
          <p className="hint">The change goes into this page’s draft: review the forms and apply, or discard it. Undo works afterwards too.</p>
        )}
        <div className="stack tight">
          <span className="label">
            Preview: {preview.changes.length} forms in {new Set(preview.changes.map((c) => c.wordId)).size} words change
          </span>
          {preview.samples.map((s) => {
            const w = lang.words.find((x) => x.id === s.wordId)!;
            return (
              <div key={s.wordId} className="stack tight convert-sample">
                <b className="lang">
                  {spell(w.lemma, lang.orthography)} <span className="muted small">“{w.meanings[0]?.gloss}”</span>
                </b>
                <div className="scroll-x">
                  <table className="tbl compact">
                    <tbody>
                      {s.forms.map((f) => (
                        <tr key={f.key}>
                          <td className="small muted">{formKeyLabel(lang, w, f.key)}</td>
                          <td className="lang">{sp(f.before)}</td>
                          <td className="faint">→</td>
                          <td className="lang" style={f.before === f.after ? { color: 'var(--text-3)' } : { fontWeight: 600 }}>
                            {sp(f.after)}
                            {f.before === f.after && <span className="tiny"> (same)</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}
        </div>
        {conv.handForms.length > 0 && (
          <p className="hint">
            Forms typed by hand aren’t changed: check{' '}
            {conv.handForms
              .slice(0, 12)
              .map((h) => spell(lang.words.find((w) => w.id === h.wordId)?.lemma ?? '', lang.orthography))
              .join(', ')}
            {conv.handForms.length > 12 ? ` and ${conv.handForms.length - 12} more` : ''}.
          </p>
        )}
      </div>
    </Modal>
  );
}
