/**
 * The English parser: spaCy's small model (en_core_web_sm, MIT) run in plain TypeScript.
 * `loadEnglish` once with its two files in public/assets/, then `parseWords` answers at once, in the page or on the server.
 * The arithmetic follows spaCy's own: hashed word features → four window layers → a tag for each word, and an
 * arc-eager parser that picks one move at a time. It was held to the original's answers when it was made.
 */
import { rowsOf, stringId } from './hash';

/** The model's files in public/assets/. They're cached for good, so a changed model gets another name. */
export const ENGLISH = 'english-3.8.0';

export interface EnglishFiles {
  info: { arrays: { name: string; shape: number[]; at: number }[]; moves: string[]; tags: string[]; norms: Record<string, string>; symbols: Record<string, number> };
  weights: ArrayBuffer;
}

export interface ParsedWord {
  text: string;
  /** Penn Treebank tag (NN, VBD, JJ …) */
  tag: string;
  /** the word it hangs on; its own index for the root */
  head: number;
  /** how it hangs on it (nsubj, dobj, relcl …), as spaCy names them */
  dep: string;
}

export interface Limits {
  /** tags a word may have, by index; others are never chosen */
  tags?: (i: number) => ReadonlySet<string> | undefined;
  /** false forbids hanging `child` on `head` in this way */
  arc?: (head: number, child: number, dep: string) => boolean;
}

const WIDTH = 96;
const PIECES = 3;
const PAD = 4;
const HIDDEN = 64;
const FEATURES = 8;

function half(buf: ArrayBuffer): Float32Array {
  const h = new Uint16Array(buf);
  const out = new Float32Array(h.length);
  for (let i = 0; i < h.length; i++) {
    const x = h[i];
    const e = (x >> 10) & 31;
    const f = x & 1023;
    const v = e === 0 ? f * 2 ** -24 : (1 + f / 1024) * 2 ** (e - 15);
    out[i] = x & 0x8000 ? -v : v;
  }
  return out;
}

/** the shape of a word: "Boy" → Xxx, "1st" → dxx; runs stop at four */
function shapeOf(s: string): string {
  if ([...s].length >= 100) return 'LONG';
  let out = '';
  let last = '';
  let seq = 0;
  for (const c of s) {
    const x = /\p{L}/u.test(c) ? (/\p{Lu}/u.test(c) ? 'X' : 'x') : /\p{Nd}/u.test(c) ? 'd' : c;
    seq = x === last ? seq + 1 : 0;
    last = x;
    if (seq < 4) out += x;
  }
  return out;
}

type Move = { kind: 'S' | 'D' | 'L' | 'R' | 'B'; dep: string };

export class English {
  private wordVectors = new Map<string, Float32Array>();
  private norms = new Map<string, string>();
  private get: (name: string) => Float32Array;
  private moves: Move[];
  private embed: { table: Float32Array; rows: number; seed: number; kept: Map<string, Float32Array> }[];
  private layers: { W: Float32Array; b: Float32Array; G: Float32Array; add: Float32Array; inputs: number }[];

  constructor(private files: EnglishFiles) {
    const all = half(files.weights);
    const at = new Map(files.info.arrays.map((a) => [a.name, all.subarray(a.at, a.at + a.shape.reduce((x, y) => x * y, 1))]));
    this.get = (n) => {
      const a = at.get(n);
      if (!a) throw new Error(`English model: no “${n}”`);
      return a;
    };
    this.moves = files.info.moves.map((m) => ({ kind: m[0] as Move['kind'], dep: m.slice(2) }));
    this.embed = Array.from({ length: 6 }, (_, i) => {
      const table = this.get(`tok2vec.hashembed.${i}.E`);
      return { table, rows: table.length / WIDTH, seed: 8 + i, kept: new Map() };
    });
    this.layers = Array.from({ length: 5 }, (_, i) => {
      const W = this.get(`tok2vec.maxout.${i}.W`);
      return { W, b: this.get(`tok2vec.maxout.${i}.b`), G: this.get(`tok2vec.layernorm.${i}.G`), add: this.get(`tok2vec.layernorm.${i}.b`), inputs: W.length / (WIDTH * PIECES) };
    });
  }

