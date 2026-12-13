/**
 * Vocabulary gap finder: which English words in a text (or a standard core
 * list) have no word in the language yet. English forms are folded to their
 * base (rivers → river, walked → walk, went → go, bigger → big, singer's →
 * singer) before they are compared with the dictionary's English meanings.
 */
import { PAST, PLURALS } from './english';
import type { LanguageDoc } from './types';

// ------------------------------------------------------------ English bases

const PARTICIPLES: Record<string, string> = {
  been: 'be', seen: 'see', gone: 'go', done: 'do', taken: 'take', given: 'give', written: 'write', spoken: 'speak', eaten: 'eat', known: 'know', broken: 'break',
  chosen: 'choose', fallen: 'fall', flown: 'fly', forgotten: 'forget', frozen: 'freeze', hidden: 'hide', ridden: 'ride', risen: 'rise', shaken: 'shake', stolen: 'steal',
  sworn: 'swear', thrown: 'throw', woken: 'wake', worn: 'wear', born: 'bear', borne: 'bear', begun: 'begin', drunk: 'drink', sung: 'sing', sunk: 'sink', swum: 'swim',
  rung: 'ring', sprung: 'spring', grown: 'grow', drawn: 'draw', driven: 'drive', forgiven: 'forgive', blown: 'blow', bitten: 'bite', torn: 'tear', woven: 'weave',
  slain: 'slay', lain: 'lie', shown: 'show', sewn: 'sew', mown: 'mow', proven: 'prove', gotten: 'get', become: 'become', come: 'come', run: 'run', is: 'be', are: 'be',
  am: 'be', was: 'be', were: 'be', has: 'have', had: 'have', did: 'do', does: 'do',
};
const COMPARATIVES: Record<string, string> = {
  better: 'good', best: 'good', worse: 'bad', worst: 'bad', more: 'many', most: 'many', less: 'little', least: 'little', further: 'far', furthest: 'far',
  farther: 'far', farthest: 'far', elder: 'old', eldest: 'old',
};
const PAST_REV: Record<string, string> = Object.fromEntries(Object.entries(PAST).map(([b, p]) => [p, b]));
const PLURAL_REV: Record<string, string> = Object.fromEntries(Object.entries(PLURALS).map(([s, p]) => [p, s]));
// "lay" is the past of "lie" but also a verb; keep both
PAST_REV.lay = 'lie';

