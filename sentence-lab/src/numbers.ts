/** "two", "twenty-two", "a hundred and five": the English words for how many there are. ("one" alone is not more than one.) */
const NUMBERS = new Set(('one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen '
  + 'twenty thirty forty fifty sixty seventy eighty ninety hundred thousand million billion dozen score').split(' '));
const pieces = (x: string) => x.toLowerCase().trim().split(/[\s-]+/).filter((p) => p && !/^(a|and)$/.test(p));
export const isNumber = (x: string): boolean => /^\d[\d.,]*$/.test(x) || (pieces(x).length > 0 && pieces(x).every((p) => NUMBERS.has(p)));
/** more than one of them */
export const isSeveral = (x: string): boolean => isNumber(x) && !/^(one|1)$/i.test(x.trim());

/** What is missing of a word typed with a hyphen is listed as that word: "twenty-three", not "twenty" and "three". */
export function inOnePiece(missing: string[], typed: string): string[] {
  const low = typed.toLowerCase(), whole = [...new Set(low.match(/\p{L}+(?:-\p{L}+)+/gu) ?? [])];
  const alone = new Set(low.replace(/\p{L}+(?:-\p{L}+)+/gu, ' ').match(/\p{L}+/gu) ?? []);
  let out = missing;
  for (const x of whole) {
    const parts = x.split('-');
    if (!out.includes(x) && !parts.every((p) => out.includes(p))) continue;
    const at = out.includes(x) ? -1 : out.indexOf(parts[0]);
    out = out.flatMap((m, k) => [...(k === at ? [x] : []), ...(parts.includes(m) && !alone.has(m) ? [] : [m])]);
  }
  return out;
}
