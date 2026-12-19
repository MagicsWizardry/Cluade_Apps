import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Lock, LockOpen, Plus, RefreshCw, Trash2, Sparkles, X } from 'lucide-react';
import {
  generateWords, learnWords, inventory, parsePattern, seededRng, spell, uid, dictionaryEntries,
  type LanguageDoc, type SyllablePosition, type GeneratorProfile,
} from '../../engine';
import { update, useLang } from '../store';
import { Field, NumberInput, Seg, TextInput } from '../components/ui';
import { PlayButton, WordPicker } from '../components/lang';
import { QuickAdd, type QuickAddItem } from '../components/QuickAdd';

// ------------------------------------------------- visual pattern builder

interface Slot {
  items: string[];
  optional: boolean;
}

function toSlots(pattern: string): Slot[] {
  const slots: Slot[] = [];
  let i = 0;
  const readToken = (): string | null => {
    const ch = pattern[i];
    if (ch === '{') {
      const end = pattern.indexOf('}', i);
      const t = pattern.slice(i, end < 0 ? pattern.length : end + 1);
      i += t.length;
      return t;
    }
    if (/[A-Z]/.test(ch)) {
      i++;
      return ch;
    }
    let t = '';
    while (i < pattern.length && !/[A-Z(){}\s]/.test(pattern[i])) t += pattern[i++];
    return t || null;
  };
  while (i < pattern.length) {
    const ch = pattern[i];
    if (/\s/.test(ch)) {
      i++;
    } else if (ch === '(') {
      i++;
      const items: string[] = [];
      while (i < pattern.length && pattern[i] !== ')') {
        if (/\s/.test(pattern[i])) {
          i++;
          continue;
        }
        const t = readToken();
        if (t) items.push(t);
        else i++;
      }
      i++;
      slots.push({ items, optional: true });
    } else {
      const t = readToken();
      if (t) slots.push({ items: [t], optional: false });
      else i++;
    }
  }
  return slots;
}

const fromSlots = (slots: Slot[]) => slots.map((s) => (s.optional ? `(${s.items.join('')})` : s.items.join(''))).join('');

