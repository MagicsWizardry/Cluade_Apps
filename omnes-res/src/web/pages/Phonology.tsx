import { useMemo, useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Plus, RotateCcw, Trash2, Wand2 } from 'lucide-react';
import {
  BACKNESS, HEIGHTS, MANNERS, MODIFIERS, NATURAL_CLASSES, OTHER_CONSONANTS, PLACES, VOWELS,
  chartCell, describe, groupMembers, read, spell, uid, alphabetOf, defaultAlphabet, dictionaryEntries, type AlphabetLetter, type LanguageDoc, type StressRule,
} from '../../engine';
import { update, useLang } from '../store';
import { Field, Seg, TextInput } from '../components/ui';
import { PlayButton, PlaySequenceButton } from '../components/lang';

const DEFAULT_SPELLING: Record<string, string> = {
  ʃ: 'sh', ʒ: 'zh', tʃ: 'ch', dʒ: 'j', ŋ: 'ng', j: 'y', θ: 'th', ð: 'dh', x: 'kh', ɣ: 'gh', ɲ: 'ny', ʔ: "'", ɾ: 'r', ʎ: 'ly',
  ɕ: 'ś', ʑ: 'ź', χ: 'kh', ħ: 'ḥ', ʕ: 'ʿ', ʂ: 'ṣ', ʐ: 'ẓ', ɹ: 'r', ɻ: 'r', ɬ: 'lh', ɸ: 'ph', β: 'bh', ç: 'hy', ɡ: 'g',
  ɛ: 'è', ɔ: 'ò', ə: 'ë', ɪ: 'ı', ʊ: 'ů', æ: 'ä', ɑ: 'â', ɨ: 'ŷ', ø: 'ö', œ: 'ö', y: 'ü', ʌ: 'ạ', ɯ: 'ư', ɒ: 'å', ts: 'ts', dz: 'dz',
};

export function defaultSpelling(ipa: string): string {
  if (DEFAULT_SPELLING[ipa]) return DEFAULT_SPELLING[ipa];
  if (ipa.endsWith('ː')) return defaultSpelling(ipa.slice(0, -1)).replace(/^([aeiou])$/, (m) => ({ a: 'ā', e: 'ē', i: 'ī', o: 'ō', u: 'ū' })[m] ?? m + m);
  if (ipa.endsWith('ʰ')) return defaultSpelling(ipa.slice(0, -1)) + 'h';
  if (ipa.endsWith('ʷ')) return defaultSpelling(ipa.slice(0, -1)) + 'w';
  if (ipa.endsWith('ʲ')) return defaultSpelling(ipa.slice(0, -1)) + 'y';
  return ipa;
}

export function toggleSound(ipa: string) {
  update((d) => {
    const i = d.phonology.phonemes.findIndex((p) => p.ipa === ipa);
    if (i >= 0) {
      d.phonology.phonemes.splice(i, 1);
      for (const g of d.phonology.groups) g.members = g.members.filter((m) => m !== ipa);
    } else {
      d.phonology.phonemes.push({ ipa, weight: 1 });
      if (!d.orthography.entries.some((e) => e.ipa === ipa)) d.orthography.entries.push({ ipa, spelling: defaultSpelling(ipa) });
    }
  });
}

function SoundBtn({ ipa, has }: { ipa: string; has: boolean }) {
  return (
    <button type="button" className={'sound' + (has ? ' on' : '')} title={describe(ipa)} onClick={() => toggleSound(ipa)} aria-pressed={has}>
      {ipa}
    </button>
  );
}

