/** "two", "twenty-two", "a hundred and five": the English words for how many there are. ("one" alone is not more than one.) */
const NUMBERS = new Set(('one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen '
  + 'twenty thirty forty fifty sixty seventy eighty ninety hundred thousand million billion dozen score').split(' '));
const pieces = (x: string) => x.toLowerCase().trim().split(/[\s-]+/).filter((p) => p && !/^(a|and)$/.test(p));
export const isNumber = (x: string): boolean => /^\d[\d.,]*$/.test(x) || (pieces(x).length > 0 && pieces(x).every((p) => NUMBERS.has(p)));
/** more than one of them */
export const isSeveral = (x: string): boolean => isNumber(x) && !/^(one|1)$/i.test(x.trim());
