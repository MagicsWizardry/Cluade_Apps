/**
 * A small English generator for the sentence-pair builder. It only has to
 * turn glosses ("see", "river") into plain, correct English: plurals, verb
 * agreement and tense, articles, questions, commands and negation.
 */
import { englishIng, englishPast, englishPastParticiple, englishPlural, englishThird, IRREGULAR_PLURALS, IRREGULAR_VERBS } from './englishforms';
import type { Bundle, LanguageDoc } from './types';

export interface ValueMeaning {
  plural?: boolean;
  tense?: 'past' | 'present' | 'future';
  person?: 1 | 2 | 3;
}

/** What each category value means for English, read from its abbreviation or name. */
export function valueMeanings(lang: LanguageDoc): Map<string, ValueMeaning> {
  const out = new Map<string, ValueMeaning>();
  for (const c of lang.grammar.categories)
    for (const v of c.values) {
      const a = v.abbr.toUpperCase();
      const n = v.name.toLowerCase();
      const m: ValueMeaning = {};
      if (a === 'PL' || n.startsWith('plural')) m.plural = true;
      if (a === 'SG' || n.startsWith('singular')) m.plural = false;
      if (['PST', 'PAST', 'PRET'].includes(a) || n.startsWith('past')) m.tense = 'past';
      if (['PRS', 'PRES', 'NPST'].includes(a) || n.startsWith('present')) m.tense = 'present';
      if (a === 'FUT' || n.startsWith('future')) m.tense = 'future';
      if (/^[123]$/.test(a) || /^(first|second|third)/.test(n)) m.person = (a === '1' || n.startsWith('first') ? 1 : a === '2' || n.startsWith('second') ? 2 : 3) as 1 | 2 | 3;
      if (/^[123](SG|PL)$/.test(a)) {
        m.person = Number(a[0]) as 1 | 2 | 3;
        m.plural = a.endsWith('PL');
      }
      out.set(`${c.id}=${v.id}`, m);
    }
  return out;
}

export function meaningOf(vm: Map<string, ValueMeaning>, b: Bundle): ValueMeaning {
  const out: ValueMeaning = {};
  for (const [c, v] of Object.entries(b)) Object.assign(out, vm.get(`${c}=${v}`) ?? {});
  return out;
}

// the English forms live in englishforms.ts; these names stay for the modules that use them
export const PLURALS: Record<string, string> = IRREGULAR_PLURALS;
export const pluralize = englishPlural;
export const PAST: Record<string, string> = Object.fromEntries(Object.entries(IRREGULAR_VERBS).map(([b, [p]]) => [b, p]));
/** Past participles that differ from the past tense. */
export const PAST_PARTICIPLE: Record<string, string> = Object.fromEntries(Object.entries(IRREGULAR_VERBS).filter(([, [p, pp]]) => p !== pp).map(([b, [, pp]]) => [b, pp]));
const pastOf = englishPast;
const thirdOf = englishThird;

/**
 * "to praise" → "praising" (ing) or "praised" (ed); keeps particles: "look at" → "looked at". With a wording:
 * "having praised", "having been praised", "about to praise", "about to be praised".
 */
export function englishParticiple(gloss: string, kind: 'ing' | 'ed', wording: 'plain' | 'having' | 'aboutTo' = 'plain'): string {
  const { head: v, rest } = splitVerb(gloss);
  let out: string;
  if (wording === 'having') out = kind === 'ed' ? `having been ${englishPastParticiple(v)}` : `having ${englishPastParticiple(v)}`;
  else if (wording === 'aboutTo') out = kind === 'ed' ? `about to be ${englishPastParticiple(v)}` : `about to ${v}`;
  else out = kind === 'ed' ? englishPastParticiple(v) : englishIng(v);
  return rest ? `${out} ${rest}` : out;
}

/** A participle's wording: as set, else by its name (perfect → "having …", future → "about to …"). */
export function participleWording(def: { wording?: 'plain' | 'having' | 'aboutTo'; name: string; abbr: string }): 'plain' | 'having' | 'aboutTo' {
  if (def.wording) return def.wording;
  const t = `${def.name} ${def.abbr}`;
  if (/perfect|\bPRF\b|\bPERF\b/i.test(t)) return 'having';
  if (/future|\bFUT\b/i.test(t)) return 'aboutTo';
  return 'plain';
}

