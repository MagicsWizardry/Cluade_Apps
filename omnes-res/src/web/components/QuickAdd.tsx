import { useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { alreadyInDictionary, defaultClassId, dictionaryEntries, generateWords, learnWords, seededRng, spell, uid, validate, type LanguageDoc, type Word } from '../../engine';
import { toast, update, useLang } from '../store';
import { Modal } from './ui';
import { PlayButton, SoundInput } from './lang';
import { autoCategorize } from '../autocat';

/** A row of generated words for a part of speech; tap one to use it. */
/** Below this many words of a part of speech, suggestions come from the syllable patterns instead. */
const LEARN_FROM = 30;

function Candidates({ lang, posId, onPick, current }: { lang: LanguageDoc; posId: string; onPick: (ipa: string) => void; current: string }) {
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 1e6));
  const pos = lang.grammar.partsOfSpeech.find((p) => p.id === posId);
  // suggestions learned from the dictionary's own words of this part of speech; with too few of them, the patterns
  const sameKind = lang.words.filter((w) => w.posId === posId).length;
  const learned = sameKind >= LEARN_FROM;
  const words = useMemo(() => {
    const avoid = new Set([...dictionaryEntries(lang).map((e) => e.lemma), ...lang.generatorLocked]);
    if (learned) {
      const r = learnWords(lang, { count: 16, posId, rng: seededRng(seed) });
      const fresh = r.words.filter((x) => !x.existsAs && !avoid.has(x.ipa)).map((x) => x.ipa);
      if (fresh.length) return [...new Set(fresh)].slice(0, 8);
    }
    return generateWords(lang, { count: 8, rng: seededRng(seed), profile: pos?.generator, avoid });
  }, [lang.phonology, lang.phonotactics, lang.words, seed, pos, posId, learned]);
  if (!words.length) return <p className="hint">Add syllable patterns on the Word generator page to get suggestions.</p>;
  return (
    <div className="row wrap tight candidates">
      <span className="tiny muted" style={{ width: '100%' }}>
        {learned ? `Learned from your ${sameKind} ${pos?.name.toLowerCase() ?? 'word'}s` : `From your syllable patterns (fewer than ${LEARN_FROM} ${pos?.name.toLowerCase() ?? 'word'}s to learn from)`}
      </span>
      {words.map((w) => (
        <span key={w} className={'chip-pick' + (w === current ? ' on' : '')}>
          <button className="btn sm" onClick={() => onPick(w)} title={'/' + w + '/'}>
            {spell(w, lang.orthography)}
          </button>
          <PlayButton ipa={w} />
        </span>
      ))}
      <button className="btn ghost icon sm" aria-label="More suggestions" title="More suggestions" onClick={() => setSeed(seed + 1)}>
        <RefreshCw />
      </button>
    </div>
  );
}

export interface QuickAddItem {
  ipa: string;
  gloss?: string;
  posId?: string;
}

