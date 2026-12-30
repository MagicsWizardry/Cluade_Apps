/**
 * Slips the parser makes again and again, put right in the tree before it is read. Each of them can be told from the
 * sentence itself: a verb with no subject right after a noun that something else has taken, a list read as "the boy,
 * a king", and so on. Nothing here depends on the language; the dictionary is asked only what kind a word is.
 */
import type { ParsedWord } from './model';
import { splitOpening } from './opening';

export interface Node extends ParsedWord { i: number; low: string; /** what is not so, in "a horse, not a house": the part it has */ role?: string }
export interface Ask {
  /** the dictionary has it as this */
  is(i: number, kind: 'noun' | 'verb' | 'adj'): boolean;
  /** a verb that takes no object */
  alone(i: number): boolean;
  /** a noun for a person, as far as is known */
  person(i: number): boolean | undefined;
  /** a verb for having somebody do something */
  orders(i: number): boolean;
  /** … that takes "to" and another verb: "need", "want" */
  takesTo(i: number): boolean;
  /** a past form of a verb that can do without an object: "formed", not "written" or "killed" */
  past(i: number): boolean;
  /** a past form that is a participle too: "sent" */
  done(i: number): boolean;
  /** … for saying something */
  says(i: number): boolean;
  /** … for being somewhere or getting there: "stood", "came" */
  stands(i: number): boolean;
}

const BE = /^(am|is|are|was|were)$/;
/** "than he is" after "is", and not after "found" or "was", where it says more */
const SAME = [/^(am|is|are)$/, /^(was|were)$/, /^(has|have)$/, /^had$/];
const WH = /^(who|whom|whose|which|that|where|when|what|why|how)$/;
const COMMA = /^[,;]$/;
const CC = /^(and|or|but|nor)$/;
/** "singing", not "sing" */
const ING = /[aeiouy].*ing$/;