/** Possible base forms of an English word, most likely first. Includes the word itself. */
export function englishBases(word: string): string[] {
  let w = word.toLowerCase().replace(/[’']/g, "'");
  const out: string[] = [];
  const add = (x: string) => {
    if (x && x.length > 1 && !out.includes(x)) out.push(x);
    else if (x && x.length === 1 && /^[ai]$/.test(x) && !out.includes(x)) out.push(x);
  };
  if (w.endsWith("'s")) w = w.slice(0, -2);
  else if (w.endsWith("s'")) w = w.slice(0, -1);
  add(w);
  for (const map of [PLURAL_REV, PAST_REV, PARTICIPLES, COMPARATIVES]) if (map[w]) add(map[w]);
  const undouble = (s: string) => (/([bdgklmnprtz])\1$/.test(s) ? s.slice(0, -1) : s);
  const stem = (suf: string) => w.slice(0, -suf.length);
  if (w.length > 3) {
    if (w.endsWith('ies')) add(stem('ies') + 'y');
    if (w.endsWith('ves')) {
      add(stem('ves') + 'f');
      add(stem('ves') + 'fe');
    }
    if (/(s|x|z|ch|sh|o)es$/.test(w)) add(stem('es'));
    if (w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us') && !w.endsWith('is')) add(stem('s'));
    if (w.endsWith('ied')) add(stem('ied') + 'y');
    if (w.endsWith('ed')) {
      add(undouble(stem('ed')));
      add(stem('d'));
      add(stem('ed'));
    }
    if (w.endsWith('ing') && w.length > 4) {
      add(undouble(stem('ing')));
      add(stem('ing') + 'e');
      add(stem('ing'));
      if (w.endsWith('ying')) add(stem('ying') + 'ie');
    }
    if (w.endsWith('iest')) add(stem('iest') + 'y');
    if (w.endsWith('ier')) add(stem('ier') + 'y');
    if (w.endsWith('est') && w.length > 5) {
      add(undouble(stem('est')));
      add(stem('st'));
    }
    if (w.endsWith('er') && w.length > 4) {
      add(undouble(stem('er')));
      add(stem('r'));
    }
    if (w.endsWith('ily')) add(stem('ily') + 'y');
    if (w.endsWith('ly') && w.length > 4) add(stem('ly'));
  }
  return out;
}

const VERB_S: Record<string, string> = { goes: 'go', does: 'do', has: 'have', is: 'be', was: 'be' };

/** The most likely dictionary form of an English word: rivers → river, walked → walk, loved → love, went → go. */
export function bestBase(word: string): string {
  let w = word.toLowerCase().replace(/[’']/g, "'");
  if (w.endsWith("'s")) w = w.slice(0, -2);
  else if (w.endsWith("s'")) w = w.slice(0, -1);
  for (const map of [PLURAL_REV, PAST_REV, PARTICIPLES, COMPARATIVES]) if (map[w]) return map[w];
  const needsE = (st: string) =>
    (/(v|c|z|u|[aeiou]s|[^aeiou]g|th|il|ang|reat|[cv]id|ir|ur|ok|[bcdfgkpstz]l)$/.test(st) && !/(ss|ng|oil|ail|eil)$/.test(st)) || /ang$/.test(st) ? st + 'e' : /^[^aeiou]*[aeiou][^aeiouwxy]$/.test(st) && st.length <= 3 ? st + 'e' : st;
  const doubled = (st: string) => /([bdgklmnprtz])\1$/.test(st) && !/(ll|ss|zz)$/.test(st);
  if (w.length > 3) {
    if (VERB_S[w]) return VERB_S[w];
    if (w.endsWith('ies')) return w.length <= 4 ? w.slice(0, -1) : w.slice(0, -3) + 'y';
    if (w.endsWith('ves') && PLURAL_REV[w]) return PLURAL_REV[w];
    if (/(ss|x|z|ch|sh)es$/.test(w)) return w.slice(0, -2);
    if (w.endsWith('s') && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
    if (w.endsWith('ied')) return w.slice(0, -3) + 'y';
    if (w.endsWith('eed')) return w;
    if (w.endsWith('ed')) {
      const st = w.slice(0, -2);
      return doubled(st) ? st.slice(0, -1) : needsE(st);
    }
    if (w.endsWith('ing') && w.length > 4) {
      const st = w.slice(0, -3);
      if (st.endsWith('y') && w.endsWith('ying') && st.length <= 2) return st.slice(0, -1) + 'ie';
      return doubled(st) ? st.slice(0, -1) : needsE(st);
    }
    if (w.endsWith('iest')) return w.slice(0, -4) + 'y';
    if (w.endsWith('est') && w.length > 5) {
      const st = w.slice(0, -3);
      return doubled(st) ? st.slice(0, -1) : needsE(st);
    }
    if (w.endsWith('er') && w.length > 4 && doubled(w.slice(0, -2))) return w.slice(0, -3);
  }
  return w;
}

export const FUNCTION_WORDS = new Set(
  `a an the this that these those some any no every each either neither all both much many more most few several such
  i me my mine myself you your yours yourself yourselves he him his himself she her hers herself it its itself we us our ours ourselves they them their theirs themselves
  who whom whose which what whatever whoever where when why how there here then now
  be am is are was were been being have has had having do does did done doing will would shall should can could may might must ought
  and or but nor so yet for if because although though while whereas unless until since as than whether
  of in on at by to from with without into onto upon about above below over under between among through during before after against
  around across along behind beyond near off out up down toward towards within via per
  not very too also just only even still already again ever never always often quite rather really almost
  yes oh ah well let's let s t d ll re ve m o`
    .split(/\s+/)
    .filter(Boolean),
);

// ------------------------------------------------------------ dictionary side

/** Every English word the dictionary covers, by base form. */
export function glossIndex(lang: LanguageDoc): Set<string> {
  const out = new Set<string>();
  for (const w of lang.words)
    for (const m of w.meanings) {
      const g = m.gloss.toLowerCase().replace(/\(.*?\)/g, ' ').trim();
      if (!g) continue;
      for (const part of g.split(/[;,/]| or /)) {
        const p = part.trim().replace(/^to\s+/, '').replace(/^(a|an|the)\s+/, '');
        if (!p) continue;
        out.add(p);
        const words = p.split(/[\s.\-]+/).filter(Boolean);
        // one-word glosses and the head word of short phrasal glosses ("look at", "river bank")
        if (words.length <= 3) for (const x of words) if (!FUNCTION_WORDS.has(x)) out.add(x);
      }
    }
  return out;
}

const known = (ix: Set<string>, ignored: Set<string>, word: string) => englishBases(word).some((b) => ix.has(b) || ignored.has(b));

// ------------------------------------------------------------------ text

export interface GapWord {
  /** the base form to add */
  base: string;
  /** forms seen in the text */
  forms: string[];
  count: number;
  example: string;
  pos: 'noun' | 'verb' | 'adjective' | 'adverb' | '';
  isName: boolean;
  isFunction: boolean;
}

export interface GapReport {
  words: GapWord[];
  /** distinct content words in the text */
  distinct: number;
  knownDistinct: number;
  tokens: number;
  knownTokens: number;
}

function sentencesOf(text: string): string[] {
  return text.replace(/\s+/g, ' ').match(/[^.!?…]+[.!?…]*["”’)]*/g)?.map((s) => s.trim()).filter(Boolean) ?? [];
}

/** Find English words in a text that have no word in the language. */
export function findGaps(lang: LanguageDoc, text: string): GapReport {
  const ix = glossIndex(lang);
  const ignored = new Set(lang.vocab?.ignored ?? []);
  const lowerSeen = new Set<string>();
  const items: { word: string; sentence: string; first: boolean; prev: string; next: string }[] = [];
  for (const s of sentencesOf(text)) {
    const toks = s.match(/[\p{L}][\p{L}'’\-]*/gu) ?? [];
    toks.forEach((t, i) => {
      const word = t.replace(/['’]$/, "'");
      if (word[0] === word[0].toLowerCase()) lowerSeen.add(word.toLowerCase());
      items.push({ word, sentence: s, first: i === 0, prev: (toks[i - 1] ?? '').toLowerCase(), next: (toks[i + 1] ?? '').toLowerCase() });
    });
  }
  const groups = new Map<string, GapWord & { capsMid: boolean }>();
  let knownCount = 0;
  const distinct = new Set<string>();
  for (const it of items) {
    const lower = it.word.toLowerCase();
    if (/^\p{L}$/u.test(lower) && lower !== 'a' && lower !== 'i') continue;
    const base = bestBase(lower);
    const isFunction = FUNCTION_WORDS.has(lower) || FUNCTION_WORDS.has(base);
    const capsMid = !it.first && it.word[0] !== it.word[0].toLowerCase() && it.word !== 'I';
    distinct.add(base);
    if (known(ix, ignored, lower)) {
      knownCount++;
      continue;
    }
    // Guess the part of speech from the form and its neighbours.
    let pos: GapWord['pos'] = '';
    if (!isFunction) {
      if (/ing$|ed$/.test(lower) || PAST_REV[lower] || PARTICIPLES[lower] || ['to', 'will', 'would', 'can', 'could', 'must', 'should', 'may', 'might', 'did', 'do', 'does', "don't", "didn't", 'i', 'we', 'they', 'you'].includes(it.prev))
        pos = 'verb';
      else if (/ly$/.test(lower) && lower.length > 4) pos = 'adverb';
      else if (COMPARATIVES[lower] || /(est)$/.test(lower)) pos = 'adjective';
      else if (['very', 'so', 'too', 'quite', 'rather'].includes(it.prev)) pos = 'adjective';
      else if (['the', 'a', 'an', 'my', 'your', 'his', 'her', 'its', 'our', 'their', 'these', 'those', 'some', 'many', 'every', 'each'].includes(it.prev))
        // "the old house": a content word right after means this one describes it
        pos = it.next && !FUNCTION_WORDS.has(it.next) && !/(ed|ly)$/.test(it.next) ? 'adjective' : 'noun';
    }
    const g = groups.get(base);
    if (g) {
      g.count++;
      if (!g.forms.includes(it.word)) g.forms.push(it.word);
      if (!g.pos && pos) g.pos = pos;
      g.capsMid ||= capsMid;
    } else groups.set(base, { base, forms: [it.word], count: 1, example: it.sentence, pos, isName: false, isFunction, capsMid });
  }
  for (const g of groups.values()) {
    g.isName = g.capsMid && !g.forms.some((f) => lowerSeen.has(f.toLowerCase()));
    if (g.isName) {
      g.base = g.forms[0].replace(/['’]s$/, '');
      g.pos = 'noun';
    }
  }
  // Merge groups whose base is another group's form ("river" and "rivers" both seen).
  const words = [...groups.values()].map(({ capsMid: _c, ...g }) => g).sort((a, b) => b.count - a.count || a.base.localeCompare(b.base));
  return { words, distinct: distinct.size, knownDistinct: Math.max(0, distinct.size - words.length), tokens: items.length, knownTokens: knownCount } as GapReport;
}

// -------------------------------------------------------------- core lists

export interface CoreItem {
  english: string;
  pos: 'noun' | 'verb' | 'adjective' | 'adverb' | 'pronoun' | 'other';
}

const v = (s: string) => s.split('|').map((x) => x.trim()).filter(Boolean);
const mk = (pos: CoreItem['pos'], s: string) => v(s).map((english) => ({ english, pos }));

/** Swadesh 207, grouped by kind. Alternatives are separated by "/". */
export const SWADESH_207: CoreItem[] = [
  ...mk('pronoun', 'I|you (singular)|he/she/it|we|you (plural)|they|this|that|here|there|who|what|where|when|how'),
  ...mk('other', 'not|all|many|some|few|other|one|two|three|four|five'),
  ...mk('adjective', 'big|long|wide|thick|heavy|small|short|narrow|thin'),
  ...mk('noun', 'woman|man|person|child|wife|husband|mother|father|animal|fish|bird|dog|louse|snake|worm|tree|forest|stick|fruit|seed|leaf|root|bark|flower|grass|rope|skin|meat|blood|bone|fat|egg|horn|tail|feather|hair|head|ear|eye|nose|mouth|tooth|tongue|fingernail|foot|leg|knee|hand|wing|belly|guts|neck|back|breast|heart|liver'),
  ...mk('verb', 'drink|eat|bite|suck|spit|vomit|blow|breathe|laugh|see|hear|know|think|smell|fear|sleep|live|die|kill|fight|hunt|hit|cut|split|stab|scratch|dig|swim|fly|walk|come|lie (down)|sit|stand|turn|fall|give|hold|squeeze|rub|wash|wipe|pull|push|throw|tie|sew|count|say|sing|play|float|flow|freeze|swell'),
  ...mk('noun', 'sun|moon|star|water|rain|river|lake|sea|salt|stone|sand|dust|earth|cloud|fog|sky|wind|snow|ice|smoke|fire|ash'),
  ...mk('verb', 'burn'),
  ...mk('noun', 'road|mountain'),
  ...mk('adjective', 'red|green|yellow|white|black'),
  ...mk('noun', 'night|day|year'),
  ...mk('adjective', 'warm|cold|full|new|old|good|bad|rotten|dirty|straight|round|sharp|dull|smooth|wet|dry|correct|near|far|right|left'),
  ...mk('other', 'at|in|with|and|if|because'),
  ...mk('noun', 'name'),
];

/** Leipzig–Jakarta list of 100 most stable meanings. */
export const LEIPZIG_JAKARTA_100: CoreItem[] = [
  ...mk('noun', 'fire|nose'),
  ...mk('verb', 'go'),
  ...mk('noun', 'water|mouth|tongue|blood|bone'),
  ...mk('pronoun', 'you (singular)'),
  ...mk('noun', 'root'),
  ...mk('verb', 'come'),
  ...mk('noun', 'breast|rain'),
  ...mk('pronoun', 'I'),
  ...mk('noun', 'name|louse|wing|meat/flesh|arm/hand|fly (insect)|night|ear|neck'),
  ...mk('adjective', 'far'),
  ...mk('verb', 'do/make'),
  ...mk('noun', 'house|stone/rock'),
  ...mk('adjective', 'bitter'),
  ...mk('verb', 'say'),
  ...mk('noun', 'tooth|hair'),
  ...mk('adjective', 'big'),
  ...mk('other', 'one'),
  ...mk('pronoun', 'who|he/she/it'),
  ...mk('verb', 'hit/beat'),
  ...mk('noun', 'leg/foot|horn'),
  ...mk('pronoun', 'this'),
  ...mk('noun', 'fish'),
  ...mk('adverb', 'yesterday'),
  ...mk('verb', 'drink'),
  ...mk('adjective', 'black'),
  ...mk('noun', 'navel'),
  ...mk('verb', 'stand|bite'),
  ...mk('noun', 'back|wind|smoke'),
  ...mk('pronoun', 'what'),
  ...mk('noun', 'child|egg'),
  ...mk('verb', 'give'),
  ...mk('adjective', 'new'),
  ...mk('verb', 'burn'),
  ...mk('other', 'not'),
  ...mk('adjective', 'good'),
  ...mk('verb', 'know'),
  ...mk('noun', 'knee|sand'),
  ...mk('verb', 'laugh|hear'),
  ...mk('noun', 'soil|leaf'),
  ...mk('adjective', 'red'),
  ...mk('noun', 'liver'),
  ...mk('verb', 'hide'),
  ...mk('noun', 'skin'),
  ...mk('verb', 'suck|carry'),
  ...mk('noun', 'ant'),
  ...mk('adjective', 'heavy'),
  ...mk('verb', 'take'),
  ...mk('adjective', 'old'),
  ...mk('verb', 'eat'),
  ...mk('noun', 'thigh'),
  ...mk('adjective', 'thick|long'),
  ...mk('verb', 'blow'),
  ...mk('noun', 'wood'),
  ...mk('verb', 'run|fall'),
  ...mk('noun', 'eye|ash|tail|dog'),
  ...mk('verb', 'cry/weep|tie|see'),
  ...mk('adjective', 'sweet'),
  ...mk('noun', 'rope|shadow/shade|bird|salt'),
  ...mk('adjective', 'small|wide'),
  ...mk('noun', 'star'),
  ...mk('other', 'in'),
  ...mk('adjective', 'hard'),
  ...mk('verb', 'crush/grind'),
];

export const CORE_LISTS = { swadesh: { name: 'Swadesh 207', items: SWADESH_207 }, leipzig: { name: 'Leipzig–Jakarta 100', items: LEIPZIG_JAKARTA_100 } };

/** Which items of a core list the dictionary already covers. */
export function coreCoverage(lang: LanguageDoc, items: CoreItem[]): { item: CoreItem; covered: boolean; ignored: boolean }[] {
  const ix = glossIndex(lang);
  const ignored = new Set(lang.vocab?.ignored ?? []);
  return items.map((item) => {
    const alts = item.english.replace(/\(.*?\)/g, '').split('/').map((s) => s.trim().toLowerCase()).filter(Boolean);
    return { item, covered: alts.some((a) => ix.has(a)), ignored: alts.some((a) => ignored.has(a)) };
  });
}

/** The plain English base to store as a gloss: "lie (down)" → "lie down", "he/she/it" → "he". */
export function coreGloss(item: CoreItem): string {
  return item.english.split('/')[0].replace(/[()]/g, '').replace(/\s+/g, ' ').trim();
}
