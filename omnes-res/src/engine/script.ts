/** Custom writing systems: mapping text to glyphs, and glyph geometry for fonts. */
import { inventory, segment } from './core';
import { effectiveLemma } from './morphology';
import { read, spell } from './orthography';
import type { Glyph, LanguageDoc, Script, Stroke } from './types';

export const GLYPH_BOX = 1000;
export const BASELINE = 780;

export type ScriptToken = { kind: 'glyph'; glyph: Glyph; text: string } | { kind: 'space' } | { kind: 'missing'; text: string };

/** Map a piece of text (spelling) to glyph tokens. */
export function textToGlyphs(text: string, script: Script, lang: LanguageDoc, isIpa = false): ScriptToken[] {
  const out: ScriptToken[] = [];
  const keys = [...script.glyphs].filter((g) => g.key).sort((a, b) => b.key.length - a.key.length);
  const words = text.split(/(\s+)/);
  for (const w of words) {
    if (!w) continue;
    if (/^\s+$/.test(w)) {
      out.push({ kind: 'space' });
      continue;
    }
    const clean = w.replace(/[.,;:!?"“”«»()]/g, '');
    const src =
      script.source === 'sound'
        ? segment(isIpa ? clean : read(clean, lang.orthography).ipa, inventory(lang)).join('')
        : (isIpa ? spell(clean, lang.orthography) : clean).toLowerCase().normalize('NFC');
    let i = 0;
    outer: while (i < src.length) {
      for (const g of keys) {
        const k = script.source === 'spelling' ? g.key.toLowerCase().normalize('NFC') : g.key.normalize('NFC');
        if (src.startsWith(k, i)) {
          out.push({ kind: 'glyph', glyph: g, text: k });
          i += k.length;
          continue outer;
        }
      }
      out.push({ kind: 'missing', text: src[i] });
      i++;
    }
  }
  return out;
}

export function ipaToGlyphs(ipa: string, script: Script, lang: LanguageDoc): ScriptToken[] {
  return textToGlyphs(ipa, script, lang, true);
}

export function wordText(lang: LanguageDoc, w: { lemma: string }): string {
  return spell(w.lemma, lang.orthography);
}

// ----------------------------------------------------------------- geometry

type Pt = [number, number];

/** Ramer–Douglas–Peucker simplification. */
export function simplify(points: Pt[], tol = 6): Pt[] {
  if (points.length < 3) return points;
  const [a, b] = [points[0], points[points.length - 1]];
  let maxD = 0;
  let idx = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const d = distToSeg(points[i], a, b);
    if (d > maxD) {
      maxD = d;
      idx = i;
    }
  }
  if (maxD <= tol) return [a, b];
  return [...simplify(points.slice(0, idx + 1), tol).slice(0, -1), ...simplify(points.slice(idx), tol)];
}

function distToSeg(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l = dx * dx + dy * dy;
  let t = l ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function signedArea(poly: Pt[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % poly.length];
    s += x1 * y2 - x2 * y1;
  }
  return s / 2;
}

/** Orient polygon clockwise in SVG coords (y down). */
function orient(poly: Pt[]): Pt[] {
  return signedArea(poly) < 0 ? [...poly].reverse() : poly;
}

function circle(c: Pt, r: number, n = 16): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    out.push([c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r]);
  }
  return out;
}

/**
 * Convert a pen stroke to filled polygons (round joins and caps), all with the
 * same winding so overlaps fill correctly under the non-zero rule used by fonts.
 */
export function strokeToPolygons(stroke: Stroke): Pt[][] {
  const pts = simplify(stroke.points);
  const r = stroke.width / 2;
  const polys: Pt[][] = [];
  if (pts.length === 1) return [orient(circle(pts[0], r))];
  for (let i = 0; i < pts.length - 1; i++) {
    const [a, b] = [pts[i], pts[i + 1]];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * r;
    const ny = (dx / len) * r;
    polys.push(orient([
      [a[0] + nx, a[1] + ny],
      [b[0] + nx, b[1] + ny],
      [b[0] - nx, b[1] - ny],
      [a[0] - nx, a[1] - ny],
    ]));
  }
  for (const p of pts) polys.push(orient(circle(p, r)));
  return polys;
}

export function strokeToSvgPath(stroke: Stroke): string {
  const p = stroke.points;
  if (!p.length) return '';
  if (p.length === 1) return `M${p[0][0]} ${p[0][1]}l0.01 0`;
  // smooth with quadratic midpoints
  let d = `M${p[0][0].toFixed(1)} ${p[0][1].toFixed(1)}`;
  for (let i = 1; i < p.length - 1; i++) {
    const mx = (p[i][0] + p[i + 1][0]) / 2;
    const my = (p[i][1] + p[i + 1][1]) / 2;
    d += ` Q${p[i][0].toFixed(1)} ${p[i][1].toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`;
  }
  const l = p[p.length - 1];
  d += ` L${l[0].toFixed(1)} ${l[1].toFixed(1)}`;
  return d;
}

/** Characters for a word in the Private Use Area of an exported font. */
export function puaCodepoint(index: number): number {
  return 0xe000 + index;
}

export function textToPua(text: string, script: Script, lang: LanguageDoc): string {
  return textToGlyphs(text, script, lang)
    .map((t) => {
      if (t.kind === 'space') return ' ';
      if (t.kind === 'missing') return t.text;
      return String.fromCodePoint(puaCodepoint(script.glyphs.indexOf(t.glyph)));
    })
    .join('');
}

export { effectiveLemma };