function ConsonantChart({ have }: { have: Set<string> }) {
  return (
    <div className="scroll-x">
      <table className="ipa-chart">
        <thead>
          <tr>
            <th />
            {PLACES.map((p) => (
              <th key={p}>{p.replace('postalveolar', 'post-alv.').replace('labiodental', 'labio-dental').replace('pharyngeal', 'pharyng.')}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {MANNERS.map((m) => (
            <tr key={m}>
              <th className="rowh">{m}</th>
              {PLACES.map((p) => {
                const cell = chartCell(m, p);
                if (cell === null) return <td key={p} className="na" />;
                if (!cell) return <td key={p} />;
                return (
                  <td key={p}>
                    <div className="pair">
                      {cell[0] ? <SoundBtn ipa={cell[0]} has={have.has(cell[0])} /> : <span className="ghost" />}
                      {cell[1] ? <SoundBtn ipa={cell[1]} has={have.has(cell[1])} /> : <span className="ghost" />}
                    </div>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function VowelChart({ have }: { have: Set<string> }) {
  return (
    <div className="scroll-x">
      <table className="ipa-chart">
        <thead>
          <tr>
            <th />
            {BACKNESS.map((b) => (
              <th key={b}>{b}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {HEIGHTS.map((h, hi) => (
            <tr key={h}>
              <th className="rowh">{h}</th>
              {BACKNESS.map((b, bi) => {
                const vs = VOWELS.filter((v) => v.height === h && v.backness === b);
                return (
                  <td key={b} style={{ paddingLeft: 3 + (bi === 0 ? hi * 4 : 0) }}>
                    <div className="pair">
                      {[false, true].map((r) => {
                        const v = vs.find((x) => x.rounded === r);
                        return v ? <SoundBtn key={String(r)} ipa={v.ipa} has={have.has(v.ipa)} /> : <span key={String(r)} className="ghost" />;
                      })}
                    </div>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CustomSound() {
  const [base, setBase] = useState('');
  const [mods, setMods] = useState<string[]>([]);
  const lang = useLang();
  const result = (base + mods.join('')).normalize('NFC');
  const exists = lang.phonology.phonemes.some((p) => p.ipa === result);
  return (
    <div className="stack tight">
      <div className="label">Build a sound (long vowels, aspirates, diphthongs…)</div>
      <div className="row">
        <input className="input lang sm" style={{ width: 120 }} placeholder="base, e.g. a or ai" value={base} onChange={(e) => setBase(e.target.value)} />
        <span className="lang" style={{ fontSize: '1.4rem', minWidth: 40 }}>
          {result || '—'}
        </span>
        <button
          className="btn sm primary"
          disabled={!result || exists}
          onClick={() => {
            toggleSound(result);
            setBase('');
            setMods([]);
          }}
        >
          <Plus /> Add
        </button>
        {result && <span className="hint">{describe(result)}</span>}
      </div>
      <div className="chips">
        {MODIFIERS.map((m) => (
          <button
            key={m.mark}
            className={'chip' + (mods.includes(m.mark) ? ' on' : '')}
            onClick={() => setMods(mods.includes(m.mark) ? mods.filter((x) => x !== m.mark) : [...mods, m.mark])}
          >
            <span className="lang">{m.combining ? '◌' + m.mark : m.mark}</span> {m.name}
          </button>
        ))}
      </div>
    </div>
  );
}

function Inventory({ lang }: { lang: LanguageDoc }) {
  const spellingOf = (ipa: string) => lang.orthography.entries.find((e) => e.ipa === ipa)?.spelling ?? '';
  const total = round1(lang.phonology.phonemes.reduce((s, p) => s + Math.max(0, p.weight), 0));
  const off = lang.phonology.phonemes.length > 0 && Math.abs(total - 100) >= 0.05;
  return (
    <div className="stack tight">
      <div className="scroll-x">
        <table className="tbl compact">
          <thead>
            <tr>
              <th>Sound</th>
              <th>Spelled</th>
              <th style={{ minWidth: 150 }}>How common</th>
              <th className="hide-mobile">Description</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {lang.phonology.phonemes.map((p, i) => (
              <tr key={p.ipa}>
                <td className="lang" style={{ fontSize: '1.15rem' }}>
                  <span className="row nowrap" style={{ gap: 4 }}>
                    <PlayButton ipa={p.ipa} />
                    {p.ipa}
                  </span>
                </td>
                <td>
                  <TextInput
                    className="sm lang"
                    value={spellingOf(p.ipa)}
                    onChange={(v) =>
                      update((d) => {
                        const e = d.orthography.entries.find((x) => x.ipa === p.ipa);
                        if (e) e.spelling = v;
                        else d.orthography.entries.push({ ipa: p.ipa, spelling: v });
                      })
                    }
                  />
                </td>
                <td>
                  <PercentInput
                    value={p.weight}
                    label={`How common ${p.ipa} is, in percent`}
                    onChange={(v) => update((d) => void (d.phonology.phonemes[i].weight = v), 'w' + p.ipa)}
                  />
                </td>
                <td className="hide-mobile small muted">{describe(p.ipa)}</td>
                <td>
                  <button className="btn ghost icon sm" onClick={() => toggleSound(p.ipa)} aria-label={`Remove ${p.ipa}`}>
                    <Trash2 />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {off && (
        <div className="banner" role="status">
          <AlertTriangle style={{ width: 16, flex: 'none' }} />
          <span style={{ flex: '1 1 160px' }}>These add up to {total}%, not 100%.</span>
          <button className="btn sm" onClick={scaleTo100}>
            Scale to 100%
          </button>
        </div>
      )}
    </div>
  );
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Rescale all weights so they add up to 100, keeping their proportions. */
function scaleTo100() {
  update((d) => {
    const ps = d.phonology.phonemes;
    const sum = ps.reduce((s, p) => s + Math.max(0, p.weight), 0);
    for (const p of ps) p.weight = sum > 0 ? round2((Math.max(0, p.weight) / sum) * 100) : round2(100 / ps.length);
  });
}

/** Typable percentage; keeps the text while typing so "0." or an empty box don't jump. */
function PercentInput({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <span className="row nowrap" style={{ gap: 4 }}>
      <input
        className="input sm"
        style={{ width: 72, textAlign: 'right' }}
        inputMode="decimal"
        aria-label={label}
        value={text ?? String(value)}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          const t = e.target.value.replace(',', '.');
          setText(t);
          const n = Number(t);
          if (t.trim() !== '' && Number.isFinite(n) && n >= 0) onChange(round2(n));
        }}
        onBlur={() => setText(null)}
      />
      <span className="small muted">%</span>
    </span>
  );
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

function Groups({ lang }: { lang: LanguageDoc }) {
  const phonemes = lang.phonology.phonemes.map((p) => p.ipa);
  const used = new Set(lang.phonology.groups.map((g) => g.symbol));
  const free = LETTERS.filter((l) => !used.has(l));
  return (
    <div className="stack">
      {lang.phonology.groups.map((g, gi) => {
        const members = groupMembers(g, phonemes);
        return (
          <div key={g.id} className="rule-card stack tight">
            <div className="row">
              <select
                className="input sm"
                style={{ width: 64, fontWeight: 700 }}
                value={g.symbol}
                aria-label="Symbol"
                onChange={(e) => update((d) => void (d.phonology.groups[gi].symbol = e.target.value))}
              >
                {[g.symbol, ...free].map((l) => (
                  <option key={l}>{l}</option>
                ))}
              </select>
              <div className="grow">
                <TextInput className="sm" value={g.name} onChange={(v) => update((d) => void (d.phonology.groups[gi].name = v))} />
              </div>
              <select
                className="input sm"
                style={{ width: 'auto' }}
                value={g.natural ?? ''}
                aria-label="Membership"
                onChange={(e) =>
                  update((d) => {
                    const gg = d.phonology.groups[gi];
                    if (e.target.value) {
                      gg.natural = e.target.value;
                    } else {
                      gg.members = groupMembers(gg, phonemes);
                      delete gg.natural;
                    }
                  })
                }
              >
                <option value="">Hand-picked</option>
                {NATURAL_CLASSES.map((n) => (
                  <option key={n.key} value={n.key}>
                    Auto: {n.name.toLowerCase()}
                  </option>
                ))}
              </select>
              <button className="btn ghost icon sm" aria-label="Delete group" onClick={() => update((d) => void d.phonology.groups.splice(gi, 1))}>
                <Trash2 />
              </button>
            </div>
            {g.natural ? (
              <div className="row">
                {members.map((m) => (
                  <span key={m} className="sound sm on" style={{ cursor: 'default' }}>
                    {m}
                  </span>
                ))}
                {!members.length && <span className="hint">No matching sounds yet</span>}
                <span className="hint">updates automatically</span>
              </div>
            ) : (
              <div className="row">
                {phonemes.map((m) => (
                  <button
                    key={m}
                    className={'sound sm' + (g.members.includes(m) ? ' on' : '')}
                    onClick={() =>
                      update((d) => {
                        const gg = d.phonology.groups[gi];
                        gg.members = gg.members.includes(m) ? gg.members.filter((x) => x !== m) : [...gg.members, m];
                      })
                    }
                  >
                    {m}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
      <div className="row">
        <span className="label">Add group:</span>
        {NATURAL_CLASSES.filter((n) => !lang.phonology.groups.some((g) => g.natural === n.key)).slice(0, 10).map((n) => (
          <button
            key={n.key}
            className="chip"
            disabled={!free.length}
            onClick={() =>
              update((d) =>
                void d.phonology.groups.push({ id: uid('g_'), symbol: used.has(n.symbol) ? free[0] : n.symbol, name: n.name, members: [], natural: n.key }),
              )
            }
          >
            <Plus /> {n.name}
          </button>
        ))}
        <button
          className="chip"
          disabled={!free.length}
          onClick={() => update((d) => void d.phonology.groups.push({ id: uid('g_'), symbol: free[0], name: 'New group', members: [] }))}
        >
          <Plus /> Custom
        </button>
      </div>
    </div>
  );
}

/** Groups of the alphabet: a letter and the letters that sort with it (a, ā). */
function groupsOf(alpha: AlphabetLetter[]): { head: AlphabetLetter; members: AlphabetLetter[] }[] {
  const out: { head: AlphabetLetter; members: AlphabetLetter[] }[] = [];
  for (const l of alpha) {
    const g = l.sortsWith ? out.find((x) => x.head.letter === l.sortsWith) : undefined;
    if (g) g.members.push(l);
    else out.push({ head: { letter: l.letter }, members: [] });
  }
  return out;
}
const flatten = (gs: { head: AlphabetLetter; members: AlphabetLetter[] }[]) => gs.flatMap((g) => [g.head, ...g.members.map((m) => ({ letter: m.letter, sortsWith: g.head.letter }))]);

/** The author's own alphabet order: letters as chips, letters that sort together shown as one group. */
export function AlphabetOrder({ lang }: { lang: LanguageDoc }) {
  const alpha = alphabetOf(lang.orthography);
  const groups = groupsOf(alpha);
  const [sel, setSel] = useState<string | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const [adding, setAdding] = useState('');
  const own = !!lang.orthography.alphabet?.length;
  const save = (gs: { head: AlphabetLetter; members: AlphabetLetter[] }[]) => update((d) => void (d.orthography.alphabet = flatten(gs)));
  const where = (letter: string) => {
    const gi = groups.findIndex((g) => g.head.letter === letter || g.members.some((m) => m.letter === letter));
    return { gi, mi: gi < 0 ? -1 : groups[gi].members.findIndex((m) => m.letter === letter) };
  };
  const clone = () => groups.map((g) => ({ head: { ...g.head }, members: g.members.map((m) => ({ ...m })) }));
  const move = (letter: string, dir: -1 | 1) => {
    const gs = clone();
    const { gi, mi } = where(letter);
    if (gi < 0) return;
    if (mi < 0) {
      const j = gi + dir;
      if (j < 0 || j >= gs.length) return;
      [gs[gi], gs[j]] = [gs[j], gs[gi]];
    } else {
      const ms = gs[gi].members;
      const j = mi + dir;
      if (j < 0 || j >= ms.length) return;
      [ms[mi], ms[j]] = [ms[j], ms[mi]];
    }
    save(gs);
  };
  const ownPlace = (letter: string) => {
    const gs = clone();
    const { gi, mi } = where(letter);
    if (mi < 0) return;
    const [m] = gs[gi].members.splice(mi, 1);
    gs.splice(gi + 1, 0, { head: { letter: m.letter }, members: [] });
    save(gs);
  };
  const withPrevious = (letter: string) => {
    const gs = clone();
    const { gi, mi } = where(letter);
    if (mi >= 0 || gi <= 0) return;
    const [g] = gs.splice(gi, 1);
    gs[gi - 1].members.push({ letter: g.head.letter }, ...g.members.map((m) => ({ letter: m.letter })));
    save(gs);
  };
  const remove = (letter: string) => {
    const gs = clone();
    const { gi, mi } = where(letter);
    if (gi < 0) return;
    if (mi >= 0) gs[gi].members.splice(mi, 1);
    else {
      const [g] = gs.splice(gi, 1);
      // the letters that sorted with it keep their place
      gs.splice(gi, 0, ...g.members.map((m) => ({ head: { letter: m.letter }, members: [] })));
    }
    save(gs);
    setSel(null);
  };
  /** Drop a letter just before another, as a letter of its own. */
  const dropBefore = (letter: string, target: string) => {
    if (letter === target) return;
    const gs = clone();
    const { gi, mi } = where(letter);
    if (gi < 0) return;
    let moved: { head: AlphabetLetter; members: AlphabetLetter[] };
    if (mi >= 0) moved = { head: { letter: gs[gi].members.splice(mi, 1)[0].letter }, members: [] };
    else moved = gs.splice(gi, 1)[0];
    const ti = gs.findIndex((g) => g.head.letter === target || g.members.some((m) => m.letter === target));
    gs.splice(ti < 0 ? gs.length : ti, 0, moved);
    save(gs);
  };
  const add = () => {
    const l = adding.trim().toLowerCase().normalize('NFC');
    if (!l || alpha.some((a) => a.letter === l)) return setAdding('');
    save([...clone(), { head: { letter: l }, members: [] }]);
    setAdding('');
  };
  const spellings = [...new Set(lang.orthography.entries.map((e) => (e.spelling ?? '').toLowerCase().normalize('NFC')).filter(Boolean))];
  const unplaced = spellings.filter((x) => !alpha.some((a) => a.letter === x));
  const sample = dictionaryEntries(lang).slice(0, 12).map((e) => e.spelling);
  const chip = (l: AlphabetLetter, member: boolean) => (
    <button
      key={l.letter}
      type="button"
      draggable
      onDragStart={() => setDrag(l.letter)}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (drag) dropBefore(drag, l.letter);
        setDrag(null);
      }}
      className={'alpha-chip lang' + (member ? ' member' : '') + (sel === l.letter ? ' on' : '')}
      onClick={() => setSel(sel === l.letter ? null : l.letter)}
      aria-pressed={sel === l.letter}
      title={member ? `Sorts with ${l.sortsWith ?? ''}` : 'Tap to move it, or drag it before another letter'}
    >
      {l.letter}
    </button>
  );
  const s = sel ? where(sel) : null;
  return (
    <div className="stack" aria-label="Alphabet order">
      <div className="card-head">
        <div>
          <h2>Alphabet order</h2>
          <p className="hint">
            Words are sorted by this order everywhere: dictionary, search, word lists and the printed dictionary. A letter of two or more characters (sh, au) counts as one letter. Letters in one box sort together
            (ā with a): words are compared as if they were the same letter, and only a tie puts the first letter first.
          </p>
        </div>
        {own && (
          <button className="btn ghost sm" onClick={() => update((d) => void delete d.orthography.alphabet)} title="Go back to the order of the spelling list">
            <RotateCcw /> Reset
          </button>
        )}
      </div>
      <div className="alpha-row">
        {groups.map((g) => (
          <span key={g.head.letter} className={'alpha-group' + (g.members.length ? ' grouped' : '')}>
            {chip(g.head, false)}
            {g.members.map((m) => chip({ ...m, sortsWith: g.head.letter }, true))}
          </span>
        ))}
      </div>
      {sel && s && s.gi >= 0 && (
        <div className="row">
          <span className="small">
            <b className="lang">{sel}</b> {s.mi >= 0 ? `sorts with ${groups[s.gi].head.letter}` : 'has its own place'}
          </span>
          <button className="btn sm" onClick={() => move(sel, -1)} aria-label="Move earlier">
            <ArrowLeft /> Earlier
          </button>
          <button className="btn sm" onClick={() => move(sel, 1)} aria-label="Move later">
            Later <ArrowRight />
          </button>
          {s.mi >= 0 ? (
            <button className="btn sm" onClick={() => ownPlace(sel)}>
              Give it its own place
            </button>
          ) : (
            s.gi > 0 && (
              <button className="btn sm" onClick={() => withPrevious(sel)}>
                Sort with {groups[s.gi - 1].head.letter}
              </button>
            )
          )}
          <button className="btn ghost sm" onClick={() => remove(sel)} aria-label="Remove from the alphabet">
            <Trash2 /> Remove
          </button>
        </div>
      )}
      <div className="row">
        <input className="input sm lang" style={{ width: 120 }} value={adding} onChange={(e) => setAdding(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} placeholder="e.g. au" aria-label="New letter" />
        <button className="btn sm" onClick={add} disabled={!adding.trim()}>
          <Plus /> Add letter
        </button>
        {unplaced.length > 0 && (
          <span className="hint">
            Not placed (sorted after the rest): {unplaced.map((u) => (
              <button key={u} className="btn ghost sm lang" style={{ padding: '0 6px', minHeight: 22 }} onClick={() => save([...clone(), { head: { letter: u }, members: [] }])} title="Add to the end">
                {u}
              </button>
            ))}
          </span>
        )}
      </div>
      {sample.length > 1 && <p className="small muted">Your dictionary begins: <span className="lang">{sample.join(', ')}</span></p>}
      {!own && defaultAlphabet(lang.orthography).length > 0 && <p className="hint">Made from your spelling list. Any change here saves your own order.</p>}
    </div>
  );
}

function Orthography({ lang }: { lang: LanguageDoc }) {
  const [test, setTest] = useState('');
  const [testIpa, setTestIpa] = useState('');
  const inv = new Set(lang.phonology.phonemes.map((p) => p.ipa));
  const missing = lang.phonology.phonemes.filter((p) => !lang.orthography.entries.some((e) => e.ipa === p.ipa));
  const entries = lang.orthography.entries;
  const move = (i: number, dir: -1 | 1) =>
    update((d) => {
      const e = d.orthography.entries;
      const j = i + dir;
      if (j < 0 || j >= e.length) return;
      [e[i], e[j]] = [e[j], e[i]];
    });
  return (
    <div className="stack">
      <p className="hint">How each sound is written. Entries can be sequences, like a sound pair with one letter. The alphabet order is set below.</p>
      {missing.length > 0 && (
        <div className="banner">
          No spelling for {missing.map((m) => m.ipa).join(', ')}
          <button
            className="btn sm"
            onClick={() => update((d) => missing.forEach((m) => d.orthography.entries.push({ ipa: m.ipa, spelling: defaultSpelling(m.ipa) })))}
          >
            <Wand2 /> Add defaults
          </button>
        </div>
      )}
      <div className="scroll-x">
        <table className="tbl compact">
          <thead>
            <tr>
              <th>#</th>
              <th>Sound(s)</th>
              <th>Written as</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {entries.map((e, i) => (
              <tr key={i + e.ipa}>
                <td className="faint tiny">{i + 1}</td>
                <td style={{ width: '40%' }}>
                  <TextInput className="sm lang" value={e.ipa} onChange={(v) => update((d) => void (d.orthography.entries[i].ipa = v.normalize('NFC')))} />
                  {!inv.has(e.ipa) && [...e.ipa].length === 1 && <span className="hint">not in your sounds</span>}
                </td>
                <td>
                  <TextInput className="sm lang" value={e.spelling} onChange={(v) => update((d) => void (d.orthography.entries[i].spelling = v.normalize('NFC')))} />
                </td>
                <td className="nowrap">
                  <button className="btn ghost icon sm" onClick={() => move(i, -1)} aria-label="Move up">
                    <ArrowUp />
                  </button>
                  <button className="btn ghost icon sm" onClick={() => move(i, 1)} aria-label="Move down">
                    <ArrowDown />
                  </button>
                  <button className="btn ghost icon sm" onClick={() => update((d) => void d.orthography.entries.splice(i, 1))} aria-label="Delete">
                    <Trash2 />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => update((d) => void d.orthography.entries.push({ ipa: '', spelling: '' }))}>
        <Plus /> Add spelling rule
      </button>
      <div className="divider" />
      <AlphabetOrder lang={lang} />
      <div className="fields">
        <Field label="Try spelling → sounds">
          <input className="input lang" value={test} onChange={(e) => setTest(e.target.value)} placeholder="type a word" />
          {test && <span className="ipa">/{read(test, lang.orthography).ipa}/</span>}
        </Field>
        <Field label="Try sounds → spelling">
          <input className="input lang" value={testIpa} onChange={(e) => setTestIpa(e.target.value)} placeholder="IPA" />
          {testIpa && <span className="lang">{spell(testIpa, lang.orthography)}</span>}
        </Field>
      </div>
    </div>
  );
}

/** "Changes at the start of a word": a word's first sound changed by the word before it (Welsh "y ferch" from merch). */
function InitialChanges() {
  const lang = useLang();
  const list = lang.grammar.initialChanges ?? [];
  const set = (fn: (l: NonNullable<LanguageDoc['grammar']['initialChanges']>) => void) => update((d) => fn((d.grammar.initialChanges ??= [])));
  const values = lang.grammar.categories.flatMap((c) => c.values.map((v) => ({ key: `${c.id}=${v.id}`, label: `${c.name}: ${v.name}` })));
  const toRec = (keys: string[]) => {
    const out: Record<string, string[]> = {};
    for (const k of keys) {
      const [c, v] = k.split('=');
      (out[c] ??= []).push(v);
    }
    return Object.keys(out).length ? out : undefined;
  };
  const fromRec = (r?: Record<string, string[]>) => Object.entries(r ?? {}).flatMap(([c, vs]) => vs.map((v) => `${c}=${v}`));
  return (
    <details className="card stack">
      <summary className="label">Changes at the start of a word ({list.length})</summary>
      <span className="hint">A word’s first sound changed by the word before it (Welsh “y ferch” from merch). Applied when building sentences; when reading, a changed word is found under its own form.</span>
      {list.map((r, i) => (
        <div key={r.id} className="stack tight" style={{ borderTop: '1px solid var(--line)', paddingTop: 8 }}>
          <div className="row">
            <TextInput aria-label="Change name" value={r.name} onChange={(v) => set((l) => void (l[i].name = v))} />
            <button className="btn ghost icon sm" aria-label="Delete this change" onClick={() => set((l) => void l.splice(i, 1))}>
              <Trash2 size={14} />
            </button>
          </div>
          <Field label="After the word">
            <select className="input sm" aria-label="After the word" value={r.afterWordIds?.[0] ?? ''} onChange={(e) => set((l) => void (l[i].afterWordIds = e.target.value ? [e.target.value] : undefined))}>
              <option value="">any word with the values below</option>
              {lang.words.map((w) => (
                <option key={w.id} value={w.id}>
                  {spell(w.lemma, lang.orthography)} — {w.meanings[0]?.gloss}
                </option>
              ))}
            </select>
          </Field>
          {(['afterValues', 'ownValues'] as const).map((which) => (
            <Field key={which} label={which === 'afterValues' ? 'Or after a word with' : 'On a word with'}>
              <select
                multiple
                className="input sm"
                aria-label={which === 'afterValues' ? 'After a word with' : 'On a word with'}
                value={fromRec(r[which])}
                onChange={(e) => set((l) => void (l[i][which] = toRec([...e.target.selectedOptions].map((o) => o.value))))}
              >
                {values.map((v) => (
                  <option key={v.key} value={v.key}>
                    {v.label}
                  </option>
                ))}
              </select>
            </Field>
          ))}
          <Field label="Sounds that change (first match wins)" hint="Written as m > f, p > b">
            <TextInput
              aria-label="Sounds that change"
              value={r.changes.map(([a, b]) => `${a} > ${b}`).join(', ')}
              onChange={(v) => set((l) => void (l[i].changes = v.split(',').map((x) => x.split('>').map((y) => y.trim()) as [string, string]).filter(([a, b]) => a && b !== undefined)))}
            />
          </Field>
        </div>
      ))}
      <button className="btn sm" onClick={() => set((l) => void l.push({ id: uid('ic_'), name: 'soft change', changes: [] }))}>
        <Plus size={14} /> Add a change
      </button>
    </details>
  );
}

export default function Phonology() {
  const lang = useLang();
  const have = useMemo(() => new Set(lang.phonology.phonemes.map((p) => p.ipa)), [lang.phonology.phonemes]);
  const others = OTHER_CONSONANTS;
  return (
    <div className="content">
      <div className="page-head">
        <div>
          <h1>Sounds & spelling</h1>
          <p className="muted">Tap sounds to add or remove them. Groups you name here (like C for consonants) are used in syllable patterns and sound rules.</p>
        </div>
      </div>
      <div className="stack loose">
        <InitialChanges />
        <section className="card stack">
          <div className="card-head">
            <h2>Consonants</h2>
            <span className="hint">left = voiceless, right = voiced</span>
          </div>
          <ConsonantChart have={have} />
          <div className="label">Affricates and other consonants</div>
          <div className="row">
            {others.map((c) => (
              <SoundBtn key={c.ipa} ipa={c.ipa} has={have.has(c.ipa)} />
            ))}
          </div>
        </section>
        <div className="split even">
          <section className="card stack">
            <div className="card-head">
              <h2>Vowels</h2>
              <span className="hint">left = unrounded, right = rounded</span>
            </div>
            <VowelChart have={have} />
            <CustomSound />
            <div className="row">
              {lang.phonology.phonemes
                .filter((p) => !VOWELS.some((v) => v.ipa === p.ipa) && !others.some((o) => o.ipa === p.ipa) && !PLACES.some((pl) => MANNERS.some((m) => chartCell(m, pl)?.includes(p.ipa))))
                .map((p) => (
                  <SoundBtn key={p.ipa} ipa={p.ipa} has />
                ))}
            </div>
          </section>
          <section className="card stack">
            <div className="card-head">
              <h2>Sound groups</h2>
            </div>
            <Groups lang={lang} />
          </section>
        </div>
        <div className="split even">
          <section className="card stack">
            <div className="card-head">
              <div>
                <h2>Your sounds</h2>
                <p className="hint">Type how common each sound is, in percent. 0 means the generator never uses it.</p>
              </div>
              <PlaySequenceButton items={lang.phonology.phonemes.map((p) => p.ipa)} label="Hear all, one by one" />
            </div>
            <Inventory lang={lang} />
            <Field label="Stress">
              <Seg<StressRule>
                value={lang.phonotactics.stress}
                onChange={(v) => update((d) => void (d.phonotactics.stress = v))}
                options={[
                  { value: 'none', label: 'None' },
                  { value: 'initial', label: 'First' },
                  { value: 'second', label: 'Second' },
                  { value: 'antepenult', label: '3rd from end' },
                  { value: 'penult', label: '2nd from end' },
                  { value: 'final', label: 'Last' },
                ]}
              />
            </Field>
          </section>
          <section className="card stack">
            <div className="card-head">
              <h2>Spelling (romanization)</h2>
            </div>
            <Orthography lang={lang} />
          </section>
        </div>
      </div>
    </div>
  );
}
