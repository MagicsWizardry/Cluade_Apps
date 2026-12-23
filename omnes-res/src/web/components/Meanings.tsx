import { useState } from 'react';
import { Plus, Wand2, X } from 'lucide-react';
import { allKinds, applyGuess, autoFillable, guessFromList, KIND_GROUPS, kindName, kindOf, markHandSet, type AutoField, type CategoryGuess, needsMeaning, resolveSyntax, spell, uid, type LanguageDoc, type Word } from '../../engine';
import { toast, update } from '../store';
import { askModel } from '../autocat';
import { Seg } from './ui';

/** Tap chips to choose kinds. With groups, "living things" and "things that can act" are offered first. */
export function KindPicker({ lang, value, onChange, groups, allowNew = true }: { lang: LanguageDoc; value: string[]; onChange: (v: string[]) => void; groups?: boolean; allowNew?: boolean }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const kinds = [...(groups ? KIND_GROUPS : []), ...allKinds(lang)];
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  const addKind = () => {
    const n = name.trim().toLowerCase();
    if (!n) return setAdding(false);
    const existing = allKinds(lang).find((k) => k.name === n);
    const id = existing?.id ?? uid('kind_');
    if (!existing)
      update((d) => {
        d.meaningKinds ??= [];
        d.meaningKinds.push({ id, name: n });
      });
    if (!value.includes(id)) onChange([...value, id]);
    setName('');
    setAdding(false);
  };
  return (
    <div className="chips kind-picker">
      {kinds.map((k) => (
        <button key={k.id} type="button" className={'chip' + (value.includes(k.id) ? ' on' : '') + (k.group ? ' group' : '')} aria-pressed={value.includes(k.id)} onClick={() => toggle(k.id)} title={k.group ? k.group.join(', ') : undefined}>
          {k.name}
        </button>
      ))}
      {allowNew &&
        (adding ? (
          <input
            className="input sm"
            style={{ width: 130, height: 26 }}
            autoFocus
            placeholder="new kind"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') addKind();
              if (e.key === 'Escape') setAdding(false);
            }}
            onBlur={addKind}
          />
        ) : (
          <button type="button" className="chip" onClick={() => setAdding(true)} title="Add your own kind">
            <Plus /> kind
          </button>
        ))}
    </div>
  );
}

/** The meaning fields for one word: kinds for nouns, requirements for verbs. */
export function MeaningFields({ lang, word, edit, compact }: { lang: LanguageDoc; word: Word; edit: (fn: (w: Word) => void) => void; compact?: boolean }) {
  const syn = resolveSyntax(lang);
  // a field changed by hand is the author's: it is never filled in automatically again
  const set = (f: 'kinds' | 'subjectKinds' | 'objectKinds') => (v: string[]) =>
    edit((w) => {
      w[f] = v.length ? v : undefined;
      markHandSet(w, f);
    });
  const k = kindOf(syn, word.posId);
  const auto = (f: 'kinds' | 'subjectKinds' | 'objectKinds') =>
    word.auto?.includes(f) ? (
      <span className="chip auto-chip" title="Filled in automatically from the meaning. Change it and it’s yours.">
        auto
      </span>
    ) : null;
  if (k === 'noun')
    return (
      <div className="stack tight">
        {!compact ? (
          <span className="label">
            What kind of thing is it? {auto('kinds')}
          </span>
        ) : (
          auto('kinds')
        )}
        <KindPicker lang={lang} value={word.kinds ?? []} onChange={set('kinds')} />
      </div>
    );
  if (k === 'verb')
    return (
      <div className="stack tight">
        <span className={compact ? 'tiny muted' : 'label'}>Who or what can do it? {auto('subjectKinds')}</span>
        <KindPicker lang={lang} groups value={word.subjectKinds ?? []} onChange={set('subjectKinds')} allowNew={!compact} />
        {word.valency !== 'intransitive' && (
          <>
            <span className={compact ? 'tiny muted' : 'label'}>What is it done to? {auto('objectKinds')}</span>
            <KindPicker lang={lang} groups value={word.objectKinds ?? []} onChange={set('objectKinds')} allowNew={!compact} />
          </>
        )}
        {!compact && <p className="hint">Leave empty for “anything”. Used by the sentence generator, and the checker flags sentences that don’t fit.</p>}
      </div>
    );
  return null;
}

type Suggestion = { guess: CategoryGuess; source: 'word list' | 'model' };

