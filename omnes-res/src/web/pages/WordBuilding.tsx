import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus, Trash2, Hammer, X } from 'lucide-react';
import { Draft } from 'immer';
import {
  compoundLemma, defaultClassId, deriveLemma, effectiveLemma, inventory, lemmaContext, primaryGloss, spell, uid, validate,
  type CompoundPattern, type DerivationRule, type Grammar as GrammarT, type LanguageDoc, type Word,
} from '../../engine';
import { toast, update, useLang } from '../store';
import { Field, TextInput } from '../components/ui';
import { OpEditor } from '../components/OpEditor';
import { WordPicker } from '../components/lang';

export function newDerivedWord(rule: DerivationRule, src: Word, lang: Pick<LanguageDoc, 'grammar'>): Word {
  const now = Date.now();
  return {
    id: uid('w_'),
    lemma: '',
    lemmaAuto: true,
    posId: rule.toPosId,
    classId: rule.toClassId ?? defaultClassId(lang, rule.toPosId),
    meanings: [{ gloss: rule.meaning ? rule.meaning.replace('{}', primaryGloss(src)) : primaryGloss(src) }],
    tags: [],
    overrides: {},
    stems: {},
    origin: { type: 'derived', ruleId: rule.id, sourceId: src.id },
    created: now,
    updated: now,
  };
}

