import { useMemo, useRef, useState } from 'react';
import { Copy, Download, Eraser, PenTool, Plus, Trash2, Undo2, Upload, Wand2 } from 'lucide-react';
import svgpath from 'svgpath';
import { BASELINE, GLYPH_BOX, dictionaryEntries, isVowel, spell, textToPua, uid, type Glyph, type Script, type Stroke } from '../../engine';
import { toast, update, useLang } from '../store';
import { confirmDialog, download, Empty, Field, Modal, pickFile, Seg, TextInput } from '../components/ui';
import { GlyphShapes, GlyphSvg, ScriptText, SoundInput } from '../components/lang';
import { buildFont } from '../font';

// ------------------------------------------------------------ SVG import

function shapeToPath(el: Element): string | null {
  const n = (a: string) => Number(el.getAttribute(a) ?? 0);
  switch (el.tagName.toLowerCase()) {
    case 'path':
      return el.getAttribute('d');
    case 'rect': {
      const [x, y, w, h] = [n('x'), n('y'), n('width'), n('height')];
      return `M${x} ${y}h${w}v${h}h${-w}Z`;
    }
    case 'circle':
    case 'ellipse': {
      const [cx, cy] = [n('cx'), n('cy')];
      const rx = el.tagName === 'circle' ? n('r') : n('rx');
      const ry = el.tagName === 'circle' ? n('r') : n('ry');
      return `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${rx * 2} 0a${rx} ${ry} 0 1 0 ${-rx * 2} 0Z`;
    }
    case 'polygon':
    case 'polyline': {
      const pts = (el.getAttribute('points') ?? '').trim().split(/[\s,]+/).map(Number);
      if (pts.length < 4) return null;
      let d = `M${pts[0]} ${pts[1]}`;
      for (let i = 2; i < pts.length; i += 2) d += `L${pts[i]} ${pts[i + 1]}`;
      return d + 'Z';
    }
  }
  return null;
}

async function importSvg(): Promise<string[] | null> {
  const f = await pickFile('.svg,image/svg+xml');
  if (!f) return null;
  const doc = new DOMParser().parseFromString(await f.text(), 'image/svg+xml');
  const svg = doc.querySelector('svg');
  if (!svg) return null;
  const vb = (svg.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number);
  const [vx, vy, vw, vh] = vb.length === 4 ? vb : [0, 0, Number.parseFloat(svg.getAttribute('width') ?? '1000'), Number.parseFloat(svg.getAttribute('height') ?? '1000')];
  const scale = (GLYPH_BOX * 0.8) / Math.max(vw, vh);
  const ox = (GLYPH_BOX - vw * scale) / 2;
  const oy = BASELINE - vh * scale;
  const out: string[] = [];
  svg.querySelectorAll('path,rect,circle,ellipse,polygon,polyline').forEach((el) => {
    const d = shapeToPath(el);
    if (d) out.push(svgpath(d).translate(-vx, -vy).scale(scale).translate(ox, oy).round(1).toString());
  });
  return out;
}

// ------------------------------------------------------------ glyph editor