function PatternBuilder({ value, onChange, lang }: { value: string; onChange: (v: string) => void; lang: LanguageDoc }) {
  const slots = toSlots(value);
  const [sel, setSel] = useState<number | null>(null);
  const set = (next: Slot[]) => onChange(fromSlots(next));
  const groups = lang.phonology.groups;
  let error = '';
  try {
    parsePattern(value, inventory(lang));
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  const s = sel !== null ? slots[sel] : null;
  return (
    <div className="stack tight">
      <div className="pattern-builder">
        {slots.map((sl, i) => (
          <button
            key={i}
            type="button"
            className={'slot-chip' + (sl.optional ? ' opt' : '') + (sl.items.every((t) => /^[A-Z]$/.test(t)) ? '' : ' lit')}
            style={sel === i ? { boxShadow: '0 0 0 3px var(--accent-soft)', outline: '2px solid var(--accent)' } : undefined}
            onClick={() => setSel(sel === i ? null : i)}
            title={sl.items.map((t) => lang.phonology.groups.find((g) => g.symbol === t)?.name ?? t).join(' + ') + (sl.optional ? ' (optional)' : '')}
          >
            {sl.optional ? `(${sl.items.join('')})` : sl.items.join('')}
          </button>
        ))}
        <select
          className="input sm"
          style={{ width: 'auto' }}
          value=""
          aria-label="Add slot"
          onChange={(e) => {
            if (!e.target.value) return;
            set([...slots, { items: [e.target.value], optional: false }]);
            setSel(slots.length);
          }}
        >
          <option value="">+ slot</option>
          {groups.map((g) => (
            <option key={g.id} value={g.symbol}>
              {g.symbol} — {g.name}
            </option>
          ))}
          {lang.phonology.phonemes.map((p) => (
            <option key={p.ipa} value={p.ipa}>
              /{p.ipa}/
            </option>
          ))}
        </select>
      </div>
      {s && sel !== null && (
        <div className="row" style={{ background: 'var(--bg-2)', padding: 6, borderRadius: 8 }}>
          <label className="check">
            <input type="checkbox" checked={s.optional} onChange={(e) => set(slots.map((x, i) => (i === sel ? { ...x, optional: e.target.checked } : x)))} /> optional
          </label>
          <select
            className="input sm"
            style={{ width: 'auto' }}
            value={s.items.length === 1 ? s.items[0] : ''}
            aria-label="Slot content"
            onChange={(e) => set(slots.map((x, i) => (i === sel ? { ...x, items: [e.target.value] } : x)))}
          >
            {s.items.length !== 1 && <option value="">{s.items.join('')}</option>}
            {groups.map((g) => (
              <option key={g.id} value={g.symbol}>
                {g.symbol} — {g.name}
              </option>
            ))}
            {lang.phonology.phonemes.map((p) => (
              <option key={p.ipa} value={p.ipa}>
                /{p.ipa}/
              </option>
            ))}
            {s.items.length === 1 && !groups.some((g) => g.symbol === s.items[0]) && !lang.phonology.phonemes.some((p) => p.ipa === s.items[0]) && <option value={s.items[0]}>{s.items[0]}</option>}
          </select>
          <button className="btn icon sm" disabled={sel === 0} aria-label="Move left" onClick={() => {
            const n = [...slots];
            [n[sel - 1], n[sel]] = [n[sel], n[sel - 1]];
            set(n);
            setSel(sel - 1);
          }}>
            <ChevronLeft />
          </button>
          <button className="btn icon sm" disabled={sel === slots.length - 1} aria-label="Move right" onClick={() => {
            const n = [...slots];
            [n[sel + 1], n[sel]] = [n[sel], n[sel + 1]];
            set(n);
            setSel(sel + 1);
          }}>
            <ChevronRight />
          </button>
          <button className="btn icon sm danger" aria-label="Remove slot" onClick={() => {
            set(slots.filter((_, i) => i !== sel));
            setSel(null);
          }}>
            <Trash2 />
          </button>
        </div>
      )}
      <div className="row nowrap">
        <TextInput className="sm mono" value={value} onChange={onChange} ariaLabel="Pattern text" />
      </div>
      {error && <div className="err">{error}</div>}
    </div>
  );
}

// ------------------------------------------------------------------ page

function SyllableWeights({ weights, onChange }: { weights: number[]; onChange: (w: number[]) => void }) {
  const w = [...weights];
  while (w.length < 5) w.push(0);
  const total = w.reduce((a, b) => a + b, 0) || 1;
  return (
    <div className="stack tight">
      {w.map((x, i) => (
        <div key={i} className="row nowrap">
          <span className="small nowrap" style={{ width: 82 }}>
            {i + 1} syllable{i ? 's' : ''}
          </span>
          <input type="range" min={0} max={10} step={0.5} value={x} aria-label={`${i + 1} syllables`} onChange={(e) => onChange(w.map((y, j) => (j === i ? Number(e.target.value) : y)))} />
          <span className="tiny faint" style={{ width: 34 }}>
            {Math.round((x / total) * 100)}%
          </span>
        </div>
      ))}
    </div>
  );
}

export default function Generator() {
  const lang = useLang();
  const pt = lang.phonotactics;
  const [seed, setSeed] = useState(1);
  const [posId, setPosId] = useState('');
  const [count, setCount] = useState(36);
  const [adding, setAdding] = useState<QuickAddItem[] | null>(null);
  const pos = lang.grammar.partsOfSpeech.find((p) => p.id === posId);
  const profile: GeneratorProfile | undefined = pos?.generator;
  const posIndex = lang.grammar.partsOfSpeech.findIndex((p) => p.id === posId);

  const existing = useMemo(() => new Set(dictionaryEntries(lang).map((e) => e.lemma)), [lang]);
  const locked = lang.generatorLocked;
  const words = useMemo(
    () => generateWords(lang, { count, rng: seededRng(seed * 7919 + posIndex), profile, avoid: new Set([...existing, ...locked]) }),
    [lang.phonology, lang.phonotactics, seed, count, profile, existing, locked, posIndex],
  );

  const [mode, setMode] = useState<'patterns' | 'learn'>('patterns');
  const [like, setLike] = useState<string[]>([]);
  const [minSyl, setMinSyl] = useState(0);
  const [maxSyl, setMaxSyl] = useState(0);
  const learned = useMemo(
    () =>
      mode === 'learn'
        ? learnWords(lang, { count, posId: posId || undefined, likeWordIds: like, minSyllables: minSyl || undefined, maxSyllables: maxSyl || undefined, rng: seededRng(seed * 7919 + posIndex) })
        : null,
    [mode, lang.words, lang.phonotactics, lang.phonology, count, posId, like, minSyl, maxSyl, seed, posIndex],
  );
  const lockedSet = new Set(locked);
  const shown = learned ? learned.words.filter((w) => !lockedSet.has(w.ipa)) : words.map((ipa) => ({ ipa, existsAs: undefined as string | undefined }));

  const toggleLock = (w: string) =>
    update((d) => {
      d.generatorLocked = d.generatorLocked.includes(w) ? d.generatorLocked.filter((x) => x !== w) : [...d.generatorLocked, w];
    });

  const setProfile = (fn: (g: GeneratorProfile) => void) =>
    update((d) => {
      const p = d.grammar.partsOfSpeech[posIndex];
      p.generator ??= {};
      fn(p.generator);
    }, 'profile' + posId);

  const card = (w: string, isLocked: boolean, exists?: boolean) => (
    <div key={w} className={'gen-word' + (isLocked ? ' locked' : '')}>
      <div className="grow">
        <div className="w">{spell(w, lang.orthography)}</div>
        <div className="i">
          /{w}/{exists && <span className="chip" style={{ marginLeft: 6, fontSize: '0.7rem', padding: '0 6px' }}>in dictionary</span>}
        </div>
      </div>
      <PlayButton ipa={w} />
      <button className="btn ghost icon sm" onClick={() => toggleLock(w)} aria-label={isLocked ? 'Unlock' : 'Lock'} title={isLocked ? 'Unlock' : 'Lock (keep when regenerating)'}>
        {isLocked ? <Lock /> : <LockOpen />}
      </button>
      <button className="btn ghost icon sm" onClick={() => setAdding([{ ipa: w, posId }])} aria-label="Add to dictionary" title="Add to dictionary">
        <Plus />
      </button>
    </div>
  );

  return (
    <div className="content">
      <div className="page-head">
        <div>
          <h1>Word generator</h1>
          <p className="muted">Shape your syllables; sample words update as you change anything.</p>
        </div>
      </div>
      <div className="split">
        <div className="stack">
          <section className="card stack">
            <div className="card-head">
              <div>
                <h2>Syllable patterns</h2>
                <p className="hint">Tap a slot to change it or make it optional (dashed). Weight = how common the pattern is.</p>
              </div>
            </div>
            {pt.patterns.map((p, i) => (
              <div key={p.id} className="rule-card stack tight">
                <PatternBuilder lang={lang} value={p.pattern} onChange={(v) => update((d) => void (d.phonotactics.patterns[i].pattern = v), 'pat' + p.id)} />
                <div className="row">
                  <span className="label">Weight</span>
                  <input
                    type="range"
                    min={0}
                    max={10}
                    step={0.5}
                    value={p.weight}
                    style={{ maxWidth: 160 }}
                    aria-label="Pattern weight"
                    onChange={(e) => update((d) => void (d.phonotactics.patterns[i].weight = Number(e.target.value)), 'pw' + p.id)}
                  />
                  <span className="small">{p.weight}</span>
                  <select
                    className="input sm"
                    style={{ width: 'auto' }}
                    value={p.position}
                    aria-label="Position in word"
                    onChange={(e) => update((d) => void (d.phonotactics.patterns[i].position = e.target.value as SyllablePosition))}
                  >
                    <option value="any">anywhere</option>
                    <option value="initial">first syllable only</option>
                    <option value="medial">middle syllables only</option>
                    <option value="final">last syllable only</option>
                  </select>
                  <button className="btn ghost icon sm" aria-label="Delete pattern" onClick={() => update((d) => void d.phonotactics.patterns.splice(i, 1))}>
                    <Trash2 />
                  </button>
                </div>
              </div>
            ))}
            <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => update((d) => void d.phonotactics.patterns.push({ id: uid('sp_'), pattern: 'CV', weight: 1, position: 'any' }))}>
              <Plus /> Add pattern
            </button>
          </section>

          <section className="card stack">
            <h2>Word length</h2>
            <SyllableWeights weights={pt.syllableWeights} onChange={(w) => update((d) => void (d.phonotactics.syllableWeights = w), 'syl')} />
            <Field label={`Optional slots filled ${Math.round(pt.optionalChance * 100)}% of the time`}>
              <input type="range" min={0} max={1} step={0.05} value={pt.optionalChance} onChange={(e) => update((d) => void (d.phonotactics.optionalChance = Number(e.target.value)), 'opt')} />
            </Field>
          </section>

          <section className="card stack">
            <div>
              <h2>Forbidden sequences</h2>
              <p className="hint">
                Words containing these are never generated and get flagged in the dictionary. Use groups and <b>#</b> for the word edge: <span className="mono">ji</span>, <span className="mono">CCC</span>,{' '}
                <span className="mono">#ŋ</span> (no ŋ at the start), <span className="mono">h#</span>.
              </p>
            </div>
            {pt.forbidden.map((f, i) => {
              let err = '';
              try {
                parsePattern(f, inventory(lang));
              } catch (e) {
                err = e instanceof Error ? e.message : String(e);
              }
              return (
                <div key={i} className="stack tight">
                  <div className="row nowrap">
                    <TextInput className="sm lang" value={f} onChange={(v) => update((d) => void (d.phonotactics.forbidden[i] = v))} />
                    <button className="btn ghost icon sm" aria-label="Delete" onClick={() => update((d) => void d.phonotactics.forbidden.splice(i, 1))}>
                      <Trash2 />
                    </button>
                  </div>
                  {err && <div className="err">{err}</div>}
                </div>
              );
            })}
            <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => update((d) => void d.phonotactics.forbidden.push(''))}>
              <Plus /> Add
            </button>
          </section>
        </div>

        <div className="stack sticky-col">
          <section className="card stack">
            <div className="card-head">
              <div className="row">
                <Sparkles style={{ width: 18, color: 'var(--accent)' }} />
                <h2>Samples</h2>
              </div>
              <div className="row">
                <select className="input sm" style={{ width: 'auto' }} value={posId} onChange={(e) => setPosId(e.target.value)} aria-label="Generate for">
                  <option value="">Any word</option>
                  {lang.grammar.partsOfSpeech.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <select className="input sm" style={{ width: 'auto' }} value={count} onChange={(e) => setCount(Number(e.target.value))} aria-label="How many">
                  {[12, 24, 36, 60, 100].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
                <button className="btn primary sm" onClick={() => setSeed(seed + 1)}>
                  <RefreshCw /> Regenerate
                </button>
              </div>
            </div>
            <Seg
              value={mode}
              onChange={(v) => setMode(v as 'patterns' | 'learn')}
              options={[
                { value: 'patterns', label: 'From my patterns' },
                { value: 'learn', label: 'Learn from my dictionary' },
              ]}
            />
            {mode === 'learn' && (
              <div className="rule-card stack tight">
                <p className="hint">
                  New words that sound like your {pos ? pos.name.toLowerCase() + 's' : 'words'}: which sounds follow which, how long words are and how they end. They still fit your syllable patterns and forbidden
                  sequences.
                </p>
                <div className="row">
                  <span className="label">Syllables</span>
                  <select className="input sm" style={{ width: 'auto' }} value={minSyl} onChange={(e) => setMinSyl(Number(e.target.value))} aria-label="Fewest syllables">
                    <option value={0}>any</option>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <option key={n} value={n}>
                        at least {n}
                      </option>
                    ))}
                  </select>
                  <select className="input sm" style={{ width: 'auto' }} value={maxSyl} onChange={(e) => setMaxSyl(Number(e.target.value))} aria-label="Most syllables">
                    <option value={0}>any</option>
                    {[1, 2, 3, 4, 5, 6].map((n) => (
                      <option key={n} value={n}>
                        at most {n}
                      </option>
                    ))}
                  </select>
                </div>
                <span className="label">More like these words</span>
                <div className="row">
                  {like.map((id) => {
                    const w = lang.words.find((x) => x.id === id);
                    return (
                      <span key={id} className="chip">
                        <span className="lang">{w ? spell(w.lemma, lang.orthography) : id}</span>
                        <button className="btn ghost icon sm" style={{ minHeight: 18, width: 18 }} aria-label="Remove" onClick={() => setLike(like.filter((x) => x !== id))}>
                          <X />
                        </button>
                      </span>
                    );
                  })}
                </div>
                <WordPicker onPick={(w) => setLike((l) => (l.includes(w.id) ? l : [...l, w.id]))} exclude={like} placeholder="Add a word to sound like…" />
                {learned?.tooFew && <div className="banner">{learned.tooFew}</div>}
                {learned && !learned.tooFew && <span className="hint">Learned from {learned.learnedFrom} words.</span>}
              </div>
            )}
            {pos && mode === 'patterns' && (
              <div className="rule-card stack tight">
                <div className="label">{pos.name} shape</div>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={!!profile?.syllableWeights}
                    onChange={(e) => setProfile((g) => (e.target.checked ? (g.syllableWeights = [...pt.syllableWeights]) : delete g.syllableWeights))}
                  />
                  Own word length
                </label>
                {profile?.syllableWeights && <SyllableWeights weights={profile.syllableWeights} onChange={(w) => setProfile((g) => void (g.syllableWeights = w))} />}
                <Field label="Must contain" hint='e.g. "V#" = ends in a vowel, "#C" = starts with a consonant, "a" = contains a'>
                  <TextInput className="sm lang" value={profile?.mustMatch ?? ''} onChange={(v) => setProfile((g) => void (g.mustMatch = v))} placeholder="no requirement" />
                </Field>
              </div>
            )}
            {locked.length > 0 && (
              <>
                <div className="row between">
                  <span className="label">Locked ({locked.length})</span>
                  <div className="row">
                    <button className="btn sm" onClick={() => setAdding(locked.map((ipa) => ({ ipa, posId })))}>
                      <Plus /> Add all to dictionary
                    </button>
                    <button className="btn sm ghost" onClick={() => update((d) => void (d.generatorLocked = []))}>
                      Clear
                    </button>
                  </div>
                </div>
                <div className="gen-words">{locked.map((w) => card(w, true))}</div>
                <div className="divider" />
              </>
            )}
            {shown.length === 0 ? (
              <div className="banner">No words could be made — check your patterns, groups and forbidden sequences.</div>
            ) : (
              <div className="gen-words">{shown.map((w) => card(w.ipa, false, !!w.existsAs))}</div>
            )}
            <div className="row">
              <span className="hint">
                Showing {shown.length}. {mode === 'learn' ? 'Words already in your dictionary are marked.' : 'Words already in the dictionary are skipped.'}
              </span>
              <NumberInput value={seed} onChange={setSeed} min={1} />
              <span className="hint">seed</span>
            </div>
          </section>
        </div>
      </div>
      {adding && <QuickAdd items={adding} onClose={() => setAdding(null)} onAdded={() => update((d) => void (d.generatorLocked = d.generatorLocked.filter((w) => !adding.some((a) => a.ipa === w))))} />}
    </div>
  );
}
