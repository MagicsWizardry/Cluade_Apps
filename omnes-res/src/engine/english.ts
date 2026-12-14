/**
 * A small English generator for the sentence-pair builder. It only has to
 * turn glosses ("see", "river") into plain, correct English: plurals, verb
 * agreement and tense, articles, questions, commands and negation.
 */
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

export const PLURALS: Record<string, string> = {
  man: 'men', woman: 'women', child: 'children', person: 'people', foot: 'feet', tooth: 'teeth', mouse: 'mice', fish: 'fish', sheep: 'sheep', deer: 'deer',
  wolf: 'wolves', knife: 'knives', leaf: 'leaves', life: 'lives', wife: 'wives', ox: 'oxen', goose: 'geese', elf: 'elves', half: 'halves', thief: 'thieves', loaf: 'loaves',
};

export function pluralize(noun: string): string {
  const words = noun.split(' ');
  const last = words.pop()!;
  const lower = last.toLowerCase();
  let p: string;
  if (PLURALS[lower]) p = PLURALS[lower];
  else if (/(s|x|z|ch|sh)$/.test(lower)) p = last + 'es';
  else if (/[^aeiou]y$/.test(lower)) p = last.slice(0, -1) + 'ies';
  else p = last + 's';
  return [...words, p].join(' ');
}

export const PAST: Record<string, string> = {
  be: 'was', have: 'had', do: 'did', go: 'went', see: 'saw', sing: 'sang', come: 'came', take: 'took', give: 'gave', make: 'made', know: 'knew', eat: 'ate',
  drink: 'drank', run: 'ran', speak: 'spoke', write: 'wrote', find: 'found', tell: 'told', say: 'said', think: 'thought', hold: 'held', stand: 'stood', sit: 'sat',
  fall: 'fell', fly: 'flew', swim: 'swam', break: 'broke', bring: 'brought', buy: 'bought', build: 'built', catch: 'caught', feel: 'felt', fight: 'fought',
  forget: 'forgot', get: 'got', grow: 'grew', hear: 'heard', hide: 'hid', keep: 'kept', lead: 'led', leave: 'left', lose: 'lost', meet: 'met', pay: 'paid',
  read: 'read', ride: 'rode', rise: 'rose', sell: 'sold', send: 'sent', shine: 'shone', shoot: 'shot', sleep: 'slept', steal: 'stole', strike: 'struck',
  teach: 'taught', throw: 'threw', wake: 'woke', wear: 'wore', win: 'won', begin: 'began', bite: 'bit', blow: 'blew', burn: 'burned', choose: 'chose',
  dig: 'dug', draw: 'drew', dream: 'dreamed', drive: 'drove', feed: 'fed', forgive: 'forgave', freeze: 'froze', hang: 'hung', hit: 'hit', hurt: 'hurt',
  lay: 'laid', lie: 'lay', light: 'lit', mean: 'meant', put: 'put', ring: 'rang', seek: 'sought', set: 'set', shake: 'shook', shut: 'shut', sink: 'sank',
  slay: 'slew', speed: 'sped', spend: 'spent', spin: 'spun', spring: 'sprang', sting: 'stung', swear: 'swore', sweep: 'swept', swing: 'swung', tear: 'tore',
  understand: 'understood', weave: 'wove', weep: 'wept', wind: 'wound', cut: 'cut', let: 'let', become: 'became', bear: 'bore', bleed: 'bled', breed: 'bred',
};

function pastOf(v: string): string {
  if (PAST[v]) return PAST[v];
  if (v.endsWith('e')) return v + 'd';
  if (/[^aeiou]y$/.test(v)) return v.slice(0, -1) + 'ied';
  if (doubles(v)) return v + v.slice(-1) + 'ed';
  return v + 'ed';
}

/** Past participles that differ from the past tense. */
export const PAST_PARTICIPLE: Record<string, string> = {
  be: 'been', do: 'done', go: 'gone', see: 'seen', sing: 'sung', take: 'taken', give: 'given', know: 'known', eat: 'eaten', drink: 'drunk', run: 'run',
  speak: 'spoken', write: 'written', fall: 'fallen', fly: 'flown', swim: 'swum', break: 'broken', forget: 'forgotten', get: 'gotten', grow: 'grown', hide: 'hidden',
  ride: 'ridden', rise: 'risen', steal: 'stolen', throw: 'thrown', wake: 'woken', wear: 'worn', begin: 'begun', bite: 'bitten', blow: 'blown', choose: 'chosen',
  draw: 'drawn', drive: 'driven', forgive: 'forgiven', freeze: 'frozen', lie: 'lain', ring: 'rung', shake: 'shaken', sink: 'sunk', slay: 'slain', spring: 'sprung',
  swear: 'sworn', tear: 'torn', weave: 'woven', become: 'become', bear: 'borne', come: 'come', show: 'shown', sew: 'sewn', mow: 'mown', strive: 'striven',
};

const doubles = (v: string) => /^[^aeiou]*[aeiou][bdgmnprt]$/.test(v) && v.length <= 4;

/** "to praise" → "praising" (ing) or "praised" (ed); keeps particles: "look at" → "looked at". */
export function englishParticiple(gloss: string, kind: 'ing' | 'ed'): string {
  const { head: v, rest } = splitVerb(gloss);
  let out: string;
  if (kind === 'ed') out = PAST_PARTICIPLE[v] ?? pastOf(v);
  else if (v === 'be' || v === 'see' || v === 'flee' || v === 'agree') out = v + 'ing';
  else if (v.endsWith('ie')) out = v.slice(0, -2) + 'ying';
  else if (/[^aeiouy]e$/.test(v) || /[^e]ue$/.test(v)) out = v.slice(0, -1) + 'ing';
  else if (doubles(v)) out = v + v.slice(-1) + 'ing';
  else out = v + 'ing';
  return rest ? `${out} ${rest}` : out;
}

function thirdOf(v: string): string {
  if (v === 'be') return 'is';
  if (v === 'have') return 'has';
  if (v === 'do' || v === 'go') return v + 'es';
  if (/(s|x|z|ch|sh|o)$/.test(v)) return v + 'es';
  if (/[^aeiou]y$/.test(v)) return v.slice(0, -1) + 'ies';
  return v + 's';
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
