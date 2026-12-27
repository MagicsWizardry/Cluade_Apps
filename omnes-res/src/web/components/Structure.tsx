import { useLayoutEffect, useRef, useState } from 'react';
import type { Draft } from 'immer';
import {
  alternativeEnglish, englishSenses, formEnglish, guessSyntax, resolveSyntax, type CheckResult, type ClauseRole, type LanguageDoc, type ParseLink, type Syntax, type TokenRole, type UnderlineStyle,
} from '../../engine';
import { update } from '../store';

export const LINES: UnderlineStyle['line'][] = ['solid', 'dashed', 'dotted', 'double', 'wavy'];
export const PALETTE = ['#4f46e5', '#d97706', '#059669', '#db2777', '#0891b2', '#7c3aed', '#65a30d', '#dc2626'];

export const ROLE_NAMES: Record<string, string> = {
  subject: 'Subject',
  object: 'Object',
  verb: 'Verb',
  indirect: 'Indirect object',
  location: 'Place',
  instrument: 'Instrument',
  possessor: 'Possessor',
  absolute: 'Absolute phrase',
};
const ROLE_DEFAULTS: Record<string, UnderlineStyle> = {
  subject: { line: 'solid', color: PALETTE[0] },
  object: { line: 'dashed', color: PALETTE[1] },
  verb: { line: 'double', color: PALETTE[2] },
  indirect: { line: 'dotted', color: PALETTE[3] },
  location: { line: 'wavy', color: PALETTE[4] },
  instrument: { line: 'wavy', color: PALETTE[5] },
  possessor: { line: 'dotted', color: PALETTE[6] },
  absolute: { line: 'double', color: PALETTE[7 % PALETTE.length] },
};
const LINK_LABEL: Record<ParseLink['type'], string> = {
  subject: 'subj',
  object: 'obj',
  indirect: 'ind',
  location: 'loc',
  instrument: 'ins',
  possessor: 'gen',
  modifier: 'adj',
  adposition: 'prep',
  clause: 'clause',
  comparison: 'than',
  complement: 'comp',
  relative: 'rel',
  and: 'and',
  oblique: 'adv',
  absolute: 'abs',
  auxiliary: 'aux',
  agent: 'by',
  time: 'when',
  beside: 'says more of',
  headless: 'object',
};

export const editSyntax = (fn: (s: Draft<Syntax>) => void, key?: string) =>
  update((d) => {
    d.grammar.syntax ??= guessSyntax(d as LanguageDoc);
    fn(d.grammar.syntax);
  }, key);

/** The underline keys and styles in use: roles, or the values of the chosen category. */
export function underlineKey(lang: LanguageDoc): { key: string; label: string; style: UnderlineStyle }[] {
  const u = resolveSyntax(lang).underline;
  if (!u || u.mode === 'off') return [];
  if (u.mode === 'roles')
    return Object.keys(ROLE_DEFAULTS).map((k) => ({ key: k, label: ROLE_NAMES[k], style: u.styles?.[k] ?? ROLE_DEFAULTS[k] }));
  const cat = lang.grammar.categories.find((c) => c.id === u.categoryId);
  return (cat?.values ?? []).map((v, i) => ({
    key: v.id,
    label: v.name,
    style: u.styles?.[v.id] ?? { line: LINES[i % LINES.length], color: PALETTE[i % PALETTE.length] },
  }));
}

function styleFor(lang: LanguageDoc, keyed: Map<string, UnderlineStyle>, role: TokenRole | undefined, bundle: Record<string, string> | undefined) {
  const u = resolveSyntax(lang).underline;
  if (!u || u.mode === 'off') return undefined;
  if (u.mode === 'roles') return role && role !== 'modifier' ? keyed.get(role) : undefined;
  const v = u.categoryId ? bundle?.[u.categoryId] : undefined;
  return v ? keyed.get(v) : undefined;
}

export const decoration = (s: UnderlineStyle | undefined) =>
  s ? { textDecoration: `underline ${s.line} ${s.color ?? 'currentColor'}`, textDecorationThickness: s.line === 'double' ? 1.5 : 2, textUnderlineOffset: 5 } : {};

/** A small sample of an underline, for keys and settings. */
export function UnderlineSample({ style, label }: { style: UnderlineStyle; label: string }) {
  return (
    <span className="ul-sample" style={decoration(style)}>
      {label}
    </span>
  );
}

