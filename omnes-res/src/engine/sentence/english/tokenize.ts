/** Cuts English into the words the model was taught on: marks apart, "boy's" → boy 's, "don't" → do n't. */
export interface Piece {
  text: string;
  /** where it starts in the sentence */
  at: number;
  /** a space follows */
  space: boolean;
}

const TITLES = /^(mr|mrs|ms|dr|st|prof|gen|col|capt|lt|sgt|rev|jr|sr|vs|etc|co|inc|ltd|no|mt)\.$/i;
const OPEN = /^(?:\.\.+|--+|[“”"'‘’`´«»(\[{<$£€*…—–,;:!?])/;
const CLOSE = /(?:\.\.+|--+|[“”"'‘’`´«»)\]}>%*…—–,;:!?])$/;
const SMALL = /^(.+?)(n['’]t|['’](?:s|S|m|M|ll|re|ve|d|D|LL|RE|VE))$/;
const INNER = /(?:\.\.+|--+|…|—|–|(?<=\p{L})[-,:;/?!"“”](?=\p{L}))/gu;
const JOINED: Record<string, number> = { cannot: 3, gonna: 3, gotta: 3, wanna: 3 };

export function tokenize(s: string): Piece[] {
  const out: Piece[] = [];
  for (const m of s.matchAll(/\S+/g)) {
    let at = m.index;
    let word = m[0];
    const first = out.length;
    const after: Piece[] = [];
    const piece = (text: string, from: number): Piece => ({ text, at: from, space: false });
    for (;;) {
      const open = word.length > 1 && !/^['’](s|m|ll|re|ve|d|tis|twas|em|cause|til|bout)$/i.test(word) ? OPEN.exec(word)?.[0] : undefined;
      if (open && open.length < word.length) {
        out.push(piece(open, at));
        at += open.length;
        word = word.slice(open.length);
        continue;
      }
      const close = word.length > 1 ? CLOSE.exec(word)?.[0] : undefined;
      if (close && close.length < word.length) {
        word = word.slice(0, -close.length);
        after.unshift(piece(close, at + word.length));
        continue;
      }
      // a full stop, but not that of "Mr." or "A."
      if (/[^.]\.$/.test(word) && !TITLES.test(word) && !/^(\p{L}\.)+$/u.test(word)) {
        word = word.slice(0, -1);
        after.unshift(piece('.', at + word.length));
        continue;
      }
      break;
    }
    const inner = (text: string, from: number) => {
      const small = SMALL.exec(text);
      const cut = small ? small[1].length : JOINED[text.toLowerCase()];
      if (cut) out.push(piece(text.slice(0, cut), from), piece(text.slice(cut), from + cut));
      else if (text) out.push(piece(text, from));
    };
    let from = 0;
    for (const x of word.matchAll(INNER)) {
      if (!x.index) continue;
      inner(word.slice(from, x.index), at + from);
      out.push(piece(x[0], at + x.index));
      from = x.index + x[0].length;
    }
    inner(word.slice(from), at + from);
    out.push(...after);
    if (out.length > first) out[out.length - 1].space = m.index + m[0].length < s.length;
  }
  return out;
}