  private id(s: string): bigint {
    const n = this.files.info.symbols[s];
    return s === '' ? 0n : Object.hasOwn(this.files.info.symbols, s) ? BigInt(n) : stringId(s);
  }

  /** "colour" → color, "Boy" → boy: the wording the model knows a word by */
  private normOf(w: string): string {
    let v = this.norms.get(w);
    if (v === undefined) this.norms.set(w, (v = this.files.info.norms[String(stringId(w))] ?? w.toLowerCase()));
    return v;
  }

  private feature(k: number, value: string | number): Float32Array {
    const e = this.embed[k];
    const key = String(value);
    let v = e.kept.get(key);
    if (!v) {
      v = new Float32Array(WIDTH);
      for (const r of rowsOf(typeof value === 'number' ? BigInt(value) : this.id(value), e.seed, e.rows)) for (let j = 0; j < WIDTH; j++) v[j] += e.table[r * WIDTH + j];
      if (e.kept.size > 20000) e.kept.clear();
      e.kept.set(key, v);
    }
    return v;
  }

  /** one maxout layer with its normalisation */
  private layer(n: number, X: Float32Array, count: number, from = 0, to = count): Float32Array {
    const { W, b, G, add, inputs } = this.layers[n];
    const out = new Float32Array(count * WIDTH);
    for (let t = from; t < to; t++) {
      let sum = 0;
      for (let o = 0; o < WIDTH; o++) {
        let best = -Infinity;
        for (let p = 0; p < PIECES; p++) {
          const w = (o * PIECES + p) * inputs;
          let y = b[o * PIECES + p];
          let y1 = 0, y2 = 0, y3 = 0;
          for (let i = w, x = t * inputs, end = w + inputs; i < end; i += 4, x += 4) {
            y += W[i] * X[x];
            y1 += W[i + 1] * X[x + 1];
            y2 += W[i + 2] * X[x + 2];
            y3 += W[i + 3] * X[x + 3];
          }
          y += y1 + y2 + y3;
          if (y > best) best = y;
        }
        out[t * WIDTH + o] = best;
        sum += best;
      }
      const mean = sum / WIDTH;
      let v = 0;
      for (let o = 0; o < WIDTH; o++) v += (out[t * WIDTH + o] - mean) ** 2;
      const scale = 1 / Math.sqrt(v / WIDTH + 1e-8);
      for (let o = 0; o < WIDTH; o++) out[t * WIDTH + o] = (out[t * WIDTH + o] - mean) * scale * G[o] + add[o];
    }
    return out;
  }

  /** what the model knows of a word by itself: kept, as the same words come again and again */
  private wordVector(w: string, space: boolean): Float32Array {
    const key = w + (space ? ' ' : '');
    let v = this.wordVectors.get(key);
    if (!v) {
      const chars = [...w];
      const X = new Float32Array(WIDTH * 6);
      const values = [this.normOf(w), chars[0], chars.slice(-3).join(''), shapeOf(w), space ? 1 : 0, /^\s+$/.test(w) ? 1 : 0];
      values.forEach((x, k) => X.set(this.feature(k, x), k * WIDTH));
      v = this.layer(0, X, 1);
      if (this.wordVectors.size > 5000) this.wordVectors.clear();
      this.wordVectors.set(key, v);
    }
    return v;
  }

  /** a vector for each word that knows its neighbours, four to each side */
  private vectors(words: string[], spaces: boolean[]): Float32Array {
    const n = words.length;
    const count = n + PAD * 2;
    let H: Float32Array = new Float32Array(count * WIDTH);
    words.forEach((w, i) => H.set(this.wordVector(w, !!spaces[i]), (PAD + i) * WIDTH));
    const near = new Float32Array(count * WIDTH * 3);
    for (let l = 1; l <= 4; l++) {
      near.fill(0);
      for (let t = 0; t < count; t++) for (let k = -1; k <= 1; k++) if (t + k >= 0 && t + k < count) near.set(H.subarray((t + k) * WIDTH, (t + k + 1) * WIDTH), (t * 3 + k + 1) * WIDTH);
      // (of the empty places around the sentence, only those a word still sees)
      const Y = this.layer(l, near, count, l, count - l);
      for (let i = 0; i < Y.length; i++) Y[i] += H[i];
      H = Y;
    }
    return H.subarray(PAD * WIDTH, (PAD + n) * WIDTH);
  }

