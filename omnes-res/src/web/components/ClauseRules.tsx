import { absoluteCase, infinitiveBundle, posCategories, primaryGloss, resolveSyntax, spell, type Category, type ComparisonRule, type LanguageDoc, type TensePair } from '../../engine';
import { update } from '../store';
import { Field, Seg } from './ui';
import { editSyntax } from './Structure';

/** Clause rules: what the clause after each joining word needs (cum + subjunctive), and how "than" works. */
export function ClauseRules({ lang }: { lang: LanguageDoc }) {
  const syn = resolveSyntax(lang);
  const g = lang.grammar;
  const verbCats = posCategories(lang, g.partsOfSpeech.find((p) => p.id === syn.posMap.verb));
  const joiners = lang.words.filter((w) => syn.connectorWordIds.includes(w.id));
  const toggle = (wordId: string, mi: number, cid: string, vid: string) =>
    update((d) => {
      const m = d.words.find((w) => w.id === wordId)?.meanings[mi];
      if (!m) return;
      const needs = (m.clauseNeeds ??= {});
      const vs = needs[cid] ?? [];
      needs[cid] = vs.includes(vid) ? vs.filter((x) => x !== vid) : [...vs, vid];
      if (!needs[cid].length) delete needs[cid];
      if (!Object.keys(needs).length) delete m.clauseNeeds;
    });
  return (
    <div className="card stack">
      <div>
        <h2>Clause rules</h2>
        <p className="hint">
          What the clause after a joining word needs, like Latin “cum” or a purpose clause taking the subjunctive. Set it per meaning: “ut” = “so that” can take the subjunctive while “ut” = “as” takes
          the indicative. The checker flags a verb that fits none of the meanings, and generated sentences follow the rules. A meaning with nothing picked allows any form. These apply at once.
        </p>
      </div>
      <Field label="Joining words stand">
        <Seg
          value={syn.joinerPosition ?? 'start'}
          options={[
            { value: 'start', label: 'at the start of their clause (“cum …”)' },
            { value: 'end', label: 'at the end (“… kara”)' },
          ]}
          onChange={(v) => editSyntax((s) => void (s.joinerPosition = v))}
        />
      </Field>
      {!joiners.length && <p className="hint">No joining words yet. Pick them under “Words that join clauses” in Sentence structure.</p>}
      {!verbCats.length && joiners.length > 0 && <p className="hint">Verbs have no categories yet, so there’s nothing for a clause to need.</p>}
      {verbCats.length > 0 &&
        joiners.map((w) => (
          <div key={w.id} className="rule-card stack tight">
            <div className="row">
              <b className="lang">{spell(w.lemma, lang.orthography)}</b>
              <span className="muted small">{primaryGloss(w)}</span>
            </div>
            {w.meanings.map((m, mi) => (
              <div key={mi} className="stack tight">
                {w.meanings.length > 1 && <span className="small">“{m.gloss || '…'}”: its clause needs</span>}
                {w.meanings.length === 1 && <span className="small">Its clause needs</span>}
                {verbCats.map((c) => (
                  <div key={c.id} className="row" style={{ gap: 4 }}>
                    <span className="small muted" style={{ width: 90 }}>
                      {c.name}
                    </span>
                    {c.values.map((v) => {
                      const on = !!m.clauseNeeds?.[c.id]?.includes(v.id);
                      return (
                        <button key={v.id} className={'chip' + (on ? ' on' : '')} aria-pressed={on} onClick={() => toggle(w.id, mi, c.id, v.id)}>
                          {v.name}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            ))}
            {w.meanings.map((m, mi) => (
              <details key={'tp' + mi} className="stack tight" open={!!m.tensePairs?.pairs.length}>
                <summary className="small">Tense pairs{w.meanings.length > 1 ? ` for “${m.gloss || '…'}”` : ''} (for “if” clauses; replaces the sequence of tenses)</summary>
                <TensePairs
                  cats={verbCats}
                  value={m.tensePairs}
                  label={`Tense pairs for ${primaryGloss(w)}`}
                  onChange={(v) =>
                    update((d) => {
                      const mm = d.words.find((x) => x.id === w.id)?.meanings[mi];
                      if (mm) mm.tensePairs = v;
                    })
                  }
                />
              </details>
            ))}
            <span className="hint">Add meanings (like “so that” and “as”) in the word’s dictionary entry.</span>
          </div>
        ))}
      {verbCats.length > 0 && <Sequence lang={lang} cats={verbCats} />}
      <Comparison lang={lang} />
      <Absolute lang={lang} />
      <PersonCases lang={lang} />
    </div>
  );
}

/** The case of the person an impersonal verb affects, and of who "has to" in an obligation. */
function PersonCases({ lang }: { lang: LanguageDoc }) {
  const syn = resolveSyntax(lang);
  const g = lang.grammar;
  const nounCats = g.categories.filter((c) => syn.posMap.noun.some((p) => g.partsOfSpeech.find((x) => x.id === p)?.categoryIds.includes(c.id)));
  const val = (m?: Record<string, string>) => (m ? Object.entries(m).map(([c, v]) => `${c}=${v}`)[0] ?? '' : '');
  const parse = (s: string) => {
    const [c, v] = s.split('=');
    return c && v ? { [c]: v } : undefined;
  };
  const options = nounCats.flatMap((c) =>
    c.values.map((v) => (
      <option key={c.id + v.id} value={`${c.id}=${v.id}`}>
        {c.name}: {v.name}
      </option>
    )),
  );
  return (
    <div className="stack tight" style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }} aria-label="Impersonal verbs and obligation">
      <h3>Impersonal verbs and obligation</h3>
      <p className="hint">
        Who an impersonal verb affects (“licet mihi” = it is allowed for me), and who has to do something when a gerundive goes with your helper word (“mihi legendum est” = I have to read). Latin
        uses the dative for both. Mark verbs as impersonal in their dictionary entry.
      </p>
      <div className="fields">
        <Field label="Person affected by an impersonal verb">
          <select className="input sm" value={val(syn.impersonalCase)} aria-label="Case of the person affected" onChange={(e) => editSyntax((s) => void (s.impersonalCase = parse(e.target.value)))}>
            <option value="">not set</option>
            {options}
          </select>
        </Field>
        <Field label="Who has to (with a gerundive)">
          <select className="input sm" value={val(syn.obligationAgentCase)} aria-label="Case of who has to" onChange={(e) => editSyntax((s) => void (s.obligationAgentCase = parse(e.target.value)))}>
            <option value="">not set</option>
            {options}
          </select>
        </Field>
      </div>
    </div>
  );
}

/** Absolute phrases: which case marks them and how they read in English. */
function Absolute({ lang }: { lang: LanguageDoc }) {
  const syn = resolveSyntax(lang);
  const g = lang.grammar;
  const current = absoluteCase(lang, syn);
  const caseCats = g.categories.filter((c) => syn.posMap.noun.some((p) => g.partsOfSpeech.find((x) => x.id === p)?.categoryIds.includes(c.id)));
  const shown = syn.absolute && Object.keys(syn.absolute.case).length ? syn.absolute.case : current;
  const value = shown ? Object.entries(shown).map(([c, v]) => `${c}=${v}`)[0] : '';
  const set = (fn: (a: NonNullable<typeof syn.absolute>) => void) =>
    editSyntax((s) => {
      const a = { enabled: !!current, case: current ?? {}, english: s.absolute?.english, ...(s.absolute ?? {}) };
      fn(a);
      s.absolute = a;
    });
  const hasPtcp = g.partsOfSpeech.some((p) => p.participles?.length);
  return (
    <div className="stack tight" style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }} aria-label="Absolute phrases">
      <h3>Absolute phrases</h3>
      <p className="hint">
        A noun and a participle in one case, standing apart from the clause, like Latin’s ablative absolute (“urbe captā” = the city having been taken). The checker links the phrase to the main verb instead
        of flagging it, checks the participle agrees, and the translation reads it in English.
        {!hasPtcp && ' Give verbs participles (Grammar → Parts of speech) for this to apply.'}
      </p>
      <label className="check">
        <input type="checkbox" checked={!!current} onChange={(e) => set((a) => void (a.enabled = e.target.checked))} /> Use absolute phrases
      </label>
      {!current && !shown && (
        <Field label="Their case">
          <select
            className="input sm"
            value=""
            aria-label="Case of absolute phrases"
            onChange={(e) => {
              const [c, v] = e.target.value.split('=');
              if (c && v) set((a) => ((a.case = { [c]: v }), (a.enabled = true)));
            }}
          >
            <option value="">pick a case</option>
            {caseCats.flatMap((c) =>
              c.values.map((v) => (
                <option key={c.id + v.id} value={`${c.id}=${v.id}`}>
                  {c.name}: {v.name}
                </option>
              )),
            )}
          </select>
        </Field>
      )}
      {current || shown ? (
        <>
          <Field label="Their case">
            <select
              className="input sm"
              value={value}
              aria-label="Case of absolute phrases"
              onChange={(e) => {
                const [c, v] = e.target.value.split('=');
                set((a) => {
                  a.case = c && v ? { [c]: v } : {};
                  if (!(c && v)) a.enabled = false;
                });
              }}
            >
              <option value="">pick a case</option>
              {caseCats.flatMap((c) =>
                c.values.map((v) => (
                  <option key={c.id + v.id} value={`${c.id}=${v.id}`}>
                    {c.name}: {v.name}
                  </option>
                )),
              )}
            </select>
          </Field>
          <Field label="In English">
            <Seg
              value={syn.absolute?.english ?? 'tense'}
              options={[
                { value: 'tense', label: 'by the participle’s tense (“after the city had been taken”)' },
                { value: 'with', label: '“with …” (“with the city taken”)' },
              ]}
              onChange={(v) => set((a) => void (a.english = v))}
            />
          </Field>
        </>
      ) : null}
    </div>
  );
}

/** Which tense a clause may use after each tense of its main verb. */
function TensePairs({ cats, value, onChange, label }: { cats: Category[]; value?: { tense: string; pairs: TensePair[] }; onChange: (v: { tense: string; pairs: TensePair[] } | undefined) => void; label: string }) {
  const guess = cats.find((c) => /tense/i.test(c.name)) ?? cats[0];
  const tense = cats.find((c) => c.id === value?.tense) ?? guess;
  const pairs = value?.pairs ?? [];
  const set = (ps: TensePair[], t = tense.id) => onChange(ps.length ? { tense: t, pairs: ps } : undefined);
  const flip = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  return (
    <div className="stack tight" aria-label={label}>
      <div className="row">
        <span className="small muted">Category</span>
        <select className="input sm" style={{ width: 'auto' }} aria-label="Tense category" value={tense.id} onChange={(e) => set(pairs.map(() => ({ main: [], sub: [] })), e.target.value)}>
          {cats.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      {pairs.map((p, i) => (
        <div key={i} className="rule-row" style={{ display: 'grid', gridTemplateColumns: 'max-content minmax(0, 1fr)', gap: '6px 10px', alignItems: 'center' }}>
          <span className="small">After a main verb in</span>
          <div className="row" style={{ gap: 4 }}>
            {tense.values.map((v) => (
              <button key={v.id} className={'chip' + (p.main.includes(v.id) ? ' on' : '')} aria-pressed={p.main.includes(v.id)} onClick={() => set(pairs.map((x, k) => (k === i ? { ...x, main: flip(x.main, v.id) } : x)))}>
                {v.name}
              </button>
            ))}
          </div>
          <span className="small">its clause uses</span>
          <div className="row" style={{ gap: 4 }}>
            {tense.values.map((v) => (
              <button key={v.id} className={'chip' + (p.sub.includes(v.id) ? ' on' : '')} aria-pressed={p.sub.includes(v.id)} onClick={() => set(pairs.map((x, k) => (k === i ? { ...x, sub: flip(x.sub, v.id) } : x)))}>
                {v.name}
              </button>
            ))}
            <button className="btn ghost sm" style={{ marginLeft: 'auto' }} onClick={() => set(pairs.filter((_, k) => k !== i))}>
              Remove
            </button>
          </div>
        </div>
      ))}
      <div>
        <button className="btn sm" onClick={() => set([...pairs, { main: [], sub: [] }])}>
          + Pair
        </button>
      </div>
    </div>
  );
}

/** The infinitive's form, and the sequence of tenses: one table for every dependent clause. */
function Sequence({ lang, cats }: { lang: LanguageDoc; cats: Category[] }) {
  const syn = resolveSyntax(lang);
  const seq = syn.sequence;
  const inf = infinitiveBundle(lang, syn);
  const flip = (list: string[] | undefined, v: string) => ((list ?? []).includes(v) ? (list ?? []).filter((x) => x !== v) : [...(list ?? []), v]);
  return (
    <div className="stack tight" style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
      <h3>Verbs that take a clause</h3>
      <p className="hint">
        Mark a verb in its dictionary entry (“Cases it takes”) as taking accusative + infinitive (“say”), an indirect question (“ask”) or an infinitive (“want”). Say here which form is the infinitive.
      </p>
      <Field label="The infinitive is">
        <select
          className="input sm"
          aria-label="The infinitive is"
          value={inf ? Object.entries(inf).map(([c, v]) => `${c}=${v}`)[0] : ''}
          onChange={(e) =>
            editSyntax((s) => {
              const [c, v] = e.target.value.split('=');
              s.infinitive = c && v ? { [c]: v } : undefined;
            })
          }
        >
          <option value="">not set</option>
          {cats.flatMap((c) =>
            c.values.map((v) => (
              <option key={c.id + v.id} value={`${c.id}=${v.id}`}>
                {c.name}: {v.name}
              </option>
            )),
          )}
        </select>
      </Field>
      <h3>Sequence of tenses</h3>
      <p className="hint">
        Which tense a dependent clause may use after each tense of its main verb, like Latin: after a present, a present or perfect subjunctive; after a past, an imperfect or pluperfect. One table for
        every dependent clause (joining words, relative clauses, indirect questions). Joining words with their own tense pairs above use those instead.
      </p>
      <div className="row" style={{ gap: 4 }}>
        <span className="small" style={{ minWidth: 150, whiteSpace: 'nowrap' }}>
          Only when its verb is
        </span>
        {cats
          .filter((c) => c.id !== (seq?.tense ?? cats.find((x) => /tense/i.test(x.name))?.id) && !syn.verbAgreesWith.includes(c.id))
          .flatMap((c) =>
            c.values.map((v) => {
              const on = !!seq?.when?.[c.id]?.includes(v.id);
              return (
                <button
                  key={c.id + v.id}
                  className={'chip' + (on ? ' on' : '')}
                  aria-pressed={on}
                  disabled={!seq}
                  onClick={() =>
                    editSyntax((s) => {
                      if (!s.sequence) return;
                      const w = { ...(s.sequence.when ?? {}) };
                      w[c.id] = flip(w[c.id], v.id);
                      if (!w[c.id].length) delete w[c.id];
                      s.sequence.when = Object.keys(w).length ? w : undefined;
                    })
                  }
                >
                  {v.name}
                </button>
              );
            }),
          )}
      </div>
      <TensePairs
        cats={cats}
        value={seq}
        label="Sequence of tenses"
        onChange={(v) =>
          editSyntax((s) => {
            s.sequence = v ? { ...v, when: s.sequence?.when } : undefined;
          })
        }
      />
    </div>
  );
}

function Comparison({ lang }: { lang: LanguageDoc }) {
  const syn = resolveSyntax(lang);
  const g = lang.grammar;
  const cmp: ComparisonRule = syn.comparison ?? { marking: 'case' };
  const set = (fn: (c: ComparisonRule) => void) =>
    editSyntax((s) => {
      const c: ComparisonRule = { ...(s.comparison ?? { marking: 'case' }) };
      fn(c);
      s.comparison = c;
    });
  const degreeCats = [...new Set([syn.posMap.adjective, syn.posMap.adverb])].flatMap((p) => posCategories(lang, g.partsOfSpeech.find((x) => x.id === p)));
  const nounCats = g.categories.filter((c) => syn.posMap.noun.some((p) => g.partsOfSpeech.find((x) => x.id === p)?.categoryIds.includes(c.id)));
  const pairValue = (m?: Record<string, string>) => (m ? Object.entries(m).map(([c, v]) => `${c}=${v}`)[0] ?? '' : '');
  const parsePair = (s: string) => {
    const [c, v] = s.split('=');
    return c && v ? { [c]: v } : undefined;
  };
  const pairOptions = (cats: typeof nounCats) =>
    cats.flatMap((c) =>
      c.values.map((v) => (
        <option key={c.id + v.id} value={`${c.id}=${v.id}`}>
          {c.name}: {v.name}
        </option>
      )),
    );
  return (
    <div className="stack tight" style={{ borderTop: '1px solid var(--border)', paddingTop: 12 }}>
      <h3>Comparison (“than”)</h3>
      {!degreeCats.length ? (
        <p className="hint">Give adjectives a category like Degree (positive, comparative) first; then say here how “than” is marked.</p>
      ) : (
        <>
          <Field label="The comparative form is">
            <select className="input sm" value={pairValue(cmp.degree)} aria-label="Comparative value" onChange={(e) => set((c) => void (c.degree = parsePair(e.target.value)))}>
              <option value="">not set (comparisons aren’t checked)</option>
              {pairOptions(degreeCats)}
            </select>
          </Field>
          {cmp.degree && (
            <>
              <Field label="What it’s compared with is marked by">
                <Seg
                  value={cmp.marking}
                  options={[
                    { value: 'case', label: 'a case on the noun' },
                    { value: 'word', label: 'a word (“quam”)' },
                  ]}
                  onChange={(v) => set((c) => void (c.marking = v))}
                />
              </Field>
              {cmp.marking === 'word' && (
                <Field label="The word for “than”">
                  <select className="input sm" value={cmp.wordId ?? ''} aria-label="Word for than" onChange={(e) => set((c) => void (c.wordId = e.target.value || undefined))}>
                    <option value="">pick a word</option>
                    {lang.words
                      .filter((w) => !syn.posMap.noun.includes(w.posId) && w.posId !== syn.posMap.verb)
                      .map((w) => (
                        <option key={w.id} value={w.id}>
                          {spell(w.lemma, lang.orthography)} — {primaryGloss(w)}
                        </option>
                      ))}
                  </select>
                </Field>
              )}
              <Field label={cmp.marking === 'word' ? 'The noun after it is in' : 'The case'}>
                <select className="input sm" value={pairValue(cmp.case)} aria-label="Case of the standard" onChange={(e) => set((c) => void (c.case = parsePair(e.target.value)))}>
                  <option value="">{cmp.marking === 'word' ? 'the same case as the thing compared' : 'pick a case'}</option>
                  {pairOptions(nounCats)}
                </select>
              </Field>
            </>
          )}
        </>
      )}
    </div>
  );
}
