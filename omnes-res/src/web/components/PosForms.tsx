// Grammar → Parts of speech: where each category goes in the Forms tables, and a verb's participles.
import type { Draft } from 'immer';
import { Plus, Trash2 } from 'lucide-react';
import { autoPlace, formLayout, uid, type Grammar, type LanguageDoc, type LayoutPlace, type Operation, type ParticipleDef } from '../../engine';
import { Field, TextInput } from './ui';
import { OpEditor } from './OpEditor';

type Edit = (fn: (g: Draft<Grammar>) => void) => void;
type Pos = Grammar['partsOfSpeech'][number];

const PLACES: { value: LayoutPlace; label: string }[] = [
  { value: 'rows', label: 'Down the side' },
  { value: 'cols', label: 'Across the top' },
  { value: 'blocks', label: 'Stacked blocks' },
  { value: 'tables', label: 'Separate tables' },
];
const placeName = (p: LayoutPlace) => PLACES.find((x) => x.value === p)!.label.toLowerCase();

export function FormsLayout({ p, pi, g, edit }: { p: Pos; pi: number; g: Grammar; edit: Edit }) {
  const fixed = new Set((p.fixed ?? []).map((f) => f.categoryId));
  const cats = p.categoryIds.map((id) => g.categories.find((c) => c.id === id)).filter((c): c is Grammar['categories'][number] => !!c && !fixed.has(c.id) && c.values.length > 0);
  if (cats.length < 2) return null;
  const lay = formLayout({ grammar: g } as LanguageDoc, p, cats);
  const n = (cs: { name: string }[]) => cs.map((c) => c.name).join(' · ');
  const preview = [
    lay.tables.length ? `one table per ${n(lay.tables)}` : 'one table',
    lay.blocks.length ? `${n(lay.blocks)} as blocks stacked inside it` : '',
    `${n(lay.rows)} down the side`,
    lay.cols.length ? `${n(lay.cols)} across the top` : '',
  ].filter(Boolean);
  return (
    <details open={!!p.layout && Object.keys(p.layout).length > 0}>
      <summary className="label">Forms layout{p.layout && Object.keys(p.layout).length ? ' (your own)' : ''}</summary>
      <div className="stack tight" style={{ marginTop: 6 }}>
        <span className="hint">Where each category goes in a word’s Forms. Automatic puts person or case down the side, number across, tense as stacked blocks, and the rest (mood, voice…) as separate tables.</span>
        {cats.map((c) => {
          const own = p.layout?.[c.id];
          return (
            <div key={c.id} className="row" style={{ gap: 8 }}>
              <span className="small" style={{ width: 110 }}>{c.name}</span>
              <select
                className="input sm"
                style={{ width: 'auto' }}
                aria-label={`${c.name} goes`}
                value={own ?? ''}
                onChange={(e) =>
                  edit((d) => {
                    const pp = d.partsOfSpeech[pi];
                    if (e.target.value) (pp.layout ??= {})[c.id] = e.target.value as LayoutPlace;
                    else if (pp.layout) {
                      delete pp.layout[c.id];
                      if (!Object.keys(pp.layout).length) delete pp.layout;
                    }
                  })
                }
              >
                <option value="">Automatic ({placeName(autoPlace(c))})</option>
                {PLACES.map((x) => (
                  <option key={x.value} value={x.value}>
                    {x.label}
                  </option>
                ))}
              </select>
            </div>
          );
        })}
        <label className="row small" style={{ gap: 6 }}>
          <input type="checkbox" checked={!!p.layoutClassInTitle} onChange={(e) => edit((d) => void (d.partsOfSpeech[pi].layoutClassInTitle = e.target.checked || undefined))} />
          Add the class to each table’s title (“Indicative · Active · 2nd conjugation”)
        </label>
        <span className="hint">Now: {preview.join(', ')}.</span>
      </div>
    </details>
  );
}

const newParticiple = (): ParticipleDef => ({ id: uid('ptcp_'), name: 'present active participle', abbr: 'PTCP.PRS.ACT', english: 'ing', op: { type: 'suffix', affix: '' } });