  /** Tags and links for a sentence cut into words. `spaces[i]`: a space follows word i. */
  parseWords(words: string[], spaces: boolean[] = words.map(() => true), limits: Limits = {}): ParsedWord[] {
    const n = words.length;
    if (!n) return [];
    const key = JSON.stringify([words, words.map((_, i) => !!spaces[i])]);
    let had = this.recent.get(key);
    if (!had) {
      if (this.recent.size >= 40) this.recent.delete(this.recent.keys().next().value!);
      const V = this.vectors(words, spaces);
      this.recent.set(key, (had = { V, parts: this.partsOf(V, n) }));
    }
    if (!limits.tags && !limits.arc) return (had.plain ??= this.link(words, had.parts, this.tagsOf(had.V, n, limits), limits)).map((w) => ({ ...w }));
    return this.link(words, had.parts, this.tagsOf(had.V, n, limits), limits);
  }
  /** the last few sentences: one is parsed again with something ruled out, and to compare what's read back */
  private recent = new Map<string, { V: Float32Array; parts: Float32Array; plain?: ParsedWord[] }>();

  private tagsOf(V: Float32Array, n: number, limits: Limits): string[] {
    const { tags } = this.files.info;
    const W = this.get('tagger.softmax.0.W');
    const b = this.get('tagger.softmax.0.b');
    return Array.from({ length: n }, (_, t) => {
      const only = limits.tags?.(t);
      let best = -1;
      let top = -Infinity;
      for (let c = 0; c < tags.length; c++) {
        if (only && !only.has(tags[c])) continue;
        let y = b[c];
        for (let i = 0; i < WIDTH; i++) y += W[c * WIDTH + i] * V[t * WIDTH + i];
        if (y > top) [top, best] = [y, c];
      }
      return tags[best] ?? 'XX';
    });
  }

  /** each word's part in each of the eight places the parser looks at, worked out beforehand */
  private partsOf(V: Float32Array, n: number): Float32Array {
    const narrowW = this.get('parser.linear.1.W');
    const narrowB = this.get('parser.linear.1.b');
    const W = this.get('parser.precomputable_affine.0.W');
    const size = HIDDEN * 2;
    const parts = new Float32Array(n * FEATURES * size);
    const x = new Float32Array(HIDDEN);
    for (let t = 0; t < n; t++) {
      for (let o = 0; o < HIDDEN; o++) {
        let y = narrowB[o];
        for (let i = 0; i < WIDTH; i++) y += narrowW[o * WIDTH + i] * V[t * WIDTH + i];
        x[o] = y;
      }
      for (let q = 0; q < FEATURES * size; q++) {
        let y = 0;
        for (let i = 0; i < HIDDEN; i++) y += W[q * HIDDEN + i] * x[i];
        parts[t * FEATURES * size + q] = y;
      }
    }
    return parts;
  }

