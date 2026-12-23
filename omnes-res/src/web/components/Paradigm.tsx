import { Fragment, useMemo } from 'react';
import { AlertTriangle } from 'lucide-react';
import {
  allBundles, bundleKey, formLayout, inflect, inventory, lemmaContext, paradigm, posBundles, posCategories, reduceBundle, spell, switchedOff, validate, wordClass,
  type Bundle, type Category, type FormResult, type HelperCell, type LanguageDoc, type Word,
} from '../../engine';

interface Props {
  lang: LanguageDoc;
  word: Word;
  onCellClick?: (key: string, bundle: Bundle, form: FormResult) => void;
  showIpa?: boolean;
  checkPhonology?: boolean;
  /** hide rows, columns, blocks and tables whose forms don't exist */
  hideBlank?: boolean;
}

const names = (cats: Category[], b: Bundle) =>
  cats
    .map((c) => c.values.find((v) => v.id === b[c.id])?.name)
    .filter(Boolean)
    .join(' · ');

/**
 * Forms laid out the way the part of speech says: one table per value of the "tables" categories
 * (Indicative · Active), stacked blocks inside it (Present, Imperfect…), rows down the side
 * (1st, 2nd, 3rd) and columns across (Singular, Plural).
 */
export function ParadigmTable({ lang, word, onCellClick, showIpa = true, checkPhonology = true, hideBlank = false }: Props) {
  const pos = lang.grammar.partsOfSpeech.find((p) => p.id === word.posId);
  const cats = posCategories(lang, pos);
  const ctx = useMemo(() => lemmaContext(lang), [lang]);
  const inv = inventory(lang);
  // from the paradigm: it knows two-word forms ("amatus est"), cases a gerund lacks, and impersonal verbs
  const { forms, helpers } = useMemo(() => {
    const m = new Map<string, FormResult>();
    const h = new Map<string, HelperCell>();
    for (const c of paradigm(lang, word, ctx)) {
      m.set(c.key, c.form);
      if (c.helper) h.set(c.key, c.helper);
    }
    return { forms: m, helpers: h };
  }, [lang, word, ctx, pos]);
  const impersonalGap = (b: Bundle): FormResult => ({ ...inflect(lang, word, b, ctx), missing: true, gap: 'An impersonal verb has only the 3rd person singular.' });
  if (cats.length === 0) return <p className="hint">This part of speech has no categories, so it doesn’t inflect.</p>;
  if (!wordClass(lang, word, inv)) return <p className="hint">Pick an inflection class to see the forms.</p>;

  const formOf = (full: Bundle) => {
    const b = reduceBundle(pos, full);
    const key = bundleKey(b);
    return { b, key, f: forms.get(key) ?? (word.impersonal ? impersonalGap(b) : inflect(lang, word, b, ctx)) };
  };
  const cell = (full: Bundle) => {
    const { b, key, f } = formOf(full);
    const hc = helpers.get(key);
    if (hc)
      return (
        <td key={key} className="cell helper-form" title={`${hc.def.name}: participle + ${spell(lemmaContext(lang).byId.get(hc.helper.wordId)?.lemma ?? '', lang.orthography)}`} style={{ cursor: 'default' }}>
          <div className="form">
            {spell(hc.participle.ipa, lang.orthography)}
            {hc.otherGenders.length > 0 && <span className="faint">, {hc.otherGenders.map((x) => spell(x, lang.orthography)).join(', ')}</span>} {spell(hc.helper.ipa, lang.orthography)}
          </div>
          {showIpa && <div className="form-ipa">/{hc.ipa}/</div>}
        </td>
      );
    const issues = checkPhonology && !f.missing ? validate(f.ipa, lang, inv).filter((i) => i.kind !== 'syllable' || lang.phonotactics.patterns.length > 0) : [];
    return (
      <td
        key={key}
        className={'cell' + (f.overridden ? ' irregular' : '') + (f.missing ? ' missing' : '')}
        onClick={onCellClick ? () => onCellClick(key, b, f) : undefined}
        title={
          f.gap
            ? `${f.gap} (Set under Grammar → Parts of speech. Tap to give this word the form anyway.)`
            : (f.overridden ? `Irregular (regular: ${spell(f.regular, lang.orthography)})` : '') + (issues.length ? '\n' + issues.map((i) => i.message).join('\n') : '')
        }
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

  const layout = formLayout(lang, pos, cats);
  const isSwitched = (b: Bundle) => switchedOff(pos, b).length > 0;
  const shown = (b: Bundle) => !isSwitched(b) && !(hideBlank && formOf(b).f.missing);
  const cls = wordClass(lang, word, inv);

  // Forms whose values switch off other categories (an infinitive has no person or number):
  // one compact line each, e.g. "Infinitive · Active   lare".
  const compact: { label: string; b: Bundle }[] = [];
  const seen = new Set<string>();
  for (const b of allBundles(cats)) {
    if (!isSwitched(b)) continue;
    const r = reduceBundle(pos, b);
    const k = bundleKey(r);
    if (seen.has(k) || (hideBlank && formOf(b).f.missing)) continue;
    seen.add(k);
    compact.push({ label: names(cats.filter((c) => r[c.id]), r), b });
  }

  const tables = allBundles(layout.tables);
  const blocks = allBundles(layout.blocks);
  const rows = allBundles(layout.rows);
  const cols = allBundles(layout.cols);
  const at = (t: Bundle, bl: Bundle, r: Bundle, c: Bundle) => ({ ...t, ...bl, ...r, ...c });

  return (
    <div className="stack">
      {tables.map((t) => {
        const visCols = cols.filter((c) => blocks.some((bl) => rows.some((r) => shown(at(t, bl, r, c)))));
        const blockRows = blocks
          .map((bl) => ({ bl, rows: rows.filter((r) => visCols.some((c) => shown(at(t, bl, r, c)))) }))
          .filter((x) => x.rows.length);
        if (!blockRows.length) return null;
        const title = [names(layout.tables, t), pos?.layoutClassInTitle ? cls?.name : ''].filter(Boolean).join(' · ');
        return (
          <div key={bundleKey(t)} className="stack tight">
            {title && <div className="label">{title}</div>}
            <div className="scroll-x">
              <table className="paradigm">
                <thead>
                  <tr>
                    <th>{layout.rows.map((c) => c.name).join(' · ')}</th>
                    {layout.cols.length ? visCols.map((c) => <th key={bundleKey(c)}>{names(layout.cols, c)}</th>) : <th>Form</th>}
                  </tr>
                </thead>
                <tbody>
                  {blockRows.map(({ bl, rows: rs }) => (
                    <Fragment key={bundleKey(bl)}>
                      {layout.blocks.length > 0 && (
                        <tr className="block-head">
                          <th colSpan={1 + Math.max(1, visCols.length)}>{names(layout.blocks, bl)}</th>
                        </tr>
                      )}
                      {rs.map((r) => (
                        <tr key={bundleKey(r)}>
                          <th>{names(layout.rows, r)}</th>
                          {visCols.map((c) => {
                            const b = at(t, bl, r, c);
                            return <Fragment key={bundleKey(c)}>{shown(b) ? cell(b) : <td className="cell" style={{ cursor: 'default' }} />}</Fragment>;
                          })}
                        </tr>
                      ))}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}
      {compact.length > 0 && (
        <div className="scroll-x">
          <table className="paradigm compact">
            <tbody>
              {compact.map((x) => (
                <tr key={bundleKey(reduceBundle(pos, x.b))}>
                  <th>{x.label}</th>
                  {cell(x.b)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
