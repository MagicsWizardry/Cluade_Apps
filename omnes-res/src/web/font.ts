/**
 * Build an OpenType font from a script.
 *
 * Every glyph gets a Private Use Area code point (U+E000 + index). In
 * addition, the font maps your spelling to the glyphs: single letters map
 * directly, and longer sequences (like "ka" in a syllabary or "ch") become
 * ligatures, so typing your romanization in a word processor with the font
 * shows your script.
 */
import opentype from 'opentype.js';
import svgpath from 'svgpath';
import { BASELINE, puaCodepoint, spell, strokeToPolygons, type LanguageDoc, type Script } from '../engine';

type OPath = InstanceType<typeof opentype.Path>;

function addPolygons(path: OPath, polys: [number, number][][], dx: number) {
  for (const poly of polys) {
    poly.forEach(([x, y], i) => (i === 0 ? path.moveTo(x + dx, BASELINE - y) : path.lineTo(x + dx, BASELINE - y)));
    path.close();
  }
}

function addSvgPath(path: OPath, d: string, dx: number) {
  const fy = (y: number) => BASELINE - y;
  svgpath(d)
    .abs()
    .unarc()
    .unshort()
    .iterate((seg, _i, x, y) => {
      const [cmd, ...a] = seg as [string, ...number[]];
      switch (cmd) {
        case 'M':
          path.moveTo(a[0] + dx, fy(a[1]));
          break;
        case 'L':
          path.lineTo(a[0] + dx, fy(a[1]));
          break;
        case 'H':
          path.lineTo(a[0] + dx, fy(y));
          break;
        case 'V':
          path.lineTo(x + dx, fy(a[0]));
          break;
        case 'C':
          path.curveTo(a[0] + dx, fy(a[1]), a[2] + dx, fy(a[3]), a[4] + dx, fy(a[5]));
          break;
        case 'Q':
          path.quadTo(a[0] + dx, fy(a[1]), a[2] + dx, fy(a[3]));
          break;
        case 'Z':
        case 'z':
          path.close();
          break;
      }
    });
}

export function typingSequence(script: Script, key: string, lang: LanguageDoc): string {
  return (script.source === 'spelling' ? key : spell(key, lang.orthography)).toLowerCase();
}

export function buildFont(script: Script, lang: LanguageDoc): ArrayBuffer {
  const base = script.glyphs.filter((g) => !g.combining);
  const avg = base.length ? base.reduce((s, g) => s + g.advance, 0) / base.length : 1000;
  const glyphs: InstanceType<typeof opentype.Glyph>[] = [
    new opentype.Glyph({ name: '.notdef', unicode: 0, advanceWidth: 600, path: new opentype.Path() }),
    new opentype.Glyph({ name: 'space', unicode: 32, advanceWidth: script.spaceWidth, path: new opentype.Path() }),
  ];
  // Which single characters map straight to a glyph.
  const singles = new Map<string, number>();
  const sequences: { seq: string; index: number }[] = [];
  script.glyphs.forEach((g, i) => {
    const seq = typingSequence(script, g.key, lang);
    if ([...seq].length === 1 && !singles.has(seq)) singles.set(seq, i);
    else if ([...seq].length > 1) sequences.push({ seq, index: i });
  });

  const glyphIndex = new Map<number, number>(); // script glyph index → font glyph index
  script.glyphs.forEach((g, i) => {
    const path = new opentype.Path();
    const dx = g.combining ? -(avg + 1000) / 2 : 0;
    for (const s of g.strokes) addPolygons(path, strokeToPolygons(s), dx);
    for (const d of g.paths) addSvgPath(path, d, dx);
    const unicodes = [puaCodepoint(i)];
    for (const [ch, idx] of singles) {
      if (idx !== i) continue;
      unicodes.push(ch.codePointAt(0)!);
      const up = ch.toUpperCase();
      if (up !== ch && [...up].length === 1) unicodes.push(up.codePointAt(0)!);
    }
    const glyph = new opentype.Glyph({
      name: `g${i}`,
      unicode: unicodes[0],
      advanceWidth: g.combining ? 0 : g.advance,
      path,
    });
    (glyph as any).unicodes = unicodes;
    glyphIndex.set(i, glyphs.length);
    glyphs.push(glyph);
  });

  // Helper glyphs for letters used in sequences but without their own glyph.
  const letterGlyph = new Map<string, number>();
  for (const [ch, idx] of singles) letterGlyph.set(ch, glyphIndex.get(idx)!);
  for (const { seq } of sequences)
    for (const ch of seq) {
      if (letterGlyph.has(ch)) continue;
      const gl = new opentype.Glyph({ name: `uni${ch.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`, unicode: ch.codePointAt(0)!, advanceWidth: 0, path: new opentype.Path() });
      letterGlyph.set(ch, glyphs.length);
      glyphs.push(gl);
    }

  const font = new opentype.Font({
    familyName: script.name || 'Conscript',
    styleName: 'Regular',
    unitsPerEm: 1000,
    ascender: 820,
    descender: -240,
    glyphs,
  });
  // Longest sequences first so "kha" wins over "kh".
  for (const { seq, index } of sequences.sort((a, b) => b.seq.length - a.seq.length)) {
    try {
      (font.substitution as any).add('liga', { sub: [...seq].map((ch) => letterGlyph.get(ch)!), by: glyphIndex.get(index)! } as any);
    } catch {
      /* ligature not representable */
    }
  }
  return font.toArrayBuffer();
}
