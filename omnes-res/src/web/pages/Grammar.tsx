import { useEffect, useMemo, useRef, useState } from 'react';
import { produce, Draft } from 'immer';
import { ArrowDown, ArrowUp, Eye, Plus, RotateCcw, Trash2 } from 'lucide-react';
import {
  bundleLabel, diffSnapshots, wordClass, allBundles, posBundles, gapFor, read, fixedInfo, GENDERED_VOWEL, BASE_VOWEL, parseBundleKey, posCategories, snapshotForms, spell, uid, dictionaryEntries, resolveSyntax, guessCasePrep, guessMeans, infixPositionsUsed,
  type EnglishMeans,
  type FormChange, type Grammar as GrammarT, type InflectionClass, type InflectionRule, type LanguageDoc, type Word,
} from '../../engine';
import { useBlocker } from 'react-router-dom';
import { update, useLang, useStore } from '../store';
import { SyntaxCard } from './AiCorpus';
import { ClauseRules } from '../components/ClauseRules';
import { confirmDialog, Field, Modal, Seg, TextInput, useDebounced } from '../components/ui';
import { RuleListEditor } from '../components/RuleEditor';
import { ParadigmTable } from '../components/Paradigm';
import { OpEditor } from '../components/OpEditor';
import { AdverbEnding, FormsLayout, HelperForms, Participles } from '../components/PosForms';
import { SoundInput } from '../components/lang';
import { ConvertInfixes } from '../components/ConvertInfixes';

type Tab = 'categories' | 'pos' | 'classes' | 'sandhi' | 'syntax';
type Edit = (fn: (g: Draft<GrammarT>) => void) => void;

function computeChanges(lang: LanguageDoc, draft: GrammarT): FormChange[] {
  return diffSnapshots(snapshotForms(lang), snapshotForms({ ...lang, grammar: draft }));
}

// --------------------------------------------------------------- categories

const MEANS: { value: EnglishMeans; label: string }[] = [
  { value: 'none', label: 'nothing in English' },
  { value: 'present', label: 'present (walks)' },
  { value: 'past', label: 'past (walked)' },
  { value: 'future', label: 'future (will walk)' },
  { value: 'imperfect', label: 'imperfect (was walking)' },
  { value: 'habitual', label: 'habit in the past (used to walk)' },
  { value: 'progressive', label: 'ongoing (is walking)' },
  { value: 'perfect', label: 'perfect (has walked)' },
  { value: 'pluperfect', label: 'pluperfect (had walked)' },
  { value: 'futurePerfect', label: 'future perfect (will have walked)' },
  { value: 'comparative', label: 'comparative (better, bigger)' },
  { value: 'superlative', label: 'superlative (the best, the biggest)' },
  { value: 'indicative', label: 'statement' },
  { value: 'subjunctive', label: 'subjunctive (may walk / that … walk)' },
  { value: 'conditional', label: 'conditional (would walk)' },
  { value: 'imperative', label: 'command (walk!)' },
  { value: 'infinitive', label: 'infinitive (to walk)' },
  { value: 'active', label: 'active' },
  { value: 'passive', label: 'passive (is walked)' },
];

/** Meanings a verb form can have beside another: “is walking” beside “walks”. */
const TIMES = new Set<EnglishMeans>(['present', 'past', 'future', 'imperfect', 'habitual', 'progressive', 'perfect', 'pluperfect', 'futurePerfect', 'subjunctive', 'conditional']);

/** The other meanings of a value, in the author's order; the first one is the usual one. */
function setAlso(val: Draft<GrammarT['categories'][number]['values'][number]>, also: EnglishMeans[]) {
  const en = { ...(val.english ?? {}) };
  if (also.length) en.also = also;
  else delete en.also;
  val.english = Object.keys(en).length ? en : undefined;
}

/** Which kind of English meaning a category's values take: a preposition (cases), a verb meaning, or none. */
function englishKind(g: GrammarT, c: GrammarT['categories'][number], caseCats: Set<string>): 'prep' | 'means' | null {
  if (c.values.some((v) => /^([123]|SG|PL|DU|[123](SG|PL)|M|F|N|MASC|FEM|NEUT)$/i.test(v.abbr))) return null;
  if (caseCats.has(c.id) || /case/i.test(c.name)) return 'prep';
  const verbish = g.partsOfSpeech.some((p) => /^(verb|v)$/i.test(p.name) && p.categoryIds.includes(c.id));
  return verbish ? 'means' : null;
}