/**
 * One checked sentence: words with their underlines, arcs showing what links to what,
 * the gloss, and a choice between readings when the sentence can be read more than one way.
 */
export function StructureView({ lang, result, onChoose, compact }: { lang: LanguageDoc; result: CheckResult; onChoose?: (clause: number, option: number) => void; compact?: boolean }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [xs, setXs] = useState<number[]>([]);
  const words = result.tokens.map((t, i) => ({ t, i })).filter((x) => x.t.text);
  const keyed = new Map(underlineKey(lang).map((k) => [k.key, k.style]));
  const sig = result.tokens.map((t) => t.text).join(' ') + JSON.stringify(result.links);

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const measure = () => {
      const base = el.getBoundingClientRect().left - el.scrollLeft;
      const out: number[] = [];
      el.querySelectorAll<HTMLElement>('[data-tok]').forEach((n) => {
        const r = n.getBoundingClientRect();
        out[Number(n.dataset.tok)] = r.left - base + r.width / 2;
      });
      setXs(out);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [sig]);

  // Taller arcs for longer links, so nested ones don't overlap.
  // (a verb left out stands at the one it repeats: "the girl to the forest" hangs on "runs")
  const place = (k: number) => result.tokens[k]?.repeats ?? k;
  const links = result.links.map((l) => ({ ...l, from: place(l.from), to: place(l.to), shared: l.shared || place(l.to) !== l.to || place(l.from) !== l.from })).filter((l) => l.from !== l.to);
  const spans = links.map((l) => Math.abs(words.findIndex((w) => w.i === l.from) - words.findIndex((w) => w.i === l.to)));
  const levels = [...new Set(spans)].sort((a, b) => a - b);
  const height = links.length ? 18 + 14 * levels.length : 4;
  const width = Math.max(0, ...xs.filter((x) => x !== undefined)) + 40;

  return (
    <div className="stack tight">
      <div className="structure" ref={wrap}>
        <svg className="arcs" width={width} height={height} aria-hidden>
          {xs.length > 0 &&
            links.map((l, k) => {
              const x1 = xs[l.from];
              const x2 = xs[l.to];
              if (x1 === undefined || x2 === undefined) return null;
              const h = 14 + 14 * levels.indexOf(spans[k]);
              const y = height - 2;
              const color = keyed.get(l.type)?.color;
              return (
                <g key={k} style={color ? { color } : undefined} className="arc">
                  <path d={`M${x1},${y} C${x1},${y - h} ${x2},${y - h} ${x2},${y}`} fill="none" stroke="currentColor" strokeWidth="1.2" strokeDasharray={l.shared ? '3 3' : undefined} />
                  <circle cx={x2} cy={y - 1} r={2.6} fill="currentColor" />
                  <text x={(x1 + x2) / 2} y={y - h * 0.75 - 2} textAnchor="middle" className="arc-label">
                    {LINK_LABEL[l.type]}
                    {l.shared ? ' (shared)' : ''}
                  </text>
                </g>
              );
            })}
        </svg>
        <div className="structure-words">
          {words.map(({ t, i }) => (
            <span key={i} className="structure-word" data-tok={i} title={t.role ? ROLE_NAMES[t.role] ?? 'describes a noun' : undefined}>
              <span className={'lang sw' + (t.wordId ? '' : ' unknown')} style={decoration(styleFor(lang, keyed, t.role, t.bundle))}>
                {t.clitic === 'before' ? '-' + t.text : t.clitic === 'after' ? t.text + '-' : t.text}
              </span>
              {!compact && <span className="sg mono">{t.gloss || '?'}</span>}
            </span>
          ))}
        </div>
      </div>
      {result.ambiguities.map((a) => (
        <div key={a.clause} className="ambiguity stack tight">
          <span className="small">
            <b>Two or more readings.</b> Pick the one you mean{onChoose ? '; it stays picked' : ''}:
          </span>
          {a.options.map((o, oi) => (
            <label key={oi} className="check small">
              <input type="radio" name={`amb-${sig}-${a.clause}`} checked={a.chosen === oi} disabled={!onChoose} onChange={() => onChoose?.(a.clause, oi)} />
              {o.summary}
            </label>
          ))}
        </div>
      ))}
      {!compact &&
        words.map(({ t, i }) => {
          // (the other meanings its author gave the form, then the other forms it could be)
          const senses = englishSenses(lang, result, i);
          const alts = [...senses.filter((x) => !x.chosen).map((x) => ({ text: x.text, reading: x.pick })), ...alternativeEnglish(lang, result, i)];
          if (!alts.length) return null;
          const mine = senses.find((x) => x.chosen)?.text ?? englishOf(lang, result, i);
          return (
            <div key={'alt' + i} className="ambiguity small row" style={{ gap: 6, alignItems: 'baseline' }}>
              <span>
                <b className="lang">{t.text}</b> is read as <b>{mine}</b> but could also be:
              </span>
              {alts.slice(0, 8).map((a) =>
                onChoose && a.reading >= 0 ? (
                  <button key={a.text} className="btn ghost sm" style={{ padding: '0 6px', minHeight: 22 }} onClick={() => onChoose(-(i + 1), a.reading)} title="Read it this way (it stays picked)">
                    {a.text}
                  </button>
                ) : (
                  <span key={a.text}>{a.text}</span>
                ),
              )}
            </div>
          );
        })}
    </div>
  );
}