function GlyphEditor({ script, glyph, onClose }: { script: Script; glyph: Glyph; onClose: () => void }) {
  const lang = useLang();
  const [width, setWidth] = useState(70);
  const [tool, setTool] = useState<'pen' | 'erase'>('pen');
  const [live, setLive] = useState<Stroke | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const si = lang.scripts.findIndex((s) => s.id === script.id);
  const gi = script.glyphs.findIndex((g) => g.id === glyph.id);
  const g = lang.scripts[si]?.glyphs[gi] ?? glyph;
  const edit = (fn: (g: Glyph) => void, key?: string) => update((d) => fn(d.scripts[si].glyphs[gi] as Glyph), key);

  const toBox = (e: React.PointerEvent): [number, number] => {
    const r = svgRef.current!.getBoundingClientRect();
    return [Math.round(((e.clientX - r.left) / r.width) * GLYPH_BOX), Math.round(((e.clientY - r.top) / r.height) * GLYPH_BOX)];
  };
  const eraseAt = (p: [number, number]) => {
    const hit = g.strokes.findIndex((s) => s.points.some(([x, y]) => Math.hypot(x - p[0], y - p[1]) < s.width / 2 + 18));
    if (hit >= 0) edit((x) => void x.strokes.splice(hit, 1));
    else {
      // erase imported shapes by bounding box
      const pi = g.paths.findIndex((d) => {
        let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
        svgpath(d).abs().iterate((_s, _i, x, y) => {
          minX = Math.min(minX, x);
          maxX = Math.max(maxX, x);
          minY = Math.min(minY, y);
          maxY = Math.max(maxY, y);
        });
        return p[0] >= minX && p[0] <= maxX && p[1] >= minY && p[1] <= maxY;
      });
      if (pi >= 0) edit((x) => void x.paths.splice(pi, 1));
    }
  };

  return (
    <Modal
      wide
      title={
        <span>
          Glyph <span className="lang">{g.key || '(unassigned)'}</span>
        </span>
      }
      onClose={onClose}
      footer={
        <>
          <button
            className="btn danger"
            style={{ marginRight: 'auto' }}
            onClick={async () => {
              if (await confirmDialog('Delete this glyph?', { danger: true, ok: 'Delete' })) {
                update((d) => void d.scripts[si].glyphs.splice(gi, 1));
                onClose();
              }
            }}
          >
            <Trash2 /> Delete glyph
          </button>
          <button className="btn primary" onClick={onClose}>
            Done
          </button>
        </>
      }
    >
      <div className="row top" style={{ gap: 18 }}>
        <div className="stack" style={{ flex: '1 1 320px' }}>
          <div className="canvas-wrap">
            <svg
              ref={svgRef}
              viewBox={`0 0 ${GLYPH_BOX} ${GLYPH_BOX}`}
              onPointerDown={(e) => {
                (e.target as Element).setPointerCapture?.(e.pointerId);
                const p = toBox(e);
                if (tool === 'erase') return eraseAt(p);
                setLive({ points: [p], width });
              }}
              onPointerMove={(e) => {
                if (tool === 'erase' && e.buttons) return eraseAt(toBox(e));
                if (!live) return;
                const p = toBox(e);
                const last = live.points[live.points.length - 1];
                if (Math.hypot(p[0] - last[0], p[1] - last[1]) > 6) setLive({ ...live, points: [...live.points, p] });
              }}
              onPointerUp={() => {
                if (live) edit((x) => void x.strokes.push(live));
                setLive(null);
              }}
            >
              <line x1={0} x2={GLYPH_BOX} y1={BASELINE} y2={BASELINE} stroke="var(--accent)" strokeWidth={3} strokeDasharray="12 10" opacity={0.6} />
              <line x1={0} x2={GLYPH_BOX} y1={380} y2={380} stroke="var(--line-2)" strokeWidth={2} strokeDasharray="8 10" />
              <line x1={0} x2={GLYPH_BOX} y1={180} y2={180} stroke="var(--line-2)" strokeWidth={2} strokeDasharray="8 10" />
              <line x1={g.advance} x2={g.advance} y1={0} y2={GLYPH_BOX} stroke="var(--warn)" strokeWidth={3} opacity={0.5} />
              <GlyphShapes glyph={g} />
              {live && <GlyphShapes glyph={{ ...g, strokes: [live], paths: [] }} color="var(--accent)" />}
            </svg>
          </div>
          <div className="row" style={{ justifyContent: 'center' }}>
            <Seg value={tool} onChange={setTool} options={[{ value: 'pen', label: <span className="row" style={{ gap: 4 }}><PenTool style={{ width: 14 }} /> Pen</span> }, { value: 'erase', label: <span className="row" style={{ gap: 4 }}><Eraser style={{ width: 14 }} /> Erase</span> }]} />
            <button className="btn sm" disabled={!g.strokes.length} onClick={() => edit((x) => void x.strokes.pop())}>
              <Undo2 /> Undo stroke
            </button>
            <button className="btn sm" onClick={() => edit((x) => void ((x.strokes = []), (x.paths = [])))}>
              Clear
            </button>
          </div>
        </div>
        <div className="stack" style={{ flex: '1 1 240px' }}>
          <Field label={script.source === 'sound' ? 'Sound(s) this glyph writes' : 'Letters this glyph writes'}>
            {script.source === 'sound' ? (
              <SoundInput value={g.key} onChange={(v) => edit((x) => void (x.key = v), 'gk' + g.id)} />
            ) : (
              <TextInput className="lang" value={g.key} onChange={(v) => edit((x) => void (x.key = v))} />
            )}
          </Field>
          <Field label={`Pen width: ${width}`}>
            <input type="range" min={16} max={180} value={width} onChange={(e) => setWidth(Number(e.target.value))} />
          </Field>
          <Field label={`Glyph width: ${g.advance}`} hint="The orange line: where the next glyph starts.">
            <input type="range" min={150} max={1400} step={10} value={g.advance} onChange={(e) => edit((x) => void (x.advance = Number(e.target.value)), 'ga' + g.id)} />
          </Field>
          <label className="check">
            <input type="checkbox" checked={g.combining} onChange={(e) => edit((x) => void (x.combining = e.target.checked))} />
            Combining mark (vowel sign, accent): drawn over the previous glyph
          </label>
          <button
            className="btn"
            onClick={async () => {
              const paths = await importSvg();
              if (paths?.length) edit((x) => void x.paths.push(...paths));
              else if (paths) toast('No shapes found in that SVG');
            }}
          >
            <Upload /> Import SVG
          </button>
          <p className="hint">Draw with a mouse, finger or stylus. Dashed lines: baseline (blue), x-height and cap height. Imported SVGs are scaled to sit on the baseline.</p>
          {g.key && (
            <div className="rule-card row">
              <span className="hint">In context:</span>
              <ScriptText script={script} ipa={script.source === 'sound' ? g.key + g.key : undefined} text={script.source === 'spelling' ? g.key + g.key : undefined} lang={lang} size={40} />
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

// -------------------------------------------------------------------- page

export default function Scripts() {
  const lang = useLang();
  const [sel, setSel] = useState(lang.scripts[0]?.id ?? '');
  const [editing, setEditing] = useState<string | null>(null);
  const [preview, setPreview] = useState('');
  const si = lang.scripts.findIndex((s) => s.id === sel);
  const script = lang.scripts[si];
  const sample = useMemo(() => dictionaryEntries(lang).slice(0, 12), [lang]);

  const create = (kind: Script['kind']) => {
    const id = uid('scr_');
    update((d) =>
      void d.scripts.push({ id, name: kind === 'syllabary' ? `${lang.name} syllabary` : `${lang.name} script`, kind, direction: 'ltr', source: 'sound', glyphs: [], spaceWidth: 350 }),
    );
    setSel(id);
  };
  const edit = (fn: (s: Script) => void) => update((d) => fn(d.scripts[si] as Script));

  const autofill = (mode: 'sounds' | 'syllables' | 'abugida' | 'letters') => {
    const have = new Set(script.glyphs.map((g) => g.key));
    const ph = lang.phonology.phonemes.map((p) => p.ipa);
    const vowels = ph.filter(isVowel);
    const cons = ph.filter((p) => !isVowel(p));
    let keys: { key: string; combining?: boolean }[] = [];
    if (mode === 'sounds') keys = ph.map((key) => ({ key }));
    if (mode === 'syllables') keys = [...vowels.map((key) => ({ key })), ...cons.flatMap((c) => vowels.map((v) => ({ key: c + v }))), ...cons.map((key) => ({ key }))];
    if (mode === 'abugida') keys = [...cons.map((key) => ({ key })), ...vowels.map((key) => ({ key, combining: true }))];
    if (mode === 'letters') keys = [...new Set(lang.orthography.entries.map((e) => e.spelling).filter(Boolean))].map((key) => ({ key }));
    const add = keys.filter((k) => !have.has(k.key));
    edit((s) => {
      if (mode === 'letters') s.source = 'spelling';
      for (const k of add) s.glyphs.push({ id: uid('gl_'), key: k.key, strokes: [], paths: [], advance: k.combining ? 600 : 800, combining: !!k.combining });
    });
    toast(`Added ${add.length} glyph slots`);
  };

  const exportFont = () => {
    try {
      const buf = buildFont(script, lang);
      download(`${script.name.replace(/[^\w\- ]+/g, '_')}.otf`, new Blob([buf], { type: 'font/otf' }));
    } catch (e) {
      toast('Font export failed: ' + (e instanceof Error ? e.message : e));
    }
  };

  return (
    <div className="content">
      <div className="page-head">
        <div>
          <h1>Scripts</h1>
          <p className="muted">Design your own letters or syllable signs, map them to sounds, and export a font.</p>
        </div>
        <div className="row">
          {lang.scripts.map((s) => (
            <button key={s.id} className={'chip' + (s.id === sel ? ' on' : '')} onClick={() => setSel(s.id)}>
              {s.name}
            </button>
          ))}
          <button className="btn sm" onClick={() => create('alphabet')}>
            <Plus /> Alphabet
          </button>
          <button className="btn sm" onClick={() => create('syllabary')}>
            <Plus /> Syllabary
          </button>
        </div>
      </div>
      {!script ? (
        <div className="card">
          <Empty icon={<PenTool />} title="No scripts yet">
            <span className="small">An alphabet gives each sound a letter; a syllabary gives each syllable a sign. You can also make an abugida (consonants with vowel marks).</span>
            <div className="row" style={{ justifyContent: 'center' }}>
              <button className="btn primary" onClick={() => create('alphabet')}>
                New alphabet
              </button>
              <button className="btn" onClick={() => create('syllabary')}>
                New syllabary
              </button>
            </div>
          </Empty>
        </div>
      ) : (
        <div className="split">
          <div className="stack">
            <div className="card stack">
              <div className="fields">
                <Field label="Name">
                  <TextInput value={script.name} onChange={(v) => edit((s) => void (s.name = v))} />
                </Field>
                <Field label="Type">
                  <select className="input" value={script.kind} onChange={(e) => edit((s) => void (s.kind = e.target.value as Script['kind']))}>
                    <option value="alphabet">Alphabet</option>
                    <option value="syllabary">Syllabary</option>
                    <option value="abugida">Abugida</option>
                    <option value="logographic">Logographic</option>
                    <option value="other">Other</option>
                  </select>
                </Field>
                <Field label="Direction">
                  <select className="input" value={script.direction} onChange={(e) => edit((s) => void (s.direction = e.target.value as Script['direction']))}>
                    <option value="ltr">Left to right</option>
                    <option value="rtl">Right to left</option>
                  </select>
                </Field>
                <Field label="Glyphs write">
                  <select className="input" value={script.source} onChange={(e) => edit((s) => void (s.source = e.target.value as Script['source']))}>
                    <option value="sound">Sounds (IPA)</option>
                    <option value="spelling">Letters (your spelling)</option>
                  </select>
                </Field>
              </div>
              <div className="row">
                <span className="label">Fill in glyph slots:</span>
                <button className="chip" onClick={() => autofill('sounds')}>
                  <Wand2 /> one per sound
                </button>
                <button className="chip" onClick={() => autofill('syllables')}>
                  <Wand2 /> every consonant+vowel
                </button>
                <button className="chip" onClick={() => autofill('abugida')}>
                  <Wand2 /> consonants + vowel marks
                </button>
                <button className="chip" onClick={() => autofill('letters')}>
                  <Wand2 /> one per letter
                </button>
              </div>
            </div>
            <div className="card stack">
              <div className="card-head">
                <h2>Glyphs ({script.glyphs.length})</h2>
                <button
                  className="btn sm"
                  onClick={() => {
                    const id = uid('gl_');
                    edit((s) => void s.glyphs.push({ id, key: '', strokes: [], paths: [], advance: 800, combining: false }));
                    setEditing(id);
                  }}
                >
                  <Plus /> Glyph
                </button>
              </div>
              {script.glyphs.length === 0 ? (
                <p className="hint">Add glyphs one by one, or fill in slots above.</p>
              ) : (
                <div className="glyph-grid">
                  {script.glyphs.map((g) => {
                    const empty = !g.strokes.length && !g.paths.length;
                    return (
                      <button key={g.id} className="glyph-tile" onClick={() => setEditing(g.id)} style={empty ? { borderStyle: 'dashed' } : undefined}>
                        {empty ? <div style={{ width: '100%', aspectRatio: '1', display: 'grid', placeItems: 'center', color: 'var(--text-3)' }}>draw</div> : <GlyphSvg glyph={g} size={88} />}
                        <span className="k">
                          {script.source === 'sound' ? spell(g.key, lang.orthography) : g.key || '?'}
                          {g.combining && <span className="faint"> ◌</span>}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
          <div className="stack sticky-col">
            <div className="card stack">
              <h2>Preview</h2>
              <input className="input lang" value={preview} onChange={(e) => setPreview(e.target.value)} placeholder="Type in your spelling…" />
              <div className="scroll-x" style={{ minHeight: 60 }}>
                {preview && <ScriptText script={script} text={preview} lang={lang} size={56} />}
              </div>
              <div className="stack tight">
                {sample.map((e) => (
                  <div key={e.word.id} className="row nowrap" style={{ gap: 12 }}>
                    <span className="lang" style={{ width: 110, flex: 'none' }}>
                      {e.spelling}
                    </span>
                    <div className="scroll-x grow">
                      <ScriptText script={script} ipa={e.lemma} lang={lang} size={30} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div className="card stack">
              <h2>Font</h2>
              <p className="hint">
                The .otf font maps your spelling to the glyphs (multi-letter ones like “ka” become ligatures), so with the font selected you can type in your romanization in most word processors. Each glyph also has its own
                private code point.{script.direction === 'rtl' && ' Right-to-left order shows correctly here; in other apps the text runs left to right.'}
              </p>
              <div className="row">
                <button className="btn primary" onClick={exportFont} disabled={!script.glyphs.length}>
                  <Download /> Download font (.otf)
                </button>
                <button
                  className="btn"
                  disabled={!preview}
                  onClick={async () => {
                    await navigator.clipboard.writeText(textToPua(preview, script, lang));
                    toast('Copied as private-use characters');
                  }}
                >
                  <Copy /> Copy preview for the font
                </button>
              </div>
              <button
                className="btn ghost danger sm"
                style={{ alignSelf: 'flex-start' }}
                onClick={async () => {
                  if (await confirmDialog(`Delete the script “${script.name}” and all its glyphs?`, { danger: true, ok: 'Delete' })) {
                    update((d) => void d.scripts.splice(si, 1));
                    setSel(lang.scripts.find((s) => s.id !== script.id)?.id ?? '');
                  }
                }}
              >
                <Trash2 /> Delete script
              </button>
            </div>
          </div>
        </div>
      )}
      {editing && script && script.glyphs.find((g) => g.id === editing) && (
        <GlyphEditor script={script} glyph={script.glyphs.find((g) => g.id === editing)!} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}