  private link(words: string[], parts: Float32Array, tags: string[], limits: Limits): ParsedWord[] {
    const n = words.length;
    const bias = this.get('parser.precomputable_affine.0.b');
    const pad = this.get('parser.precomputable_affine.0.pad');
    const size = HIDDEN * 2;
    const upW = this.get('parser.linear.0.W');
    const upB = this.get('parser.linear.0.b');

    // the state: a stack, words put back, the next word, and each word's children in the order they were linked
    const stack: number[] = [];
    const back: number[] = [];
    let next = 0;
    const heads = new Array<number>(n).fill(-1);
    const deps = new Array<string>(n).fill('');
    const unshiftable = new Set<number>();
    const starts = new Set<number>();
    const left = new Map<number, number[]>();
    const right = new Map<number, number[]>();
    const S = (i: number) => (i < stack.length ? stack[stack.length - 1 - i] : -1);
    const B = (i: number) => {
      if (i < back.length) return back[back.length - 1 - i];
      const k = next + i - back.length;
      return k >= n ? -1 : k;
    };
    const lastOf = (m: Map<number, number[]>, h: number) => m.get(h)?.at(-1) ?? -1;
    const waiting = () => n - next + back.length;
    const arc = (h: number, c: number, dep: string) => {
      if (heads[c] >= 0) {
        const old = (heads[c] > c ? left : right).get(heads[c])!;
        old.splice(old.lastIndexOf(c), 1);
      }
      const m = h > c ? left : right;
      if (!m.has(h)) m.set(h, []);
      m.get(h)!.push(c);
      heads[c] = h;
      deps[c] = dep;
    };
    const push = () => stack.push(back.length ? back.pop()! : next++);

    const hidden = new Float32Array(HIDDEN);
    const sum = new Float32Array(size);
    for (let guard = 0; (stack.length || waiting()) && guard < n * 12 + 20; guard++) {
      const b0 = B(0);
      const s0 = S(0);
      const at = [b0, B(1), s0, S(1), S(2), lastOf(left, b0), lastOf(left, s0), lastOf(right, s0)];
      for (let i = 0; i < size; i++) sum[i] = bias[i];
      at.forEach((t, f) => {
        const from = t < 0 ? pad : parts;
        const o = (t < 0 ? 0 : t * FEATURES * size) + f * size;
        for (let i = 0; i < size; i++) sum[i] += from[o + i];
      });
      for (let i = 0; i < HIDDEN; i++) hidden[i] = Math.max(sum[i * 2], sum[i * 2 + 1]);
      const many = waiting();
      const started = starts.has(b0);
      const ok = {
        S: !stack.length || (many >= 2 && !started && !unshiftable.has(b0)),
        D: stack.length > 0,
        L: stack.length > 0 && many > 0 && !started,
        R: stack.length > 0 && many > 0 && !started,
        B: many >= 2 && B(1) === b0 + 1 && !starts.has(B(1)),
      };
      let best = -1;
      let top = -Infinity;
      this.moves.forEach((m, c) => {
        if (!ok[m.kind]) return;
        if (limits.arc && (m.kind === 'L' ? !limits.arc(b0, s0, m.dep) : m.kind === 'R' && !limits.arc(s0, b0, m.dep))) return;
        let y = upB[c];
        for (let i = 0; i < HIDDEN; i++) y += upW[c * HIDDEN + i] * hidden[i];
        if (y > top) [top, best] = [y, c];
      });
      if (best < 0) break;
      const m = this.moves[best];
      if (m.kind === 'S') push();
      else if (m.kind === 'D') {
        if (heads[s0] >= 0 || stack.length === 1) stack.pop();
        else {
          unshiftable.add(s0);
          back.push(stack.pop()!);
        }
      } else if (m.kind === 'L') {
        arc(b0, s0, m.dep);
        unshiftable.delete(b0);
        stack.pop();
      } else if (m.kind === 'R') {
        arc(s0, b0, m.dep);
        push();
      } else starts.add(B(1));
    }

    const out = words.map((text, i): ParsedWord => ({ text, tag: tags[i], head: heads[i] < 0 ? i : heads[i], dep: heads[i] < 0 ? 'ROOT' : deps[i] }));
    // "What did he want to see?": a link that crosses others was learnt as "dobj||xcomp": hang it on the xcomp below
    for (let i = 0; i < n; i++) {
      const [dep, below] = out[i].dep.split('||');
      if (!below) continue;
      let row = [out[i].head];
      let found = -1;
      const seen = new Set(row);
      while (row.length && found < 0) {
        const nextRow: number[] = [];
        for (const h of row) for (let c = 0; c < n && found < 0; c++) if (c !== h && c !== i && out[c].head === h && !seen.has(c)) {
          if (out[c].dep === below) found = c;
          seen.add(c);
          nextRow.push(c);
        }
        row = nextRow;
      }
      if (found >= 0) out[i].head = found;
      out[i].dep = dep;
    }
    return out;
  }
}

export const loadEnglish = (files: EnglishFiles) => new English(files);
