import { Fragment, useMemo, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import {
  allBundles, bundleKey, inflect, inventory, lemmaContext, posBundles, posCategories, reduceBundle, spell, switchedOff, validate, wordClass,
  type Bundle, type Category, type FormResult, type LanguageDoc, type Word,
} from '../../engine';

interface Props {
  lang: LanguageDoc;
  word: Word;
  onCellClick?: (key: string, bundle: Bundle, form: FormResult) => void;
  showIpa?: boolean;
  checkPhonology?: boolean;
}

/** Inflection table laid out by the part of speech's categories. */
export function ParadigmTable({ lang, word, onCellClick, showIpa = true, checkPhonology = true }: Props) {
  const pos = lang.grammar.partsOfSpeech.find((p) => p.id === word.posId);
  const cats = posCategories(lang, pos);
  const ctx = useMemo(() => lemmaContext(lang), [lang]);
  const inv = inventory(lang);
  const forms = useMemo(() => {
    const m = new Map<string, FormResult>();
    for (const b of posBundles(lang, pos)) m.set(bundleKey(b), inflect(lang, word, b, ctx));
    return m;
  }, [lang, word, ctx, pos]);
  if (cats.length === 0) return <p className="hint">This part of speech has no categories, so it doesn’t inflect.</p>;
  if (!wordClass(lang, word, inv)) return <p className="hint">Pick an inflection class to see the forms.</p>;

  const cell = (full: Bundle) => {
    const b = reduceBundle(pos, full);
    const key = bundleKey(b);
    const f = forms.get(key) ?? inflect(lang, word, b, ctx);
    const issues = checkPhonology && !f.missing ? validate(f.ipa, lang, inv).filter((i) => i.kind !== 'syllable' || lang.phonotactics.patterns.length > 0) : [];
    return (
      <td
        key={key}
        className={'cell' + (f.overridden ? ' irregular' : '') + (f.missing ? ' missing' : '')}
        onClick={onCellClick ? () => onCellClick(key, b, f) : undefined}
        title={f.gap ? `${f.gap} (Set under Grammar → Parts of speech. Tap to give this word the form anyway.)` : (f.overridden ? `Irregular (regular: ${spell(f.regular, lang.orthography)})` : '') + (issues.length ? '\n' + issues.map((i) => i.message).join('\n') : '')}
        style={onCellClick ? undefined : { cursor: 'default' }}
      >
        {f.missing ? (
          '—'
        ) : (
          <>
            <div className="form">
              {spell(f.ipa, lang.orthography)}
              {issues.length > 0 && <AlertTriangle style={{ width: 12, color: 'var(--warn)', marginLeft: 4 }} />}
            </div>
            {showIpa && <div className="form-ipa">/{f.ipa}/</div>}
          </>
        )}
      </td>
    );
  };

  // Forms whose values switch off other categories (an infinitive's person) get their own small table.
  const isSwitched = (b: Bundle) => switchedOff(pos, b).length > 0;
  const extra = (pos?.switchOffs ?? []).flatMap((so) => {
    const when = Object.entries(so.when).filter(([, vs]) => vs?.length);
    if (!when.length || !so.off.length) return [];
    const dims = cats
      .filter((c) => !so.off.includes(c.id) || so.when[c.id]?.length)
      .map((c) => (so.when[c.id]?.length ? { ...c, values: c.values.filter((v) => so.when[c.id].includes(v.id)) } : c));
    const title = dims.filter((c) => c.values.length === 1).map((c) => c.values[0].name);
    const open = dims.filter((c) => c.values.length > 1);
    const base: Bundle = Object.fromEntries(dims.filter((c) => c.values.length === 1).map((c) => [c.id, c.values[0].id]));
    const offNames = so.off.map((id) => lang.grammar.categories.find((c) => c.id === id)?.name.toLowerCase()).filter(Boolean);
    return [{ id: so.id, title: title.join(' · '), note: `no ${offNames.join(' or ')}`, dims: open, base }];
  });

  return (
    <div className="stack">
      <Grid cats={cats} base={{}} include={(b) => !isSwitched(b)} cell={cell} />
      {extra.map((x) => (
        <div key={x.id} className="stack tight">
          <div className="label">
            {x.title} <span className="faint">({x.note})</span>
          </div>
          <Grid cats={x.dims} base={x.base} include={() => true} cell={cell} single />
        </div>
      ))}
    </div>
  );
}

/** A table of forms: first category down, second across, one table per combination of the rest. */
function Grid({ cats, base, include, cell, single }: { cats: Category[]; base: Bundle; include: (b: Bundle) => boolean; cell: (b: Bundle) => ReactNode; single?: boolean }) {
  if (!cats.length) {
    return (
      <div className="scroll-x">
        <table className="paradigm">
          <tbody>
            <tr>{cell(base)}</tr>
          </tbody>
        </table>
      </div>
    );
  }
  const [rowCat, colCat, ...rest] = cats as [Category, Category | undefined, ...Category[]];
  return (
    <>
      {allBundles(rest).map((tb0) => {
        const tb = { ...base, ...tb0 };
        const at = (rv: string, cv?: string) => ({ ...tb, [rowCat.id]: rv, ...(colCat && cv ? { [colCat.id]: cv } : {}) });
        const cols = colCat ? colCat.values.filter((cv) => rowCat.values.some((rv) => include(at(rv.id, cv.id)))) : [];
        const rows = rowCat.values.filter((rv) => (colCat ? cols.some((cv) => include(at(rv.id, cv.id))) : include(at(rv.id))));
        if (!rows.length) return null;
        return (
          <div key={bundleKey(tb0)} className="stack tight">
            {rest.length > 0 && <div className={single ? 'small muted' : 'label'}>{rest.map((c) => c.values.find((v) => v.id === tb0[c.id])?.name).join(' · ')}</div>}
            <div className="scroll-x">
              <table className="paradigm">
                <thead>
                  <tr>
                    <th>{rowCat.name}</th>
                    {colCat ? cols.map((v) => <th key={v.id}>{v.name}</th>) : <th>Form</th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((rv) => (
                    <tr key={rv.id}>
                      <th>{rv.name}</th>
                      {colCat
                        ? cols.map((cv) => <Fragment key={cv.id}>{include(at(rv.id, cv.id)) ? cell(at(rv.id, cv.id)) : <td className="cell" style={{ cursor: 'default' }} />}</Fragment>)
                        : cell(at(rv.id))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}
    </>
  );
}
