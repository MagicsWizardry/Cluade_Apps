import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, GitBranch, Plus, Trash2, X } from 'lucide-react';
import { Draft } from 'immer';
import {
  bundleLabel, effectiveLemma, formKeyLabel, inventory, lemmaContext, PTCP, pronounce, primaryGloss, redundantOverrides, spell, uid, validate,
  type Bundle, type FormResult, type Word,
} from '../../engine';
import { toast, update, useLang, useStore } from '../store';
import { confirmDialog, Field, Modal, TextInput } from '../components/ui';
import { PlayButton, Recordings, ScriptText, SoundInput, WordPicker } from '../components/lang';
import { ParadigmTable } from '../components/Paradigm';
import { newDerivedWord } from './WordBuilding';
import { ancestry, automaticEnglish, linkingOf, markHandSet, type LanguageDoc, autoClassId, defaultClassId, fixedInfo, infinitiveBundle, reflexes, resolveSyntax, syllableCount, wordClass, type Word as W } from '../../engine';
import { useFamilyDocs, useProjectLanguages } from '../family';
import { MeaningFields } from '../components/Meanings';
import { autoCategorize } from '../autocat';
import { AlreadyThere } from '../components/QuickAdd';

/** Which case this verb wants for each argument, when it isn't the language's usual one. */
function CaseFrame({ word, edit }: { word: W; edit: (fn: (w: W) => void) => void }) {
  const lang = useLang();
  const syn = resolveSyntax(lang);
  const nounCats = lang.grammar.categories.filter((c) => syn.posMap.noun.some((p) => lang.grammar.partsOfSpeech.find((x) => x.id === p)?.categoryIds.includes(c.id)));
  if (!nounCats.length) return null;
  const roles = [
    ['subject', 'Subject'],
    ['object', 'Object'],
    ['indirect', 'Indirect object'],
  ] as const;
  const label = (m: Record<string, string> | undefined) =>
    m
      ? Object.entries(m)
          .map(([c, v]) => lang.grammar.categories.find((x) => x.id === c)?.values.find((x) => x.id === v)?.name ?? v)
          .join(' ')
      : 'not marked';
  return (
    <details className="case-frame" open={(!!word.caseFrame && Object.keys(word.caseFrame).length > 0) || !!word.complement}>
      <summary className="label">Cases it takes{(word.caseFrame && Object.keys(word.caseFrame).length) || word.complement ? ' (its own)' : ''}</summary>
      <p className="hint">Only for verbs that differ from the usual marking, e.g. a verb whose object is in the dative (“trust”), or one that takes a clause.</p>
      {roles.map(([role, name]) => {
        if (role !== 'subject' && word.valency === 'intransitive') return null;
        const own = word.caseFrame?.[role];
        const [cid, vid] = own ? Object.entries(own)[0] : ['', ''];
        return (
          <div key={role} className="row nowrap">
            <span className="small" style={{ width: 120, flex: 'none' }}>
              {name}
            </span>
            <select
              className="input sm"
              value={own ? `${cid}=${vid}` : ''}
              aria-label={`Case of the ${name.toLowerCase()}`}
              onChange={(e) =>
                edit((w) => {
                  const [c, v] = e.target.value.split('=');
                  const f = { ...(w.caseFrame ?? {}) };
                  if (c && v) f[role] = { [c]: v };
                  else delete f[role];
                  w.caseFrame = Object.keys(f).length ? f : undefined;
                })
              }
            >
              <option value="">usual ({label(syn.roleMarking[role])})</option>
              {nounCats.map((c) =>
                c.values.map((v) => (
                  <option key={c.id + v.id} value={`${c.id}=${v.id}`}>
                    {c.name}: {v.name}
                  </option>
                )),
              )}
            </select>
          </div>
        );
      })}
      <ClauseFrame word={word} edit={edit} nounCats={nounCats} />
    </details>
  );
}

