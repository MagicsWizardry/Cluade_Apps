// Grammar → Parts of speech: where each category goes in the Forms tables, and a verb's participles.
import type { Draft } from 'immer';
import { Plus, Trash2 } from 'lucide-react';
import { autoPlace, formLayout, participleWording, posCategories, spell, uid, type Grammar, type HelperForm, type LanguageDoc, type LayoutPlace, type Operation, type ParticipleDef, type VerbalKind } from '../../engine';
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

/** Adjectives: the ending that makes an adverb of each one ("quick" → "quickly"). */
export function AdverbEnding({ p, pi, edit, hasAdverbs }: { p: Pos; pi: number; edit: Edit; hasAdverbs: boolean }) {
  const own = p.adverbs;
  return (
    <details open={!!own}>
      <summary className="label">Adverbs made from {p.name.toLowerCase()}s</summary>
      <div className="stack tight" style={{ marginTop: 6 }}>
        <span className="hint">
          An ending that makes an adverb of every {p.name.toLowerCase()} (“quick” → “quickly”, “good” → “well”), in the place of the endings that agree with a noun. With a
          comparative ending, “more quickly” and “most quickly” are made the same way. An adverb of its own in the dictionary is used first.
        </span>
        <label className="check small">
          <input type="checkbox" checked={!!own} onChange={(e) => edit((d) => { if (e.target.checked) d.partsOfSpeech[pi].adverbs = { op: { type: 'suffix', affix: '' } }; else delete d.partsOfSpeech[pi].adverbs; })} />
          Make adverbs this way
        </label>
        {own && !hasAdverbs && <span className="err small">Add a part of speech named “Adverb” first; until then none are made.</span>}
        {own && <OpEditor op={own.op} onChange={(op: Operation) => edit((d) => void (d.partsOfSpeech[pi].adverbs = { op }))} />}
      </div>
    </details>
  );
}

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
              <Field label="Kind">
                <select className="input sm" value={d.kind ?? 'participle'} aria-label="Kind" onChange={(e) => set(i, (x) => void (x.kind = e.target.value === 'participle' ? undefined : (e.target.value as VerbalKind)))}>
                  <option value="participle">participle (verbal adjective: “praising”, “praised”)</option>
                  <option value="gerund">gerund (verbal noun: “by praising”)</option>
                  <option value="gerundive">gerundive (“to be praised”; with “to be”: “has to be praised”)</option>
                  <option value="supine">supine (purpose after verbs of motion: “came to praise”)</option>
                </select>
              </Field>
              <Field label="In English">
                <select className="input sm" value={d.english} aria-label="In English" onChange={(e) => set(i, (x) => void (x.english = e.target.value as 'ing' | 'ed'))}>
                  <option value="ing">-ing (“praising”: the one doing it)</option>
                  <option value="ed">-ed (“praised”: the one it’s done to)</option>
                </select>
              </Field>
              {(d.kind ?? 'participle') === 'participle' && (
                <Field label="Wording">
                  <select
                    className="input sm"
                    value={d.wording ?? ''}
                    aria-label="Wording in English"
                    onChange={(e) => set(i, (x) => void (x.wording = (e.target.value || undefined) as typeof x.wording))}
                  >
                    <option value="">by its name ({participleWording(d) === 'having' ? (d.english === 'ed' ? 'having been praised' : 'having praised') : participleWording(d) === 'aboutTo' ? (d.english === 'ed' ? 'about to be praised' : 'about to praise') : d.english === 'ed' ? 'praised' : 'praising'})</option>
                    <option value="plain">{d.english === 'ed' ? '“praised”' : '“praising”'}</option>
                    <option value="having">{d.english === 'ed' ? '“having been praised”' : '“having praised”'}</option>
                    <option value="aboutTo">{d.english === 'ed' ? '“about to be praised”' : '“about to praise”'}</option>
                  </select>
                </Field>
              )}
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
            <CaseChips d={d} g={g} onChange={(cases) => set(i, (x) => void (cases.length ? (x.cases = cases) : delete x.cases))} />
            {!d.declineAs && <span className="err small">Pick the class it’s declined like; until then it has no forms.</span>}
          </div>
        ))}
        <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => edit((dd) => void (dd.partsOfSpeech[pi].participles ??= []).push(newParticiple()))}>
          <Plus /> Participle
        </button>
      </div>
    </details>
  );
}

/** The cases a gerund or supine has (empty: all of them). */
function CaseChips({ d, g, onChange }: { d: ParticipleDef; g: Grammar; onChange: (cases: string[]) => void }) {
  const cls = g.classes.find((c) => c.id === d.declineAs);
  if (!cls || !d.kind || d.kind === 'participle' || d.kind === 'gerundive') return null;
  const pos = g.partsOfSpeech.find((p) => p.id === cls.posId);
  const caseCat = g.categories.find((c) => pos?.categoryIds.includes(c.id) && /case/i.test(c.name)) ?? g.categories.find((c) => pos?.categoryIds.includes(c.id) && c.values.length > 2);
  if (!caseCat) return null;
  const cur = d.cases ?? [];
  return (
    <div className="stack tight">
      <span className="label">Only in these cases {d.kind === 'supine' ? '(the first is the purpose form after verbs of motion, the second the one after adjectives)' : ''}</span>
      <div className="chips">
        {caseCat.values.map((v) => (
          <button key={v.id} type="button" className={'chip' + (cur.includes(v.id) ? ' on' : '')} aria-pressed={cur.includes(v.id)} onClick={() => onChange(cur.includes(v.id) ? cur.filter((x) => x !== v.id) : [...cur, v.id])}>
            {v.name}
          </button>
        ))}
      </div>
      {!cur.length && <span className="hint">None picked: it has every case.</span>}
    </div>
  );
}