export function Participles({ p, pi, g, edit, isVerb }: { p: Pos; pi: number; g: Grammar; edit: Edit; isVerb: boolean }) {
  if (!isVerb && !p.participles?.length) return null;
  const classes = g.classes.filter((c) => c.posId === p.id);
  const adjClasses = g.classes.filter((c) => c.posId !== p.id);
  const stems = [...new Map(classes.flatMap((c) => c.stems).map((s) => [s.id, s])).values()];
  const set = (i: number, fn: (d: Draft<ParticipleDef>) => void) => edit((d) => fn(d.partsOfSpeech[pi].participles![i]));
  return (
    <details open={!!p.participles?.length}>
      <summary className="label">Participles{p.participles?.length ? ` (${p.participles.length})` : ''}</summary>
      <div className="stack tight" style={{ marginTop: 6 }}>
        <span className="hint">
          Every {p.name.toLowerCase()} gets these automatically: they show in its Forms, are declined like the adjective class you pick, agree with their noun, and are found by
          search, the gloss and the checker. In the marker, {'{X}'} is the conjugation’s vowel (set on each class) and {'{V}'} the verb’s last vowel.
        </span>
        {(p.participles ?? []).map((d, i) => (
          <div key={d.id} className="rule-card stack tight">
            <div className="row nowrap" style={{ gap: 8 }}>
              <div className="grow">
                <TextInput value={d.name} ariaLabel="Participle name" onChange={(v) => set(i, (x) => void (x.name = v))} />
              </div>
              <div style={{ width: 150 }}>
                <TextInput className="mono" value={d.abbr} ariaLabel="Participle gloss" onChange={(v) => set(i, (x) => void (x.abbr = v))} />
              </div>
              <button className="btn ghost icon sm" aria-label="Delete this participle" onClick={() => edit((dd) => void dd.partsOfSpeech[pi].participles!.splice(i, 1))}>
                <Trash2 />
              </button>
            </div>
            <div className="fields">
              <Field label="In English">
                <select className="input sm" value={d.english} aria-label="In English" onChange={(e) => set(i, (x) => void (x.english = e.target.value as 'ing' | 'ed'))}>
                  <option value="ing">-ing (“praising”: the one doing it)</option>
                  <option value="ed">-ed (“praised”: the one it’s done to)</option>
                </select>
              </Field>
              <Field label="Declined like">
                <select className="input sm" value={d.declineAs ?? ''} aria-label="Declined like" onChange={(e) => set(i, (x) => void (x.declineAs = e.target.value || undefined))}>
                  <option value="">pick an adjective class</option>
                  {adjClasses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({g.partsOfSpeech.find((x) => x.id === c.posId)?.name})
                    </option>
                  ))}
                </select>
              </Field>
              {stems.length > 0 && (
                <Field label="Starts from">
                  <select className="input sm" value={d.stem ?? ''} aria-label="Starts from" onChange={(e) => set(i, (x) => void (x.stem = e.target.value || undefined))}>
                    <option value="">the dictionary form</option>
                    {stems.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
            </div>
            <span className="label">Marker</span>
            <OpEditor op={d.op} onChange={(op: Operation) => set(i, (x) => void (x.op = op))} />
            {classes.length > 1 && (
              <details open={!!d.byClass && Object.keys(d.byClass).length > 0}>
                <summary className="hint">A conjugation that makes it differently (optional)</summary>
                <div className="stack tight" style={{ marginTop: 6 }}>
                  {classes.map((c) => {
                    const own = d.byClass?.[c.id];
                    return (
                      <div key={c.id} className="stack tight">
                        <label className="row small" style={{ gap: 6 }}>
                          <input
                            type="checkbox"
                            checked={!!own}
                            onChange={(e) =>
                              set(i, (x) => {
                                if (e.target.checked) (x.byClass ??= {})[c.id] = { op: { ...x.op } };
                                else if (x.byClass) {
                                  delete x.byClass[c.id];
                                  if (!Object.keys(x.byClass).length) delete x.byClass;
                                }
                              })
                            }
                          />
                          {c.name} has its own marker
                        </label>
                        {own && <OpEditor op={own.op} onChange={(op: Operation) => set(i, (x) => void (x.byClass![c.id].op = op))} />}
                      </div>
                    );
                  })}
                </div>
              </details>
            )}
            {!d.declineAs && <span className="err small">Pick the adjective class it’s declined like; until then it has no forms.</span>}
          </div>
        ))}
        <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => edit((dd) => void (dd.partsOfSpeech[pi].participles ??= []).push(newParticiple()))}>
          <Plus /> Participle
        </button>
      </div>
    </details>
  );
}