/** How the chosen form of a word reads in English, for the "could also be" note. */
const englishOf = (lang: LanguageDoc, r: CheckResult, i: number) => {
  const t = r.tokens[i];
  return t.wordId ? formEnglish(lang, t.wordId, t.bundle ?? {}, t.role === 'object' || t.role === 'indirect') : '';
};

/** The key for the underlines in use, with a switch between modes. */
export function UnderlineBar({ lang, hideKey }: { lang: LanguageDoc; hideKey?: boolean }) {
  const syn = resolveSyntax(lang);
  const u = syn.underline ?? { mode: 'off' as const };
  const cats = lang.grammar.categories.filter((c) => c.values.length > 1);
  const key = underlineKey(lang);
  return (
    <div className="stack tight">
      <div className="row">
        <span className="label">Underline</span>
        <select
          className="input sm"
          style={{ width: 'auto' }}
          aria-label="Underline"
          value={u.mode === 'category' ? 'cat:' + (u.categoryId ?? '') : u.mode}
          onChange={(e) =>
            editSyntax((s) => {
              const v = e.target.value;
              const styles = s.underline?.styles;
              if (v.startsWith('cat:')) s.underline = { mode: 'category', categoryId: v.slice(4), styles };
              else s.underline = { mode: v as 'off' | 'roles', categoryId: s.underline?.categoryId, styles };
            })
          }
        >
          <option value="off">nothing</option>
          <option value="roles">subject, object, verb</option>
          {cats.map((c) => (
            <option key={c.id} value={'cat:' + c.id}>
              by {c.name.toLowerCase()}
            </option>
          ))}
        </select>
      </div>
      {key.length > 0 && !hideKey && (
        <div className="row ul-key">
          {key.map((k) => (
            <UnderlineSample key={k.key} style={k.style} label={k.label} />
          ))}
        </div>
      )}
    </div>
  );
}

/** Edit the style of each underline: line and colour. */
export function UnderlineStyles({ lang }: { lang: LanguageDoc }) {
  const key = underlineKey(lang);
  if (!key.length) return null;
  const set = (k: string, style: UnderlineStyle) =>
    editSyntax((s) => {
      if (!s.underline) return;
      s.underline.styles = { ...(s.underline.styles ?? {}), [k]: style };
    }, 'ul' + k);
  return (
    <div className="stack tight">
      {key.map((k) => (
        <div key={k.key} className="row nowrap">
          <span style={{ width: 140, flex: 'none' }}>
            <UnderlineSample style={k.style} label={k.label} />
          </span>
          <select className="input sm" style={{ width: 'auto' }} value={k.style.line} aria-label={`Line for ${k.label}`} onChange={(e) => set(k.key, { ...k.style, line: e.target.value as UnderlineStyle['line'] })}>
            {LINES.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
          <input type="color" value={k.style.color ?? '#000000'} aria-label={`Colour for ${k.label}`} onChange={(e) => set(k.key, { ...k.style, color: e.target.value })} />
        </div>
      ))}
    </div>
  );
}

export type { ClauseRole };
