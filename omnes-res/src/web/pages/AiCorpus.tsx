import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bot, Copy, Cpu, Download, KeyRound, Plus, Shuffle, Trash2 } from 'lucide-react';
import { desktop } from '../desktop';
import { modelSettingChanged } from '../autocat';
import { Draft } from 'immer';
import {
  approvedPairs, checkSentence, coverage, readsNew, existentialMode, englishPastValue, valueMeans, hortativeForm, passiveAgent, unrealForms, bundleLabel, defaultGeneratorSettings, exportPairs, generatePairs, guessSyntax, orderRule, posCategories, primaryGloss, resolveSyntax, spell, toJsonl, trainingExport,
  type ClauseRole, type OrderStrength, type GeneratorSettings, type LanguageDoc, type SentencePair, type Syntax,
} from '../../engine';
import { api, ApiError } from '../api';
import { loadEnglish, toast, update, useEnglish, useLang } from '../store';
import { Field, NumberInput, Seg, download } from '../components/ui';
import { SENTENCE_TYPES } from '../components/AiPanels';
import { editSyntax, StructureView, UnderlineBar, UnderlineStyles } from '../components/Structure';

export default function AiCorpus() {
  const lang = useLang();
  return (
    <div className="content">
      <div className="page-head">
        <div>
          <h1>AI &amp; corpus</h1>
          <p className="muted">
            Let a model write in {lang.name} with your dictionary and grammar, keep the texts you approve as a corpus, and export sentence pairs for training your own model.
          </p>
        </div>
      </div>
      <div className="split even">
        <div className="stack loose">
          <SyntaxCard />
          <CorpusCard />
          <TrainingCard />
        </div>
        <div className="stack loose">
          <LocalAiCard />
          <ConnectCard />
          <PairsCard />
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ syntax

const ROLES: { role: ClauseRole; label: string }[] = [
  { role: 'subject', label: 'Subject' },
  { role: 'object', label: 'Object' },
  { role: 'indirect', label: 'Indirect object' },
  { role: 'possessor', label: 'Possessor' },
  { role: 'location', label: 'Place' },
  { role: 'instrument', label: 'Instrument' },
];

const STRENGTH_LABEL: Record<OrderStrength, string> = { always: 'fixed (others are a warning)', usually: 'usual (others get a gentle note)', free: 'free (any order, no message)' };

/** How strict one order rule is, and for "usually", how often the generator keeps it. */
function StrictnessRow({ which, label, syn }: { which: 'clause' | 'adjective' | 'genitive'; label: string; syn: Syntax }) {
  const r = orderRule(syn, which);
  const set = (v: { strength: OrderStrength; share?: number }) => editSyntax((s) => void (s.orderStrength = { ...(s.orderStrength ?? {}), [which]: v }), 'os' + which);
  if (which === 'clause' && syn.wordOrder === 'free') return null;
  return (
    <div className="row">
      <span className="small" style={{ width: 160, flex: 'none' }}>
        {label}
      </span>
      <select className="input sm" style={{ width: 'auto' }} value={r.strength} aria-label={label} onChange={(e) => set({ strength: e.target.value as OrderStrength, share: r.share })}>
        {(['always', 'usually', 'free'] as const).map((k) => (
          <option key={k} value={k}>
            {STRENGTH_LABEL[k]}
          </option>
        ))}
      </select>
      {r.strength === 'usually' && (
        <label className="small row" style={{ gap: 6 }}>
          generated sentences use it
          <input type="range" min={0.5} max={0.95} step={0.05} value={r.share} style={{ width: 90 }} aria-label="How often" onChange={(e) => set({ strength: 'usually', share: Number(e.target.value) })} />
          {Math.round(r.share * 100)}%
        </label>
      )}
    </div>
  );
}

export function SyntaxCard() {
  const lang = useLang();
  const g = lang.grammar;
  const syn = resolveSyntax(lang);
  const edit = (fn: (s: Draft<Syntax>) => void, key?: string) =>
    update((d) => {
      d.grammar.syntax ??= guessSyntax(d as LanguageDoc);
      fn(d.grammar.syntax);
    }, key);
  const [test, setTest] = useState('');
  const english = useEnglish();
  const res = useMemo(() => (test.trim() ? checkSentence(lang, test) : null), [lang, test, english]);
  const nounCats = g.categories.filter((c) => syn.posMap.noun.some((p) => g.partsOfSpeech.find((x) => x.id === p)?.categoryIds.includes(c.id)));
  const verbPos = g.partsOfSpeech.find((p) => p.id === syn.posMap.verb);
  const verbCats = posCategories(lang, verbPos);
  const adjCats = posCategories(lang, g.partsOfSpeech.find((p) => p.id === syn.posMap.adjective));
  // particles, adverbs and conjunctions (and any word already chosen) for the question, negation and "than" words
  const chosenIds = new Set([syn.question?.particleWordId, syn.negation?.particleWordId, syn.negation?.commandWordId].filter(Boolean));
  const smallPos = new Set(lang.grammar.partsOfSpeech.filter((p) => p.id === syn.posMap.particle || p.id === syn.posMap.adverb || /conj|particle|adverb/i.test(p.name)).map((p) => p.id));
  // a word written onto another (a clitic like Teles "yo"), or one meaning "(question)", is pickable too, whatever its part of speech
  const particles = lang.words.filter((w) => smallPos.has(w.posId) || chosenIds.has(w.id) || !!w.clitic || w.meanings.some((m) => /^\(?(question|\?)\)?$/i.test(m.gloss.trim())));
  const wordSelect = (value: string | undefined, onChange: (v: string | undefined) => void, label: string) => (
    <select className="input sm" value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)} aria-label={label}>
      <option value="">none</option>
      {particles.map((w) => (
        <option key={w.id} value={w.id}>
          {spell(w.lemma, lang.orthography)} — {primaryGloss(w)}
        </option>
      ))}
    </select>
  );

  return (
    <div className="card stack">
      <div className="row between">
        <h3>Sentence structure</h3>
        {!g.syntax && <span className="hint">Guessed from your grammar; change anything.</span>}
      </div>
      <Field
        label="Sentence reading"
        hint={
          !readsNew(lang) ? 'Sentences are read and built the old way, as before version 1.24.'
          : english === 'failed' ? 'The part that reads English didn’t load, so the old way answers for now. Reload the page to try again.'
          : english !== 'ready' ? 'Loading the part that reads English; the old way answers until it’s there.'
          : 'Each sentence is read and built both ways, and the new answer is used where it is better. Your picks and approved lines stay as they are either way.'
        }
      >
        <Seg
          value={readsNew(lang) ? 'new' : 'old'}
          onChange={(v: 'new' | 'old') => update((d) => { if (v === 'old') d.sentenceReading = 'old'; else delete d.sentenceReading; })}
          options={[{ value: 'new', label: 'New' }, { value: 'old', label: 'Old' }]}
        />
      </Field>
      <Field label="Word order">
        <select className="input sm" value={syn.wordOrder} onChange={(e) => edit((s) => void (s.wordOrder = e.target.value as Syntax['wordOrder']))}>
          {['SOV', 'SVO', 'VSO', 'VOS', 'OVS', 'OSV', 'free'].map((o) => (
            <option key={o} value={o}>
              {o === 'free' ? 'free (not checked)' : `${o} — ${o.split('').map((c) => ({ S: 'subject', O: 'object', V: 'verb' })[c]).join(', ')}`}
            </option>
          ))}
        </select>
      </Field>
      <StrictnessRow which="clause" label="Word order is" syn={syn} />
      <div className="fields">
        <Field label="Adjectives go">
          <Seg value={syn.adjective} options={[{ value: 'before', label: 'before the noun' }, { value: 'after', label: 'after' }]} onChange={(v) => edit((s) => void (s.adjective = v))} />
        </Field>
        <Field label="Possessors go">
          <Seg value={syn.genitive} options={[{ value: 'before', label: 'before the noun' }, { value: 'after', label: 'after' }]} onChange={(v) => edit((s) => void (s.genitive = v))} />
        </Field>
        {lang.grammar.partsOfSpeech.some((p) => p.participles?.length) && (
          <Field label="Participles go">
            <Seg
              value={syn.participle ?? 'same'}
              options={[
                { value: 'same', label: 'like adjectives' },
                { value: 'before', label: 'before the noun' },
                { value: 'after', label: 'after' },
              ]}
              onChange={(v) => edit((s) => void (v === 'same' ? delete s.participle : (s.participle = v)))}
            />
          </Field>
        )}
      </div>
      <div className="fields">
        <Field label="Prepositions go" hint="Prepositions take the noun after them; postpositions the one before.">
          <Seg
            value={syn.adposition === 'post' ? 'post' : 'pre'}
            options={[
              { value: 'pre', label: 'before the noun' },
              { value: 'post', label: 'after it' },
            ]}
            onChange={(v) => edit((s) => void (s.adposition = v))}
          />
        </Field>
        <Field label="Part of speech for prepositions">
          <select
            className="input sm"
            value={syn.posMap.adposition ?? ''}
            onChange={(e) => edit((s) => void (s.posMap = { ...(s.posMap ?? {}), adposition: e.target.value || undefined }))}
          >
            <option value="">none (particles can still take a case)</option>
            {g.partsOfSpeech.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <StrictnessRow which="adjective" label="Adjective position is" syn={syn} />
      <StrictnessRow which="genitive" label="Possessor position is" syn={syn} />
      {adjCats.length > 0 && (
        <div className="stack tight">
          <span className="label">Adjectives agree with their noun in</span>
          <div className="row">
            {adjCats.map((c) => {
              const on = !syn.adjectiveAgreesWith || syn.adjectiveAgreesWith.includes(c.id);
              return (
                <label key={c.id} className="check small">
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() =>
                      edit((s) => {
                        const cur = s.adjectiveAgreesWith ?? adjCats.map((x) => x.id);
                        s.adjectiveAgreesWith = on ? cur.filter((x) => x !== c.id) : [...cur, c.id];
                      })
                    }
                  />
                  {c.name}
                </label>
              );
            })}
          </div>
          <p className="hint">Adjectives are linked to the noun they agree with, wherever it stands, so split phrases work.</p>
        </div>
      )}
      {nounCats.length > 0 && (
        <div className="stack tight">
          <span className="label">How each role is marked on the noun</span>
          {ROLES.map(({ role, label }) => {
            const m = syn.roleMarking[role] ?? {};
            const [cid, vid] = Object.entries(m)[0] ?? ['', ''];
            return (
              <div key={role} className="row nowrap">
                <span className="small" style={{ width: 120, flex: 'none' }}>
                  {label}
                </span>
                <select
                  className="input sm"
                  value={cid && vid ? `${cid}=${vid}` : ''}
                  onChange={(e) =>
                    edit((s) => {
                      const [c, v] = e.target.value.split('=');
                      if (c && v) s.roleMarking[role] = { [c]: v };
                      else delete s.roleMarking[role];
                    })
                  }
                >
                  <option value="">not marked / not used</option>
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
        </div>
      )}
      {verbCats.length > 0 && (
        <div className="stack tight">
          <span className="label">The verb agrees with its subject in</span>
          <div className="row">
            {verbCats.map((c) => {
              const on = syn.verbAgreesWith.includes(c.id);
              return (
                <label key={c.id} className="check small">
                  <input type="checkbox" checked={on} onChange={() => edit((s) => void (s.verbAgreesWith = on ? s.verbAgreesWith.filter((x) => x !== c.id) : [...s.verbAgreesWith, c.id]))} />
                  {c.name}
                </label>
              );
            })}
          </div>
          {verbCats
            .filter((c) => syn.verbAgreesWith.includes(c.id) && !nounCats.includes(c))
            .map((c) => (
              <div key={c.id} className="row nowrap">
                <span className="small" style={{ width: 220, flex: 'none' }}>
                  {c.name} for a noun subject
                </span>
                <select
                  className="input sm"
                  value={syn.nounAgreement[c.id] ?? ''}
                  onChange={(e) =>
                    edit((s) => {
                      s.nounAgreement ??= {};
                      if (e.target.value) s.nounAgreement[c.id] = e.target.value;
                      else delete s.nounAgreement[c.id];
                    })
                  }
                >
                  <option value="">—</option>
                  {c.values.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </div>
            ))}
        </div>
      )}
      <div className="fields">
        <Field label="Question word">
          {wordSelect(syn.question?.particleWordId, (v) => edit((s) => void (s.question = { ...(s.question ?? {}), particleWordId: v })), 'Question word')}
        </Field>
        <Field label="…placed at the">
          <Seg value={syn.question?.position ?? 'end'} options={[{ value: 'start', label: 'start' }, { value: 'end', label: 'end' }]} onChange={(v) => edit((s) => void (s.question = { ...(s.question ?? {}), position: v }))} />
        </Field>
        <Field label="Negation word (statements)">
          {wordSelect(syn.negation?.particleWordId, (v) => edit((s) => void (s.negation = { ...(s.negation ?? {}), particleWordId: v })), 'Negation word')}
        </Field>
        <Field label="…placed">
          <Seg
            value={syn.negation?.position ?? 'before-verb'}
            options={[{ value: 'before-verb', label: 'before the verb' }, { value: 'after-verb', label: 'after' }]}
            onChange={(v) => edit((s) => void (s.negation = { ...(s.negation ?? {}), position: v }))}
          />
        </Field>
        <Field label="Negation word (commands and wishes)" hint="Optional, like Latin nē: used with commands and the subjunctive. Empty: the statement word is used.">
          {wordSelect(syn.negation?.commandWordId, (v) => edit((s) => void (s.negation = { ...(s.negation ?? {}), commandWordId: v })), 'Negation word for commands')}
        </Field>
        {syn.negation?.commandWordId && (
          <Field label="…placed">
            <Seg
              value={syn.negation?.commandPosition ?? syn.negation?.position ?? 'before-verb'}
              options={[{ value: 'before-verb', label: 'before the verb' }, { value: 'after-verb', label: 'after' }]}
              onChange={(v) => edit((s) => void (s.negation = { ...(s.negation ?? {}), commandPosition: v }))}
            />
          </Field>
        )}
      </div>
      <SpecialForms lang={lang} syn={syn} edit={edit} />
      <Field label="Words that join clauses" hint="Used to split sentences when checking, and to join clauses in generated sentences. Found automatically from glosses like “and”, “but”.">
        {/* particles, conjunctions and adverbs can all join clauses; words already chosen always show */}
        <div className="stack tight">
          {lang.grammar.partsOfSpeech
            .map((p) => ({
              p,
              words: lang.words.filter(
                (w) => w.posId === p.id && (syn.connectorWordIds.includes(w.id) || p.id === syn.posMap.particle || p.id === syn.posMap.adverb || /conj|particle|adverb|^(c|part|adv)$/i.test(p.name + ' ' + p.abbr)),
              ),
            }))
            .filter((g) => g.words.length)
            .map(({ p, words }) => (
              <div key={p.id} className="stack tight">
                <span className="tiny muted">{p.name}</span>
                <div className="chips">
                  {words.map((w) => {
                    const on = syn.connectorWordIds.includes(w.id);
                    return (
                      <button key={w.id} className={'chip' + (on ? ' on' : '')} aria-pressed={on} onClick={() => edit((s) => void (s.connectorWordIds = on ? syn.connectorWordIds.filter((x) => x !== w.id) : [...syn.connectorWordIds, w.id]))}>
                        <span className="lang">{spell(w.lemma, lang.orthography)}</span> {primaryGloss(w)}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
        </div>
      </Field>
      <Field label="Style notes for models" hint="Tone, register, idioms, things to avoid. Sent to the model with the grammar summary.">
        <textarea
          className="input"
          value={lang.ai?.styleNotes ?? ''}
          onChange={(e) => update((d) => void ((d.ai ??= { styleNotes: '', exampleTextIds: [], templates: [] }).styleNotes = e.target.value), 'style')}
          placeholder="e.g. Formal speech drops the subject. Poetry puts the verb first."
        />
      </Field>
      <div className="stack tight">
        <UnderlineBar lang={lang} hideKey />
        <UnderlineStyles lang={lang} />
      </div>
      <Field label="Test a sentence">
        <input className="input lang" value={test} onChange={(e) => setTest(e.target.value)} placeholder="Type a sentence to check" />
      </Field>
      {res && (
        <div className="stack tight small">
          <StructureView lang={lang} result={res} />
          {res.issues.length === 0 ? <span style={{ color: 'var(--ok)' }}>Looks right.</span> : res.issues.map((i, k) => <span key={k} className={i.severity === 'error' ? 'err' : i.severity === 'note' ? 'faint' : 'muted'}>{i.message}{i.suggestion ? ` → ${i.suggestion}` : ''}</span>)}
        </div>
      )}
    </div>
  );
}

// ----------------------------------------------------------------- connect

function CopyBox({ text, label }: { text: string; label?: string }) {
  return (
    <div className="stack tight">
      {label && <span className="label">{label}</span>}
      <div className="row nowrap" style={{ alignItems: 'flex-start' }}>
        <pre className="mono small grow" style={{ margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-all', background: 'var(--panel-2)', padding: 8, borderRadius: 6 }}>
          {text}
        </pre>
        <button className="btn ghost icon sm" aria-label="Copy" onClick={() => navigator.clipboard.writeText(text).then(() => toast('Copied'))}>
          <Copy />
        </button>
      </div>
    </div>
  );
}

const OLLAMA = 'http://localhost:11434/v1';

/**
 * The author's own model (Ollama, LM Studio or any OpenAI-compatible server): it fills in word categories
 * and answers on the Translation page. The engine calls it, so the address must be one the engine can reach.
 */
function LocalAiCard() {
  const [model, setModel] = useState<{ baseUrl: string; model: string; hasKey: boolean; categorize: boolean; room: number } | null>(null);
  const [models, setModels] = useState<string[]>([]);
  const [key, setKey] = useState('');
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.aiModel().then(setModel, () => setModel({ baseUrl: '', model: '', hasKey: false, categorize: false, room: 16000 }));
  }, []);
  const saveModel = async (m: { baseUrl?: string; model?: string; apiKey?: string | null; categorize?: boolean; room?: number }) => {
    await api.setAiModel(m);
    modelSettingChanged();
    setModel(await api.aiModel());
    setTest(null);
  };
  if (!model) return null;
  const onDesktop = !!desktop();
  return (
    <div className="card stack" aria-label="Local AI">
      <div className="row">
        <Cpu style={{ width: 18 }} />
        <h3>Local AI (Ollama)</h3>
      </div>
      <p className="hint">
        Your own model fills in word categories (what kind of thing a noun is, who or what does a verb) and answers on the Translation page. Install{' '}
        <a href="https://ollama.com/download" target="_blank" rel="noreferrer">
          Ollama
        </a>
        , download a model (<span className="mono">ollama pull llama3.2:3b</span>), then fill in below.{' '}
        {onDesktop
          ? 'This app runs on your PC, so the address below works as it is.'
          : 'This page runs on your server, so the address must be one the server can reach: your PC’s address, with Ollama listening on the network (OLLAMA_HOST=0.0.0.0). In the Windows app, localhost works.'}
      </p>
      <Field label="Address" hint="Ollama: http://localhost:11434/v1 · LM Studio: http://localhost:1234/v1">
        <div className="row nowrap">
          <input
            className="input sm grow"
            aria-label="Model address"
            defaultValue={model.baseUrl}
            key={model.baseUrl}
            placeholder={OLLAMA}
            onBlur={(e) => e.target.value !== model.baseUrl && saveModel({ baseUrl: e.target.value })}
          />
          {model.baseUrl !== OLLAMA && (
            <button className="btn ghost sm" onClick={() => saveModel({ baseUrl: OLLAMA })} title="Ollama on this computer">
              Use Ollama
            </button>
          )}
        </div>
      </Field>
      <div className="row nowrap" style={{ alignItems: 'flex-end' }}>
        <Field label="Model" className="grow">
          {models.length ? (
            <select className="input sm" aria-label="Model" value={model.model} onChange={(e) => saveModel({ model: e.target.value })}>
              <option value="">choose…</option>
              {models.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          ) : (
            <input className="input sm" aria-label="Model" defaultValue={model.model} key={model.model} placeholder="e.g. llama3.2:3b" onBlur={(e) => e.target.value !== model.model && saveModel({ model: e.target.value })} />
          )}
        </Field>
        <button
          className="btn sm"
          disabled={!model.baseUrl}
          onClick={async () => {
            try {
              const list = await api.aiModels();
              setModels(list);
              setTest(list.length ? null : { ok: false, text: 'Connected, but no models are downloaded. In a terminal: ollama pull llama3.2:3b' });
            } catch (e) {
              setTest({ ok: false, text: e instanceof ApiError ? e.message : String(e) });
            }
          }}
        >
          Find models
        </button>
      </div>
      <Field label="Room for the model" hint="How much it can hold at once: your text, the grammar, the conversation and its answer. More needs more memory on the graphics card; if answers get slow, choose less. Only Ollama lets the app set it; others are taken to have room for 8,000.">
        <select className="input sm" aria-label="Room for the model" value={model.room} onChange={(e) => saveModel({ room: Number(e.target.value) })}>
          {[8000, 16000, 32000].map((n) => (
            <option key={n} value={n}>
              {n.toLocaleString('en')} tokens{n === 16000 ? ' (usual)' : ''}
            </option>
          ))}
        </select>
      </Field>
      <label className="check">
        <input type="checkbox" checked={model.categorize} onChange={(e) => saveModel({ categorize: e.target.checked })} /> Use it to fill in word categories
      </label>
      <div className="row">
        <button
          className="btn sm primary"
          disabled={busy || !model.baseUrl}
          onClick={async () => {
            setBusy(true);
            setTest(null);
            try {
              const r = await api.aiTest();
              setTest(r.ok ? { ok: true, text: `Connected: ${r.model} answered in ${((r.ms ?? 0) / 1000).toFixed(1)} s. ${r.ollama ? `Room set to ${(r.room ?? 0).toLocaleString('en')} tokens.` : 'Not Ollama: its room can’t be set from here, so the app keeps to 8,000 tokens.'}` } : { ok: false, text: r.error ?? 'No answer' });
            } catch (e) {
              setTest({ ok: false, text: e instanceof ApiError ? e.message : String(e) });
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? 'Testing… (the first answer can take a minute)' : 'Test connection'}
        </button>
      </div>
      {test && <div className={'banner ' + (test.ok ? 'ok' : 'bad')}>{test.text}</div>}
      <details>
        <summary className="small">API key (only for online services)</summary>
        <Field label="API key" hint={model.hasKey ? 'A key is saved. Type a new one to replace it.' : 'Ollama and LM Studio don’t need one.'}>
          <div className="row nowrap">
            <input className="input sm grow" type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={model.hasKey ? '••••••••' : ''} />
            <button className="btn sm" disabled={!key} onClick={() => saveModel({ apiKey: key }).then(() => setKey(''))}>
              Save
            </button>
            {model.hasKey && (
              <button className="btn ghost sm" onClick={() => saveModel({ apiKey: null })}>
                Remove
              </button>
            )}
          </div>
        </Field>
      </details>
    </div>
  );
}

/** Keys and connected apps belong to one install: say which, and in the Windows app open the server's own list. */
function TokensWhere() {
  const lang = useLang();
  const d = desktop();
  const [server, setServer] = useState<string | undefined>();
  useEffect(() => {
    d?.status().then((st) => setServer(st.server), () => {});
  }, [d]);
  if (!d)
    return <p className="hint">Keys and apps connected to this server (like Claude, added with this address + /mcp) are listed here. The Windows app keeps its own, separate list.</p>;
  return (
    <div className="banner info stack tight">
      <span className="small">
        These are this PC’s own keys, for apps that connect to this Windows app. Apps connected to your server, like Claude added with your server’s address + /mcp, are listed on your server’s page, with their own <b>Allow changes</b> switch.
      </span>
      {server && (
        <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => window.open(`${server}/l/${lang.id}/ai`, '_blank')}>
          Open my server’s Access tokens
        </button>
      )}
    </div>
  );
}

function ConnectCard() {
  const [tokens, setTokens] = useState<{ id: string; name: string; created: number; lastUsed: number | null; canWrite?: boolean }[]>([]);
  const [fresh, setFresh] = useState<string | null>(null);
  const [name, setName] = useState('');
  const reload = () => api.tokens().then(setTokens, () => {});
  useEffect(() => {
    reload();
  }, []);
  const origin = window.location.origin;
  const tok = fresh ?? 'omr_…your token…';
  const lmStudio = JSON.stringify({ mcpServers: { 'omnes-res': { url: `${origin}/mcp`, headers: { Authorization: `Bearer ${tok}` } } } }, null, 2);
  const claudeCode = `claude mcp add --transport http omnes-res ${origin}/mcp --header "Authorization: Bearer ${tok}"`;
  return (
    <div className="card stack">
      <div className="row">
        <Bot style={{ width: 18 }} />
        <h3>Connect a model</h3>
      </div>
      <p className="hint">
        Models get eight tools: overview, lookup, inflect, paradigm, analyze, check a sentence, and build a sentence. They work for every language on this server. The model chooses the
        words; Omnes Res makes and checks the forms.
      </p>

      <span className="label">1 · Access tokens</span>
      <TokensWhere />
      <p className="hint">
        Each device or app gets its own token. Delete one to cut it off. A token can read your languages; with <b>Allow changes</b> it can also change the grammar and words when you ask (every change is kept in
        Export &amp; history, so you can restore what was there before).
      </p>
      <div className="row nowrap">
        <input className="input sm grow" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, e.g. LM Studio on my PC" />
        <button
          className="btn sm"
          onClick={async () => {
            const r = await api.createToken(name || 'Model');
            setFresh(r.token);
            setName('');
            reload();
          }}
        >
          <KeyRound /> New token
        </button>
      </div>
      {fresh && (
        <div className="banner info stack tight">
          <span className="small">Copy this token now; it won’t be shown again.</span>
          <CopyBox text={fresh} />
        </div>
      )}
      {tokens.map((t) => (
        <div key={t.id} className="row between small">
          <span>
            {t.name} <span className="faint">· {t.lastUsed ? `used ${new Date(t.lastUsed).toLocaleDateString()}` : 'never used'}</span>
          </span>
          <span className="grow" />
          <label className="check small" title="Let this token change grammar settings and words, not just read them">
            <input
              type="checkbox"
              checked={!!t.canWrite}
              aria-label={`Allow changes for ${t.name}`}
              onChange={(e) => {
                const on = e.target.checked;
                setTokens((ts) => ts.map((x) => (x.id === t.id ? { ...x, canWrite: on } : x)));
                api.setTokenWrite(t.id, on).then(reload, reload);
              }}
            />{' '}
            Allow changes
          </label>
          <button className="btn ghost icon sm" aria-label="Delete token" onClick={() => api.deleteToken(t.id).then(reload)}>
            <Trash2 />
          </button>
        </div>
      ))}

      <span className="label">2 · Add Omnes Res to your app (MCP)</span>
      <p className="hint">
        LM Studio: Program → Install → Edit mcp.json, and add this. The address must be one the PC can reach (your Tailscale or HexOS Anywhere address works).
      </p>
      <CopyBox text={lmStudio} />
      <p className="hint">Claude Code:</p>
      <CopyBox text={claudeCode} />
      <p className="hint">
        Claude Desktop and claude.ai: add a custom connector with the address <span className="mono">{origin}/mcp</span>. It needs an HTTPS address reachable from the internet, such as
        HexOS Anywhere.
      </p>

    </div>
  );
}

// ------------------------------------------------------------------ corpus

function CorpusCard() {
  const lang = useLang();
  const approved = lang.texts.filter((t) => t.status === 'approved' && t.approved);
  const lines = approved.reduce((n, t) => n + t.approved!.lines.length, 0);
  return (
    <div className="card stack">
      <h3>Your corpus</h3>
      <p className="small">
        {approved.length} of {lang.texts.length} texts approved · {lines} aligned {lines === 1 ? 'line' : 'lines'}
      </p>
      <p className="hint">Approve texts on the Translation page. They become examples for models and the most valuable training data: they teach your style, not just your rules.</p>
      <div className="stack tight">
        {lang.texts.slice(0, 30).map((t) => (
          <Link key={t.id} to={`/l/${lang.id}/scratchpad/${t.id}`} className="row between word-row" style={{ textDecoration: 'none', padding: '6px 8px' }}>
            <span>{t.title || 'Untitled'}</span>
            <span className={'small ' + (t.status === 'approved' ? '' : 'muted')}>{t.status === 'approved' ? `approved · ${t.genre ?? 'no kind'}` : 'draft'}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}

/** Train and test files from every sentence with English that checks clean. */
function TrainingCard() {
  const lang = useLang();
  const [built, setBuilt] = useState<ReturnType<typeof trainingExport> | null>(null);
  const [showSkipped, setShowSkipped] = useState(false);
  const seed = lang.ai?.trainingSeed ?? 1;
  const build = async () => {
    if (readsNew(lang)) await loadEnglish();
    setBuilt(trainingExport(lang, seed));
  };
  const file = (n: string) => `${lang.name.replace(/\W+/g, '-')}-${n}.jsonl`;
  return (
    <div className="card stack">
      <h3>Training data from your texts</h3>
      <p className="hint">
        Every sentence on the Translation page that has English and checks clean, in both directions, with a literal English reading, the gloss and each word’s meaning, part of speech and form. Sentences with a
        grammar error, or English that means something else (unless marked as intended), are left out. About one sentence in ten goes to a separate test file.
      </p>
      <div className="row">
        <button className="btn primary sm" onClick={build}>
          Check the sentences
        </button>
        <button
          className="btn ghost sm"
          title="Choose a different tenth of the sentences for the test file"
          onClick={() => {
            update((d) => {
              d.ai ??= { styleNotes: '', exampleTextIds: [], templates: [] };
              d.ai.trainingSeed = Math.floor(Math.random() * 1e9) + 2;
            });
            setBuilt(null);
            toast('Test sentences reshuffled');
          }}
        >
          <Shuffle /> Reshuffle the test split
        </button>
      </div>
      {built && (
        <div className="stack tight">
          <p className="small">
            {built.sentences} {built.sentences === 1 ? 'sentence' : 'sentences'} · {built.train.length} training lines · {built.test.length} test lines
            {built.skipped.length > 0 && (
              <>
                {' '}
                ·{' '}
                <button className="btn ghost sm" style={{ padding: '0 6px', minHeight: 22 }} onClick={() => setShowSkipped((v) => !v)}>
                  {built.skipped.length} left out {showSkipped ? '▴' : '▾'}
                </button>
              </>
            )}
          </p>
          {showSkipped &&
            built.skipped.slice(0, 50).map((x, i) => (
              <div key={i} className="small">
                <span className="lang muted">{x.conlang}</span> <span className="faint">({x.text})</span> — {x.reason}
              </div>
            ))}
          <div className="row">
            <button className="btn sm" disabled={!built.train.length} onClick={() => download(file('train'), toJsonl(built.train), 'application/jsonl')}>
              <Download /> train.jsonl
            </button>
            <button className="btn sm" disabled={!built.test.length} onClick={() => download(file('test'), toJsonl(built.test), 'application/jsonl')}>
              <Download /> test.jsonl
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------- pairs

function PairsCard() {
  const lang = useLang();
  const s: GeneratorSettings = { ...defaultGeneratorSettings(), ...(lang.ai?.generator ?? {}) };
  const set = (fn: (g: GeneratorSettings) => void) =>
    update((d) => {
      d.ai ??= { styleNotes: '', exampleTextIds: [], templates: [] };
      d.ai.generator = { ...defaultGeneratorSettings(), ...(d.ai.generator ?? {}) };
      fn(d.ai.generator);
    }, 'gen');
  const [corpusWeight, setCorpusWeight] = useState(3);
  const [dirs, setDirs] = useState<'both' | 'to-conlang' | 'to-english'>('both');
  const [withGloss, setWithGloss] = useState(false);
  const [busy, setBusy] = useState(false);
  const preview = useMemo(() => generatePairs(lang, { ...s, count: 12 }), [lang, JSON.stringify(s)]);
  const [stats, setStats] = useState<ReturnType<typeof coverage> | null>(null);

  const run = () => {
    setBusy(true);
    setTimeout(() => {
      try {
        const gen = generatePairs(lang, s);
        const all: SentencePair[] = [...gen, ...(s.includeApprovedCorpus ? approvedPairs(lang) : [])];
        setStats(coverage(lang, all));
        const ext = s.format === 'tsv' ? 'tsv' : 'jsonl';
        const out = exportPairs(lang, all, { format: s.format, corpusWeight, withGloss, directions: dirs === 'both' ? ['to-conlang', 'to-english'] : [dirs] });
        // a byte order mark so Excel opens the spreadsheet as UTF-8 (curly quotes, ē); JSONL stays without one
        download(`${lang.name.replace(/\W+/g, '-')}-pairs-${all.length}.${ext}`, s.format === 'tsv' ? '\uFEFF' + out : out, s.format === 'tsv' ? 'text/tab-separated-values;charset=utf-8' : 'application/jsonl');
        if (gen.length < s.count) toast(`Made ${gen.length} distinct sentences; add more words for more variety`);
      } finally {
        setBusy(false);
      }
    }, 20);
  };

  return (
    <div className="card stack">
      <h3>Training sentences</h3>
      <p className="hint">
        Builds English/{lang.name} sentence pairs from your dictionary with correct grammar, for fine-tuning a model (for example with Unsloth or LM Studio). Generated sentences are
        correct but plain; your approved texts add your style.
      </p>
      <div className="fields">
        <Field label="How many">
          <NumberInput value={s.count} min={10} max={200000} step={1000} onChange={(v) => set((g) => void (g.count = v))} />
        </Field>
        <Field label="Seed" hint="Same seed, same sentences">
          <NumberInput value={s.seed} min={1} onChange={(v) => set((g) => void (g.seed = v))} />
        </Field>
        <Field label="Shortest (words)">
          <NumberInput value={s.minWords} min={1} max={30} onChange={(v) => set((g) => void (g.minWords = v))} />
        </Field>
        <Field label="Longest (words)">
          <NumberInput value={s.maxWords} min={2} max={60} onChange={(v) => set((g) => void (g.maxWords = v))} />
        </Field>
      </div>
      <div className="stack tight">
        <span className="label">Mix of sentence types</span>
        {SENTENCE_TYPES.filter((t) => t.value !== 'other').map((t) => (
          <div key={t.value} className="row nowrap">
            <span className="small" style={{ width: 100, flex: 'none' }}>
              {t.label}
            </span>
            <input
              type="range"
              min={0}
              max={5}
              className="grow"
              value={s.typeWeights[t.value] ?? 0}
              onChange={(e) => set((g) => void (g.typeWeights = { ...g.typeWeights, [t.value]: Number(e.target.value) }))}
              aria-label={t.label}
            />
            <span className="small muted" style={{ width: 16 }}>
              {s.typeWeights[t.value] ?? 0}
            </span>
          </div>
        ))}
        <div className="row nowrap">
          <span className="small" style={{ width: 100, flex: 'none' }}>
            Two clauses
          </span>
          <input type="range" min={0} max={0.8} step={0.05} className="grow" value={s.compoundChance} onChange={(e) => set((g) => void (g.compoundChance = Number(e.target.value)))} aria-label="Joined clauses" />
          <span className="small muted" style={{ width: 32 }}>
            {Math.round(s.compoundChance * 100)}%
          </span>
        </div>
      </div>
      {lang.tags.length > 0 && (
        <Field label="Favor topics" hint="Words with these tags are used four times as often, e.g. your world’s places, history and beliefs.">
          <div className="chips">
            {lang.tags.map((tg) => {
              const on = s.topicTagIds.includes(tg.id);
              return (
                <button key={tg.id} className={'chip' + (on ? ' on' : '')} onClick={() => set((g) => void (g.topicTagIds = on ? g.topicTagIds.filter((x) => x !== tg.id) : [...g.topicTagIds, tg.id]))}>
                  <span className="tag-dot" style={{ background: tg.color }} /> {tg.name}
                </button>
              );
            })}
          </div>
        </Field>
      )}
      <div className="stack tight">
        <span className="label">Sample</span>
        {preview.length === 0 ? (
          <p className="hint">Add nouns and verbs with English glosses to generate sentences.</p>
        ) : (
          preview.map((p, i) => (
            <div key={i} className="small" style={{ borderBottom: '1px solid var(--line)', paddingBottom: 4 }}>
              <div className="lang" style={{ fontWeight: 600 }}>
                {p.conlang}
              </div>
              <div>{p.english}</div>
              <div className="mono faint" style={{ fontSize: '0.75rem' }}>
                {p.gloss} · {p.type}
              </div>
            </div>
          ))
        )}
      </div>
      <div className="fields">
        <Field label="Format">
          <select className="input sm" value={s.format} onChange={(e) => set((g) => void (g.format = e.target.value as GeneratorSettings['format']))}>
            <option value="jsonl-chat">JSONL chat (LM Studio, Unsloth, Axolotl)</option>
            <option value="jsonl-pairs">JSONL pairs</option>
            <option value="tsv">TSV spreadsheet</option>
          </select>
        </Field>
        <Field label="Directions">
          <select className="input sm" value={dirs} onChange={(e) => setDirs(e.target.value as typeof dirs)}>
            <option value="both">Both, alternating</option>
            <option value="to-conlang">English → {lang.name}</option>
            <option value="to-english">
              {lang.name} → English
            </option>
          </select>
        </Field>
      </div>
      <label className="check small">
        <input type="checkbox" checked={s.includeApprovedCorpus} onChange={(e) => set((g) => void (g.includeApprovedCorpus = e.target.checked))} /> Include my approved texts, repeated
        <input type="number" className="input sm" style={{ width: 56 }} min={1} max={20} value={corpusWeight} onChange={(e) => setCorpusWeight(Math.max(1, Number(e.target.value) || 1))} /> times
      </label>
      <label className="check small">
        <input type="checkbox" checked={withGloss} onChange={(e) => setWithGloss(e.target.checked)} /> Put the gloss under each answer (teaches the model the grammar)
      </label>
      <button className="btn primary" disabled={busy || preview.length === 0} onClick={run}>
        <Download /> {busy ? 'Building…' : `Build and download ${s.count.toLocaleString()} sentences`}
      </button>
      {stats && (
        <p className="hint">
          {stats.pairs.toLocaleString()} pairs ({Object.entries(stats.byType).map(([k, v]) => `${v} ${k}`).join(', ')}). Uses {stats.wordsUsed} of {stats.wordsTotal} words
          {stats.unusedWords.length > 0 && <> — never used: {stats.unusedWords.slice(0, 12).map((w) => primaryGloss(w)).join(', ')}{stats.unusedWords.length > 12 ? '…' : ''} (add English glosses, or check their part of speech)</>}.
        </p>
      )}
    </div>
  );
}

/** A verb form picked value by value (any category left empty doesn't matter). */
function FormPicker({ lang, value, onChange, label }: { lang: LanguageDoc; value: Record<string, string>; onChange: (v: Record<string, string>) => void; label: string }) {
  const syn = resolveSyntax(lang);
  const cats = posCategories(lang, lang.grammar.partsOfSpeech.find((p) => p.id === syn.posMap.verb));
  return (
    <div className="row wrap tight" aria-label={label}>
      {cats.map((c) => (
        <select
          key={c.id}
          className="input sm"
          aria-label={`${label}: ${c.name}`}
          value={value[c.id] ?? ''}
          onChange={(e) => {
            const next = { ...value };
            if (e.target.value) next[c.id] = e.target.value;
            else delete next[c.id];
            onChange(next);
          }}
        >
          <option value="">{c.name}: any</option>
          {c.values.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </select>
      ))}
    </div>
  );
}

/** "There is", "by" in passives, "let's", unreal "if": how this language says them, with defaults from its grammar. */
function SpecialForms({ lang, syn, edit }: { lang: LanguageDoc; syn: ReturnType<typeof resolveSyntax>; edit: (fn: (s: Draft<Syntax>) => void, key?: string) => void }) {
  const agent = passiveAgent(lang, syn);
  const hort = hortativeForm(lang, syn);
  const unreal = unrealForms(lang, syn);
  const cases = lang.grammar.categories.filter((c) => Object.values(syn.roleMarking).some((m) => m && c.id in m));
  const smallWords = lang.words.filter((w) => w.posId === syn.posMap.adposition || w.posId === syn.posMap.particle);
  const agentValue = syn.passiveAgent?.wordId ? 'w:' + syn.passiveAgent.wordId : syn.passiveAgent?.case ? 'c:' + Object.entries(syn.passiveAgent.case).map(([c, v]) => `${c}=${v}`).join(',') : '';
  const describeAgent = agent?.wordId ? `the word “${spell(lang.words.find((w) => w.id === agent.wordId)?.lemma ?? '', lang.orthography)}”` : agent?.case ? `the ${bundleLabel(lang, agent.case)} case` : 'not marked';
  return (
    <details className="stack tight">
      <summary className="label">Special sentences: there is, “to be” left out, by, let’s, unreal if</summary>
      <span className="hint">Left on “as the grammar suggests”, each follows your word order and the “In English” meanings of your categories.</span>
      <div className="grid">
        <Field label="“There is a boy in the house”" hint={`Now: ${existentialMode(syn) === 'beFirst' ? '“to be” first' : 'not marked'}. A language whose usual order starts with the verb doesn’t use “to be” first for this.`}>
          <select className="input sm" aria-label="There is" value={syn.existential ?? ''} onChange={(e) => edit((s) => void (s.existential = (e.target.value || undefined) as Syntax['existential']))}>
            <option value="">as the grammar suggests</option>
            <option value="beFirst">“to be” first in its clause</option>
            <option value="none">not marked</option>
          </select>
        </Field>
        {syn.posMap.article && (() => {
          const adjPos = lang.grammar.partsOfSpeech.find((p) => p.id === syn.posMap.adjective);
          const artPos = lang.grammar.partsOfSpeech.find((p) => p.id === syn.posMap.article);
          const cats = adjPos ? lang.grammar.categories.filter((c) => adjPos.categoryIds.includes(c.id) && !(artPos?.categoryIds ?? []).includes(c.id)) : [];
          return cats.length ? (
            <Field label="Adjectives with no article take" hint="“alter Wein”: the strong ending. Each article sets its own in the word editor.">
              <div className="row tight">
                {cats.map((c) => (
                  <select key={c.id} className="input sm" aria-label={`With no article: ${c.name}`} value={syn.adjectiveNoArticle?.[c.id] ?? ''} onChange={(e) => edit((s) => {
                    const b = { ...(s.adjectiveNoArticle ?? {}) };
                    if (e.target.value) b[c.id] = e.target.value;
                    else delete b[c.id];
                    if (Object.keys(b).length) s.adjectiveNoArticle = b;
                    else delete s.adjectiveNoArticle;
                  })}>
                    <option value="">{c.name}: any</option>
                    {c.values.map((v) => (
                      <option key={v.id} value={v.id}>{c.name}: {v.name}</option>
                    ))}
                  </select>
                ))}
              </div>
            </Field>
          ) : null;
        })()}
        <Field label="Leave out subject pronouns when building" hint="“Regnum tenet” for “he holds the kingdom”. A pronoun joined to another (“he and I”) stays.">
          <select className="input sm" aria-label="Leave out subject pronouns" value={syn.subjectPronouns ?? 'never'} onChange={(e) => edit((s) => void (e.target.value === 'never' ? delete s.subjectPronouns : (s.subjectPronouns = e.target.value as Syntax['subjectPronouns'])))}>
            <option value="never">never</option>
            <option value="verbShows">when the verb shows who</option>
            <option value="always">always</option>
          </select>
        </Field>
        <Field label="Verb second (German)" hint="The verb that carries person comes second in a main clause, the rest of the verb at the end; after a joining word like “that” or “because”, all of it at the end.">
          <label className="row tight">
            <input type="checkbox" aria-label="Verb second" checked={!!syn.verbSecond} onChange={(e) => edit((s) => void (e.target.checked ? (s.verbSecond = true) : delete s.verbSecond))} /> verb second
          </label>
        </Field>
        <Field label="Helper for “not” and questions (“does not run”)" hint={`Now: ${(() => { const id = syn.doSupport; if (id === 'none') return 'none'; const w = id ? lang.words.find((x) => x.id === id) : syn.question?.invert ? lang.words.find((x) => x.meanings.some((m) => /^(to )?do$/i.test(m.gloss.trim()))) : undefined; return w ? spell(w.lemma, lang.orthography) : 'none'; })()}. Unset: a verb meaning “do”, when questions turn round.`}>
          <select className="input sm" aria-label="Helper for not and questions" value={syn.doSupport ?? ''} onChange={(e) => edit((s) => void (e.target.value ? (s.doSupport = e.target.value) : delete s.doSupport))}>
            <option value="">as the grammar suggests</option>
            <option value="none">none</option>
            {lang.words.filter((w) => w.posId === syn.posMap.verb).map((w) => (
              <option key={w.id} value={w.id}>
                {spell(w.lemma, lang.orthography)} — {primaryGloss(w)}
              </option>
            ))}
          </select>
        </Field>
        {(
          [
            ['Word for “there” (“there is a boy”)', 'Word for there', syn.thereWordId, (s: Draft<Syntax>, v?: string) => void (v ? (s.thereWordId = v) : delete s.thereWordId)],
            ['Word for “let’s” (Russian давай)', 'Word for lets', syn.hortative?.wordId, (s: Draft<Syntax>, v?: string) => void (s.hortative = { ...(s.hortative ?? {}), wordId: v || undefined })],
            ['Word for “would” (Russian бы)', 'Word for would', syn.unreal?.wordId, (s: Draft<Syntax>, v?: string) => void (s.unreal = { ...(s.unreal ?? {}), wordId: v || undefined })],
          ] as [string, string, string | undefined, (s: Draft<Syntax>, v?: string) => void][]
        ).map(([label, aria, value, set]) => (
          <Field key={aria} label={label} hint="Unset: “there” is never guessed; “let’s” and “would” use a word with that meaning, if there is one.">
            <select className="input sm" aria-label={aria} value={value ?? ''} onChange={(e) => edit((s) => set(s, e.target.value || undefined))}>
              <option value="">as the grammar suggests</option>
              {aria !== 'Word for there' && <option value="none">none</option>}
              {lang.words.filter((w) => !/^(noun|verb|adjective)$/i.test(lang.grammar.partsOfSpeech.find((p) => p.id === w.posId)?.name ?? '')).map((w) => (
                <option key={w.id} value={w.id}>
                  {spell(w.lemma, lang.orthography)} — {primaryGloss(w)}
                </option>
              ))}
            </select>
          </Field>
        ))}
        <Field label="English plain past (“made”) builds" hint={`Now: ${(() => { const b = englishPastValue(lang, syn); return b ? bundleLabel(lang, b) : 'the value meaning past'; })()}. With a perfect and an imperfect and no past, the perfect.`}>
          <select
            className="input sm"
            aria-label="English past builds"
            value={syn.englishPast ? Object.entries(syn.englishPast).map(([c, v]) => `${c}=${v}`).join(',') : ''}
            onChange={(e) => edit((s) => void (e.target.value ? (s.englishPast = Object.fromEntries([e.target.value.split('=') as [string, string]])) : delete s.englishPast))}
          >
            <option value="">as the grammar suggests</option>
            {lang.grammar.categories
              .filter((c) => c.values.some((v) => ['past', 'perfect', 'imperfect', 'pluperfect'].includes(valueMeans(c, v.id) ?? '')))
              .flatMap((c) => c.values.map((v) => (
                <option key={c.id + v.id} value={`${c.id}=${v.id}`}>
                  {c.name}: {v.name}
                </option>
              )))}
          </select>
        </Field>
        <Field label="“To be” left out (“the boy good” = the boy is good)" hint="When it’s left out, a noun with an adjective or a second noun, and no verb, reads as “… is …”, with no “No verb” warning.">
          <select className="input sm" aria-label="To be left out" value={syn.copulaDrop ?? 'never'} onChange={(e) => edit((s) => void (s.copulaDrop = e.target.value === 'never' ? undefined : (e.target.value as Syntax['copulaDrop'])))}>
            <option value="never">never: always said</option>
            <option value="present">in the present</option>
            <option value="always">always</option>
          </select>
        </Field>
        <Field label="Who does it in a passive (“by the boy”)" hint={`Now: ${describeAgent}.`}>
          <select
            className="input sm"
            aria-label="Passive doer"
            value={agentValue}
            onChange={(e) =>
              edit((s) => {
                const v = e.target.value;
                if (!v) delete s.passiveAgent;
                else if (v.startsWith('w:')) s.passiveAgent = { wordId: v.slice(2) };
                else s.passiveAgent = { case: Object.fromEntries(v.slice(2).split(',').map((x) => x.split('=') as [string, string])) };
              })
            }
          >
            <option value="">as the grammar suggests</option>
            {cases.flatMap((c) => c.values.map((v) => <option key={c.id + v.id} value={`c:${c.id}=${v.id}`}>{v.name} case</option>))}
            {smallWords.map((w) => <option key={w.id} value={'w:' + w.id}>the word “{spell(w.lemma, lang.orthography)}” ({primaryGloss(w)})</option>)}
          </select>
        </Field>
        <Field label="“Let’s run!”" hint={hort ? `Now: ${bundleLabel(lang, hort.bundle)}${hort.needsExclaim ? ', with “!”' : ''}.` : 'Now: not used (no subjunctive, or switched off).'}>
          <div className="stack tight">
            <label className="check small">
              <input type="checkbox" checked={!syn.hortative?.off} onChange={(e) => edit((s) => void (s.hortative = { ...(s.hortative ?? {}), off: !e.target.checked || undefined }))} /> Used
            </label>
            <label className="check small">
              <input type="checkbox" checked={syn.hortative?.needsExclaim ?? true} onChange={(e) => edit((s) => void (s.hortative = { ...(s.hortative ?? {}), needsExclaim: e.target.checked }))} /> Only with “!”
            </label>
            <FormPicker lang={lang} label="Let’s form" value={syn.hortative?.verbBundle ?? {}} onChange={(v) => edit((s) => void (s.hortative = { ...(s.hortative ?? {}), verbBundle: Object.keys(v).length ? v : undefined }))} />
          </div>
        </Field>
        <Field label="“If the boy came, I would sing”" hint={unreal ? `Now: ${bundleLabel(lang, unreal.ifBundle)} in the “if” half, ${bundleLabel(lang, unreal.mainBundle)} in the other.` : 'Now: not used (no subjunctive, or switched off).'}>
          <div className="stack tight">
            <label className="check small">
              <input type="checkbox" checked={!syn.unreal?.off} onChange={(e) => edit((s) => void (s.unreal = { ...(s.unreal ?? {}), off: !e.target.checked || undefined }))} /> Used
            </label>
            <span className="tiny muted">The “if” half</span>
            <FormPicker lang={lang} label="Unreal if-half form" value={syn.unreal?.ifBundle ?? {}} onChange={(v) => edit((s) => void (s.unreal = { ...(s.unreal ?? {}), ifBundle: Object.keys(v).length ? v : undefined }))} />
            <span className="tiny muted">The other half</span>
            <FormPicker lang={lang} label="Unreal main form" value={syn.unreal?.mainBundle ?? {}} onChange={(v) => edit((s) => void (s.unreal = { ...(s.unreal ?? {}), mainBundle: Object.keys(v).length ? v : undefined }))} />
          </div>
        </Field>
      </div>
    </details>
  );
}