/** Quick marking: go through nouns and verbs and tap their kinds. */
export function MeaningMarker({ lang, onClose }: { lang: LanguageDoc; onClose: () => void }) {
  const syn = resolveSyntax(lang);
  const [unmarkedOnly, setUnmarkedOnly] = useState(true);
  const [which, setWhich] = useState<'all' | 'noun' | 'verb'>('all');
  const [limit, setLimit] = useState(40);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [sugg, setSugg] = useState<Record<string, Suggestion> | null>(null);
  const [skip, setSkip] = useState<Set<string>>(new Set());
  // Keep rows in place while marking: the list is taken when the filter changes, not on every edit.
  const [frozen, setFrozen] = useState<string[] | null>(null);

  const candidates = lang.words.filter((w) => {
    const k = kindOf(syn, w.posId);
    if (k !== 'noun' && k !== 'verb') return false;
    if (which !== 'all' && k !== which) return false;
    return !unmarkedOnly || needsMeaning(w, k);
  });
  const ids = frozen ?? candidates.map((w) => w.id);
  const rows = ids.map((id) => lang.words.find((w) => w.id === id)).filter((w): w is Word => !!w);
  const total = lang.words.filter((w) => ['noun', 'verb'].includes(kindOf(syn, w.posId))).length;
  const marked = lang.words.filter((w) => {
    const k = kindOf(syn, w.posId);
    return (k === 'noun' || k === 'verb') && !needsMeaning(w, k);
  }).length;
  const refilter = (fn: () => void) => {
    fn();
    setFrozen(null);
  };
  if (frozen === null && candidates.length) setFrozen(candidates.map((w) => w.id));

  const editWord = (id: string) => (fn: (w: Word) => void) =>
    update((d) => {
      const w = d.words.find((x) => x.id === id);
      if (w) fn(w as Word);
    }, 'mean' + id);

  /** Words with a field that may still be filled in automatically (empty, or filled automatically before). */
  const fillable = (w: Word) => {
    const k = kindOf(syn, w.posId);
    const fields: AutoField[] = k === 'noun' ? ['kinds'] : k === 'verb' ? ['subjectKinds', 'objectKinds', 'valency'] : [];
    return fields.some((f) => autoFillable(w, f)) && !!w.meanings[0]?.gloss?.trim();
  };
  /** The word list for every word it knows, then the model (when set up) for the rest. */
  const fill = async (useModel: boolean) => {
    setBusy(true);
    setErr('');
    try {
      const pool = rows.filter(fillable);
      if (!pool.length) throw new Error('Every word here already has its categories (or no meaning to go by).');
      const out: Record<string, Suggestion> = {};
      for (const w of pool) {
        const k = kindOf(syn, w.posId) as 'noun' | 'verb';
        const g = guessFromList(w, k);
        if (g && Object.keys(g).length) out[w.id] = { guess: g, source: 'word list' };
      }
      if (useModel) {
        const rest = pool.filter((w) => !out[w.id]).slice(0, 200);
        if (rest.length) {
          try {
            const m = await askModel(lang, rest);
            for (const [id, g] of Object.entries(m)) if (Object.keys(g).length) out[id] = { guess: g, source: 'model' };
          } catch (e) {
            setErr(`The model didn’t answer, so only the word list was used: ${e instanceof Error ? e.message : String(e)}`);
          }
        }
      }
      setSugg(out);
      setSkip(new Set());
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const apply = () => {
    if (!sugg) return;
    let n = 0;
    update((d) => {
      for (const [id, s] of Object.entries(sugg)) {
        if (skip.has(id)) continue;
        const w = d.words.find((x) => x.id === id) as Word | undefined;
        if (w && applyGuess(w, s.guess).length) n++;
      }
    });
    toast(`${n} ${n === 1 ? 'word' : 'words'} filled in`);
    setSugg(null);
  };
  const editSugg = (id: string, g: CategoryGuess) => setSugg((x) => (x ? { ...x, [id]: { ...x[id], guess: g } } : x));

  const marks = Object.entries(lang.meaningMarks ?? {});
  const wordName = (id: string) => {
    const w = lang.words.find((x) => x.id === id);
    return w ? w.meanings[0]?.gloss || spell(w.lemma, lang.orthography) : '?';
  };

  return (
    <div className="stack">
      <div className="card stack">
        <div className="row between">
          <div>
            <h2>Mark word meanings</h2>
            <p className="hint">
              {marked} of {total} nouns and verbs marked. Kinds let the generator make sensible sentences, and the checker flag ones that don’t fit.
            </p>
          </div>
          <button className="btn sm" onClick={onClose}>
            Done
          </button>
        </div>
        <div className="progress">
          <div style={{ width: (total ? (marked / total) * 100 : 0) + '%' }} />
        </div>
        <div className="row">
          <Seg value={which} onChange={(v) => refilter(() => setWhich(v))} options={[{ value: 'all', label: 'Nouns & verbs' }, { value: 'noun', label: 'Nouns' }, { value: 'verb', label: 'Verbs' }]} />
          <label className="check small">
            <input type="checkbox" checked={unmarkedOnly} onChange={(e) => refilter(() => setUnmarkedOnly(e.target.checked))} /> Unmarked only
          </label>
          <button className="btn primary sm" onClick={() => fill(true)} disabled={busy} title="The built-in word list, then the model set up under AI & corpus for the rest. You review before anything is saved.">
            <Wand2 /> {busy ? 'Working…' : 'Fill in categories'}
          </button>
          <button className="btn ghost sm" onClick={() => fill(false)} disabled={busy} title="Only the built-in word list: instant, works offline">
            Word list only
          </button>
          {unmarkedOnly && (
            <button className="btn ghost sm" onClick={() => setFrozen(null)} title="Hide the words you just marked">
              Refresh list
            </button>
          )}
        </div>
        {err && <div className="banner bad">{err}</div>}
      </div>

      {sugg && (
        <div className="card stack">
          <h2>Suggestions to review</h2>
          <p className="hint">Untick any you disagree with, then apply. Nothing changes until you do.</p>
          {Object.keys(sugg).length === 0 && <p className="muted">The model had no suggestions.</p>}
          {Object.entries(sugg).map(([id, sg]) => {
            const w = lang.words.find((x) => x.id === id);
            const g = sg.guess;
            const verb = w && kindOf(syn, w.posId) === 'verb';
            return (
              <div key={id} className="sugg-row stack tight">
                <label className="check">
                  <input type="checkbox" checked={!skip.has(id)} onChange={() => setSkip((x) => (x.has(id) ? new Set([...x].filter((y) => y !== id)) : new Set([...x, id])))} aria-label={`Use the suggestion for ${wordName(id)}`} />
                  <b>{wordName(id)}</b>
                  <span className="tiny faint">from the {sg.source}</span>
                </label>
                {!verb ? (
                  <KindPicker lang={lang} value={g.kinds ?? []} onChange={(v) => editSugg(id, { ...g, kinds: v })} allowNew={false} />
                ) : (
                  <div className="stack tight" style={{ paddingLeft: 24 }}>
                    <span className="tiny muted">Done by</span>
                    <KindPicker lang={lang} groups value={g.subjectKinds ?? []} onChange={(v) => editSugg(id, { ...g, subjectKinds: v })} allowNew={false} />
                    <label className="check small">
                      <input type="checkbox" checked={g.valency !== 'intransitive'} onChange={(e) => editSugg(id, { ...g, valency: e.target.checked ? 'transitive' : 'intransitive' })} /> Takes an object
                    </label>
                    {g.valency !== 'intransitive' && (
                      <>
                        <span className="tiny muted">Done to</span>
                        <KindPicker lang={lang} groups value={g.objectKinds ?? []} onChange={(v) => editSugg(id, { ...g, objectKinds: v })} allowNew={false} />
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          <div className="row">
            <button className="btn primary sm" onClick={apply} disabled={!Object.keys(sugg).length}>
              Apply {Object.keys(sugg).length - skip.size}
            </button>
            <button className="btn sm" onClick={() => setSugg(null)}>
              Discard
            </button>
          </div>
        </div>
      )}

      <div className="card pad-0">
        {rows.length === 0 ? (
          <p className="muted" style={{ padding: 16 }}>
            {unmarkedOnly ? 'Every noun and verb here is marked. 🎉' : 'No nouns or verbs yet.'}
          </p>
        ) : (
          rows.slice(0, limit).map((w) => (
            <div key={w.id} className="mark-row">
              <div className="mark-word">
                <span className="lang head">{spell(w.lemma, lang.orthography)}</span>
                <span className="small muted">{w.meanings.map((m) => m.gloss).filter(Boolean).join('; ') || '—'}</span>
              </div>
              <div className="grow">
                <MeaningFields lang={lang} word={w} edit={editWord(w.id)} compact />
              </div>
            </div>
          ))
        )}
        {rows.length > limit && (
          <button className="btn ghost" style={{ margin: 8 }} onClick={() => setLimit(limit + 60)}>
            Show more ({rows.length - limit})
          </button>
        )}
      </div>

      {marks.length > 0 && (
        <div className="card stack">
          <h2>Your decisions on flagged sentences</h2>
          <p className="hint">Pairings you accepted aren’t flagged again; ones you called mistakes always are. Remove one to go back to the normal check.</p>
          {marks.map(([key, v]) => {
            const [verbId, role, nounId] = key.split('|');
            return (
              <div key={key} className="row">
                <span className={'chip ' + (v === 'ok' ? 'ok' : 'bad')}>{v === 'ok' ? 'accepted' : 'mistake'}</span>
                <span className="small">
                  “{wordName(nounId)}” as the {role} of “{wordName(verbId)}”
                </span>
                <button
                  className="btn ghost icon sm"
                  aria-label="Remove decision"
                  onClick={() =>
                    update((d) => {
                      if (d.meaningMarks) delete d.meaningMarks[key];
                    })
                  }
                >
                  <X />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
