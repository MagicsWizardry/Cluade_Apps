/**
 * "As the boy entered the house the king ran", read as "as he entered the house (that) the king ran": the sentence is then
 * all one clause that opens with "as", and has no main one. That can't be, so what was taken for "the house that …" is the
 * main clause. It can be told from the English alone, so whoever judges a reading knows it too (roles.ts).
 */
export interface Hung { text: string; tag: string; head: number; dep: string }

const OPENS = /^(as|when|while|if|after|before|because|since|though|although|until|once|unless|whenever)$/i;
const REL = /^(who|whom|whose|which|that|where|when)$/i;

export function splitOpening(T: Hung[]): boolean {
  const kids = (i: number) => T.flatMap((t, k) => (t.head === i && k !== i ? [k] : []));
  const words = T.flatMap((t, k) => (/[\p{L}\p{N}]/u.test(t.text) ? [k] : []));
  const root = T.findIndex((t, i) => t.head === i && /^V/.test(t.tag));
  if (root < 0 || !words.length || !OPENS.test(T[words[0]].text)) return false;
  const mark = words[0];
  if (T[mark].head !== root || !/^(mark|advmod)$/.test(T[mark].dep) || kids(root).some((k) => /^(advcl|conj|ccomp|parataxis)$/.test(T[k].dep)) || T.some((t) => t.text === '?')) return false;
  const under = (x: number): boolean => { for (let k = x; ; k = T[k].head) { if (k === root) return true; if (T[k].head === k) return false; } };
  const v = T.findIndex((t, i) => t.dep === 'relcl' && i > root && under(i) && kids(i).some((k) => /^nsubj/.test(T[k].dep)) && !kids(i).some((k) => REL.test(T[k].text) || kids(k).some((x) => REL.test(T[x].text))));
  if (v < 0) return false;
  T[v].head = v;
  T[v].dep = 'ROOT';
  T[root].head = v;
  T[root].dep = 'advcl';
  return true;
}

/** "Thank you for the house": "I thank you" (the old reader has it so too). */
export const thanks = (s: string): string => s.replace(/(^\s*|[,.;:!?]\s+|\b(?:and|but)\s+)thank(?=\s+you\b)/gi, '$1I thank');