/** Add one or more words to the dictionary with a gloss and part of speech. */
export function QuickAdd({
  items,
  onClose,
  onAdded,
  openAfter,
  suggest,
  quick,
}: {
  items: QuickAddItem[];
  onClose: () => void;
  onAdded?: (ids: string[]) => void;
  openAfter?: boolean;
  suggest?: boolean;
  /** one word after another: Word → Tab → Meaning → Tab → Part of speech → Enter adds, and the box starts over */
  quick?: boolean;
}) {
  const lang = useLang();
  const nav = useNavigate();
  const firstPos = lang.grammar.partsOfSpeech[0]?.id ?? '';
  const [rows, setRows] = useState(items.map((i) => ({ ipa: i.ipa, gloss: i.gloss ?? '', posId: i.posId || firstPos })));
  const [round, setRound] = useState(0);
  const [added, setAdded] = useState<{ id: string; text: string }[]>([]);
  const add = () => {
    const now = Date.now();
    const ids: string[] = [];
    update((d) => {
      for (const r of rows) {
        if (!r.ipa.trim()) continue;
        const w: Word = {
          id: uid('w_'),
          lemma: r.ipa,
          posId: r.posId,
          classId: defaultClassId(d as LanguageDoc, r.posId),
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
    autoCategorize(ids);
    onAdded?.(ids);
    if (quick) {
      // start over for the next word, keeping the part of speech
      const r = rows[0];
      const pos = lang.grammar.partsOfSpeech.find((p) => p.id === r.posId)?.name.toLowerCase() ?? '';
      if (ids[0]) setAdded((a) => [{ id: ids[0], text: `${spell(r.ipa, lang.orthography)}${r.gloss.trim() ? ` “${r.gloss.trim()}”` : ''}${pos ? ` (${pos})` : ''}` }, ...a].slice(0, 5));
      setRows([{ ipa: '', gloss: '', posId: r.posId }]);
      setRound((n) => n + 1);
      return;
    }
    toast(ids.length === 1 ? 'Word added' : `${ids.length} words added`);
    onClose();
    if (openAfter && ids.length === 1) nav(`/l/${lang.id}/dictionary/${ids[0]}`);
  };
  return (
    <Modal
      title={quick ? 'Add words' : rows.length === 1 ? 'Add word' : `Add ${rows.length} words`}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            {quick && added.length ? 'Done' : 'Cancel'}
          </button>
          <button className="btn primary" onClick={add} disabled={!rows.some((r) => r.ipa)}>
            {quick ? 'Add (Enter)' : 'Add to dictionary'}
          </button>
        </>
      }
    >
      <div className="stack">
        {quick && (
          <p className="hint">
            Type the word, <kbd>Tab</kbd> to the meaning, <kbd>Tab</kbd> to the part of speech (arrow keys to choose), then <kbd>Enter</kbd> to add it and start the next.
          </p>
        )}
        {rows.map((r, i) => {
          const issues = validate(r.ipa, lang);
          return (
            <div key={`${i}-${round}`} className="stack tight" style={{ paddingBottom: 10, borderBottom: i < rows.length - 1 ? '1px solid var(--line)' : undefined }}>
              <div className="fields">
                <div className="field">
                  <label>Word</label>
                  <SoundInput
                    value={r.ipa}
                    autoFocus={quick && i === 0}
                    tabThrough={quick}
                    ariaLabel="Word"
                    onEnter={quick ? () => r.ipa && add() : undefined}
                    onChange={(v) => setRows(rows.map((x, j) => (j === i ? { ...x, ipa: v } : x)))}
                  />
                </div>
                <div className="field">
                  <label>Meaning</label>
                  <input
                    className="input"
                    autoFocus={!quick && i === 0}
                    aria-label="Meaning"
                    value={r.gloss}
                    placeholder="e.g. river"
                    onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, gloss: e.target.value } : x)))}
                    onKeyDown={(e) => e.key === 'Enter' && rows.length === 1 && r.ipa && add()}
                  />
                </div>
                <div className="field">
                  <label>Part of speech</label>
                  <select
                    className="input"
                    aria-label="Part of speech"
                    value={r.posId}
                    onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, posId: e.target.value } : x)))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && rows.length === 1 && r.ipa) {
                        e.preventDefault();
                        add();
                      }
                    }}
                  >
                    {lang.grammar.partsOfSpeech.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {suggest && (
                <div className="stack tight">
                  <span className="label">Suggestions from your sound rules</span>
                  <Candidates lang={lang} posId={r.posId} current={r.ipa} onPick={(v) => setRows(rows.map((x, j) => (j === i ? { ...x, ipa: v } : x)))} />
                </div>
              )}
              <AlreadyThere lang={lang} ipa={r.ipa} />
              {issues.map((x) => (
                <div key={x.message} className="err">
                  {spell(r.ipa, lang.orthography)}: {x.message}
                </div>
              ))}
            </div>
          );
        })}
        {quick && added.length > 0 && (
          <div className="stack tight" aria-label="Just added">
            {added.map((a, k) => (
              <div key={a.id} className={'small row' + (k ? ' faint' : '')} style={{ gap: 8 }}>
                <span>
                  Added: <span className="lang">{a.text}</span>
                </span>
                <button className="btn ghost sm" style={{ padding: '0 6px', minHeight: 22 }} tabIndex={-1} onClick={() => nav(`/l/${lang.id}/dictionary/${a.id}`)}>
                  Open
                </button>
                <button
                  className="btn ghost sm"
                  style={{ padding: '0 6px', minHeight: 22 }}
                  tabIndex={-1}
                  onClick={() => {
                    update((d) => void (d.words = d.words.filter((w) => w.id !== a.id)));
                    setAdded((x) => x.filter((y) => y.id !== a.id));
                  }}
                >
                  Undo
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}

/** "Already in the dictionary": the word being typed exists, or is a form of another word. Saving stays allowed. */
export function AlreadyThere({ lang, ipa, exceptId }: { lang: LanguageDoc; ipa: string; exceptId?: string }) {
  const hits = useMemo(() => alreadyInDictionary(lang, ipa, exceptId), [lang, ipa, exceptId]);
  if (!hits.length) return null;
  return (
    <div className="small" role="status" style={{ color: 'var(--warn)' }}>
      {hits.map((h, k) => (
        <div key={h.wordId + (h.form ?? '')}>
          {k === 0 && !h.form ? 'Already in the dictionary: ' : h.form ? 'Also a form of ' : 'Also: '}
          <span className="lang">{h.spelling}</span> “{h.gloss}”{h.form ? `, ${h.form}` : ''}
        </div>
      ))}
    </div>
  );
}