function Categories({ g, edit }: { g: GrammarT; edit: Edit }) {
  const lang = useLang();
  const caseCats = useMemo(() => new Set(Object.values(resolveSyntax({ ...lang, grammar: g }).roleMarking).flatMap((m) => Object.keys(m ?? {}))), [lang, g]);
  const [english, setEnglish] = useState<Record<string, boolean>>({});
  return (
    <div className="stack">
      <p className="hint">Categories are the things words inflect for. Each value gets a short gloss abbreviation used in interlinear glosses (Leipzig style: ACC, PL, 1…).</p>
      <div className="grid">
        {g.categories.map((c, ci) => (
          <div key={c.id} className="card flat stack tight">
            <div className="row nowrap">
              <div className="grow">
                <TextInput value={c.name} onChange={(v) => edit((d) => void (d.categories[ci].name = v))} ariaLabel="Category name" />
              </div>
              <button
                className="btn ghost icon sm"
                aria-label="Delete category"
                onClick={async () => {
                  if (await confirmDialog(`Delete the category “${c.name}”? Words lose these forms.`, { danger: true, ok: 'Delete' }))
                    edit((d) => {
                      d.categories.splice(ci, 1);
                      for (const p of d.partsOfSpeech) p.categoryIds = p.categoryIds.filter((x) => x !== c.id);
                    });
                }}
              >
                <Trash2 />
              </button>
            </div>
            {c.values.map((v, vi) => (
              <div key={v.id} className="stack tight">
              <div className="row nowrap">
                <div className="grow">
                  <TextInput className="sm" value={v.name} onChange={(x) => edit((d) => void (d.categories[ci].values[vi].name = x))} ariaLabel="Value name" />
                </div>
                <div style={{ width: 80 }}>
                  <TextInput className="sm mono" value={v.abbr} onChange={(x) => edit((d) => void (d.categories[ci].values[vi].abbr = x.toUpperCase()))} ariaLabel="Abbreviation" />
                </div>
                <button className="btn ghost icon sm" aria-label="Move up" disabled={vi === 0} onClick={() => edit((d) => {
                  const vs = d.categories[ci].values;
                  [vs[vi - 1], vs[vi]] = [vs[vi], vs[vi - 1]];
                })}>
                  <ArrowUp />
                </button>
                <button className="btn ghost icon sm" aria-label="Delete value" onClick={() => edit((d) => void d.categories[ci].values.splice(vi, 1))}>
                  <Trash2 />
                </button>
              </div>
              {english[c.id] && englishKind(g, c, caseCats) === 'prep' && (
                <div className="row nowrap small" style={{ paddingLeft: 12 }}>
                  <span className="faint" style={{ width: 70 }}>In English</span>
                  <div className="grow">
                    <TextInput
                      className="sm"
                      value={v.english?.prep ?? ''}
                      placeholder={guessCasePrep(v.abbr, v.name) ? `${guessCasePrep(v.abbr, v.name)} (guessed)` : 'no preposition (several: to; for)'}
                      onChange={(x) =>
                        edit((d) => {
                          const val = d.categories[ci].values[vi];
                          const e = { ...(val.english ?? {}) };
                          if (x.trim()) e.prep = x.trim();
                          else delete e.prep;
                          val.english = Object.keys(e).length ? e : undefined;
                        })
                      }
                      ariaLabel={`${v.name} in English`}
                    />
                  </div>
                </div>
              )}
              {english[c.id] && englishKind(g, c, caseCats) === 'means' && (
                <div className="row nowrap small" style={{ paddingLeft: 12 }}>
                  <span className="faint" style={{ width: 70 }}>In English</span>
                  <select
                    className="input sm grow"
                    value={v.english?.means ?? ''}
                    aria-label={`${v.name} in English`}
                    onChange={(e) =>
                      edit((d) => {
                        const val = d.categories[ci].values[vi];
                        const en = { ...(val.english ?? {}) };
                        if (e.target.value) en.means = e.target.value as EnglishMeans;
                        else delete en.means;
                        val.english = Object.keys(en).length ? en : undefined;
                      })
                    }
                  >
                    <option value="">{guessMeans(v.abbr, v.name) ? `${MEANS.find((m) => m.value === guessMeans(v.abbr, v.name))?.label} (guessed)` : 'not set'}</option>
                    {MEANS.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {english[c.id] && englishKind(g, c, caseCats) === 'means' && TIMES.has((v.english?.means ?? guessMeans(v.abbr, v.name)) as EnglishMeans) && (
                <div className="row small" style={{ paddingLeft: 12, gap: 6 }}>
                  <span className="faint" style={{ width: 70 }}>or also</span>
                  {(v.english?.also ?? []).map((m) => (
                    <button key={m} className="btn sm ghost" title="Take this meaning away" aria-label={`Take away ${MEANS.find((x) => x.value === m)?.label ?? m} from ${v.name}`} onClick={() => edit((d) => setAlso(d.categories[ci].values[vi], (v.english?.also ?? []).filter((x) => x !== m)))}>
                      {MEANS.find((x) => x.value === m)?.label ?? m} ×
                    </button>
                  ))}
                  <select className="input sm" style={{ width: 'auto' }} value="" aria-label={`Another meaning of ${v.name} in English`} onChange={(e) => { const m = e.target.value as EnglishMeans; if (m) edit((d) => setAlso(d.categories[ci].values[vi], [...(v.english?.also ?? []), m])); }}>
                    <option value="">add another meaning</option>
                    {MEANS.filter((m) => TIMES.has(m.value) && m.value !== (v.english?.means ?? guessMeans(v.abbr, v.name)) && !v.english?.also?.includes(m.value)).map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              </div>
            ))}
            {englishKind(g, c, caseCats) && (
              <>
              {english[c.id] && (
                <span className="hint">
                  {englishKind(g, c, caseCats) === 'prep' ? 'A case can have several, with a semicolon between them (“to; for”). ' : 'A form can have several meanings. '}
                  The first is the usual one; another is read when something in the sentence shows it, and you can pick it under the gloss. All of them build this form.
                </span>
              )}
              <button className="btn sm ghost" style={{ alignSelf: 'flex-start' }} onClick={() => setEnglish((x) => ({ ...x, [c.id]: !x[c.id] }))} aria-expanded={!!english[c.id]}>
                {english[c.id] ? 'Hide' : 'In English…'}
              </button>
              </>
            )}
            <button
              className="btn sm ghost"
              style={{ alignSelf: 'flex-start' }}
              onClick={() => edit((d) => void d.categories[ci].values.push({ id: uid('v_'), name: 'new value', abbr: 'NEW' }))}
            >
              <Plus /> Value
            </button>
          </div>
        ))}
      </div>
      <div className="row">
        <span className="label">Add:</span>
        {[
          ['Number', [['singular', 'SG'], ['plural', 'PL']]],
          ['Case', [['nominative', 'NOM'], ['accusative', 'ACC'], ['genitive', 'GEN'], ['dative', 'DAT']]],
          ['Gender', [['masculine', 'M'], ['feminine', 'F'], ['neuter', 'N']]],
          ['Tense', [['present', 'PRS'], ['past', 'PST'], ['future', 'FUT']]],
          ['Aspect', [['perfective', 'PFV'], ['imperfective', 'IPFV']]],
          ['Mood', [['indicative', 'IND'], ['subjunctive', 'SBJV'], ['imperative', 'IMP']]],
          ['Person', [['first', '1'], ['second', '2'], ['third', '3']]],
          ['Definiteness', [['definite', 'DEF'], ['indefinite', 'INDF']]],
          ['Degree', [['positive', 'POS'], ['comparative', 'CMPR'], ['superlative', 'SUPL']]],
        ]
          .filter(([n]) => !g.categories.some((c) => c.name === n))
          .map(([n, vals]) => (
            <button
              key={n as string}
              className="chip"
              onClick={() => edit((d) => void d.categories.push({ id: uid('cat_'), name: n as string, values: (vals as string[][]).map(([name, abbr]) => ({ id: uid('v_'), name, abbr })) }))}
            >
              <Plus /> {n as string}
            </button>
          ))}
        <button className="chip" onClick={() => edit((d) => void d.categories.push({ id: uid('cat_'), name: 'New category', values: [{ id: uid('v_'), name: 'value', abbr: 'VAL' }] }))}>
          <Plus /> Custom
        </button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------ parts of speech

function PartsOfSpeech({ g, edit, lang }: { g: GrammarT; edit: Edit; lang: LanguageDoc }) {
  const posMap = resolveSyntax(lang).posMap;
  const verbPos = posMap.verb;
  return (
    <div className="stack">
      <p className="hint">Pick which categories each part of speech inflects for. How its Forms are laid out is under “Forms layout”.</p>
      {g.partsOfSpeech.map((p, pi) => {
        const n = lang.words.filter((w) => w.posId === p.id).length;
        return (
          <div key={p.id} className="card flat stack tight">
            <div className="row">
              <div style={{ flex: '2 1 160px' }}>
                <TextInput value={p.name} onChange={(v) => edit((d) => void (d.partsOfSpeech[pi].name = v))} ariaLabel="Name" />
              </div>
              <div style={{ width: 90 }}>
                <TextInput className="mono" value={p.abbr} onChange={(v) => edit((d) => void (d.partsOfSpeech[pi].abbr = v))} ariaLabel="Abbreviation" />
              </div>
              <span className="hint">{n} words</span>
              <button
                className="btn ghost icon sm"
                aria-label="Delete"
                disabled={n > 0}
                title={n > 0 ? 'Words use this part of speech' : 'Delete'}
                onClick={() => edit((d) => void d.partsOfSpeech.splice(pi, 1))}
              >
                <Trash2 />
              </button>
            </div>
            <div className="chips">
              {p.categoryIds.map((cid, i) => {
                const c = g.categories.find((x) => x.id === cid);
                if (!c) return null;
                return (
                  <span key={cid} className="chip on">
                    {i + 1}. {c.name}
                    {i > 0 && (
                      <button className="x" aria-label="Move earlier" onClick={() => edit((d) => {
                        const ids = d.partsOfSpeech[pi].categoryIds;
                        [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]];
                      })}>
                        <ArrowUp />
                      </button>
                    )}
                    <button className="x" aria-label="Remove" onClick={() => edit((d) => void (d.partsOfSpeech[pi].categoryIds = d.partsOfSpeech[pi].categoryIds.filter((x) => x !== cid)))}>
                      ×
                    </button>
                  </span>
                );
              })}
              {g.categories
                .filter((c) => !p.categoryIds.includes(c.id))
                .map((c) => (
                  <button key={c.id} className="chip" onClick={() => edit((d) => void d.partsOfSpeech[pi].categoryIds.push(c.id))}>
                    <Plus /> {c.name}
                  </button>
                ))}
            </div>
            <FixedCategories p={p} pi={pi} g={g} edit={edit} lang={lang} />
            <SwitchOffs p={p} pi={pi} g={g} edit={edit} />
            <FormGaps p={p} pi={pi} g={g} edit={edit} />
            <AutoClass p={p} pi={pi} g={g} edit={edit} />
            <FormsLayout p={p} pi={pi} g={g} edit={edit} />
            {p.id === posMap.adjective && <AdverbEnding p={p} pi={pi} edit={edit} hasAdverbs={!!posMap.adverb || g.partsOfSpeech.some((x) => /^adverb/i.test(x.name))} />}
            <Participles p={p} pi={pi} g={g} edit={edit} isVerb={p.id === verbPos} />
            {p.id === verbPos && <HelperForms p={p} pi={pi} g={g} lang={lang} edit={edit} />}
          </div>
        );
      })}
      <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => edit((d) => void d.partsOfSpeech.push({ id: uid('pos_'), name: 'New part of speech', abbr: 'x', categoryIds: [] }))}>
        <Plus /> Part of speech
      </button>
    </div>
  );
}

/** Vowels typed in the language's spelling, separated by spaces or commas; stored as IPA. */
function VowelList({ value, onChange, lang, ariaLabel }: { value: string[]; onChange: (v: string[]) => void; lang: LanguageDoc; ariaLabel: string }) {
  return (
    <TextInput
      className="sm lang"
      ariaLabel={ariaLabel}
      placeholder="e.g. a, u, ē"
      value={value.map((v) => spell(v, lang.orthography)).join(', ')}
      onChange={(t) => onChange(t.split(/[\s,]+/).filter(Boolean).map((x) => read(x, lang.orthography).ipa.normalize('NFC')))}
    />
  );
}

/** Categories a word has rather than inflects for (a noun's gender), and the base-vowel key that sets them. */
function FixedCategories({ p, pi, g, edit, lang }: { p: GrammarT['partsOfSpeech'][number]; pi: number; g: GrammarT; edit: Edit; lang: LanguageDoc }) {
  const cats = p.categoryIds.map((id) => g.categories.find((c) => c.id === id)).filter((c): c is GrammarT['categories'][number] => !!c);
  if (!cats.length) return null;
  const isFixed = (id: string) => !!p.fixed?.some((f) => f.categoryId === id);
  const toggle = (id: string) =>
    edit((d) => {
      const pos = d.partsOfSpeech[pi];
      if (isFixed(id)) pos.fixed = pos.fixed!.filter((f) => f.categoryId !== id);
      else (pos.fixed ??= []).push({ categoryId: id, byBaseVowel: {} });
      if (pos.fixed && !pos.fixed.length) delete pos.fixed;
    });
  return (
    <div className="stack tight">
      <div className="row" style={{ gap: 6 }}>
        <span className="label">Fixed for each word (not inflected):</span>
        {cats.map((c) => (
          <button key={c.id} className={'chip' + (isFixed(c.id) ? ' on' : '')} aria-pressed={isFixed(c.id)} onClick={() => toggle(c.id)}>
            {c.name}
          </button>
        ))}
      </div>
      {(p.fixed ?? []).map((f, fi) => {
        const c = g.categories.find((x) => x.id === f.categoryId);
        if (!c || !p.categoryIds.includes(c.id)) return null;
        return (
          <div key={f.categoryId} className="rule-card stack tight">
            <span className="hint">
              Each {p.name.toLowerCase()} has one {c.name.toLowerCase()}. It’s set by the <b>base vowel</b>, the last vowel of the dictionary form (long vowels and diphthongs that are single sounds count as one), unless a word sets its own. Leave a value empty to set it by hand.
            </span>
            <div className="fields">
              {c.values.map((v) => (
                <Field key={v.id} label={`${v.name} when the base vowel is`}>
                  <VowelList
                    lang={lang}
                    ariaLabel={`${c.name} ${v.name} vowels`}
                    value={f.byBaseVowel?.[v.id] ?? []}
                    onChange={(vs) => edit((d) => void ((d.partsOfSpeech[pi].fixed![fi].byBaseVowel ??= {})[v.id] = vs))}
                  />
                </Field>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Combinations of categories that have no form ("no future subjunctive"; "imperative only in the present"). */
function FormGaps({ p, pi, g, edit }: { p: GrammarT['partsOfSpeech'][number]; pi: number; g: GrammarT; edit: Edit }) {
  const fixed = new Set((p.fixed ?? []).map((f) => f.categoryId));
  const cats = p.categoryIds.map((id) => g.categories.find((c) => c.id === id)).filter((c): c is GrammarT['categories'][number] => !!c && !fixed.has(c.id) && c.values.length > 0);
  if (!cats.length) return null;
  const draftLang = { grammar: g } as LanguageDoc;
  const forms = posBundles(draftLang, p);
  const removed = (gi: number) => forms.filter((b) => gapFor({ ...p, gaps: [p.gaps![gi]] }, b)).length;
  const total = forms.length;
  const toggle = (gi: number, part: 'when' | 'only', cid: string, vid: string) =>
    edit((d) => {
      const gp = d.partsOfSpeech[pi].gaps![gi];
      const rec = (gp[part] ??= {});
      const vs = rec[cid] ?? [];
      rec[cid] = vs.includes(vid) ? vs.filter((x) => x !== vid) : [...vs, vid];
      if (!rec[cid].length) delete rec[cid];
    });
  const Values = ({ gi, part }: { gi: number; part: 'when' | 'only' }) => (
    <div className="stack tight">
      {cats.map((c) => (
        <div key={c.id} className="row" style={{ gap: 4 }}>
          <span className="small muted" style={{ width: 90 }}>{c.name}</span>
          {c.values.map((v) => {
            const on = !!p.gaps![gi][part]?.[c.id]?.includes(v.id);
            return (
              <button key={v.id} className={'chip' + (on ? ' on' : '')} aria-pressed={on} onClick={() => toggle(gi, part, c.id, v.id)}>
                {v.name}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
  return (
    <details open={!!p.gaps?.length}>
      <summary className="label">Forms that don’t exist{p.gaps?.length ? ` (${p.gaps.length})` : ''}</summary>
      <div className="stack tight" style={{ marginTop: 6 }}>
        <span className="hint">Combinations with no form, like “no future subjunctive”. They show as “—” in tables, the quiz and sentence generator skip them, and the checker flags them. A word can still be given one by hand.</span>
        {(p.gaps ?? []).map((gp, gi) => {
          const n = removed(gi);
          const label = (r?: Record<string, string[]>) => bundleLabelMulti(draftLang, r);
          return (
            <div key={gp.id} className="rule-card stack tight">
              <div className="row nowrap">
                <Seg<'none' | 'only'>
                  value={gp.only ? 'only' : 'none'}
                  onChange={(v) => edit((d) => {
                    const x = d.partsOfSpeech[pi].gaps![gi];
                    if (v === 'only') x.only ??= {};
                    else delete x.only;
                  })}
                  options={[
                    { value: 'none', label: 'No form when…' },
                    { value: 'only', label: '…only exists in' },
                  ]}
                />
                <span className="grow" />
                <span className="hint nowrap">{n ? `${n} of ${total} forms removed` : listedAny(gp.when) || listedAny(gp.only) ? 'removes nothing now, so it can go' : 'removes nothing yet'}</span>
                <button className="btn ghost icon sm" aria-label="Delete this rule" onClick={() => edit((d) => void d.partsOfSpeech[pi].gaps!.splice(gi, 1))}>
                  <Trash2 />
                </button>
              </div>
              <span className="label">{gp.only ? 'When' : 'No form when'}</span>
              <Values gi={gi} part="when" />
              {gp.only && (
                <>
                  <span className="label">…it only exists with</span>
                  <Values gi={gi} part="only" />
                </>
              )}
              <span className="hint">
                {gp.only
                  ? `${label(gp.when) || 'Every form'} exists only with ${label(gp.only) || '…'}.`
                  : label(gp.when)
                    ? `No ${label(gp.when)} form.`
                    : 'Pick the values that have no form.'}
              </span>
            </div>
          );
        })}
        <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => edit((d) => void (d.partsOfSpeech[pi].gaps ??= []).push({ id: uid('gap_'), when: {} }))}>
          <Plus /> Forms that don’t exist
        </button>
      </div>
    </details>
  );
}

const listedAny = (r?: Record<string, string[]>) => Object.values(r ?? {}).some((vs) => vs?.length);

/** Values that switch off other categories ("an infinitive has no person or number"). */
function SwitchOffs({ p, pi, g, edit }: { p: GrammarT['partsOfSpeech'][number]; pi: number; g: GrammarT; edit: Edit }) {
  const fixed = new Set((p.fixed ?? []).map((f) => f.categoryId));
  const cats = p.categoryIds.map((id) => g.categories.find((c) => c.id === id)).filter((c): c is GrammarT['categories'][number] => !!c && !fixed.has(c.id) && c.values.length > 0);
  if (cats.length < 2) return null;
  const draftLang = { grammar: g } as LanguageDoc;
  const all = allBundles(cats).length;
  const forms = posBundles(draftLang, p).length;
  const toggleWhen = (si: number, cid: string, vid: string) =>
    edit((d) => {
      const so = d.partsOfSpeech[pi].switchOffs![si];
      const vs = so.when[cid] ?? [];
      so.when[cid] = vs.includes(vid) ? vs.filter((x) => x !== vid) : [...vs, vid];
      if (!so.when[cid].length) delete so.when[cid];
      // a category can't switch itself off
      so.off = so.off.filter((c) => !so.when[c]?.length);
    });
  const toggleOff = (si: number, cid: string) =>
    edit((d) => {
      const so = d.partsOfSpeech[pi].switchOffs![si];
      so.off = so.off.includes(cid) ? so.off.filter((x) => x !== cid) : [...so.off, cid];
    });
  return (
    <details open={!!p.switchOffs?.length}>
      <summary className="label">Values that switch off other categories{p.switchOffs?.length ? ` (${p.switchOffs.length})` : ''}</summary>
      <div className="stack tight" style={{ marginTop: 6 }}>
        <span className="hint">
          Like “an infinitive has no person or number”: that form is then one form, not one per person, it is labelled without them (INF, not
          INF.3SG), rules for those categories don’t touch it, and the checker doesn’t expect it to agree.
        </span>
        {(p.switchOffs ?? []).map((so, si) => {
          const whenLabel = bundleLabelMulti(draftLang, so.when);
          const offNames = so.off.map((id) => g.categories.find((c) => c.id === id)?.name.toLowerCase()).filter(Boolean);
          return (
            <div key={so.id} className="rule-card stack tight">
              <div className="row nowrap">
                <span className="label grow">When a form is</span>
                <button className="btn ghost icon sm" aria-label="Delete this rule" onClick={() => edit((d) => void d.partsOfSpeech[pi].switchOffs!.splice(si, 1))}>
                  <Trash2 />
                </button>
              </div>
              {cats.map((c) => (
                <div key={c.id} className="row" style={{ gap: 4 }}>
                  <span className="small muted" style={{ width: 90 }}>{c.name}</span>
                  {c.values.map((v) => {
                    const on = !!so.when[c.id]?.includes(v.id);
                    return (
                      <button key={v.id} className={'chip' + (on ? ' on' : '')} aria-pressed={on} onClick={() => toggleWhen(si, c.id, v.id)}>
                        {v.name}
                      </button>
                    );
                  })}
                </div>
              ))}
              <span className="label">…it has no</span>
              <div className="row" style={{ gap: 4 }}>
                {cats
                  .filter((c) => !so.when[c.id]?.length)
                  .map((c) => {
                    const on = so.off.includes(c.id);
                    return (
                      <button key={c.id} className={'chip' + (on ? ' on' : '')} aria-pressed={on} onClick={() => toggleOff(si, c.id)}>
                        {c.name}
                      </button>
                    );
                  })}
              </div>
              <span className="hint">
                {whenLabel && offNames.length
                  ? `The ${whenLabel} form has no ${offNames.join(' or ')}.`
                  : !whenLabel
                    ? 'Pick the value (like Infinitive), then the categories it doesn’t have.'
                    : 'Pick the categories it doesn’t have.'}
              </span>
            </div>
          );
        })}
        {forms < all && <span className="hint">{forms} forms instead of {all}.</span>}
        <button
          className="btn sm"
          style={{ alignSelf: 'flex-start' }}
          onClick={() => edit((d) => void (d.partsOfSpeech[pi].switchOffs ??= []).push({ id: uid('so_'), when: {}, off: [] }))}
        >
          <Plus /> Value that switches off categories
        </button>
      </div>
    </details>
  );
}

/** "future or past, first person" from category → values. */
function bundleLabelMulti(lang: LanguageDoc, r?: Record<string, string[]>): string {
  return Object.entries(r ?? {})
    .filter(([, vs]) => vs.length)
    .map(([cid, vs]) => {
      const c = lang.grammar.categories.find((x) => x.id === cid);
      return vs.map((v) => c?.values.find((x) => x.id === v)?.name ?? v).join(' or ');
    })
    .join(', ');
}

/** Pick a word's class by its number of syllables. */
function AutoClass({ p, pi, g, edit }: { p: GrammarT['partsOfSpeech'][number]; pi: number; g: GrammarT; edit: Edit }) {
  const classes = g.classes.filter((c) => c.posId === p.id);
  const capital = (
    <label className="row" style={{ gap: 6 }}>
      <input type="checkbox" aria-label="Always written with a capital" checked={!!p.capital} onChange={(e) => edit((d) => void (e.target.checked ? (d.partsOfSpeech[pi].capital = true) : delete d.partsOfSpeech[pi].capital))} />
      <span>Always written with a capital</span>
      <span className="hint">(German nouns: “der Mann”)</span>
    </label>
  );
  if (!classes.length) return capital;
  const auto = p.autoClass ?? [];
  const label = (i: number) => (i === auto.length - 1 ? `${i + 1}${i ? ' or more syllables' : '+ syllables'}` : `${i + 1} syllable${i ? 's' : ''}`);
  return (
    <div className="stack tight">
      {capital}
      <label className="row" style={{ gap: 6 }}>
        <input
          type="checkbox"
          checked={auto.length > 0}
          onChange={(e) => edit((d) => {
            if (e.target.checked) d.partsOfSpeech[pi].autoClass = [classes[0].id];
            else delete d.partsOfSpeech[pi].autoClass;
          })}
        />
        <span>Pick the class by syllable count</span>
        <span className="hint">(a word’s own class choice still wins)</span>
      </label>
      {auto.length > 0 && (
        <div className="row" style={{ gap: 8 }}>
          {auto.map((cid, i) => (
            <Field key={i} label={label(i)}>
              <select className="input sm" value={cid} onChange={(e) => edit((d) => void (d.partsOfSpeech[pi].autoClass![i] = e.target.value))}>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
          ))}
          <button className="btn ghost sm" onClick={() => edit((d) => void d.partsOfSpeech[pi].autoClass!.push(classes[Math.min(auto.length, classes.length - 1)].id))}>
            <Plus /> Longer words
          </button>
          {auto.length > 1 && (
            <button className="btn ghost icon sm" aria-label="Remove the last row" onClick={() => edit((d) => void d.partsOfSpeech[pi].autoClass!.pop())}>
              <Trash2 />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ classes

const CONDITIONS = [
  { value: '', label: 'any stem' },
  { value: 'V#', label: 'ends in a vowel' },
  { value: 'C#', label: 'ends in a consonant' },
  { value: '#V', label: 'starts with a vowel' },
  { value: '#C', label: 'starts with a consonant' },
];

function RuleEditor({ rule, cls, g, onChange, onDelete, onMove }: {
  rule: InflectionRule;
  cls: InflectionClass;
  g: GrammarT;
  onChange: (r: InflectionRule) => void;
  onDelete: () => void;
  onMove: (d: -1 | 1) => void;
}) {
  const pos = g.partsOfSpeech.find((p) => p.id === cls.posId);
  const cats = pos ? pos.categoryIds.map((id) => g.categories.find((c) => c.id === id)!).filter(Boolean) : [];
  const custom = rule.condition && !CONDITIONS.some((c) => c.value === rule.condition);
  return (
    <div className="rule-card stack tight">
      <div className="row between">
        <span className="label">When</span>
        <div className="row nowrap" style={{ gap: 0 }}>
          <button className="btn ghost icon sm" onClick={() => onMove(-1)} aria-label="Move up">
            <ArrowUp />
          </button>
          <button className="btn ghost icon sm" onClick={() => onMove(1)} aria-label="Move down">
            <ArrowDown />
          </button>
          <button className="btn ghost icon sm" onClick={onDelete} aria-label="Delete rule">
            <Trash2 />
          </button>
        </div>
      </div>
      {cats.map((c) => (
        <div key={c.id} className="row" style={{ gap: 5 }}>
          <span className="small muted" style={{ minWidth: 70 }}>
            {c.name}
          </span>
          {c.values.map((v) => {
            const on = rule.when[c.id]?.includes(v.id);
            return (
              <button
                key={v.id}
                className={'chip' + (on ? ' on' : '')}
                onClick={() => {
                  const cur = rule.when[c.id] ?? [];
                  const next = on ? cur.filter((x) => x !== v.id) : [...cur, v.id];
                  onChange({ ...rule, when: { ...rule.when, [c.id]: next } });
                }}
              >
                {v.name}
              </button>
            );
          })}
          {!rule.when[c.id]?.length && <span className="hint">any</span>}
        </div>
      ))}
      <div className="row">
        <span className="small muted" style={{ minWidth: 70 }}>
          and the form
        </span>
        <select
          className="input sm"
          style={{ width: 'auto' }}
          value={custom ? '__custom' : rule.condition ?? ''}
          onChange={(e) => onChange({ ...rule, condition: e.target.value === '__custom' ? '!#' : e.target.value || undefined })}
          aria-label="Condition"
        >
          {CONDITIONS.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
          <option value="__custom">matches a pattern…</option>
        </select>
        {custom && (
          <div style={{ width: 140 }}>
            <TextInput className="sm lang" value={rule.condition ?? ''} onChange={(v) => onChange({ ...rule, condition: v })} placeholder="e.g. a# or !s#" />
          </div>
        )}
        {cls.stems.length > 0 && (
          <select className="input sm" style={{ width: 'auto' }} value={rule.stem ?? ''} onChange={(e) => onChange({ ...rule, stem: e.target.value || undefined })} aria-label="Stem">
            <option value="">use the current stem</option>
            {cls.stems.map((s) => (
              <option key={s.id} value={s.id}>
                use the {s.name}
              </option>
            ))}
          </select>
        )}
      </div>
      <OpEditor op={rule.op} onChange={(op) => onChange({ ...rule, op })} />
      <div className="row">
        <span className="small muted" style={{ minWidth: 70 }}>
          gloss
        </span>
        <div style={{ width: 140 }}>
          <TextInput className="sm mono" value={rule.gloss ?? ''} onChange={(v) => onChange({ ...rule, gloss: v || undefined })} placeholder="automatic" />
        </div>
      </div>
    </div>
  );
}

/** Words grouped by their fixed category values (e.g. by gender), for the preview's sample picker. */
function groupByFixed(lang: LanguageDoc, words: Word[]): [string, Word[]][] {
  const groups = new Map<string, Word[]>();
  for (const w of words) {
    const label = fixedInfo(lang, w)
      .map((f) => lang.grammar.categories.find((c) => c.id === f.categoryId)?.values.find((v) => v.id === f.valueId)?.name ?? 'not set')
      .join(', ');
    groups.set(label, [...(groups.get(label) ?? []), w]);
  }
  return [...groups];
}

/** The class's gendered vowel ({X}): one vowel per value of a category, plus an optional own base-vowel key. */
function GenderedVowels({ cls, g, editCls, lang }: { cls: InflectionClass; g: GrammarT; editCls: (fn: (c: Draft<InflectionClass>) => void) => void; lang: LanguageDoc }) {
  const pos = g.partsOfSpeech.find((p) => p.id === cls.posId);
  const cats = (pos?.categoryIds ?? []).map((id) => g.categories.find((c) => c.id === id)).filter((c): c is GrammarT['categories'][number] => !!c);
  const gv = cls.gendered;
  const cat = g.categories.find((c) => c.id === gv?.categoryId);
  const fixed = (pos?.fixed ?? []).map((f) => g.categories.find((c) => c.id === f.categoryId)).filter((c): c is GrammarT['categories'][number] => !!c);
  return (
    <div className="card stack">
      <div>
        <h3>Class vowel {GENDERED_VOWEL}</h3>
        <p className="hint">
          An affix can contain {GENDERED_VOWEL} (this class’s vowel{gv ? `, picked by the word’s ${cat?.name.toLowerCase() ?? 'category value'}` : ''}) and {BASE_VOWEL} (the base vowel: the last vowel of the dictionary form). Both are worked out from the dictionary form before any affix is added.
        </p>
      </div>
      <Field label="Picked by">
        <select
          className="input sm"
          value={gv?.categoryId ?? ''}
          onChange={(e) => editCls((c) => {
            if (!e.target.value) delete c.gendered;
            else c.gendered = { categoryId: e.target.value, vowels: c.gendered?.categoryId === e.target.value ? c.gendered.vowels : {} };
          })}
        >
          <option value="">not used</option>
          {cats.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </Field>
      {!gv && (
        <Field label={`Or one vowel for the whole class: ${GENDERED_VOWEL} = `} hint="e.g. a conjugation’s vowel (1st a, 2nd e, 3rd i), so one rule or participle marker with {X} covers every conjugation.">
          <SoundInput size="sm" hideHint value={cls.vowel ?? ''} ariaLabel="Class vowel" onChange={(x) => editCls((c) => {
            if (x) c.vowel = x;
            else delete c.vowel;
          })} />
        </Field>
      )}
      {gv && cat && (
        <div className="fields">
          {cat.values.map((v) => (
            <Field key={v.id} label={v.name}>
              <SoundInput size="sm" hideHint value={gv.vowels[v.id] ?? ''} ariaLabel={`Gendered vowel for ${v.name}`} onChange={(x) => editCls((c) => void (c.gendered!.vowels[v.id] = x))} />
            </Field>
          ))}
        </div>
      )}
      {fixed.length > 0 && (
        <details>
          <summary className="hint">This class’s own base-vowel key (optional)</summary>
          <div className="stack tight" style={{ marginTop: 8 }}>
            <p className="hint">Leave empty to use the key under Parts of speech.</p>
            {fixed.map((fc) => (
              <div key={fc.id} className="fields">
                {fc.values.map((v) => (
                  <Field key={v.id} label={`${v.name} when the base vowel is`}>
                    <VowelList
                      lang={lang}
                      ariaLabel={`Class ${fc.name} ${v.name} vowels`}
                      value={cls.fixedKeys?.[fc.id]?.[v.id] ?? []}
                      onChange={(vs) => editCls((c) => {
                        const k = ((c.fixedKeys ??= {})[fc.id] ??= {});
                        if (vs.length) k[v.id] = vs;
                        else delete k[v.id];
                        if (!Object.keys(k).length) delete c.fixedKeys![fc.id];
                        if (!Object.keys(c.fixedKeys!).length) delete c.fixedKeys;
                      })}
                    />
                  </Field>
                ))}
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

function ClassEditor({ cls, ci, g, edit, lang }: { cls: InflectionClass; ci: number; g: GrammarT; edit: Edit; lang: LanguageDoc }) {
  const draftLang = useMemo(() => ({ ...lang, grammar: g }), [lang, g]);
  const members = lang.words.filter((w) => wordClass(draftLang, w)?.id === cls.id);
  const [sampleId, setSampleId] = useState<string>(members[0]?.id ?? '');
  const [testStem, setTestStem] = useState('');
  const sample: Word | undefined = testStem
    ? { id: '__test', lemma: testStem, posId: cls.posId, classId: cls.id, meanings: [{ gloss: 'test' }], tags: [], overrides: {}, stems: {}, origin: { type: 'root' }, created: 0, updated: 0 }
    : members.find((w) => w.id === sampleId) ?? members[0];
  const editCls = (fn: (c: Draft<InflectionClass>) => void) => edit((d) => fn(d.classes[ci]));
  const pos = g.partsOfSpeech.find((p) => p.id === cls.posId);
  return (
    <div className="split even">
      <div className="stack">
        <div className="card stack">
          <div className="fields">
            <Field label="Class name">
              <TextInput value={cls.name} onChange={(v) => editCls((c) => void (c.name = v))} />
            </Field>
            <Field label="Part of speech">
              <select className="input" value={cls.posId} onChange={(e) => editCls((c) => void (c.posId = e.target.value))}>
                {g.partsOfSpeech.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Notes">
            <TextInput multiline value={cls.notes ?? ''} onChange={(v) => editCls((c) => void (c.notes = v))} placeholder="When to use this class…" />
          </Field>
          {posCategories(draftLang, pos).length === 0 && <div className="banner">{pos?.name ?? 'This part of speech'} has no categories yet — add some under “Parts of speech”.</div>}
        </div>

        <GenderedVowels cls={cls} g={g} editCls={editCls} lang={lang} />

        <div className="stack">
          <div>
            <h3>Affix slots</h3>
            <p className="hint">Slots apply in order, each adding one affix. In each slot the first rule that matches wins, so put specific rules (like “ends in a vowel”) above general ones.</p>
          </div>
          {cls.slots.map((s, si) => (
            <div key={s.id} className="slot">
              <div className="slot-head">
                <span className="badge">{si + 1}</span>
                <div className="grow">
                  <TextInput className="sm" value={s.name} onChange={(v) => editCls((c) => void (c.slots[si].name = v))} ariaLabel="Slot name" />
                </div>
                <button className="btn ghost icon sm" aria-label="Move slot up" disabled={si === 0} onClick={() => editCls((c) => void ([c.slots[si - 1], c.slots[si]] = [c.slots[si], c.slots[si - 1]]))}>
                  <ArrowUp />
                </button>
                <button className="btn ghost icon sm" aria-label="Delete slot" onClick={() => editCls((c) => void c.slots.splice(si, 1))}>
                  <Trash2 />
                </button>
              </div>
              <div className="stack" style={{ padding: 10 }}>
                {s.rules.map((r, ri) => (
                  <RuleEditor
                    key={r.id}
                    rule={r}
                    cls={cls}
                    g={g}
                    onChange={(nr) => editCls((c) => void (c.slots[si].rules[ri] = nr))}
                    onDelete={() => editCls((c) => void c.slots[si].rules.splice(ri, 1))}
                    onMove={(dir) =>
                      editCls((c) => {
                        const rs = c.slots[si].rules;
                        const j = ri + dir;
                        if (j >= 0 && j < rs.length) [rs[ri], rs[j]] = [rs[j], rs[ri]];
                      })
                    }
                  />
                ))}
                <button
                  className="btn sm"
                  style={{ alignSelf: 'flex-start' }}
                  onClick={() => editCls((c) => void c.slots[si].rules.push({ id: uid('r_'), when: {}, op: { type: 'suffix', affix: '' } }))}
                >
                  <Plus /> Rule
                </button>
              </div>
            </div>
          ))}
          <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => editCls((c) => void c.slots.push({ id: uid('slot_'), name: 'New slot', rules: [] }))}>
            <Plus /> Slot
          </button>
        </div>

        <div className="card stack">
          <div>
            <h3>Extra stems</h3>
            <p className="hint">For classes with more than one stem (like Latin perfect stems). A rule can “use” a stem; each word can give its own, or it’s derived from the dictionary form with sound rules.</p>
          </div>
          {cls.stems.map((s, si) => (
            <div key={s.id} className="rule-card stack tight">
              <div className="row nowrap">
                <div className="grow">
                  <TextInput className="sm" value={s.name} onChange={(v) => editCls((c) => void (c.stems[si].name = v))} ariaLabel="Stem name" />
                </div>
                <button className="btn ghost icon sm" aria-label="Delete stem" onClick={() => editCls((c) => void c.stems.splice(si, 1))}>
                  <Trash2 />
                </button>
              </div>
              <span className="label">Default: derive from the dictionary form</span>
              <RuleListEditor lang={draftLang} rules={(s.derive ?? '').split('\n').filter(Boolean)} onChange={(r) => editCls((c) => void (c.stems[si].derive = r.join('\n')))} placeholder="a becomes o" />
            </div>
          ))}
          <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => editCls((c) => void c.stems.push({ id: uid('stem_'), name: 'second stem' }))}>
            <Plus /> Stem
          </button>
        </div>

        <div className="card stack">
          <div>
            <h3>Sound changes at boundaries (this class)</h3>
            <p className="hint">Applied after the affixes. Language-wide rules are under “Boundary changes”.</p>
          </div>
          <RuleListEditor lang={draftLang} rules={cls.boundaryRules} onChange={(r) => editCls((c) => void (c.boundaryRules = r))} boundaryHint />
        </div>
      </div>

      <div className="stack sticky-col">
        <div className="card stack">
          <div className="card-head">
            <h3>Live preview</h3>
            <span className="hint">{members.length} words in this class</span>
          </div>
          <div className="fields">
            <Field label="Sample word">
              <select className="input sm" value={sample?.id === '__test' ? '' : sample?.id ?? ''} onChange={(e) => {
                setSampleId(e.target.value);
                setTestStem('');
              }}>
                {members.length === 0 && <option value="">(no words yet)</option>}
                {groupByFixed(draftLang, members).map(([label, ws]) => {
                  const opts = ws.map((w) => (
                    <option key={w.id} value={w.id}>
                      {spell(w.lemma, lang.orthography)} — {w.meanings[0]?.gloss}
                    </option>
                  ));
                  return label ? <optgroup key={label} label={label}>{opts}</optgroup> : opts;
                })}
              </select>
            </Field>
            <Field label="…or try any stem">
              <SoundInput size="sm" value={testStem} onChange={setTestStem} hideHint />
            </Field>
          </div>
          {sample ? <ParadigmTable lang={draftLang} word={sample} /> : <p className="hint">Add a word to this class or type a stem to see its forms.</p>}
        </div>
      </div>
    </div>
  );
}

function Classes({ g, edit, lang }: { g: GrammarT; edit: Edit; lang: LanguageDoc }) {
  const [sel, setSel] = useState(g.classes[0]?.id ?? '');
  const ci = g.classes.findIndex((c) => c.id === sel);
  const cls = g.classes[ci];
  useEffect(() => {
    if (!cls && g.classes.length) setSel(g.classes[0].id);
  }, [cls, g.classes]);
  return (
    <div className="stack">
      <div className="row">
        {g.classes.map((c) => (
          <button key={c.id} className={'chip' + (c.id === sel ? ' on' : '')} onClick={() => setSel(c.id)}>
            {c.name} <span className="faint">{g.partsOfSpeech.find((p) => p.id === c.posId)?.name}</span>
          </button>
        ))}
        <button
          className="chip"
          onClick={() => {
            const id = uid('cls_');
            edit((d) => void d.classes.push({ id, name: 'New class', posId: d.partsOfSpeech[0]?.id ?? '', slots: [], stems: [], boundaryRules: [] }));
            setSel(id);
          }}
        >
          <Plus /> New class
        </button>
        {cls && (
          <>
            <button
              className="chip"
              onClick={() => {
                // Copy from the plain class, not the immer draft (a draft can't be structured-cloned).
                const id = uid('cls_');
                const copy: InflectionClass = structuredClone(cls);
                copy.id = id;
                copy.name = cls.name + ' (copy)';
                for (const sl of copy.slots) {
                  sl.id = uid('slot_');
                  for (const r of sl.rules) r.id = uid('r_');
                }
                edit((d) => void d.classes.push(copy));
                setSel(id);
              }}
            >
              Duplicate
            </button>
            <button
              className="chip bad"
              onClick={async () => {
                const n = lang.words.filter((w) => wordClass(lang, w)?.id === cls.id).length;
                if (await confirmDialog(`Delete “${cls.name}”?${n ? ` ${n} words will have no inflection class.` : ''}`, { danger: true, ok: 'Delete' }))
                  edit((d) => void d.classes.splice(ci, 1));
              }}
            >
              <Trash2 /> Delete
            </button>
          </>
        )}
      </div>
      {cls ? <ClassEditor key={cls.id} cls={cls} ci={ci} g={g} edit={edit} lang={lang} /> : <p className="hint">An inflection class is a pattern of endings (a declension or conjugation). Create one to start generating forms.</p>}
    </div>
  );
}

// ---------------------------------------------------------------- review

function ReviewModal({ changes, lang, onApply, onClose }: { changes: FormChange[]; lang: LanguageDoc; onApply: (removeRedundant: boolean) => void; onClose: () => void }) {
  const [removeRedundant, setRemoveRedundant] = useState(true);
  const byId = new Map(lang.words.map((w) => [w.id, w]));
  const real = changes.filter((c) => !c.redundantOverride);
  const redundant = changes.filter((c) => c.redundantOverride);
  const words = new Set(real.map((c) => c.wordId));
  return (
    <Modal
      wide
      title="Review grammar changes"
      onClose={onClose}
      footer={
        <>
          {redundant.length > 0 && (
            <label className="check" style={{ marginRight: 'auto' }}>
              <input type="checkbox" checked={removeRedundant} onChange={(e) => setRemoveRedundant(e.target.checked)} /> Remove {redundant.length} irregular forms that are now regular
            </label>
          )}
          <button className="btn" onClick={onClose}>
            Keep editing
          </button>
          <button className="btn primary" onClick={() => onApply(removeRedundant)}>
            Apply to {words.size} words
          </button>
        </>
      }
    >
      {real.length === 0 ? (
        <p className="muted">No existing forms change. (New forms may appear for new categories.)</p>
      ) : (
        <p className="muted" style={{ marginBottom: 10 }}>
          {real.length} forms change in {words.size} words.
        </p>
      )}
      <div className="scroll-x">
        <table className="tbl compact">
          <thead>
            <tr>
              <th>Word</th>
              <th>Form</th>
              <th>Before</th>
              <th>After</th>
            </tr>
          </thead>
          <tbody>
            {changes.slice(0, 600).map((c, i) => {
              const w = byId.get(c.wordId);
              return (
                <tr key={i}>
                  <td className="lang">{w ? spell(w.lemma, lang.orthography) : '?'}</td>
                  <td className="small muted">{c.key ? bundleLabel(lang, parseBundleKey(c.key), 'name') : 'dictionary form'}</td>
                  <td className="diff-before">{c.before === '—' ? '—' : spell(c.before, lang.orthography)}</td>
                  <td className="diff-after">
                    {c.after === '—' ? '—' : spell(c.after, lang.orthography)}
                    {c.redundantOverride && <span className="chip warn tiny" style={{ marginLeft: 6 }}>irregular = regular now</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {changes.length > 600 && <p className="hint">…and {changes.length - 600} more.</p>}
    </Modal>
  );
}

// ------------------------------------------------------------------- page

export default function Grammar() {
  const lang = useLang();
  const [tab, setTab] = useState<Tab>(() => (new URLSearchParams(location.search).get('tab') as Tab) || 'classes');
  const [draft, setDraft] = useState<GrammarT>(lang.grammar);
  const base = useRef(lang.grammar);
  const dirty = draft !== base.current;
  const [review, setReview] = useState<FormChange[] | null>(null);
  const [converting, setConverting] = useState(false);

  // follow outside changes (undo, other pages) when there is no draft
  useEffect(() => {
    if (lang.grammar !== base.current) {
      if (!dirty) setDraft(lang.grammar);
      base.current = lang.grammar;
    }
  }, [lang.grammar, dirty]);

  const edit: Edit = (fn) => setDraft((g) => produce(g, fn));
  const debounced = useDebounced(draft, 400);
  const pending = useMemo(() => (debounced !== lang.grammar ? computeChanges(lang, debounced) : []), [debounced, lang]);
  const pendingReal = pending.filter((c) => !c.redundantOverride);

  // Ask before leaving with unapplied changes: other pages, another language, or closing the tab.
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const apply = (removeRedundant: boolean) => {
    const changes = review ?? [];
    update((d) => {
      // Syntax settings apply at once (not through this draft), so keep the live ones.
      d.grammar = { ...(draft as Draft<GrammarT>), syntax: d.grammar.syntax };
      if (removeRedundant)
        for (const c of changes.filter((x) => x.redundantOverride)) {
          const w = d.words.find((x) => x.id === c.wordId);
          if (w) delete w.overrides[c.key];
        }
    });
    base.current = draft;
    setReview(null);
    useStore.getState().toast('Grammar updated');
  };

  return (
    <div className="content wide">
      <div className="page-head">
        <div>
          <h1>Grammar</h1>
          <p className="muted">Changes here are a draft until you review and apply them — then every word updates.</p>
        </div>
        <div className="row">
          {Object.keys(infixPositionsUsed(lang)).length > 0 && (
            <button className="btn sm" onClick={() => setConverting(true)} title="The same endings at the end of the word instead of inside it">
              Convert infixes…
            </button>
          )}
        <Seg<Tab>
          value={tab}
          onChange={setTab}
          options={[
            { value: 'categories', label: 'Categories' },
            { value: 'pos', label: 'Parts of speech' },
            { value: 'classes', label: 'Inflection classes' },
            { value: 'sandhi', label: 'Boundary changes' },
            { value: 'syntax', label: 'Syntax' },
          ]}
        />
        </div>
      </div>
      {converting && <ConvertInfixes lang={dirty ? { ...lang, grammar: { ...draft, syntax: lang.grammar.syntax } } : lang} onClose={() => setConverting(false)} onDraft={(g) => setDraft({ ...g, syntax: draft.syntax })} />}
      {dirty && (
        <div className="banner info" style={{ marginBottom: 16, position: 'sticky', top: 'calc(var(--header) + 8px)', zIndex: 10, boxShadow: 'var(--shadow)' }}>
          <b>Unapplied changes.</b>
          <span>{debounced !== draft ? 'Checking…' : pendingReal.length ? `${pendingReal.length} forms in ${new Set(pendingReal.map((c) => c.wordId)).size} words will change.` : 'No existing forms change.'}</span>
          <span className="grow" />
          <button className="btn sm" onClick={() => setDraft(base.current)}>
            <RotateCcw /> Discard
          </button>
          <button className="btn sm primary" onClick={() => setReview(computeChanges(lang, draft))}>
            <Eye /> Review & apply
          </button>
        </div>
      )}
      {tab === 'categories' && <Categories g={draft} edit={edit} />}
      {tab === 'pos' && <PartsOfSpeech g={draft} edit={edit} lang={lang} />}
      {tab === 'classes' && <Classes g={draft} edit={edit} lang={lang} />}
      {tab === 'sandhi' && (
        <div className="card stack" style={{ maxWidth: 820 }}>
          <div>
            <h2>Language-wide boundary changes</h2>
            <p className="hint">Sound changes that happen when affixes and stems (or compound parts) meet, in every class. They run in order, after each class’s own rules.</p>
          </div>
          <RuleListEditor lang={{ ...lang, grammar: draft }} rules={draft.sandhi} onChange={(r) => edit((d) => void (d.sandhi = r))} boundaryHint testDefault="" />
        </div>
      )}
      {tab === 'syntax' && (
        <div className="split even">
          <SyntaxCard />
          <ClauseRules lang={lang} />
        </div>
      )}
      {review && <ReviewModal changes={review} lang={lang} onApply={apply} onClose={() => setReview(null)} />}
      {blocker.state === 'blocked' && (
        <Modal title="Unapplied grammar changes" onClose={() => blocker.reset()}>
          <div className="stack">
            <p>Your grammar changes haven’t been applied yet. If you leave now, they’ll be lost.</p>
            <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
              <button className="btn danger" onClick={() => {
                setDraft(base.current);
                blocker.proceed();
              }}>
                Leave and discard
              </button>
              <button className="btn" onClick={() => blocker.reset()}>
                Stay
              </button>
              <button className="btn primary" onClick={() => {
                blocker.reset();
                setReview(computeChanges(lang, draft));
              }}>
                <Eye /> Review & apply
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

export { dictionaryEntries };