function DerivationCard({ r, i }: { r: DerivationRule; i: number }) {
  const lang = useLang();
  const g = lang.grammar;
  const edit = (fn: (d: Draft<DerivationRule>) => void) => update((d) => fn(d.grammar.derivations[i]), 'der' + r.id);
  const ctx = useMemo(() => lemmaContext(lang), [lang]);
  const built = lang.words.filter((w) => w.origin.type === 'derived' && w.origin.ruleId === r.id);
  const samples = lang.words.filter((w) => w.posId === r.fromPosId && w.origin.type === 'root').slice(0, 6);
  const inv = inventory(lang);
  return (
    <div className="card stack">
      <div className="row nowrap">
        <div className="grow">
          <TextInput value={r.name} onChange={(v) => edit((d) => void (d.name = v))} ariaLabel="Name" />
        </div>
        <button className="btn ghost icon sm" aria-label="Delete" disabled={built.length > 0} title={built.length ? 'Words are built with this' : 'Delete'} onClick={() => update((d) => void d.grammar.derivations.splice(i, 1))}>
          <Trash2 />
        </button>
      </div>
      <div className="fields">
        <Field label="From">
          <select className="input sm" value={r.fromPosId} onChange={(e) => edit((d) => void (d.fromPosId = e.target.value))}>
            {g.partsOfSpeech.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Makes a">
          <select className="input sm" value={r.toPosId} onChange={(e) => edit((d) => {
            d.toPosId = e.target.value;
            d.toClassId = g.classes.find((c) => c.posId === e.target.value)?.id;
          })}>
            {g.partsOfSpeech.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Inflection class">
          <select className="input sm" value={r.toClassId ?? ''} onChange={(e) => edit((d) => void (d.toClassId = e.target.value || undefined))}>
            <option value="">none</option>
            {g.classes.filter((c) => c.posId === r.toPosId).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <OpEditor op={r.op} onChange={(op) => edit((d) => void (d.op = op))} />
      <div className="fields">
        <Field label="Gloss abbreviation" hint="e.g. AGT, NMLZ, DIM">
          <TextInput className="sm mono" value={r.gloss} onChange={(v) => edit((d) => void (d.gloss = v))} />
        </Field>
        <Field label="Meaning template" hint="{} = the source word’s meaning">
          <TextInput className="sm" value={r.meaning} onChange={(v) => edit((d) => void (d.meaning = v))} placeholder="one who {}s" />
        </Field>
      </div>
      {samples.length > 0 && (
        <div className="stack tight">
          <span className="label">Examples</span>
          <div className="chips">
            {samples.map((s) => {
              const out = deriveLemma(r, effectiveLemma(s, ctx), lang, inv, s).ipa;
              const bad = validate(out, lang, inv).length > 0;
              return (
                <span key={s.id} className={'chip' + (bad ? ' warn' : '')}>
                  <span className="lang">{spell(effectiveLemma(s, ctx), lang.orthography)}</span> → <b className="lang">{spell(out, lang.orthography)}</b>
                </span>
              );
            })}
          </div>
        </div>
      )}
      {built.length > 0 && (
        <div className="stack tight">
          <span className="label">Words built with this ({built.length}) — they update when this rule changes</span>
          <div className="chips">
            {built.map((w) => (
              <Link key={w.id} to={`/l/${lang.id}/dictionary/${w.id}`} className="chip on" style={{ textDecoration: 'none' }}>
                <span className="lang">{spell(effectiveLemma(w, ctx), lang.orthography)}</span> {primaryGloss(w)}
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function CompoundCard({ c, i }: { c: CompoundPattern; i: number }) {
  const lang = useLang();
  const edit = (fn: (d: Draft<CompoundPattern>) => void) => update((d) => fn(d.grammar.compounds[i]), 'cmp' + c.id);
  const built = lang.words.filter((w) => w.origin.type === 'compound' && w.origin.patternId === c.id);
  const ctx = useMemo(() => lemmaContext(lang), [lang]);
  return (
    <div className="card stack">
      <div className="row nowrap">
        <div className="grow">
          <TextInput value={c.name} onChange={(v) => edit((d) => void (d.name = v))} ariaLabel="Name" />
        </div>
        <button className="btn ghost icon sm" aria-label="Delete" disabled={built.length > 0} onClick={() => update((d) => void d.grammar.compounds.splice(i, 1))}>
          <Trash2 />
        </button>
      </div>
      <div className="fields">
        <Field label="Linking sound" hint="put between the parts (optional)">
          <TextInput className="sm lang" value={c.linker} onChange={(v) => edit((d) => void (d.linker = v))} placeholder="none" />
        </Field>
        <Field label="Head (main meaning)">
          <select className="input sm" value={c.head} onChange={(e) => edit((d) => void (d.head = e.target.value as 'first' | 'last'))}>
            <option value="last">last part (like English “sun-house”)</option>
            <option value="first">first part</option>
          </select>
        </Field>
        <Field label="Result">
          <select className="input sm" value={c.resultPosId ?? ''} onChange={(e) => edit((d) => void (d.resultPosId = e.target.value || undefined))}>
            <option value="">same as the head</option>
            {lang.grammar.partsOfSpeech.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {built.length > 0 && (
        <div className="chips">
          {built.map((w) => (
            <Link key={w.id} to={`/l/${lang.id}/dictionary/${w.id}`} className="chip on" style={{ textDecoration: 'none' }}>
              <span className="lang">{spell(effectiveLemma(w, ctx), lang.orthography)}</span> {primaryGloss(w)}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function Builder() {
  const lang = useLang();
  const nav = useNavigate();
  const g = lang.grammar;
  const [mode, setMode] = useState<'derive' | 'compound'>(g.derivations.length ? 'derive' : 'compound');
  const [ruleId, setRuleId] = useState(g.derivations[0]?.id ?? '');
  const [patId, setPatId] = useState(g.compounds[0]?.id ?? '');
  const [src, setSrc] = useState<Word | null>(null);
  const [parts, setParts] = useState<Word[]>([]);
  const [gloss, setGloss] = useState('');
  const ctx = useMemo(() => lemmaContext(lang), [lang]);
  const inv = inventory(lang);
  // the first one when none is chosen yet, or the chosen one was deleted (made or deleted while the page is open)
  const rule = g.derivations.find((d) => d.id === ruleId) ?? g.derivations[0];
  const pat = g.compounds.find((c) => c.id === patId) ?? g.compounds[0];

  let preview = '';
  if (mode === 'derive' && rule && src) preview = deriveLemma(rule, effectiveLemma(src, ctx), lang, inv, src).ipa;
  if (mode === 'compound' && pat && parts.length >= 2) preview = compoundLemma(pat.linker, parts.map((p) => effectiveLemma(p, ctx)), lang, inv);
  /** what's still needed before there's a word to add */
  const needs = mode === 'derive'
    ? (!rule ? 'Add a derivation first' : !src ? 'Choose a word to build from' : '')
    : !pat ? 'Add a compound pattern first' : parts.length === 0 ? 'Add two parts' : parts.length === 1 ? 'Add a second part' : '';

  const create = () => {
    let w: Word;
    if (mode === 'derive' && rule && src) {
      w = newDerivedWord(rule, src, { grammar: g as GrammarT });
      if (gloss.trim()) w.meanings = [{ gloss: gloss.trim() }];
    } else if (pat && parts.length >= 2) {
      const head = pat.head === 'first' ? parts[0] : parts[parts.length - 1];
      const posId = pat.resultPosId || head.posId;
      const now = Date.now();
      w = {
        id: uid('w_'),
        lemma: preview,
        lemmaAuto: true,
        posId,
        classId: posId === head.posId ? head.classId : defaultClassId(lang, posId),
        meanings: [{ gloss: gloss.trim() || parts.map(primaryGloss).join('-') }],
        tags: [],
        overrides: {},
        stems: {},
        origin: { type: 'compound', patternId: pat.id, sourceIds: parts.map((p) => p.id) },
        created: now,
        updated: now,
      };
    } else return;
    w.lemma = preview;
    update((d) => void d.words.push(w));
    toast('Word created');
    nav(`/l/${lang.id}/dictionary/${w.id}`);
  };

  return (
    <div className="card stack">
      <div className="row">
        <Hammer style={{ width: 18, color: 'var(--accent)' }} />
        <h2>Build a word</h2>
      </div>
      <div className="seg">
        <button className={mode === 'derive' ? 'on' : ''} onClick={() => setMode('derive')}>
          Derive
        </button>
        <button className={mode === 'compound' ? 'on' : ''} onClick={() => setMode('compound')}>
          Compound
        </button>
      </div>
      {mode === 'derive' ? (
        <>
          <Field label="Rule">
            <select className="input sm" value={rule?.id ?? ''} onChange={(e) => setRuleId(e.target.value)}>
              {g.derivations.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="From word">
            {src ? (
              <span className="chip on">
                <span className="lang">{spell(effectiveLemma(src, ctx), lang.orthography)}</span> {primaryGloss(src)}
                <button className="x" onClick={() => setSrc(null)} aria-label="Clear">
                  <X />
                </button>
              </span>
            ) : (
              <WordPicker posId={rule?.fromPosId} onPick={setSrc} />
            )}
          </Field>
        </>
      ) : (
        <>
          <Field label="Pattern">
            <select className="input sm" value={pat?.id ?? ''} onChange={(e) => setPatId(e.target.value)}>
              {g.compounds.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Parts (in order)">
            <div className="chips">
              {parts.map((p, i) => (
                <span key={i} className="chip on">
                  <span className="lang">{spell(effectiveLemma(p, ctx), lang.orthography)}</span> {primaryGloss(p)}
                  <button className="x" onClick={() => setParts(parts.filter((_, j) => j !== i))} aria-label="Remove">
                    <X />
                  </button>
                </span>
              ))}
            </div>
            <WordPicker onPick={(w) => setParts([...parts, w])} placeholder="add a part…" />
          </Field>
        </>
      )}
      <div className="rule-card stack tight">
        {preview && (
          <>
            <div className="lang" style={{ fontSize: '1.5rem', fontWeight: 700 }}>
              {spell(preview, lang.orthography)}
            </div>
            <div className="ipa">/{preview}/</div>
            {validate(preview, lang, inv).map((x) => (
              <div key={x.message} className="err">
                {x.message}
              </div>
            ))}
          </>
        )}
        <Field label="Meaning">
          <input
            className="input sm"
            value={gloss}
            onChange={(e) => setGloss(e.target.value)}
            placeholder={mode === 'derive' ? (rule && src ? rule.meaning.replace('{}', primaryGloss(src)) : '') : parts.map(primaryGloss).join('-')}
          />
        </Field>
        <button className="btn primary" onClick={create} disabled={!preview}>
          <Plus /> Add to dictionary
        </button>
        {!preview && needs && <p className="hint">{needs}</p>}
      </div>
    </div>
  );
}

export default function WordBuilding() {
  const lang = useLang();
  const g = lang.grammar;
  return (
    <div className="content">
      <div className="page-head">
        <div>
          <h1>Word-building</h1>
          <p className="muted">Derivation and compounding rules. Words you build stay linked: change the rule or a source word and they update.</p>
        </div>
      </div>
      <div className="split">
        <div className="stack loose">
          <section className="stack">
            <div className="row between">
              <h2>Derivation</h2>
              <button
                className="btn sm"
                onClick={() =>
                  update((d) =>
                    void d.grammar.derivations.push({
                      id: uid('der_'),
                      name: 'New derivation',
                      fromPosId: g.partsOfSpeech[0]?.id ?? '',
                      toPosId: g.partsOfSpeech[0]?.id ?? '',
                      op: { type: 'suffix', affix: '' },
                      gloss: '',
                      meaning: '{}',
                    }),
                  )
                }
              >
                <Plus /> Derivation
              </button>
            </div>
            {g.derivations.length === 0 && <p className="hint">e.g. an agent noun (“sing” → “singer”), a diminutive, an abstract noun.</p>}
            {g.derivations.map((r, i) => (
              <DerivationCard key={r.id} r={r} i={i} />
            ))}
          </section>
          <section className="stack">
            <div className="row between">
              <h2>Compounds</h2>
              <button className="btn sm" onClick={() => update((d) => void d.grammar.compounds.push({ id: uid('cmp_'), name: 'New compound pattern', linker: '', head: 'last' }))}>
                <Plus /> Pattern
              </button>
            </div>
            {g.compounds.map((c, i) => (
              <CompoundCard key={c.id} c={c} i={i} />
            ))}
          </section>
        </div>
        <div className="sticky-col">{(g.derivations.length > 0 || g.compounds.length > 0) && <Builder />}</div>
      </div>
    </div>
  );
}
