import { posCategories, primaryGloss, resolveSyntax, spell, type ComparisonRule, type LanguageDoc } from '../../engine';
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
            <span className="hint">Add meanings (like “so that” and “as”) in the word’s dictionary entry.</span>
          </div>
        ))}
      <Comparison lang={lang} />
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