/** A clause the verb takes as its object: accusative + infinitive, an indirect question, or an infinitive. */
function ClauseFrame({ word, edit, nounCats }: { word: W; edit: (fn: (w: W) => void) => void; nounCats: { id: string; name: string; values: { id: string; name: string }[] }[] }) {
  const lang = useLang();
  const syn = resolveSyntax(lang);
  const verbPos = lang.grammar.partsOfSpeech.find((p) => p.id === syn.posMap.verb);
  const verbCats = lang.grammar.categories.filter((c) => verbPos?.categoryIds.includes(c.id));
  const comp = word.complement;
  const inf = infinitiveBundle(lang, syn);
  const set = (fn: (c: NonNullable<W['complement']>) => void) =>
    edit((w) => {
      if (w.complement) fn(w.complement);
    });
  return (
    <div className="stack tight" style={{ marginTop: 8 }}>
      <div className="row nowrap">
        <span className="small" style={{ width: 120, flex: 'none' }}>
          Takes a clause
        </span>
        <select
          className="input sm"
          aria-label="Takes a clause"
          value={comp?.type ?? ''}
          onChange={(e) =>
            edit((w) => {
              const t = e.target.value as '' | 'accInf' | 'question' | 'infinitive';
              w.complement = t ? { type: t } : undefined;
            })
          }
        >
          <option value="">no</option>
          <option value="accInf">accusative + infinitive (“say”, “think” that…)</option>
          <option value="question">an indirect question (“ask” what…)</option>
          <option value="infinitive">an infinitive (“want” to…)</option>
        </select>
      </div>
      {comp && comp.type !== 'question' && !inf && (
        <p className="hint" style={{ color: "var(--bad)" }}>Set which form is the infinitive under Grammar → Syntax → Clause rules (“The infinitive is”).</p>
      )}
      {comp?.type === 'accInf' && (
        <div className="row nowrap">
          <span className="small" style={{ width: 120, flex: 'none' }}>
            Its subject is in
          </span>
          <select
            className="input sm"
            aria-label="Case of the infinitive's subject"
            value={comp.subjectCase ? Object.entries(comp.subjectCase).map(([c, v]) => `${c}=${v}`)[0] : ''}
            onChange={(e) =>
              set((c) => {
                const [k, v] = e.target.value.split('=');
                c.subjectCase = k && v ? { [k]: v } : undefined;
              })
            }
          >
            <option value="">the object case</option>
            {nounCats.map((c) =>
              c.values.map((v) => (
                <option key={c.id + v.id} value={`${c.id}=${v.id}`}>
                  {c.name}: {v.name}
                </option>
              )),
            )}
          </select>
        </div>
      )}
      {comp?.type === 'question' && (
        <div className="row nowrap">
          <span className="small" style={{ width: 120, flex: 'none' }}>
            Its verb is in
          </span>
          <select
            className="input sm"
            aria-label="Verb form of the question"
            value={Object.entries(comp.needs ?? {}).flatMap(([c, vs]) => vs.map((v) => `${c}=${v}`))[0] ?? ''}
            onChange={(e) =>
              set((c) => {
                const [k, v] = e.target.value.split('=');
                c.needs = k && v ? { [k]: [v] } : undefined;
              })
            }
          >
            <option value="">any form</option>
            {verbCats.map((c) =>
              c.values.map((v) => (
                <option key={c.id + v.id} value={`${c.id}=${v.id}`}>
                  {c.name}: {v.name}
                </option>
              )),
            )}
          </select>
        </div>
      )}
      {comp?.type === 'question' && <p className="hint">The question starts with a question word: mark those words as “Question word” in their own entry.</p>}
    </div>
  );
}