/** "to see" → "see"; keeps particles: "look at" → head "look", rest "at". */
function splitVerb(gloss: string): { head: string; rest: string } {
  const g = gloss.trim().replace(/^to\s+/i, '');
  const [head, ...rest] = g.split(/\s+/);
  return { head: head.toLowerCase(), rest: rest.join(' ') };
}

export interface EnglishNP {
  text: string;
  plural: boolean;
  person: 1 | 2 | 3;
}

export function englishNP(noun: string, o: { plural?: boolean; adjectives?: string[]; possessor?: string; article?: 'the' | 'a' | 'none' }): EnglishNP {
  const n = o.plural ? pluralize(noun) : noun;
  const adj = (o.adjectives ?? []).join(' ');
  const core = [adj, n].filter(Boolean).join(' ');
  if (o.possessor) return { text: `${o.possessor}'s ${core}`.replace(/s's /, "s' "), plural: !!o.plural, person: 3 };
  const art = o.article ?? 'the';
  const text = art === 'none' ? core : art === 'a' && !o.plural ? `${/^[aeiou]/i.test(core) ? 'an' : 'a'} ${core}` : `the ${core}`;
  return { text, plural: !!o.plural, person: 3 };
}

export function pronoun(person: 1 | 2 | 3, plural: boolean): string {
  return person === 1 ? (plural ? 'we' : 'I') : person === 2 ? 'you' : plural ? 'they' : 'it';
}

export interface EnglishClause {
  subject?: EnglishNP;
  verb: string;
  tense: 'past' | 'present' | 'future';
  object?: string;
  indirect?: string;
  location?: string;
  instrument?: string;
  adverbs?: string[];
  negative?: boolean;
  mood: 'statement' | 'question' | 'command';
}

export function englishClause(c: EnglishClause): string {
  const { head, rest } = splitVerb(c.verb);
  const subj = c.subject ?? { text: 'it', plural: false, person: 3 as const };
  const third = subj.person === 3 && !subj.plural;
  const tail = [rest, c.indirect, c.object, c.location ? `in ${c.location}` : '', c.instrument ? `with ${c.instrument}` : '', ...(c.adverbs ?? [])].filter(Boolean).join(' ');
  const be = head === 'be';
  let s: string;
  if (c.mood === 'command') {
    s = [c.negative ? (be ? "don't be" : "don't " + head) : head, tail].filter(Boolean).join(' ');
  } else if (c.mood === 'question') {
    if (c.tense === 'future') s = [`will ${subj.text}`, c.negative ? 'not' : '', head, tail].filter(Boolean).join(' ');
    else if (be) {
      const aux = c.tense === 'past' ? (third || subj.person === 1 && !subj.plural ? 'was' : 'were') : subj.person === 1 && !subj.plural ? 'am' : third ? 'is' : 'are';
      s = [aux + (c.negative ? "n't" : ''), subj.text, tail].filter(Boolean).join(' ');
    } else {
      const aux = c.tense === 'past' ? 'did' : third ? 'does' : 'do';
      s = [aux + (c.negative ? "n't" : ''), subj.text, head, tail].filter(Boolean).join(' ');
    }
  } else {
    let v: string;
    if (c.tense === 'future') v = c.negative ? `will not ${head}` : `will ${head}`;
    else if (be) {
      v = c.tense === 'past' ? (third || (subj.person === 1 && !subj.plural) ? 'was' : 'were') : subj.person === 1 && !subj.plural ? 'am' : third ? 'is' : 'are';
      if (c.negative) v += ' not';
    } else if (c.negative) v = `${c.tense === 'past' ? 'did' : third ? 'does' : 'do'} not ${head}`;
    else v = c.tense === 'past' ? pastOf(head) : third ? thirdOf(head) : head;
    s = [subj.text, v, tail].filter(Boolean).join(' ');
  }
  return s;
}

export function sentenceCase(s: string, mood: EnglishClause['mood']): string {
  const t = s.trim();
  return t ? t[0].toUpperCase() + t.slice(1) + (mood === 'question' ? '?' : mood === 'command' ? '!' : '.') : '';
}
