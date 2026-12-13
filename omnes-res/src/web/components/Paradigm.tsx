import { Fragment, useMemo } from 'react';
import { AlertTriangle } from 'lucide-react';
import {
  allBundles, bundleKey, inflect, inventory, lemmaContext, posCategories, spell, validate, wordClass,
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
    for (const b of allBundles(cats)) m.set(bundleKey(b), inflect(lang, word, b, ctx));
    return m;
  }, [lang, word, ctx, cats]);
  if (cats.length === 0) return <p className="hint">This part of speech has no categories, so it doesn’t inflect.</p>;
  if (!wordClass(lang, word, inv)) return <p className="hint">Pick an inflection class to see the forms.</p>;

  const [rowCat, colCat, ...rest] = cats as [Category, Category | undefined, ...Category[]];
  const tables = allBundles(rest);

  const cell = (b: Bundle) => {
    const key = bundleKey(b);
    const f = forms.get(key)!;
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

  return (
    <div className="stack">
      {tables.map((tb) => (
        <div key={bundleKey(tb)} className="stack tight">
          {rest.length > 0 && (
            <div className="label">
              {rest.map((c) => c.values.find((v) => v.id === tb[c.id])?.name).join(' · ')}
            </div>
          )}
          <div className="scroll-x">
            <table className="paradigm">
              <thead>
                <tr>
                  <th>{rowCat.name}</th>
                  {colCat ? colCat.values.map((v) => <th key={v.id}>{v.name}</th>) : <th>Form</th>}
                </tr>
              </thead>
              <tbody>
                {rowCat.values.map((rv) => (
                  <tr key={rv.id}>
                    <th>{rv.name}</th>
                    {colCat ? (
                      colCat.values.map((cv) => <Fragment key={cv.id}>{cell({ ...tb, [rowCat.id]: rv.id, [colCat.id]: cv.id })}</Fragment>)
                    ) : (
                      cell({ ...tb, [rowCat.id]: rv.id })
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </div>
  );
}