/** Where an inherited word came from, generation by generation, and what it became in daughter languages. */
function WordHistory({ word }: { word: W }) {
  const lang = useLang();
  const docs = useFamilyDocs();
  if (!docs) return <p className="hint">Loading related languages…</p>;
  const chain = ancestry(docs, lang, word);
  const desc = reflexes(docs, lang, word);
  if (chain.length < 2 && desc.length === 0) return null;
  return (
    <div className="stack">
      {chain.length > 1 && (
        <div className="stack tight">
          <span className="label">History</span>
          <div className="timeline">
            {chain.map((g, i) => (
              <div key={g.lang.id + g.word.id} className={'gen' + (i === chain.length - 1 ? ' here' : '')}>
                <div>
                  <span className="small muted">{g.lang.name}</span>{' '}
                  {i === chain.length - 1 ? (
                    <b className="lang">{spell(g.word.lemma, g.lang.orthography)}</b>
                  ) : (
                    <Link to={`/l/${g.lang.id}/dictionary/${g.word.id}`} className="lang">
                      {spell(g.word.lemma, g.lang.orthography)}
                    </Link>
                  )}{' '}
                  <span className="ipa small faint">/{g.word.lemma}/</span>
                </div>
                {i > 0 &&
                  g.steps.map((s, k) => (
                    <div key={k} className="hint">
                      <span className="ipa">{s.before}</span> → <span className="ipa">{s.after}</span> <span className="faint">({s.rule})</span>
                    </div>
                  ))}
                {i > 0 && g.steps.length === 0 && <div className="hint">no change</div>}
                {g.word.origin.type === 'inherited' && g.word.origin.evolved !== undefined && g.word.origin.evolved !== g.word.lemma && (
                  <div className="hint">changed by hand (the rules give /{g.word.origin.evolved}/)</div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      {desc.length > 0 && (
        <div className="stack tight">
          <span className="label">Descendants</span>
          <div className="chips">
            {desc.map((r) => (
              <Link key={r.word.id} to={`/l/${r.lang.id}/dictionary/${r.word.id}`} className="chip" style={{ textDecoration: 'none' }}>
                <span className="small muted">{r.lang.name}</span> <span className="lang">{spell(r.word.lemma, r.lang.orthography)}</span>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** A verb's participles: each declined like its adjective class (case × number, a table per gender). */
function ParticipleForms({ word, hideBlank, onCellClick }: { word: Word; hideBlank: boolean; onCellClick: (key: string, bundle: Bundle, form: FormResult) => void }) {
  const lang = useLang();
  const ctx = useMemo(() => lemmaContext(lang), [lang]);
  const defs = lang.grammar.partsOfSpeech.find((p) => p.id === word.posId)?.participles ?? [];
  if (!defs.length) return null;
  return (
    <div className="stack">
      <h3>Participles</h3>
      {defs.map((d) => {
        const pw = ctx.byId.get(`${word.id}${PTCP}${d.id}`);
        return (
          <div key={d.id} className="stack tight">
            <div className="row" style={{ gap: 8 }}>
              <b className="small">{d.name[0].toUpperCase() + d.name.slice(1)}</b>
              {pw && (
                <span className="small muted">
                  <span className="lang">{spell(pw.lemma, lang.orthography)}-</span> · “{pw.meanings[0].gloss}” · {d.abbr}
                </span>
              )}
            </div>
            {pw ? (
              <ParadigmTable lang={lang} word={pw} hideBlank={hideBlank} onCellClick={(key, bundle, form) => onCellClick(`${PTCP}${d.id}:${key}`, bundle, form)} />
            ) : (
              <p className="hint">
                Pick the adjective class it’s declined like under <Link to={`/l/${lang.id}/grammar?tab=pos`}>Grammar → Parts of speech</Link>.
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

const TAG_COLORS = ['#5b5bd6', '#2f8f5b', '#b4690e', '#c2362f', '#0e7c86', '#8a3ffc', '#d6409f', '#6e6a5f'];

function OverrideModal({ word, cell, onClose }: { word: Word; cell: { key: string; bundle: Bundle; form: FormResult }; onClose: () => void }) {
  const lang = useLang();
  const [v, setV] = useState(cell.form.overridden ? cell.form.ipa : cell.form.regular);
  // another right form for the same cell ("consili" beside "consilii"): recognised too, never built
  const [alts, setAlts] = useState<string[]>(cell.form.alternatives ?? []);
  const withAlts = (x: string) => [x, ...alts.filter((a) => a.trim())].join(' / ');
  const set = (val: string | null) => {
    update((d) => {
      const w = d.words.find((x) => x.id === word.id)!;
      if (val === null) delete w.overrides[cell.key];
      else w.overrides[cell.key] = val;
      w.updated = Date.now();
    });
    onClose();
  };
  return (
    <Modal
      title={cell.key.startsWith(PTCP) ? formKeyLabel(lang, word, cell.key) : bundleLabel(lang, cell.bundle, 'name')}
      onClose={onClose}
      footer={
        <>
          {cell.form.overridden && (
            <button className="btn" onClick={() => set(null)}>
              Back to regular
            </button>
          )}
          <button className="btn" onClick={() => set('')}>
            Form doesn’t exist
          </button>
          <button className="btn primary" onClick={() => set(withAlts(v))} disabled={v === cell.form.regular && !cell.form.overridden && !alts.some((a) => a.trim())}>
            Save as irregular
          </button>
        </>
      }
    >
      <div className="stack">
        <p className="muted small">
          Regular form: <b className="lang">{spell(cell.form.regular, lang.orthography)}</b> <span className="ipa">/{cell.form.regular}/</span>
        </p>
        {cell.form.steps.length > 0 && (
          <div className="hint">
            {cell.form.steps.map((s, i) => (
              <div key={i}>
                {s.before.replace(/\+/g, '-')} → {s.after.replace(/\+/g, '-')} ({s.rule})
              </div>
            ))}
          </div>
        )}
        <Field label="Irregular form">
          <SoundInput value={v} onChange={setV} autoFocus onEnter={() => set(withAlts(v))} />
        </Field>
        {alts.map((a, i) => (
          <Field key={i} label={`Also right (${i + 1})`} hint="Recognised when reading; the form above is the one built.">
            <SoundInput value={a} onChange={(x) => setAlts(alts.map((y, j) => (j === i ? x : y)))} />
          </Field>
        ))}
        <button className="btn sm" onClick={() => setAlts([...alts, ''])}>
          Add another right form
        </button>
      </div>
    </Modal>
  );
}

function Tags({ word }: { word: Word }) {
  const lang = useLang();
  const [name, setName] = useState('');
  const toggle = (id: string) =>
    update((d) => {
      const w = d.words.find((x) => x.id === word.id)!;
      w.tags = w.tags.includes(id) ? w.tags.filter((t) => t !== id) : [...w.tags, id];
    });
  const create = () => {
    const n = name.trim();
    if (!n) return;
    const existing = lang.tags.find((t) => t.name.toLowerCase() === n.toLowerCase());
    if (existing) {
      if (!word.tags.includes(existing.id)) toggle(existing.id);
    } else {
      const id = uid('tag_');
      update((d) => {
        d.tags.push({ id, name: n, color: TAG_COLORS[d.tags.length % TAG_COLORS.length] });
        d.words.find((x) => x.id === word.id)!.tags.push(id);
      });
    }
    setName('');
  };
  return (
    <div className="stack tight">
      <div className="chips">
        {lang.tags.map((t) => (
          <button key={t.id} className={'chip' + (word.tags.includes(t.id) ? ' on' : '')} onClick={() => toggle(t.id)} title={t.noTranslate ? 'Not used when translating' : undefined}>
            <span className="tag-dot" style={{ background: t.color }} /> {t.name}
            {t.noTranslate && <span className="tiny faint"> · not translated</span>}
          </button>
        ))}
      </div>
      {lang.tags.length > 0 && (
        <details>
          <summary className="hint">Tag settings</summary>
          <div className="stack tight" style={{ marginTop: 6 }}>
            <span className="hint">
              <b>Don’t use when translating</b>: words with the tag stay in the dictionary and are still read and glossed (in poetry, say), but are never picked for English → {lang.name}{' '}
              suggestions, generated practice sentences or a model building sentences, unless no other word has that meaning.
            </span>
            {lang.tags.map((t) => (
              <label key={t.id} className="check small">
                <input
                  type="checkbox"
                  checked={!!t.noTranslate}
                  aria-label={`Don’t use ${t.name} words when translating`}
                  onChange={(e) =>
                    update((d) => {
                      const tag = d.tags.find((x) => x.id === t.id);
                      if (!tag) return;
                      if (e.target.checked) tag.noTranslate = true;
                      else delete tag.noTranslate;
                    })
                  }
                />
                <span className="tag-dot" style={{ background: t.color }} /> {t.name}: don’t use when translating
              </label>
            ))}
          </div>
        </details>
      )}
      <div className="row nowrap">
        <input className="input sm" value={name} placeholder="New tag (e.g. archaic, coastal dialect)" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && create()} />
        <button className="btn sm" onClick={create} disabled={!name.trim()}>
          <Plus /> Tag
        </button>
      </div>
    </div>
  );
}

export function WordEditor({ word, onBack }: { word: Word; onBack?: () => void }) {
  const lang = useLang();
  const nav = useNavigate();
  const [cell, setCell] = useState<{ key: string; bundle: Bundle; form: FormResult } | null>(null);
  const hideBlank = useStore((s) => s.prefs.hideBlank);
  const setPrefs = useStore((s) => s.setPrefs);
  const ctx = useMemo(() => lemmaContext(lang), [lang]);
  const inv = inventory(lang);
  const lemma = effectiveLemma(word, ctx);
  const issues = validate(lemma, lang, inv);
  // the dictionary as it was when this word was opened: other words don't change while it's typed, so it's indexed once
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const openedLang = useMemo(() => lang, [word.id]);
  const pron = pronounce(lemma, lang, inv);
  const pos = lang.grammar.partsOfSpeech.find((p) => p.id === word.posId);
  const classes = lang.grammar.classes.filter((c) => c.posId === word.posId);
  const cls = wordClass(lang, word, inv);
  const autoCls = lang.grammar.classes.find((c) => c.id === autoClassId(lang, word, inv));
  const syn = resolveSyntax(lang);
  const nounCats = lang.grammar.categories.filter((c) => syn.posMap.noun.some((p) => lang.grammar.partsOfSpeech.find((x) => x.id === p)?.categoryIds.includes(c.id)));
  // Prepositions (and particles, which some languages use as prepositions) can take a case per meaning.
  const prepLike = nounCats.length > 0 && (word.posId === syn.posMap.adposition || word.posId === syn.posMap.particle || word.meanings.some((m) => m.governs));
  const syllables = syllableCount(lemma, inv);
  const fixed = fixedInfo(lang, word, ctx);
  const children = lang.words.filter((w) => (w.origin.type === 'derived' && w.origin.sourceId === word.id) || (w.origin.type === 'compound' && w.origin.sourceIds.includes(word.id)));
  const derivations = lang.grammar.derivations.filter((d) => d.fromPosId === word.posId);
  const redundant = useMemo(() => redundantOverrides(lang, word), [lang, word]);
  const origin = word.origin;
  const projectLangs = useProjectLanguages();
  const hasRelatives = (projectLangs?.length ?? 0) > 1 && (!!lang.parentId || projectLangs!.some((l) => l.parentId === lang.id));
  const src = origin.type === 'derived' ? lang.words.find((w) => w.id === origin.sourceId) : undefined;
  const parts = origin.type === 'compound' ? origin.sourceIds.map((id) => lang.words.find((w) => w.id === id)) : [];

  const edit = (fn: (w: Draft<Word>) => void, key?: string) =>
    update((d) => {
      const w = d.words.find((x) => x.id === word.id);
      if (w) {
        fn(w);
        w.updated = Date.now();
      }
    }, key ? key + word.id : undefined);

  const remove = async () => {
    const msg = children.length ? `Delete this word? ${children.length} words are built from it; they’ll keep their current form.` : 'Delete this word?';
    if (!(await confirmDialog(msg, { danger: true, ok: 'Delete' }))) return;
    update((d) => {
      const c2 = lemmaContext(lang);
      for (const ch of d.words) {
        if (children.some((c) => c.id === ch.id)) {
          ch.lemma = effectiveLemma(ch as Word, c2);
          ch.lemmaAuto = false;
        }
      }
      d.words = d.words.filter((w) => w.id !== word.id);
    });
    toast('Word deleted');
    nav(`/l/${lang.id}/dictionary`);
  };

  const derive = (ruleId: string) => {
    const rule = lang.grammar.derivations.find((d) => d.id === ruleId)!;
    const w = newDerivedWord(rule, word, lang);
    update((d) => {
      d.words.push(w);
      d.words[d.words.length - 1].lemma = effectiveLemma(w, lemmaContext({ ...lang, words: [...lang.words, w] }));
    });
    nav(`/l/${lang.id}/dictionary/${w.id}`);
  };

  return (
    <div className="stack">
      <div className="card stack">
        <div className="row between top">
          <div className="row top" style={{ gap: 6 }}>
            {onBack && (
              <button className="btn ghost icon show-mobile" onClick={onBack} aria-label="Back to list">
                <ArrowLeft />
              </button>
            )}
            <div className="stack tight">
              <div className="row" style={{ gap: 10 }}>
                <span className="lang" style={{ fontSize: '2rem', fontWeight: 700, lineHeight: 1.1 }}>
                  {spell(lemma, lang.orthography) || '—'}
                </span>
                <PlayButton ipa={pron.text} word={word} size="md" />
              </div>
              <div className="row">
                <span className="ipa">/{pron.text}/</span>
                {pos && <span className="chip">{pos.name}</span>}
                {lang.scripts.map((s) => (
                  <ScriptText key={s.id} script={s} ipa={lemma} lang={lang} size={26} />
                ))}
              </div>
            </div>
          </div>
          <button className="btn ghost danger icon" onClick={remove} aria-label="Delete word" title="Delete word">
            <Trash2 />
          </button>
        </div>
        {issues.length > 0 && (
          <div className="banner">
            <AlertTriangle style={{ width: 16 }} />
            {issues.map((i) => i.message).join(' · ')}
          </div>
        )}
        <div className="fields">
          <Field label={word.lemmaAuto ? 'Word (built automatically)' : 'Word'}>
            {word.lemmaAuto ? (
              <div className="row nowrap">
                <span className="lang input" style={{ display: 'flex', alignItems: 'center', background: 'var(--bg-2)' }}>
                  {spell(lemma, lang.orthography)}
                </span>
                <button className="btn sm" onClick={() => edit((w) => {
                  w.lemma = lemma;
                  w.lemmaAuto = false;
                })}>
                  Edit
                </button>
              </div>
            ) : (
              <div className="stack tight">
                <SoundInput value={word.lemma} onChange={(v) => edit((w) => void (w.lemma = v), 'lemma')} />
                <AlreadyThere lang={openedLang} ipa={word.lemma} exceptId={word.id} />
              </div>
            )}
          </Field>
          <Field label="Part of speech">
            <select className="input" value={word.posId} onChange={(e) => edit((w) => {
              w.posId = e.target.value;
              w.classId = defaultClassId(lang, e.target.value);
              delete w.fixed;
            })}>
              {lang.grammar.partsOfSpeech.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Inflection class">
            <select className="input" value={word.classId ?? ''} onChange={(e) => edit((w) => void (w.classId = e.target.value || undefined))}>
              <option value="">{autoCls ? `automatic: ${autoCls.name} (${syllables} syllable${syllables === 1 ? '' : 's'})` : pos?.autoClass?.length ? 'automatic (no class fits)' : 'none (doesn’t inflect)'}</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          {fixed.map((f) => {
            const c = lang.grammar.categories.find((x) => x.id === f.categoryId);
            if (!c) return null;
            const name = (id?: string) => c.values.find((v) => v.id === id)?.name;
            const fromKey = fixedInfo(lang, { ...word, fixed: undefined }, ctx).find((x) => x.categoryId === f.categoryId);
            const vowel = f.vowel ? spell(f.vowel, lang.orthography) : '';
            return (
              <Field
                key={c.id}
                label={c.name}
                hint={
                  f.source === 'word'
                    ? 'Set by hand for this word.'
                    : f.source === 'key'
                      ? `From the base vowel “${vowel}”.`
                      : f.vowel
                        ? `The base vowel “${vowel}” isn’t in the ${c.name.toLowerCase()} key (Grammar → Parts of speech). Set it by hand.`
                        : `The dictionary form has no vowel. Set it by hand.`
                }
                error={f.source === 'none' ? `${c.name} not set` : undefined}
              >
                <select className="input" aria-label={c.name} value={word.fixed?.[c.id] ?? ''} onChange={(e) => edit((w) => {
                  const v = e.target.value;
                  if (v) (w.fixed ??= {})[c.id] = v;
                  else if (w.fixed) {
                    delete w.fixed[c.id];
                    if (!Object.keys(w.fixed).length) delete w.fixed;
                  }
                })}>
                  <option value="">{fromKey?.valueId ? `automatic: ${name(fromKey.valueId)} (from “${vowel}”)` : 'automatic: not set'}</option>
                  {c.values.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </Field>
            );
          })}
          {word.posId === resolveSyntax(lang).posMap.verb && (
            <Field label="Takes an object?" hint="Used when building and generating sentences">
              <select
                className="input"
                aria-label="Takes an object?"
                value={word.valency ?? 'either'}
                onChange={(e) =>
                  edit((w) => {
                    w.valency = e.target.value === 'either' ? undefined : (e.target.value as W['valency']);
                    markHandSet(w, 'valency');
                  })
                }
              >
                <option value="either">sometimes (either)</option>
                <option value="transitive">yes (“see something”)</option>
                <option value="intransitive">no (“sleep”)</option>
                <option value="ditransitive">two (“give someone something”)</option>
              </select>
            </Field>
          )}
          {word.posId === resolveSyntax(lang).posMap.verb && (
            <Field
              label="Takes a second noun that says something of…"
              hint={`“Remain”, “become” say something of the subject (Marcus remains king); “make”, “call” of the object (made Marcus consul). Found from the meaning: now ${(({ subject: 'its subject', object: 'its object' }) as Record<string, string>)[linkingOf({ ...word, linking: undefined }) ?? ''] ?? 'neither'}.`}
            >
              <label className="row tight">
                <input
                  type="checkbox"
                  aria-label="Set by hand"
                  checked={!!word.linking}
                  onChange={(e) => edit((w) => void (w.linking = e.target.checked ? (linkingOf({ ...w, linking: undefined }) ?? 'none') : undefined))}
                />{' '}
                set by hand
              </label>
              {word.linking && (
                <select className="input" aria-label="Says something of" value={word.linking} onChange={(e) => edit((w) => void (w.linking = e.target.value as W['linking']))}>
                  <option value="subject">its subject (“remain”: Marcus remains king)</option>
                  <option value="object">its object (“make”: made Marcus consul)</option>
                  <option value="none">neither</option>
                </select>
              )}
            </Field>
          )}
          {word.posId === resolveSyntax(lang).posMap.verb && <VerbKinds lang={lang} word={word} edit={edit} />}
          <WordExtras lang={lang} word={word} edit={edit} />
          <Field label="Written joined to" hint="A clitic like -que (and) or -ne (question) is written onto its neighbour">
            <select className="input" aria-label="Written joined to" value={word.clitic ?? ''} onChange={(e) => edit((w) => void (w.clitic = (e.target.value || undefined) as W['clitic']))}>
              <option value="">nothing (a separate word)</option>
              <option value="before">the word before it (puella-que)</option>
              <option value="after">the word after it</option>
            </select>
          </Field>
          {word.posId !== resolveSyntax(lang).posMap.verb && (
            <Field label="Special word" hint="Relative pronouns start a clause and agree with their noun; question words can start an indirect question">
              <select className="input" aria-label="Special word" value={word.special ?? ''} onChange={(e) => edit((w) => void (w.special = (e.target.value || undefined) as W['special']))}>
                <option value="">no</option>
                <option value="relative">relative pronoun (who, which)</option>
                <option value="question">question word (what? where?)</option>
              </select>
            </Field>
          )}
        </div>
        <EnglishForms word={word} isVerb={word.posId === resolveSyntax(lang).posMap.verb} isNoun={resolveSyntax(lang).posMap.noun.includes(word.posId)} edit={edit} />
        <MeaningFields lang={lang} word={word} edit={(fn) => edit((w) => fn(w as Word))} />
        {word.posId === resolveSyntax(lang).posMap.verb && <CaseFrame word={word} edit={(fn) => edit((w) => fn(w as Word))} />}
      </div>

      <div className="card stack">
        <div className="card-head">
          <h3>Meanings</h3>
        </div>
        {word.meanings.map((m, i) => (
          <div key={i} className="rule-row">
            <div className="fields">
              <Field label={i === 0 ? 'Gloss (short, used in translations)' : 'Gloss'}>
                <TextInput
                  value={m.gloss}
                  onChange={(v) => {
                    edit((w) => void (w.meanings[i].gloss = v));
                    if (i === 0) autoCategorize([word.id]);
                  }}
                  placeholder="e.g. river"
                />
              </Field>
              <Field label="Definition / notes">
                <TextInput value={m.definition ?? ''} onChange={(v) => edit((w) => void (w.meanings[i].definition = v))} placeholder="optional" />
              </Field>
              {prepLike && (
                <Field label={word.posId === syn.posMap.adposition ? 'Takes' : 'As a preposition, takes'}>
                  <select
                    className="input"
                    aria-label={`Case meaning ${i + 1} takes`}
                    value={m.governs ? Object.entries(m.governs).map(([c, v]) => `${c}=${v}`)[0] ?? '' : ''}
                    onChange={(e) =>
                      edit((w) => {
                        const [c, v] = e.target.value.split('=');
                        if (c && v) w.meanings[i].governs = { [c]: v };
                        else delete w.meanings[i].governs;
                      })
                    }
                  >
                    <option value="">{word.posId === syn.posMap.adposition ? 'any case (not checked)' : 'not a preposition'}</option>
                    {nounCats.map((c) =>
                      c.values.map((v) => (
                        <option key={c.id + v.id} value={`${c.id}=${v.id}`}>
                          {c.name}: {v.name}
                        </option>
                      )),
                    )}
                  </select>
                </Field>
              )}
            </div>
            {word.meanings.length > 1 && (
              <button className="btn ghost icon sm" style={{ marginTop: 22 }} aria-label="Remove meaning" onClick={() => edit((w) => void w.meanings.splice(i, 1))}>
                <X />
              </button>
            )}
          </div>
        ))}
        <button className="btn sm ghost" style={{ alignSelf: 'flex-start' }} onClick={() => edit((w) => void w.meanings.push({ gloss: '' }))}>
          <Plus /> Another meaning
        </button>
        {prepLike && nounCats.length > 0 && (
          <p className="hint">A preposition can take a different case in each meaning (“through” + accusative, “by means of” + instrumental). The checker picks the meaning from the noun’s case.</p>
        )}
        {syn.connectorWordIds.includes(word.id) && (
          <p className="hint">
            This word joins clauses. What its clause needs (like the subjunctive) is set per meaning under <Link to={`/l/${lang.id}/grammar?tab=syntax`}>Grammar → Syntax</Link>.
          </p>
        )}
        <Field label="Tags">
          <Tags word={word} />
        </Field>
        <Field label="Notes">
          <TextInput multiline value={word.notes ?? ''} onChange={(v) => edit((w) => void (w.notes = v))} placeholder="Usage, etymology, example sentences…" />
        </Field>
      </div>

      {cls && pos && pos.categoryIds.length > 0 && (
        <div className="card stack">
          <div className="card-head">
            <div>
              <h3>Forms</h3>
              <p className="hint">Generated from “{cls.name}”. Tap a form to make it irregular; irregular forms are highlighted.</p>
            </div>
            {redundant.length > 0 && (
              <button className="btn sm" onClick={() => edit((w) => redundant.forEach((k) => delete w.overrides[k]))}>
                Clear {redundant.length} irregular forms that match the rules
              </button>
            )}
          </div>
          <label className="row small muted" style={{ gap: 6 }}>
            <input type="checkbox" checked={hideBlank} onChange={(e) => setPrefs({ hideBlank: e.target.checked })} />
            Hide blank cells (forms that don’t exist)
          </label>
          <ParadigmTable lang={lang} word={word} hideBlank={hideBlank} onCellClick={(key, bundle, form) => setCell({ key, bundle, form })} />
          <ParticipleForms word={word} hideBlank={hideBlank} onCellClick={(key, bundle, form) => setCell({ key, bundle, form })} />
          {cls.stems.length > 0 && (
            <div className="fields">
              {cls.stems.map((s) => (
                <Field key={s.id} label={s.name} hint="leave empty to use the default">
                  <SoundInput
                    size="sm"
                    value={word.stems?.[s.id] ?? ''}
                    onChange={(v) => edit((w) => {
                      w.stems ??= {};
                      if (v) w.stems[s.id] = v;
                      else delete w.stems[s.id];
                    }, 'stem' + s.id)}
                  />
                </Field>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="card stack">
        <h3>Pronunciation</h3>
        <div className="row">
          <span className="ipa" style={{ fontSize: '1.15rem' }}>
            [{pron.text}]
          </span>
          {!pron.exact && <span className="hint">(syllables estimated)</span>}
        </div>
        <Recordings word={word} />
      </div>

      <div className="card stack">
        <div className="row">
          <GitBranch style={{ width: 17 }} />
          <h3>Word family</h3>
        </div>
        {origin.type === 'derived' && (
          <p className="small">
            Derived from{' '}
            {src ? (
              <Link to={`/l/${lang.id}/dictionary/${src.id}`} className="lang">
                {spell(effectiveLemma(src, ctx), lang.orthography)}
              </Link>
            ) : (
              'a deleted word'
            )}{' '}
            with “{lang.grammar.derivations.find((d) => d.id === origin.ruleId)?.name ?? '?'}”.
          </p>
        )}
        {origin.type === 'compound' && (
          <p className="small">
            Compound of{' '}
            {parts.map((p, i) => (
              <span key={i}>
                {i > 0 && ' + '}
                {p ? (
                  <Link to={`/l/${lang.id}/dictionary/${p.id}`} className="lang">
                    {spell(effectiveLemma(p, ctx), lang.orthography)}
                  </Link>
                ) : (
                  '?'
                )}
              </span>
            ))}
            .
          </p>
        )}
        {hasRelatives && <WordHistory word={word} />}
        {(origin.type === 'derived' || origin.type === 'compound') && (
          <label className="check">
            <input
              type="checkbox"
              checked={!!word.lemmaAuto}
              onChange={(e) => edit((w) => {
                if (e.target.checked) w.lemmaAuto = true;
                else {
                  w.lemma = lemma;
                  w.lemmaAuto = false;
                }
              })}
            />
            Keep the form in sync with its source words and rules
          </label>
        )}
        {origin.type === 'root' && (
          <div className="stack tight">
            <span className="small muted">A root word. Mark it as a compound:</span>
            <WordPicker
              placeholder="first part…"
              exclude={[word.id]}
              onPick={(p) => {
                const pat = lang.grammar.compounds[0];
                if (!pat) return toast('Add a compound pattern under Word-building first');
                edit((w) => {
                  w.origin = { type: 'compound', patternId: pat.id, sourceIds: [p.id] };
                  w.lemmaAuto = false;
                });
              }}
            />
          </div>
        )}
        {origin.type === 'compound' && !word.lemmaAuto && (
          <WordPicker placeholder="add another part…" exclude={[word.id]} onPick={(p) => edit((w) => void (w.origin.type === 'compound' && w.origin.sourceIds.push(p.id)))} />
        )}
        {children.length > 0 && (
          <div className="stack tight">
            <span className="label">Built from this word</span>
            <div className="chips">
              {children.map((c) => (
                <Link key={c.id} to={`/l/${lang.id}/dictionary/${c.id}`} className="chip on" style={{ textDecoration: 'none' }}>
                  <span className="lang">{spell(effectiveLemma(c, ctx), lang.orthography)}</span> {primaryGloss(c)}
                </Link>
              ))}
            </div>
          </div>
        )}
        {derivations.length > 0 && (
          <div className="row">
            <span className="small muted">Derive:</span>
            {derivations.map((d) => (
              <button key={d.id} className="chip" onClick={() => derive(d.id)}>
                <Plus /> {d.name}
              </button>
            ))}
          </div>
        )}
      </div>
      {cell && <OverrideModal word={word} cell={cell} onClose={() => setCell(null)} />}
    </div>
  );
}

/** English forms the translation uses, for words whose English is irregular ("sing → sang, sung"). */
function EnglishForms({ word, isVerb, isNoun, edit }: { word: W; isVerb: boolean; isNoun: boolean; edit: (fn: (w: W) => void) => void }) {
  if (!isVerb && !isNoun) return null;
  const auto = automaticEnglish(word.meanings[0]?.gloss ?? '');
  const set = (k: 'past' | 'pastParticiple' | 'ing' | 'plural', v: string) =>
    edit((w) => {
      const e = { ...(w.english ?? {}) };
      if (v.trim()) e[k] = v.trim();
      else delete e[k];
      w.english = Object.keys(e).length ? e : undefined;
    });
  return (
    <div className="stack tight">
      <span className="label">English forms</span>
      <span className="hint">Used when the checker translates. Leave blank to use the usual form (irregular verbs like sing → sang, sung, and doubling like submit → submitted, are known).</span>
      <div className="grid">
        {isVerb && (
          <>
            <Field label="Past">
              <TextInput value={word.english?.past ?? ''} placeholder={auto.past} onChange={(v) => set('past', v)} ariaLabel="English past" />
            </Field>
            <Field label="Past participle">
              <TextInput value={word.english?.pastParticiple ?? ''} placeholder={auto.pastParticiple} onChange={(v) => set('pastParticiple', v)} ariaLabel="English past participle" />
            </Field>
            <Field label="-ing form">
              <TextInput value={word.english?.ing ?? ''} placeholder={auto.ing} onChange={(v) => set('ing', v)} ariaLabel="English -ing form" />
            </Field>
          </>
        )}
        {isNoun && (
          <Field label="Plural">
            <TextInput value={word.english?.plural ?? ''} placeholder={auto.plural} onChange={(v) => set('plural', v)} ariaLabel="English plural" />
          </Field>
        )}
      </div>
    </div>
  );
}

/** Deponent, impersonal, verb of motion: how a verb behaves beyond its endings. */
function VerbKinds({ lang, word, edit }: { lang: LanguageDoc; word: W; edit: (fn: (w: W) => void) => void }) {
  const verbPos = lang.grammar.partsOfSpeech.find((p) => p.id === word.posId);
  const tense = lang.grammar.categories.find((c) => verbPos?.categoryIds.includes(c.id) && /tense/i.test(c.name));
  const dep = word.deponent;
  const mode = !dep ? 'no' : dep === true ? 'yes' : 'some';
  return (
    <>
      <Field label="Deponent" hint="Passive endings with an active meaning (Latin “loquitur” = he speaks)">
        <select
          className="input"
          aria-label="Deponent"
          value={mode}
          onChange={(e) =>
            edit((w) => {
              const v = e.target.value;
              if (v === 'no') delete w.deponent;
              else if (v === 'yes') w.deponent = true;
              else if (tense) w.deponent = { tense: tense.id, values: [] };
            })
          }
        >
          <option value="no">no</option>
          <option value="yes">yes, in every tense</option>
          {tense && <option value="some">only in some tenses (semi-deponent)</option>}
        </select>
        {dep && dep !== true && tense && (
          <div className="chips" style={{ marginTop: 6 }}>
            {tense.values.map((v) => {
              const on = dep.values.includes(v.id);
              return (
                <button
                  key={v.id}
                  type="button"
                  className={'chip' + (on ? ' on' : '')}
                  aria-pressed={on}
                  onClick={() =>
                    edit((w) => {
                      const d = w.deponent as { tense: string; values: string[] };
                      d.values = on ? d.values.filter((x) => x !== v.id) : [...d.values, v.id];
                    })
                  }
                >
                  {v.name}
                </button>
              );
            })}
          </div>
        )}
      </Field>
      <Field label="Other" hint="Impersonal: no subject, only “it …” (it rains). Motion: a supine after it means purpose (came to watch).">
        <div className="stack tight">
          <label className="check">
            <input type="checkbox" checked={!!word.impersonal} onChange={(e) => edit((w) => void (e.target.checked ? (w.impersonal = true) : delete w.impersonal))} /> Impersonal
          </label>
          <label className="check">
            <input type="checkbox" checked={!!word.motion} onChange={(e) => edit((w) => void (e.target.checked ? (w.motion = true) : delete w.motion))} /> Verb of motion
          </label>
        </div>
      </Field>
    </>
  );
}

/** Capitals (names), the ending an article asks of adjectives, and the helper a verb takes where there are two. */
function WordExtras({ lang, word, edit }: { lang: LanguageDoc; word: W; edit: (fn: (w: W) => void) => void }) {
  const syn = resolveSyntax(lang);
  const pos = lang.grammar.partsOfSpeech.find((p) => p.id === word.posId);
  const adjPos = lang.grammar.partsOfSpeech.find((p) => p.id === syn.posMap.adjective);
  const adjCats = adjPos ? lang.grammar.categories.filter((c) => adjPos.categoryIds.includes(c.id) && !(pos?.categoryIds ?? []).includes(c.id)) : [];
  // helper forms that make the same forms as another: the verb picks one
  const helpers = pos?.helperForms ?? [];
  const groups = helpers.filter((h, i) => helpers.some((o, j) => j !== i && JSON.stringify(o.when) === JSON.stringify(h.when)));
  const byWhen = [...new Set(groups.map((h) => JSON.stringify(h.when)))].map((k) => groups.filter((h) => JSON.stringify(h.when) === k));
  const helperName = (id: string) => {
    const w = lang.words.find((x) => x.id === id);
    return w ? w.lemma : id;
  };
  return (
    <>
      <Field label="Written with a capital" hint={pos?.capital ? `Every ${pos.name.toLowerCase()} is; untick for this word only.` : 'A name: “Marcus”, “Roma”.'}>
        <label className="row tight">
          <input type="checkbox" aria-label="Written with a capital" checked={word.capital ?? !!pos?.capital} onChange={(e) => edit((w) => void (e.target.checked === !!pos?.capital ? delete w.capital : (w.capital = e.target.checked)))} /> always
        </label>
      </Field>
      {(word.posId === syn.posMap.article || /pronoun/i.test(pos?.name ?? '')) && !/personal/i.test(pos?.name ?? '') && adjCats.length > 0 && (
        <Field label="Adjectives after it take" hint="“der alte Mann”: after “der” the weak ending; “mein guter Freund”: after “mein” the mixed. Used when building and checked when reading.">
          <div className="row tight">
            {adjCats.map((c) => (
              <select key={c.id} className="input sm" aria-label={c.name} value={word.adjectiveAfter?.[c.id] ?? ''} onChange={(e) => edit((w) => {
                const b = { ...(w.adjectiveAfter ?? {}) };
                if (e.target.value) b[c.id] = e.target.value;
                else delete b[c.id];
                if (Object.keys(b).length) w.adjectiveAfter = b;
                else delete w.adjectiveAfter;
              })}>
                <option value="">{c.name}: any</option>
                {c.values.map((v) => (
                  <option key={v.id} value={v.id}>{c.name}: {v.name}</option>
                ))}
              </select>
            ))}
          </div>
        </Field>
      )}
      {byWhen.map((hs) => (
        <Field key={hs[0].id} label={`Helper for the ${hs[0].name}`} hint="Where two helpers make the same forms (“hat gelesen”, “ist gekommen”). The first is the default.">
          <select className="input sm" aria-label={`Helper for the ${hs[0].name}`} value={hs.find((h) => word.helperIds?.includes(h.id))?.id ?? ''} onChange={(e) => edit((w) => {
            const others = (w.helperIds ?? []).filter((id) => !hs.some((h) => h.id === id));
            const next = e.target.value ? [...others, e.target.value] : others;
            if (next.length) w.helperIds = next;
            else delete w.helperIds;
          })}>
            <option value="">{helperName(hs[0].helperWordId)} (the default)</option>
            {hs.slice(1).map((h) => (
              <option key={h.id} value={h.id}>{helperName(h.helperWordId)} ({h.name})</option>
            ))}
          </select>
        </Field>
      ))}
    </>
  );
}
