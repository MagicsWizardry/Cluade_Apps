/**
 * Who does what: a second way to compare the English typed with the English read back. The old comparison
 * (`compareEnglish`) looks at words only, and calls "The boy saw the king" and "The king saw the boy" the same.
 *
 * Both sentences are parsed, and turned into "see: king < boy". Said in the passive, or with "that", it comes out the same.
 */
import { englishBases } from '../engine';
import type { English, ParsedWord } from './model';
import { splitOpening, thanks } from './opening';
import { tokenize } from './tokenize';

const IRREGULAR: Record<string, string> = { am: 'be', is: 'be', are: 'be', was: 'be', were: 'be', been: 'be', being: 'be', "'s": 'be', "'re": 'be', "'m": 'be', has: 'have', had: 'have', "'ve": 'have', did: 'do', does: 'do', done: 'do', me: 'i', him: 'he', us: 'we', them: 'they', whom: 'who', upon: 'on', into: 'to', onto: 'on', towards: 'to', toward: 'to', "n't": 'not' };
/** every form it could be of, so that "saw" meets "see" */
export const bases = (w: string): string[] => { const x = w.toLowerCase(); return IRREGULAR[x] ? [IRREGULAR[x]] : [...new Set([x, ...englishBases(x)])]; };

export interface Role { kind: 'subject' | 'object' | 'to' | 'said' | 'of'; head: string; word: string }

/** the relations a sentence states */
export function rolesOf(words: ParsedWord[]): Role[] {
  const kids = words.map((): number[] => []);
  words.forEach((w, i) => { if (w.head !== i) kids[w.head].push(i); });
  const text = (i: number) => words[i].text;
  const kid = (i: number, ...deps: string[]) => kids[i].filter((k) => deps.includes(words[k].dep));
  /** the things named together: "the boy and the girl" */
  const all = (i: number): number[] => [i, ...kid(i, 'conj').filter((k) => !/^V/.test(words[k].tag)).flatMap(all)];
  const out: Role[] = [];
  const put = (kind: Role['kind'], head: number, i: number) => { for (const k of all(i)) if (!/^(who|whom|which|that|it|there)$/i.test(text(k))) out.push({ kind, head: text(head), word: text(k) }); };
  words.forEach((w, v) => {
    if (w.dep === 'poss' && w.head !== v) { put('of', w.head, v); return; }
    if (/^prep$/.test(w.dep) && w.text.toLowerCase() === 'of' && /^N/.test(words[w.head].tag)) { for (const k of kid(v, 'pobj')) put('of', w.head, k); return; }
    if (!/^(V|MD)/.test(w.tag) || /^aux/.test(w.dep)) return;
    // the noun a clause is about: "the boy who ran"
    const about = w.dep === 'relcl' || w.dep === 'acl' ? w.head : undefined;
    const passive = kid(v, 'auxpass').length > 0 || kid(v, 'nsubjpass').length > 0 || (w.dep === 'acl' && w.tag === 'VBN');
    let subjects = kid(v, 'nsubj', 'nsubjpass');
    // "ran and sang": the one subject of both
    for (let h = v; !subjects.length && words[h].dep === 'conj' && words[h].head !== h; ) { h = words[h].head; subjects = kid(h, 'nsubj', 'nsubjpass'); }
    const objects = kid(v, 'dobj');
    for (const s of subjects) put(passive ? 'object' : 'subject', v, s);
    for (const o of objects) put('object', v, o);
    for (const a of kid(v, 'agent')) for (const k of kid(a, 'pobj')) put('subject', v, k);
    for (const d of kid(v, 'dative')) { const p = kid(d, 'pobj'); if (p.length) p.forEach((k) => put('to', v, k)); else put('to', v, d); }
    for (const p of kid(v, 'prep')) if (/^to$/i.test(text(p))) kid(p, 'pobj').forEach((k) => put('to', v, k));
    for (const a of kid(v, 'attr', 'acomp', 'oprd')) for (const s of subjects) for (const k of all(a)) if (!/^(who|what)$/i.test(text(k))) out.push({ kind: 'said', head: text(s), word: text(k) });
    if (about !== undefined) {
      const rel = [...subjects, ...objects].find((k) => /^(who|whom|which|that)$/i.test(text(k)));
      if (!rel && !kid(v, 'prep').some((p) => !kids[p].length)) put(w.dep === 'acl' ? (passive ? 'object' : w.tag === 'VBG' ? 'subject' : 'of') : subjects.length ? 'object' : 'subject', v, about);
      else if (rel) put(objects.includes(rel) || passive || (subjects.length > 1 && subjects[0] === rel) ? 'object' : 'subject', v, about);
    }
  });
  return out;
}

const same = (a: string, b: string) => { const x = bases(a); return bases(b).some((y) => x.includes(y)); };

export interface RoleDifferences { lost: Role[]; added: Role[] }
/** what one sentence says of who does what and the other doesn't */
export function compareRoles(typed: Role[], back: Role[]): RoleDifferences {
  const left = [...back];
  const lost: Role[] = [];
  for (const r of typed) {
    const k = left.findIndex((x) => x.kind === r.kind && same(x.head, r.head) && same(x.word, r.word));
    if (k >= 0) left.splice(k, 1); else lost.push(r);
  }
  return { lost, added: left };
}

export const parseEnglish = (english: English, s: string): ParsedWord[] => {
  const p = tokenize(thanks(s).replace(/[’ʼ]/g, "'").replace(/[“”«»"‘]/g, ' ').replace(/\s+/g, ' ').trim());
  const words = p.length ? english.parseWords(p.map((x) => x.text), p.map((x) => x.space)) : [];
  splitOpening(words);
  return words;
};
export const sayRole = (r: Role): string => (r.kind === 'subject' ? `${r.word} → ${r.head}` : r.kind === 'object' ? `${r.head} → ${r.word}` : r.kind === 'said' ? `${r.head} = ${r.word}` : r.kind === 'to' ? `${r.head} → to ${r.word}` : `${r.head} of ${r.word}`);