export function mend(T: Node[], ask: Ask, question: boolean): void {
  const kids = (t: Node) => T.filter((k) => k.head === t.i && k !== t);
  const kid = (t: Node, re: RegExp) => kids(t).find((k) => re.test(k.dep));
  const punct = (t?: Node) => !t || !/[\p{L}\p{N}]/u.test(t.text);
  const left = (t: Node): number => Math.min(t.i, ...kids(t).filter((k) => !punct(k)).map(left));
  const right = (t: Node): number => Math.max(t.i, ...kids(t).filter((k) => !punct(k)).map(right));
  const under = (t: Node, up: Node): boolean => { for (let x = t; ; x = T[x.head]) { if (x === up) return true; if (x.head === x.i) return false; } };
  const hang = (k: Node, h: Node, dep: string) => { if (h !== k && under(h, k)) return false; k.head = h.i; k.dep = dep; return true; };
  /** the same, also when what it goes under hangs on it now */
  const hangOver = (k: Node, h: Node, dep: string) => { if (under(h, k)) { if (k.head === k.i) makeRoot(h, k); else { h.head = k.head; h.dep = k.dep; } } return hang(k, h, dep); };
  const isVerb = (t: Node) => /^(V|MD)/.test(t.tag);
  const finite = (t: Node) => /^(VBD|VBZ|VBP|MD)$/.test(t.tag) || kids(t).some((k) => /^aux/.test(k.dep) && k.low !== 'to' && !/^VB[GN]$/.test(k.tag));
  const isNoun = (t: Node) => /^(N|PRP$|DT|CD)/.test(t.tag);
  const hasTo = (t: Node) => kids(t).some((k) => k.low === 'to' && k.dep === 'aux');
  const subject = (t: Node) => kid(t, /^(nsubj|nsubjpass|expl|csubj)$/);
  const asks = (t: Node) => kids(t).some((k) => WH.test(k.low) || kids(k).some((x) => WH.test(x.low)));
  const det = (t: Node) => kids(t).some((k) => /^(det|poss|nummod)$/.test(k.dep));
  const verbOver = (t: Node): Node | undefined => { for (let x = T[t.head]; ; x = T[x.head]) { if (isVerb(x)) return x; if (x.head === x.i) return undefined; } };
  const makeRoot = (v: Node, old: Node) => { v.head = v.i; v.dep = 'ROOT'; for (const k of kids(old)) if (k !== v && k.dep === 'punct') k.head = v.i; };

  splitOpening(T);
  for (const t of T) {
    // "Does the boy sing?", with "the boy to sing" as what is done
    if (question && /^(do|does|did)$/.test(t.low) && t.head === t.i && !subject(t)) {
      const o = kid(t, /^(dobj|dative|attr)$/);
      const v = o && kids(o).find((k) => /^VBP?$/.test(k.tag) && !hasTo(k));
      if (o && v) { makeRoot(v, t); for (const k of kids(t)) if (k !== v) k.head = v.i; hang(o, v, 'nsubj'); hang(t, v, 'aux'); }
    }
    // "In which house …": "which" taken for the thing itself
    if (/^(which|what)$/.test(t.low) && t.dep === 'pobj' && T[t.i + 1] && /^N/.test(T[t.i + 1].tag) && T[t.i + 1].head === t.head) { const n = T[t.i + 1]; n.dep = 'pobj'; hang(t, n, 'det'); }
    // "Never had the boy sung"
    if (t.low === 'had' && !subject(t)) {
      const v = kids(t).find((k) => k.dep === 'ccomp' && /^VB[ND]$/.test(k.tag) && subject(k) && left(subject(k)!) === t.i + 1 && !kid(k, /^mark$/));
      if (v) { const { head, dep } = t; for (const k of kids(t)) if (k !== v) k.head = v.i; if (head === t.i) makeRoot(v, t); else { v.head = head; v.dep = dep; } v.tag = 'VBN'; hang(t, v, 'aux'); }
    }
    // "Who is the boy seeing?"
    if (/^aux/.test(t.dep)) for (const k of kids(t)) hang(k, T[t.head], WH.test(k.low) ? 'dobj' : k.dep);
    // "Never has the boy run"
    if (/^(has|have|had)$/.test(t.low) && t.dep === 'aux' && T[t.head].tag === 'VB') T[t.head].tag = 'VBN';
    // "Singing, the boy ran"
    if (ING.test(t.low) && t.dep === 'advcl' && !isVerb(t) && ask.is(t.i, 'verb')) t.tag = 'VBG';
    // "knows which boy came"
    if (/^(which|what)$/.test(t.low) && T[t.i + 1]?.head === t.head && T[t.i + 1].dep === t.dep && /^N/.test(T[t.i + 1].tag)) hang(t, T[t.i + 1], 'det');
    // "For the king is good"
    if (t.low === 'for' && t.i === 0 && t.dep === 'prep' && !question) {
      const v = T[t.head], o = kid(t, /^pobj$/);
      const start = isVerb(v) ? Math.min(v.i, ...kids(v).filter((k) => /^aux/.test(k.dep)).map((k) => k.i)) : -1;
      if (o && !subject(v) && finite(v) && right(o) === start - 1) { hang(o, v, 'nsubj'); t.dep = 'mark'; }
    }
    // "As soon as the boy ran, …"
    if (/^(soon|long|far)$/.test(t.low) && T[t.i - 1]?.low === 'as' && T[t.i + 1]?.low === 'as') {
      const a = T[t.i + 1], v = isVerb(T[a.head]) ? T[a.head] : undefined;
      const main = v && (verbOver(t) ?? T.find((x) => x.head === x.i && isVerb(x) && x !== v));
      if (v && main && main !== v && v.i > a.i && subject(v) && hangOver(v, main, 'advcl')) { a.low = `as ${t.low} as`; a.head = v.i; a.dep = 'mark'; for (const x of [T[t.i - 1], t]) { x.head = v.i; x.dep = 'punct'; } }
    }
    // "The king is good, the queen great"
    if (/^(acomp|attr|conj)$/.test(t.dep) && t.tag[0] === 'J' && COMMA.test(T[left(t) - 1]?.text ?? '')) {
      const n = kids(t).find((k) => /^(npadvmod|nsubj)$/.test(k.dep) && k.tag[0] === 'N' && det(k) && k.i === t.i - 1);
      const v = isVerb(T[t.head]) ? T[t.head] : verbOver(t);
      if (n && v && kids(v).some((k) => k !== t && /^(acomp|attr)$/.test(k.dep) && k.i < n.i)) { hang(t, v, 'conj'); n.dep = 'nsubj'; }
    }
    // "If he came then she sang"
    if (t.low === 'then' && t.dep === 'advmod' && T[t.head].dep === 'advcl' && t.i > t.head && left(T[T[t.head].head]) < t.head && subject(T[T[t.head].head]) && left(subject(T[T[t.head].head])!) === t.i + 1) hang(t, T[T[t.head].head], 'advmod');
    // "The boy's seen the girl": "has", when something was seen
    if (t.text === "'s" && t.dep === 'auxpass' && T[t.head].tag === 'VBN' && kid(T[t.head], /^dobj$/)) { t.dep = 'aux'; t.low = 'has'; for (const k of kids(T[t.head])) if (k.dep === 'nsubjpass') k.dep = 'nsubj'; }
    // "Is that boy your father?"
    if (/^(this|that|these|those)$/.test(t.low) && t.dep === 'nsubj' && T[t.head].i === t.i - 1 && T[t.i + 1]?.dep === 'attr' && T[t.i + 1].head === t.head && !det(T[t.i + 1]) && kids(T[t.head]).filter((k) => k.dep === 'attr').length > 1) { const n = T[t.i + 1]; n.dep = 'nsubj'; hang(t, n, 'det'); }
    // "I am but a boy"
    if (t.low === 'but' && kid(t, /^pobj$/) && T[t.head].i === t.i - 1 && /^(am|is|are|was|were)$/.test(T[t.head].low)) { hang(kid(t, /^pobj$/)!, T[t.head], 'attr'); t.dep = 'advmod'; }
  }

  for (const t of T) {
    // "to his left": what "his" stands before is a thing
    if (/^(my|your|his|its|our|their)$/.test(t.low) && /^nsubj/.test(t.dep) && isVerb(T[t.head]) && T[t.head].i === t.i + 1 && (ask.is(t.head, 'noun') || (/^(left|right)$/.test(T[t.head].low) && /^(to|on|at|from)$/.test(T[t.i - 1]?.low ?? '')))) { const n = T[t.head]; n.tag = 'NN'; t.dep = 'poss'; if (n.dep === 'pcomp') n.dep = 'pobj'; }
    // "This was but a gift"
    if (t.low === 'but' && t.dep === 'cc' && T[t.head].i === t.i - 1 && /^(am|is|are|was|were|be|been)$/.test(T[t.head].low) && kids(T[t.head]).some((k) => /^(attr|acomp)$/.test(k.dep) && left(k) === t.i + 1)) t.dep = 'advmod';
    // "The girl nodded, then turned away"
    if (/^(then|now)$/.test(t.low) && t.dep === 'advmod' && COMMA.test(T[t.i - 1]?.text ?? '') && t.i > t.head) {
      const v = T[t.i + 1];
      if (isVerb(v) && finite(v) && !subject(v) && v !== T[t.head] && under(v, T[t.head])) { t.head = v.i; if (/^(dep|ccomp|advcl|parataxis)$/.test(v.dep)) v.dep = 'conj'; }
    }
    // "Before him stood a man", "Behind the door stood the king"
    if (t.tag === 'IN' && t.dep === 'mark' && /^(before|behind|beside|above|below|under|after|over|beyond|around|near)$/.test(t.low)) {
      const v = T[t.head], s = subject(v), o = kid(v, /^(dobj|attr)$/);
      if (s && o && s.i < v.i && o.i > v.i && left(s) === t.i + 1 && right(s) === v.i - 1 && ask.stands(v.i) && (/^(him|me|them|us)$/.test(s.low) || v.head === v.i)) { t.dep = 'prep'; s.head = t.i; s.dep = 'pobj'; o.dep = 'nsubj'; }
    }
    // "On the table lay a letter", "Beside the bed was a table": what comes after is what lay there
    if (isVerb(t) && finite(t) && !/^aux/.test(t.dep) && !question && !subject(t) && ask.stands(t.i)) {
      const o = kid(t, /^(dobj|attr)$/), p = kids(t).filter((k) => /^prep$/.test(k.dep) && k.i < t.i && kid(k, /^pobj$/)).pop();
      if (o && p && right(p) === t.i - 1 && left(o) === t.i + 1 && !/^(and|or|but)$/.test(T[left(p) - 1]?.low ?? '') && !(t.dep === 'conj')) o.dep = 'nsubj';
    }
    // "The men sent to find him never returned"
    if (/^(him|them|me|us)$/.test(t.low) && t.dep === 'nsubj' && /^VB[DZ]$/.test(T[t.head].tag)) {
      const v = T[t.head], y = T[t.i - 1], m = T.find((x) => isVerb(x) && x !== v && subject(x) && subject(x)!.i < y.i && x.i <= y.i && under(y, x) && !kids(x).some((k) => /^aux/.test(k.dep)) && ask.done(x.i));
      if (isVerb(y) && m && !kid(y, /^dobj$/)) {
        const n = subject(m)!;
        hang(t, y, 'dobj');
        if (hangOver(v, m, 'ccomp')) { const { head, dep } = m; if (head === m.i) makeRoot(v, m); else { v.head = head; v.dep = dep; } n.head = v.i; n.dep = 'nsubj'; m.head = n.i; m.dep = 'acl'; m.tag = 'VBN'; }
      }
    }
    // "He needed to rest": what comes after "to" with nothing before it is what he does
    if (t.low === 'to' && t.dep === 'prep' && isVerb(T[t.head]) && ask.takesTo(t.head)) {
      const z = kid(t, /^pobj$/);
      if (z && z.i === t.i + 1 && z.tag === 'NN' && !det(z) && ask.is(z.i, 'verb')) { const v = T[t.head]; z.head = v.i; z.dep = 'xcomp'; z.tag = 'VB'; t.head = z.i; t.dep = 'aux'; }
    }
    // "All (that) he could do was …", "All the boy wanted was …"
    if (t.low === 'all' && t.i === 0 && t.dep !== 'nsubj') {
      const s = t.dep === 'predet' ? T[t.head] : T[t.i + 1];
      const v = s && /^nsubj/.test(s.dep) ? T[s.head] : undefined;
      const be = v && T.find((x) => /^(is|was)$/.test(x.low) && x.i > v.i && !subject(x) && !/^aux/.test(x.dep) && (x.head === v.i || v.head === x.i) && T.slice(v.i + 1, x.i).every((y) => under(y, v)));
      if (v && be) { if (v.head !== be.i) { if (v.head === v.i) makeRoot(be, v); else { be.head = v.head; be.dep = v.dep; } } t.head = be.i; t.dep = 'nsubj'; t.tag = 'DT'; v.head = t.i; v.dep = 'relcl'; }
    }
    // "Every time he came, she sang"
    if (t.low === 'time' && /^(npadvmod|dobj|nsubj|ROOT|dep)$/.test(t.dep) && /^(every|each)$/.test(T[t.i - 1]?.low ?? '') && T[t.i - 1].head === t.i) {
      const v = T.find((x) => isVerb(x) && x.i > t.i && subject(x) && left(subject(x)!) === t.i + 1 && !/^aux/.test(x.dep));
      const main = v && T.find((x) => x !== v && isVerb(x) && subject(x) && finite(x) && !/^aux/.test(x.dep) && (left(subject(x)!) > right(v) || right(subject(x)!) < t.i - 1 && x.i < t.i));
      if (v && main && hangOver(v, main, 'advcl')) { t.low = `${T[t.i - 1].low} time`; t.head = v.i; t.dep = 'mark'; T[t.i - 1].head = v.i; T[t.i - 1].dep = 'punct'; }
    }
    // "The king praised you two"
    if (t.tag === 'CD' && t.dep === 'dobj' && T[t.i - 1]?.low === 'you' && T[t.i - 1].head === t.head && !kids(t).length) t.dep = 'npadvmod';
    // "This time the boy waited"
    if (t.head === t.i && isNoun(t) && /^(this|that|one|next|last)$/.test(T[t.i - 1]?.low ?? '') && T[t.i - 1].head === t.i && /^(time|day|night|morning|evening|year|week|summer|winter)$/.test(t.low)) {
      const v = kid(t, /^relcl$/);
      if (v && isVerb(v) && finite(v) && subject(v) && left(subject(v)!) >= t.i + 1 && !kids(v).some((k) => WH.test(k.low)) && kids(t).every((k) => k === v || k.i < t.i || punct(k)) && T.slice(right(v) + 1).every(punct)) { makeRoot(v, t); t.head = v.i; t.dep = 'npadvmod'; }
    }
    // "Overhead hung a lamp"
    if (/^(overhead|outside|inside|nearby|above|below|there|here)$/.test(t.low) && t.i === 0 && /^nsubj/.test(t.dep) && isVerb(T[t.head]) && T[t.head].i === 1) {
      const o = kid(T[t.head], /^(dobj|attr)$/);
      if (o && left(o) === 2) { t.dep = 'advmod'; t.tag = 'RB'; o.dep = 'nsubj'; }
    }
    // "The song sounded sad", with "sounded" taken for a thing
    if (t.head === t.i && isNoun(t) && /ed$/.test(t.low) && ask.is(t.i, 'verb') && !ask.is(t.i, 'noun') && !subject(t)) {
      const s = kids(t).find((k) => k.i < t.i && isNoun(k) && right(k) === t.i - 1 && det(k));
      if (s) { t.tag = 'VBD'; s.dep = 'nsubj'; for (const k of kids(t)) if (k.i < s.i && k.dep === 'det') k.head = s.i; }
    }
    // "A cloud formed on the hill"
    if (t.head === t.i && isNoun(t) && T[T.length - 1]?.text === '.') {
      const v = kid(t, /^acl$/);
      if (v && /^VB[ND]$/.test(v.tag) && !kids(v).some((k) => /^(aux|agent|mark)/.test(k.dep)) && right(t) === v.i - 1 + (right(v) - v.i + 1) + (T[T.length - 1].head === t.i ? 1 : 0) && kids(t).every((k) => k === v || k.i < t.i || punct(k) || k.dep === 'prep') && !kid(v, /^(dobj|oprd|attr)$/) && ask.past(v.i)) { makeRoot(v, t); v.tag = 'VBD'; t.head = v.i; t.dep = 'nsubj'; }
    }
    // "The boy whom the girl said she loved": whom she loved, with "the girl said" beside it
    if (t.dep === 'relcl' && isVerb(t) && ask.says(t.i)) {
      const w = kid(t, /^ccomp$/);
      if (w && subject(w) && subject(t) && kids(w).some((k) => WH.test(k.low) && k.i < t.i) && kids(t).every((k) => k === w || k === subject(t) || punct(k))) { w.head = t.head; w.dep = 'relcl'; t.head = w.i; t.dep = 'listed'; }
    }
    // "She did not sing, nor did the boy"
    if (/^(do|does|did)$/.test(t.low) && t.dep === 'conj' && /^(nor|neither|so)$/.test(T[t.i - 1]?.low ?? '') && !subject(t)) { const o = kid(t, /^dobj$/); if (o && kids(t).every((k) => k === o || k.i < t.i || punct(k))) o.dep = 'nsubj'; }
    // "pushed the door open"
    if (t.tag === 'JJ' && !/^(much|enough)$/.test(t.low) && /^(advmod|advcl|ccomp|xcomp)$/.test(t.dep) && isVerb(T[t.head]) && !kids(t).some((k) => /^(mark|nsubj|aux)/.test(k.dep))) { const o = kid(T[t.head], /^dobj$/); if (o && right(o) === left(t) - 1) t.dep = 'oprd'; }
    // "He was old, not good", with "old" hung on "good"
    if (t.low === 'not' && COMMA.test(T[t.i - 1]?.text ?? '') && t.i >= 2) {
      const g = T[t.head], o = T[t.i - 2];
      if (g.i > t.i && /^(acomp|attr)$/.test(g.dep) && o.tag[0] === 'J' && o.head === g.i && T[g.head].i < o.i) { o.head = g.head; o.dep = 'acomp'; for (const k of kids(g)) if (k.i < o.i) k.head = o.i; }
    }
    // "hoping to find the queen and wanting to see her", with "wanting" hung on "find"
    if (t.dep === 'conj' && t.tag === 'VBG' && T[t.head].tag === 'VB' && T[T[t.head].head].tag === 'VBG' && /^(xcomp|advcl)$/.test(T[t.head].dep)) { const f = T[t.head]; const cc = kids(f).find((k) => k.dep === 'cc' && k.i < t.i); t.head = f.head; if (cc) cc.head = f.head; }
    // "a horse, not a house", "of the king, not of the queen", "The boy, not the girl, ran"
    if (t.low === 'not' && COMMA.test(T[t.i - 1]?.text ?? '')) {
      const end = T.slice(t.i + 1).find((x) => punct(x))?.i ?? T.length;
      const x = T.slice(t.i + 1, end).find((y) => (T[y.head].i <= t.i || T[y.head].i >= end) || y.head === y.i);
      const inside = T.slice(t.i + 1, end);
      if (x && inside.length && !inside.some((y) => isVerb(y) || y.dep === 'mark') && /^(N|PRP|IN|TO|J|CD)/.test(x.tag)) {
        let h = x.head === t.i ? T[t.head] : T[x.head];
        const beside = h;
        while (!isVerb(h) && h.head !== h.i && !/^(relcl|acl|advcl|ccomp)$/.test(h.dep)) h = T[h.head];
        if (isVerb(h) && h !== x) {
          const before = T[t.i - 2];
          let role = 'none';
          if (kids(h).some((k) => k.low === 'to' && k.dep === 'aux')) role = 'none';
          // "not for the king but for the girl": the two of them, as in "not the king but the girl"
          else if (inside.some((y) => y.low === 'but')) role = /^(IN|TO)$/.test(x.tag) ? 'pair' : 'none';
          else if (/^(IN|TO)$/.test(x.tag)) role = beside === h || (beside.dep === 'prep' && beside.head === h.i) || kids(h).some((k) => k.dep === 'prep' && k.i < t.i && k.low === x.low) ? 'prep' : 'none';
          else {
            // (beside whichever ends just before it)
            const y = beside !== h ? beside : T.slice(0, t.i).reverse().find((k) => !punct(k) && right(k) >= before.i && (isNoun(k) || k.tag[0] === 'J'));
            if (y) role = /^nsubj/.test(y.dep) ? 'subject' : /^(dobj|attr|acomp)$/.test(y.dep) && y.head === h.i ? 'object' : y.dep === 'pobj' && T[y.head].head === h.i && T[y.head].dep === 'prep' ? T[y.head].low : 'none';
          }
          x.head = h.i; x.dep = 'contrast'; x.role = role;
          t.head = x.i; t.dep = 'dep';
        }
      }
    }
    // "both afraid and angry"
    if (/^(both|either|neither)$/.test(t.low) && t.dep !== 'preconj') { const a = T[t.i + 1]; if (a?.tag[0] === 'J' && /^(acomp|attr)$/.test(a.dep) && kids(a).some((k) => k.dep === 'conj')) hang(t, a, 'preconj'); }
    // "The tired, hungry soldiers"
    if (t.tag[0] === 'J' && isVerb(T[t.head]) && t.dep === 'amod' && det(t) && COMMA.test(T[t.i + 1]?.text ?? '')) {
      const n = T.slice(t.i + 2).find((x) => isNoun(x));
      if (n && !det(n) && left(n) === t.i + 2 && T.slice(t.i + 2, n.i).every((x) => x.tag[0] === 'J' || punct(x) || CC.test(x.low))) { for (const k of kids(t)) if (k.i < t.i) k.head = n.i; hang(t, n, 'amod'); }
    }
    // "The man was old, his hair white, his hands thin": the last of them taken for the whole
    if (t.head === t.i && t.tag[0] === 'J') {
      const v = kids(t).find((k) => k.dep === 'ccomp' && isVerb(k) && subject(k)), s = subject(t);
      if (v && s && s.i > v.i && COMMA.test(T[left(s) - 1]?.text ?? '') && kids(t).every((k) => k === v || k === s || punct(k))) { makeRoot(v, t); t.head = v.i; t.dep = 'advcl'; }
    }
    // "let the sword fall", read as "the sword-fall"
    if (/^(let|lets|letting)$/.test(t.low) && isVerb(t)) {
      const z = kids(t).find((k) => /^(dobj|ccomp)$/.test(k.dep) && k.tag === 'NN' && ask.is(k.i, 'verb'));
      const n = z && kids(z).find((k) => k.dep === 'compound' && k.i === z.i - 1);
      if (z && n) { for (const k of kids(z)) if (k.i < n.i) k.head = n.i; z.tag = 'VB'; z.dep = 'ccomp'; n.dep = 'nsubj'; }
    }
  }
  // "Tired and cold, the boy went home", "Afraid of the dark, the boy ran": said of whoever comes next
  {
    const t = T.find((x) => !punct(x) && !CC.test(x.low) && ask.is(x.i, 'adj') && !isVerb(x) && !/^(det|poss|amod|compound|nummod|advmod)$/.test(x.dep) && !ask.is(x.i, 'noun') && !/^(CD|DT|PDT|IN)$/.test(x.tag) && !/^(all|both|many|few|some|any|other|such|last|first|next|one|two|three)$/.test(x.low) && (x.i === 0 || (x.i === 1 && /^RB/.test(T[0].tag) && !/^(not|never)$/.test(T[0].low))));
    const comma = t && T.find((x) => COMMA.test(x.text) && x.i > t.i);
    const v = comma && T.find((x) => isVerb(x) && x.i > comma.i && !/^aux/.test(x.dep) && subject(x) && left(subject(x)!) === comma.i + 1);
    if (t && comma && v && !T.slice(0, comma.i).some((x) => isVerb(x) && !/^VB[GN]$/.test(x.tag) || /^(PRP|DT)$/.test(x.tag) && x.i < t.i)) {
      const second = T[t.i + 1]?.low === 'and' && T[t.i + 2] && ask.is(t.i + 2, 'adj') && t.i + 3 === comma.i ? T[t.i + 2] : undefined;
      if (hangOver(t, v, 'advcl')) {
        t.tag = 'JJ';
        if (second && (under(second, t) || hangOver(second, t, 'conj'))) { second.head = t.i; second.dep = 'conj'; second.tag = 'JJ'; T[t.i + 1].head = t.i; T[t.i + 1].dep = 'cc'; }
      }
    }
  }

  // "The king, said the boy, comes"
  for (const v of T) {
    if (!isVerb(v) || !ask.says(v.i) || !COMMA.test(T[v.i - 1]?.text ?? '')) continue;
    const s = T.find((x) => isNoun(x) && x.i > v.i && left(x) === v.i + 1 && !under(v, x) && COMMA.test(T[right(x) + 1]?.text ?? ''));
    const n = T.find((x) => isNoun(x) && right(x) === v.i - 2 && /^nsubj/.test(x.dep));
    const z = s && T.find((x) => isVerb(x) && finite(x) && !/^aux/.test(x.dep) && x.i > right(s) && (!subject(x) || subject(x) === n || subject(x) === s));
    if (!s || !n || !z || z === v) continue;
    if (!hangOver(z, v, 'ROOT') && z.head !== z.i) continue;
    makeRoot(z, v);
    hang(n, z, 'nsubj');
    s.head = v.i; s.dep = 'nsubj';
    v.head = z.i; v.dep = 'parataxis';
  }
  // "The girl sings", read as "the girl (who) sings"; "The boy's good"
  for (const t of T) {
    if (t.head !== t.i || isVerb(t)) continue;
    const v = isNoun(t) ? kids(t).find((k) => /^(relcl|acl)$/.test(k.dep) && /^VB[DZP]$/.test(k.tag) && !subject(k) && !kids(k).some((x) => WH.test(x.low)) && !kids(k).some((x) => kids(x).some((y) => WH.test(y.low))) && k.i > t.i && !COMMA.test(T[k.i - 1]?.text ?? '')) : undefined;
    // "… and the king sings", in two pieces
    const next = isNoun(t) ? T[right(t) + 1] : undefined;
    if (next && next.head === next.i && isVerb(next) && finite(next) && !subject(next)) {
      hang(t, next, 'nsubj');
      const cc = T[left(t) - 1];
      const before = T.find((x) => x.i < t.i && x.head === x.i && isVerb(x));
      if (cc?.dep === 'cc' && before) { hang(next, before, 'conj'); cc.head = before.i; }
      continue;
    }
    if (v && T.every((x) => x === v || !finite(x) || !isVerb(x) || !/^(ROOT|ccomp|conj)$/.test(x.dep))) { makeRoot(v, t); hang(t, v, 'nsubj'); continue; }
    const s = T[t.i - 1];
    if (s?.tag === 'POS' && s.low === "'s" && T[s.head].dep === 'poss' && T[s.head].head === t.i && ask.is(t.i, 'adj') && !ask.is(t.i, 'noun') && punct(T[t.i + 1]) && !T.some((x) => isVerb(x))) { const n = T[s.head]; s.tag = 'VBZ'; s.low = 'is'; makeRoot(s, t); n.head = s.i; n.dep = 'nsubj'; t.head = s.i; t.dep = 'acomp'; t.tag = 'JJ'; }
  }
  for (const t of T) {
    // "The boy's run", "He's run": "has"
    if (t.low === "'s" && t.tag === 'POS' && /^nsubj/.test(T[t.head].dep) && T[t.head].i === t.i - 1) { const v = T[T[t.head].head]; if (/^VB[NDG]$/.test(v.tag) && !kids(v).some((k) => /^aux/.test(k.dep))) { const done = v.tag === 'VBN' && !ask.alone(v.i) && ask.is(v.i, 'verb') && !kid(v, /^(dobj|ccomp|xcomp)$/); t.low = v.tag === 'VBG' || done ? 'is' : 'has'; t.tag = 'VBZ'; t.dep = done ? 'auxpass' : 'aux'; t.head = v.i; if (v.tag === 'VBD') v.tag = 'VBN'; } }
    if (t.text === "'s" && t.low === 'is' && t.dep === 'auxpass' && ask.alone(t.head)) { t.low = 'has'; t.dep = 'aux'; for (const k of kids(T[t.head])) if (k.dep === 'nsubjpass') k.dep = 'nsubj'; }
    // "The boy can run, the girl sing"
    if (t.dep === 'ccomp' && t.i < t.head && T[t.head].head === t.head && T[t.head].tag === 'VBP' && kids(t).some((k) => k.tag === 'MD') && subject(t) && COMMA.test(T[right(t) + 1]?.text ?? '')) { const v = T[t.head], s = subject(v); if (s && /^NNP?$/.test(s.tag) && !kids(s).some((k) => k.dep === 'conj') && left(s) === right(t) + 2) { makeRoot(t, v); v.head = t.i; v.dep = 'conj'; } }
    // "Neither the boy runs nor the mother sings"
    if (/^(neither|either|both)$/.test(t.low) && t.dep !== 'preconj') { const n = T[t.head]; const v = T[n.head]; if (/^nsubj/.test(n.dep) && kids(n).some((k) => k !== t && k.dep === 'det') && isVerb(v) && kids(v).some((k) => k.dep === 'conj' && subject(k))) hang(t, v, 'preconj'); }
    // "No matter how he runs, …"
    if (t.low === 'no' && T[t.i + 1]?.low === 'matter' && WH.test(T[t.i + 2]?.low ?? '')) {
      const m = T[t.i + 1], w = T[t.i + 2], v = verbOver(w);
      const main = T.find((x) => isVerb(x) && x !== v && x.i > (v?.i ?? 0) && subject(x) && finite(x) && !/^aux/.test(x.dep));
      if (v && main && v.i > w.i && hangOver(v, main, 'advcl')) { w.low = `no matter ${w.low}`; w.head = v.i; w.dep = 'mark'; for (const x of [t, m]) { x.head = v.i; x.dep = 'punct'; } }
    }
    // "They were both good men"
    if (/^(both|all)$/.test(t.low) && t.dep === 'dep' && /^(am|is|are|was|were)$/.test(T[t.head].low)) { const n = kids(T[t.head]).find((k) => k.dep === 'attr' && left(k) === t.i + 1); if (n) hang(t, n, 'det'); }
    // "gave the boy a sword and the girl a book"
    if (t.dep === 'dobj' && isVerb(T[t.head])) {
      const g = T[left(t) - 1];
      const o = g && isNoun(g) && /^(conj|appos)$/.test(g.dep) ? T[g.head] : undefined;
      if (o && o.dep === 'dobj' && o.head === t.head && kids(T[t.head]).some((k) => k.dep === 'dative' && k.i < o.i)) {
        const b = T[left(g) - 1];
        g.head = t.head; g.dep = 'more';
        t.head = g.i; t.dep = 'its';
        if (b && CC.test(b.low)) { b.head = g.i; b.dep = 'cc'; }
      }
    }
    // "sings the boy the book"
    if (t.dep === 'appos' && T[t.head].dep === 'dative' && det(t) && T[left(t) - 1] === T[t.head]) hang(t, T[T[t.head].head], 'dobj');
    // "The boy runs to the house and the girl to the river": the same small word, with somebody else before it
    if (isNoun(t) && /^(conj|appos|dep|dobj|nsubj)$/.test(t.dep) && T[t.i + 1]?.tag === 'IN' || isNoun(t) && /^(conj|appos)$/.test(t.dep) && T[t.i + 1]?.tag === 'TO') {
      const b = T[left(t) - 1], p = T[t.i + 1], v = verbOver(t);
      const o = kid(p, /^pobj$/);
      if (!b || !(CC.test(b.low) || COMMA.test(b.text)) || !v || !subject(v) || !o || v.i > t.i || subject(v) === t || !kids(v).some((q) => q.low === p.low && q.i < b.i && q.i > v.i && kid(q, /^pobj$/)) || kids(v).some((x) => /^(dobj|dative)$/.test(x.dep) && x.i < b.i)) continue;
      const end = T[right(o) + 1];
      if (!punct(end) && !CC.test(end.low)) continue;
      t.head = v.i; t.dep = 'half';
      p.head = t.i; p.dep = 'its';
      if (CC.test(b.low)) { b.head = t.i; b.dep = 'cc'; }
    }
  }

  // the joining word hangs on what the last thing is joined to: "neither the boy who sings nor the girl", not "sings nor"
  for (const k of T) {
    const b = T[left(k) - 1];
    if (!b || !CC.test(b.low) || b.dep !== 'cc' || k.head === k.i) continue;
    if (k.dep === 'conj' && b.head !== k.head && (under(T[b.head], T[k.head]) && b.i > k.head)) b.head = k.head;
    // "both the house of the boy and the girl are good", with two subjects
    if (/^nsubj/.test(k.dep)) { const a = T.find((x) => x.i < k.i && x.head === k.head && x.dep === k.dep && right(x) === b.i - (b.head === x.i ? 0 : 1) || (x.i < k.i && x.head === k.head && x.dep === k.dep && b.head === x.i)); if (a && !WH.test(a.low) && !WH.test(k.low)) { hang(k, a, 'conj'); b.head = a.i; } }
  }

  for (const k of T) {
    // "is good and sings", "would run to the house and sing": what is joined is the verb
    if (k.dep === 'conj' && !isVerb(T[k.head])) {
      const only = ask.is(k.i, 'verb') && !ask.is(k.i, 'noun') && !ask.is(k.i, 'adj');
      const v = verbOver(k), cc = T[left(k) - 1];
      if (v && cc?.dep === 'cc' && (/^VB[DZP]?$/.test(k.tag) || (only && !isVerb(k))) && !ING.test(k.low) && ask.is(k.i, 'verb') && !det(k)) {
        if (!isVerb(k)) k.tag = /s$/.test(k.low) ? 'VBZ' : /ed$/.test(k.low) ? 'VBD' : finite(v) && !kids(v).some((x) => /^aux/.test(x.dep)) ? 'VBP' : 'VB';
        hang(k, v, 'conj');
        cc.head = v.i;
      }
    }
    // "holding his sword and singing"
    const o = T[k.head];
    if (k.dep === 'conj' && ING.test(k.low) && ask.is(k.i, 'verb') && !ask.is(k.i, 'noun') && !det(k) && isNoun(o) && T[o.head].tag === 'VBG' && o.dep === 'dobj') { const cc = T[left(k) - 1]; hang(k, T[o.head], 'conj'); k.tag = 'VBG'; if (cc?.dep === 'cc') cc.head = o.head; }
    // "was good and a king"
    if (k.dep === 'conj' && isNoun(k) && det(k) && o.dep === 'acomp' && o.tag === 'JJ' && isVerb(T[o.head])) { const cc = kids(o).find((x) => x.dep === 'cc' && x.i < k.i); hang(k, T[o.head], 'conj'); if (cc) cc.head = o.head; }
    // "In the city and in the house"
    if (k.dep === 'prep' && CC.test(T[k.i - 1]?.low ?? '')) { const a = T.find((x) => x !== k && x.dep === 'prep' && x.head === k.head && x.i < k.i && (right(x) === k.i - 2 || T[k.i - 1].head === x.i) && x.tag === k.tag); if (a) { hang(k, a, 'conj'); hang(T[k.i - 1], a, 'cc'); } }
    // "The mother, having been praised, runs"
    if (isNoun(k) && /^nsubj/.test(k.dep) && /^VB[GN]$/.test(o.tag) && /^(ccomp|advcl|csubj)$/.test(o.dep) && COMMA.test(T[k.i + 1]?.text ?? '') && T[k.i + 2]?.low === 'having' && isVerb(T[o.head]) && !subject(T[o.head])) { const v = T[o.head]; hang(k, v, 'nsubj'); hang(o, k, 'acl'); }
    // "more swords than the king has"
    if (k.low === 'than' && /^(mark|prep|advmod)$/.test(k.dep)) {
      const v = T.find((x) => x.i > k.i && /^(do|does|did|has|have|had|is|are|was|were)$/.test(x.low) && subject(x) && left(subject(x)!) === k.i + 1 && right(subject(x)!) === x.i - 1 && punct(T[x.i + 1]) && !kids(x).some((y) => !punct(y) && y !== k && y !== subject(x)));
      const over = v && verbOver(v);
      if (v && over) { const n = subject(v)!; const up = T[v.head]; v.dep = /^d/.test(v.low) || [over, ...kids(over)].some((x) => SAME.some((g) => g.test(x.low) && g.test(v.low))) ? 'echo' : 'listed'; v.head = over.i; k.head = isVerb(up) || !/^J/.test(up.tag) ? over.i : up.i; k.dep = 'prep'; hang(n, k, 'pobj'); }
    }
  }

  // "The boy who was running sings", "The mother who sings runs": the last word of it, taken for a thing
  for (const t of T) {
    if (t.head !== t.i || isVerb(t) || !isNoun(t)) continue;
    const r = T.find((x) => x.dep === 'relcl' && under(x, t) && isVerb(x));
    if (!r) continue;
    const z = T.filter((x) => x !== r && under(x, r) && !punct(x)).pop();
    if (!z || isVerb(z) || !ask.is(z.i, 'verb') || ask.is(z.i, 'noun') || ING.test(z.low) || det(z) || CC.test(T[z.i - 1].low)) continue;
    for (const k of kids(z)) if (/^(am|is|are|was|were)$/.test(r.low)) { if (k.tag === 'VBG' && k.i < z.i) { const { head } = r; for (const x of kids(r)) if (x !== z) x.head = k.i; k.head = head; k.dep = 'relcl'; r.head = k.i; r.dep = 'aux'; } else if (k.i < z.i) { k.head = r.i; k.dep = k.tag[0] === 'J' ? 'acomp' : 'attr'; } } else if (k.tag === 'JJ' && k.dep === 'amod' && k.i < z.i) { k.head = r.i; k.dep = 'acomp'; }
    z.tag = /s$/.test(z.low) ? 'VBZ' : 'VBP';
    makeRoot(z, t);
    hang(t, z, 'nsubj');
  }

  // "After helping the girl the boy ran", read as "the girl (whom) the boy ran"
  for (const r of T) {
    if (r.head !== r.i || isVerb(r) || !/^(IN|TO)$/.test(r.tag)) continue;
    const v = T.find((x) => x.dep === 'relcl' && under(x, r) && finite(x) && subject(x) && !asks(x));
    if (v) { makeRoot(v, r); hang(r, v, 'prep'); }
  }

  for (const v of T) {
    // a verb with nobody to do it, right after a noun that belongs to another verb: "When she saw the river the boy sang"
    if (!isVerb(v) || !finite(v) || kid(v, /^(expl|csubj)$/) || /^aux/.test(v.dep)) continue;
    const own = subject(v);
    let from = v.i;
    for (const k of kids(v).filter((x) => /^(aux|auxpass|neg|advmod)$/.test(x.dep) && x.i < v.i).sort((a, b) => b.i - a.i)) if (k.i === from - 1) from = k.i;
    const near = T.filter((n) => isNoun(n) && n.i < from && (right(n) === from - 1 || (!own && n.dep === 'appos' && right(n) === from - 2 && COMMA.test(T[from - 1].text) && kids(n).some((k) => k.dep === 'relcl'))) && !under(v, n)).sort((a, b) => left(a) - left(b)).find((n) => /^(dobj|conj|attr|appos|dep)$/.test(n.dep));
    // "ran without the girl and the river went cold": the second of two, with a verb after it that has nobody
    if (!own) {
      const n = T.find((x) => isNoun(x) && x.dep === 'conj' && x.i < from && right(x) === from - 1 && !under(v, x) && CC.test(T[left(x) - 1]?.low ?? ''));
      const over = n && verbOver(n);
      const s = over && subject(over);
      if (n && over && over !== v && s && s !== n && !under(n, s) && over.i < n.i && (v.tag !== 'VBP' || /S$/.test(n.tag)) && !CC.test(T[from - 1].low)) {
        const cc = T[left(n) - 1];
        if (hang(n, v, 'nsubj')) { if (under(v, over) || v.head === v.i) { if (v.dep !== 'conj' || v.head !== over.i) { v.head = over.i; v.dep = 'conj'; } } cc.head = over.i; cc.dep = 'cc'; continue; }
      }
    }
    if (!near || CC.test(T[left(near) - 1]?.low ?? '')) continue;
    const y = verbOver(near);
    if (!y || y === v) continue;
    const spare = near.dep !== 'dobj' || ask.alone(y.i) || kids(y).some((k) => k !== near && k.dep === 'dobj' && k.i !== near.i) || asks(y);
    if (!spare) continue;
    if (!own) { if (v.dep === 'ROOT' || v.dep === 'ccomp') hang(near, v, 'nsubj'); continue; }
    // "In the forest which the boy saw the girl sings": and what was its subject has a word before it that says where
    const p = kids(own).find((k) => k.tag === 'IN' && k.i === left(own));
    if (p) { hang(near, v, 'nsubj'); hang(p, v, 'prep'); own.head = p.i; own.dep = 'pobj'; }
  }

  // "… and with a friend he could run", "… and under the house the boy sings": the place goes with what follows
  for (const p of T) {
    if (p.tag !== 'IN' || !/^(conj|prep)$/.test(p.dep) || !CC.test(T[p.i - 1]?.low ?? '')) continue;
    const o = kid(p, /^pobj$/);
    if (!o) continue;
    const main = verbOver(p);
    const v = kids(o).find((k) => k.dep === 'relcl' && !asks(k) && subject(k) && left(subject(k)!) > o.i);
    if (v && main && ask.alone(v.i) && !kid(v, /^prep$/)) { hang(v, main, 'conj'); hang(p, v, 'prep'); hang(T[p.i - 1], main, 'cc'); continue; }
    const next = p.dep === 'conj' ? T.find((x) => isVerb(x) && x !== main && subject(x) && left(subject(x)!) === right(p) + 1) : undefined;
    if (next) hang(p, next, 'prep');
  }

  for (const k of T) {
    if (k.dep !== 'appos' && !(k.dep === 'conj' && k.tag[0] === 'N')) continue;
    const t = T[k.head];
    if (!isNoun(t) || !isNoun(k)) continue;
    const two = kids(k).some((x) => x.dep === 'appos' && isNoun(x) && det(x) && T[left(x) - 1] === k);
    const v = k.dep !== 'appos' ? undefined : t.dep === 'dobj' && two && subject(T[t.head]) ? T[t.head] : T.find((x) => isVerb(x) && x.i > t.i && x.i < k.i && t.head === x.i && /^nsubj/.test(t.dep));
    if (v) {
      // "The king sees the enemies, the cities, the mountains"; "The boy sees the city, the king the mountain"
      const chain: Node[] = [];
      const walk = (n: Node) => { chain.push(n); for (const x of kids(n)) if (/^(appos|conj)$/.test(x.dep) && isNoun(x)) walk(x); };
      walk(k);
      chain.sort((a, b) => a.i - b.i);
      const o = kids(v).filter((x) => x.dep === 'dobj' && x.i < k.i).pop();
      const parts: Node[][] = [];
      for (const n of chain) { const b = T[left(n) - 1]; if (!parts.length || COMMA.test(b?.text ?? '') || CC.test(b?.low ?? '')) parts.push([n]); else parts[parts.length - 1].push(n); }
      if (parts.every((x) => x.length === 1)) { if (o) for (const [n] of parts) { const b = T[left(n) - 1]; hang(n, o, 'conj'); if (CC.test(b?.low ?? '')) hang(b, o, 'cc'); } }
      else if (parts[0].length === 2 && parts.slice(1).every((x) => x.length === 1)) {
        // "…, the king the city and the mountain"
        const [[a, b], ...more] = parts;
        hang(a, v, 'half');
        hang(b, a, 'its');
        for (const [n] of more) { const cc = T[left(n) - 1]; hang(n, b, 'conj'); if (CC.test(cc?.low ?? '')) hang(cc, b, 'cc'); }
      } else if (parts.every((x) => x.length === 2)) for (const [a, b] of parts) { const c = T[left(a) - 1]; hang(a, v, 'half'); hang(b, a, 'its'); if (CC.test(c?.low ?? '')) hang(c, a, 'cc'); }
      continue;
    }
    // "the boy, the mother and the father": three of them, not a boy who is the mother
    if (k.dep === 'appos' && det(k) === det(t) && !kids(k).some((x) => x.dep === 'prep' && x.i < (kid(k, /^conj$/)?.i ?? 0))) {
      const more = kids(k).filter((x) => x.dep === 'conj' && isNoun(x) && det(x) === det(k));
      const cc = kid(k, /^cc$/);
      if (more.length && cc && COMMA.test(T[left(k) - 1]?.text ?? '')) { k.dep = 'conj'; for (const x of [...more, cc]) x.head = t.i; }
    }
    // "the house of the boy and the mother": his and hers, unless "both" or the verb says otherwise
    if (k.dep === 'conj' && !kids(t).some((x) => x.dep === 'preconj')) {
      const of = kids(t).find((x) => x.low === 'of' && x.i > t.i && x.i < k.i);
      const o = of && kid(of, /^pobj$/);
      const over = T[t.head];
      const many = /^nsubj/.test(t.dep) && !/^NNP?S$/.test(t.tag) && (/^VBP$/.test(over.tag) || kids(over).some((x) => /^(are|were|have)$/.test(x.low)) || /^(are|were)$/.test(over.low));
      if (o && !many && det(o) === det(k) && right(o) < k.i && !kids(k).some((x) => x.dep === 'prep')) { const cc = kids(t).find((x) => x.dep === 'cc' && x.i > o.i && x.i < k.i); hang(k, o, 'conj'); if (cc) hang(cc, o, 'cc'); }
    }
  }

  // "ordered the first army to stand", read as "the army that should stand"
  for (const z of T) {
    const o = T[z.head];
    if (/^(relcl|acl)$/.test(z.dep) && hasTo(z) && !subject(z) && o.dep === 'dobj' && ask.orders(o.head)) hang(z, T[o.head], 'xcomp');
  }
  // "ordered the boy to stand, the girl to run and the king to see the house"
  for (const v of T) {
    const first = isVerb(v) ? kids(v).find((k) => k.dep === 'xcomp' && hasTo(k)) : undefined;
    if (!first || !kids(v).some((k) => k.dep === 'dobj' && k.i < first.i)) continue;
    const verbs = T.filter((x) => x.i > first.i && isVerb(x) && hasTo(x) && /^(relcl|acl|conj|xcomp|advcl|ROOT|dep)$/.test(x.dep) && x !== first);
    const thing = (x: Node) => isNoun(x) || (/^J/.test(x.tag) && det(x));
    for (const z of verbs) {
      const to = kids(z).find((k) => k.low === 'to' && k.dep === 'aux')!;
      const n = T.find((x) => thing(x) && x.i > first.i && x.i === to.i - 1 && /^(dobj|conj|ROOT|appos|dep)$/.test(x.dep));
      const b = n && T[left(n) - 1];
      if (!n || !b || !(COMMA.test(b.text) || CC.test(b.low)) || under(v, z)) continue;
      z.head = v.i; z.dep = 'half';
      n.head = z.i; n.dep = 'nsubj';
      if (CC.test(b.low)) { b.head = z.i; b.dep = 'cc'; }
    }
  }

  for (const v of T) {
    if (v.dep !== 'relcl') continue;
    const t = T[v.head];
    const wh = kids(v).concat(kids(v).flatMap(kids)).find((k) => /^(who|whom|which)$/.test(k.low) && k.i < v.i);
    if (!wh || isVerb(t)) continue;
    const over = verbOver(t);
    // "The boy came, which was good": that he came
    if (wh.low === 'which' && COMMA.test(T[wh.i - 1]?.text ?? '') && over && over.i > t.i && over.i < wh.i) { hang(v, over, 'relcl'); continue; }
    // "the sword of the king whom they killed"
    const near = T.find((n) => n.i === wh.i - 1 && n.dep === 'pobj' && under(n, t) && /^N/.test(n.tag));
    if (near && /^whom?$/.test(wh.low) && ask.person(near.i) && !ask.person(t.i)) hang(v, near, 'relcl');
  }

  // "sings as well as the girl", right after its verb and with nothing more to be listed: how well, not "and the girl"
  for (const t of T) {
    if (t.dep !== 'conj' || !isNoun(t) || !isVerb(T[t.head])) continue;
    const v = T[t.head], as = kids(v).find((k) => k.dep === 'cc' && k.low === 'as' && k.i > v.i && k.i < t.i);
    if (!as || as.i !== v.i + 3 || T[v.i + 1].low !== 'as' || T[v.i + 2].low !== 'well') continue;
    hang(T[v.i + 2], v, 'advmod'); hang(T[v.i + 1], T[v.i + 2], 'advmod'); hang(as, T[v.i + 2], 'prep'); hang(t, as, 'pobj');
    as.tag = 'IN';
  }

  // "praised the girl like a king running to the house": whoever is named last is running
  for (const x of T) {
    if (x.tag !== 'VBG' || !/^(acl|advcl)$/.test(x.dep) || kids(x).some((k) => k.i < x.i)) continue;
    const n = T[x.i - 1], p = n && T[n.head];
    if (n && n.dep === 'pobj' && isNoun(n) && !COMMA.test(n.text) && p.low === 'like' && x.head !== n.i) hang(x, n, 'acl');
  }

  // "ran like the god runs", read as "ran like the god"; "like a lion fights", as "like a lion fight"
  for (const p of T) {
    if (!/^(like|as)$/.test(p.low) || p.dep !== 'prep' || !isVerb(T[p.head])) continue;
    const v = T[p.head];
    let n = kid(p, /^pobj$/), x = n && T[right(n) + 1];
    if (n && n.tag === 'NNS' && kids(n).some((k) => /^an?$/.test(k.low)) && ask.is(n.i, 'verb') && T[n.i - 1]?.dep === 'compound') {
      // (the verb stood for the noun)
      x = n; n = T[x.i - 1];
      for (const k of kids(x)) if (k !== n && k.i < x.i) k.head = n.i;
      x.tag = 'VBZ';
    }
    if (!n || !x || p.i > n.i || !isVerb(x) || !finite(x) || subject(x) || hasTo(x) || asks(x) || (x !== T[p.head] && x.head !== v.i && x.head !== n.i && x.head !== p.i) || kids(x).some((k) => k.i < x!.i && k !== n && CC.test(k.low))) continue;
    x.head = v.i; x.dep = 'advcl';
    p.head = x.i; p.dep = 'mark';
    n.head = x.i; n.dep = 'nsubj';
  }

  // "The boys both ran", "the girls are all good"
  for (const k of T) {
    if (!/^(both|all)$/.test(k.low) || !/^(appos|dep|advmod|det|predet)$/.test(k.dep) || (k.dep === 'det' && T[k.head].dep === 'attr')) continue;
    const next = T[k.i + 1];
    if (next && (/^(DT|PRP|N|IN|CD|W)/.test(next.tag) || (next.tag[0] === 'J' && !/^(am|is|are|was|were|be|been)$/.test(T[k.i - 1]?.low ?? '')))) continue;
    if (k.i === 0 || !(T[k.i - 1] && (isNoun(T[k.i - 1]) || /^(are|were|have|had)$/.test(T[k.i - 1].low)))) continue;
    const v = isVerb(T[k.head]) ? T[k.head] : verbOver(k);
    if (v && subject(v) && subject(v)!.i < k.i) hang(k, v, 'float');
  }
}