/** Forms made of two words: a participle and a helper word ("amatus est" = has been loved). */
export function HelperForms({ p, pi, g, lang, edit }: { p: Pos; pi: number; g: Grammar; lang: LanguageDoc; edit: Edit }) {
  const ptcps = p.participles ?? [];
  const cats = posCategories({ ...lang, grammar: g }, p);
  const verbs = lang.words.filter((w) => w.posId === p.id);
  const set = (i: number, fn: (d: Draft<HelperForm>) => void) => edit((d) => fn(d.partsOfSpeech[pi].helperForms![i]));
  const list = p.helperForms ?? [];
  return (
    <details open={list.length > 0}>
      <summary className="label">Helper-verb forms{list.length ? ` (${list.length})` : ''}</summary>
      <div className="stack tight" style={{ marginTop: 6 }}>
        <span className="hint">
          Forms made of two words, like Latin “amata est” (has been loved): a participle that agrees with the subject, and a form of a helper word such as “to be”. They show in the Forms tables,
          and the checker and translation read the two words as one verb, even with words between them. A gerundive with the same helper means “has to”.
        </span>
        {list.map((h, i) => (
          <div key={h.id} className="rule-card stack tight">
            <div className="row nowrap" style={{ gap: 8 }}>
              <div className="grow">
                <TextInput value={h.name} ariaLabel="Helper form name" onChange={(v) => set(i, (x) => void (x.name = v))} />
              </div>
              <button className="btn ghost icon sm" aria-label="Delete this helper form" onClick={() => edit((d) => void d.partsOfSpeech[pi].helperForms!.splice(i, 1))}>
                <Trash2 />
              </button>
            </div>
            <span className="label">Makes these forms</span>
            {cats.map((c) => (
              <div key={c.id} className="row small" style={{ gap: 6 }}>
                <span className="muted" style={{ width: 90 }}>
                  {c.name}
                </span>
                <div className="chips">
                  {c.values.map((v) => {
                    const on = (h.when[c.id] ?? []).includes(v.id);
                    return (
                      <button
                        key={v.id}
                        type="button"
                        className={'chip' + (on ? ' on' : '')}
                        aria-pressed={on}
                        onClick={() =>
                          set(i, (x) => {
                            const cur = x.when[c.id] ?? [];
                            x.when[c.id] = on ? cur.filter((y) => y !== v.id) : [...cur, v.id];
                            if (!x.when[c.id].length) delete x.when[c.id];
                          })
                        }
                      >
                        {v.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
            <div className="fields">
              <Field label="Participle">
                <select className="input sm" aria-label="Participle used" value={h.participleId} onChange={(e) => set(i, (x) => void (x.participleId = e.target.value))}>
                  <option value="">pick one</option>
                  {ptcps.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Helper word">
                <select className="input sm" aria-label="Helper word" value={h.helperWordId} onChange={(e) => set(i, (x) => void (x.helperWordId = e.target.value))}>
                  <option value="">pick a word (e.g. “to be”)</option>
                  {verbs.map((w) => (
                    <option key={w.id} value={w.id}>
                      {spell(w.lemma, lang.orthography)} — {w.meanings[0]?.gloss}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <span className="label">The helper is always in</span>
            {cats.map((c) => (
              <div key={c.id} className="row small" style={{ gap: 6 }}>
                <span className="muted" style={{ width: 90 }}>
                  {c.name}
                </span>
                <select
                  className="input sm"
                  style={{ width: 'auto' }}
                  aria-label={`Helper ${c.name}`}
                  value={h.helperFixed?.[c.id] ?? ''}
                  onChange={(e) =>
                    set(i, (x) => {
                      x.helperFixed ??= {};
                      if (e.target.value) x.helperFixed[c.id] = e.target.value;
                      else delete x.helperFixed[c.id];
                    })
                  }
                >
                  <option value="">the same as the form</option>
                  {c.values.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </div>
            ))}
            {(!h.participleId || !h.helperWordId || !Object.keys(h.when).length) && <span className="err small">Pick the forms it makes, the participle and the helper word.</span>}
          </div>
        ))}
        <button
          className="btn sm"
          style={{ alignSelf: 'flex-start' }}
          onClick={() => edit((d) => void (d.partsOfSpeech[pi].helperForms ??= []).push({ id: uid('hf_'), name: 'perfect passive', when: {}, participleId: ptcps.find((x) => x.english === 'ed')?.id ?? '', helperWordId: '', helperFixed: {} }))}
        >
          <Plus /> Helper-verb form
        </button>
      </div>
    </details>
  );
}
