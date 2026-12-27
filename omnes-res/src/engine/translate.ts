/**
 * Translation from what the checker knows, in both directions, and the English intention check.
 *
 * Conlang → English: each word's meaning, its role from case (with each case's English preposition),
 * and the verb's tense, aspect, mood, voice, person and number from its endings.
 * English → conlang: a small reader for plain clauses (subject, verb with its helpers, object,
 * phrases like "in the building"), then the sentence builder.
 * The check compares the two readings and names only differences in meaning.
 */
import { glossText } from './gloss';
import { englishBases } from './vocab';
import { PAST, PAST_PARTICIPLE, PLURALS, englishParticiple, participleWording } from './english';
import { englishIng, englishPast, englishPastParticiple, englishPlural, englishThird, IRREGULAR_VERBS, pastIsBase } from './englishforms';
import { bundleLabel, effectiveLemma, fixedValues, inflect, participleDef, sentenceContext, posBundles, posCategories, primaryGloss } from './morphology';
import { checkSentence, numberPerson, existentialMode, bareWould, bareWouldHave, bundleWants, completeBundle, infinitiveNot, hortativeForm, isArticle, linkingOf, passiveAgent, unrealForms, absoluteCase, deponentIn, isCopula, pronounPos, buildClause, coordinates, resolveSyntax, wordKind, type CheckedToken, type CheckResult, takesQuestion, type ClauseSpec, type InfinitiveSpec, type PhraseSpec, type ResolvedSyntax, type SentenceIssue } from './syntax';
import { fits } from './meanings';
import { spell } from './orthography';
import { casePrep, valueMeans } from './casemeaning';
import { notForTranslation, usableFirst } from './tags';
import type { Bundle, Category, EnglishMeans, ID, LanguageDoc, Syntax, Word } from './types';

// ------------------------------------------------------------ what forms mean


export interface VerbFeatures {
  tense: 'past' | 'present' | 'future';
  aspect: 'simple' | 'progressive' | 'perfect';
  mood: 'indicative' | 'subjunctive' | 'conditional' | 'imperative' | 'infinitive';
  voice: 'active' | 'passive';
  person?: 1 | 2 | 3;
  plural?: boolean;
}


/** The tense value English's plain past builds: the setting, else a value meaning past, else the perfect when the
 * language has a perfect and an imperfect but no past. */
export function englishPastValue(lang: LanguageDoc, syn: Syntax): Bundle | undefined {
  if (syn.englishPast && Object.keys(syn.englishPast).length) return syn.englishPast;
  for (const c of lang.grammar.categories) {
    const past = c.values.find((x) => valueMeans(c, x.id) === 'past');
    if (past) return undefined;
    const prf = c.values.find((x) => valueMeans(c, x.id) === 'perfect');
    if (prf && c.values.some((x) => valueMeans(c, x.id) === 'imperfect')) return { [c.id]: prf.id };
  }
  return undefined;
}

/** What a verb form means in English, from the meanings of its values. */
export function verbFeatures(lang: LanguageDoc, b: Bundle, w?: Word): VerbFeatures {
  const f: VerbFeatures = { tense: 'present', aspect: 'simple', mood: 'indicative', voice: 'active' };
  for (const [cid, vid] of Object.entries(b)) {
    const c = lang.grammar.categories.find((x) => x.id === cid);
    if (!c) continue;
    Object.assign(f, numberPerson(c, vid));
    switch (valueMeans(c, vid)) {
      case 'past':
        f.tense = 'past';
        break;
      case 'present':
        f.tense = 'present';
        break;
      case 'future':
        f.tense = 'future';
        break;
      case 'imperfect':
        f.tense = 'past';
        f.aspect = 'progressive';
        break;
      case 'progressive':
        f.aspect = 'progressive';
        break;
      case 'perfect':
        f.aspect = 'perfect';
        break;
      case 'pluperfect':
        f.tense = 'past';
        f.aspect = 'perfect';
        break;
      case 'futurePerfect':
        f.tense = 'future';
        f.aspect = 'perfect';
        break;
      case 'subjunctive':
      case 'conditional':
      case 'imperative':
      case 'infinitive':
      case 'indicative':
        f.mood = valueMeans(c, vid) as VerbFeatures['mood'];
        break;
      case 'passive':
        f.voice = 'passive';
        break;
    }
  }
  // a deponent verb: passive forms, active meaning
  if (w && f.voice === 'passive' && deponentIn(lang, w, b)) f.voice = 'active';
  return f;
}

function nounNumber(lang: LanguageDoc, b: Bundle | undefined): boolean {
  for (const [cid, vid] of Object.entries(b ?? {})) {
    const c = lang.grammar.categories.find((x) => x.id === cid);
    if (c && numberPerson(c, vid).plural) return true;
  }
  return false;
}

/** The English preposition of a noun's case, from the cases in its form. */
function prepOfBundle(lang: LanguageDoc, syn: ResolvedSyntax, b: Bundle | undefined): { prep?: string; caseName?: string } {
  const caseCats = new Set(Object.values(syn.roleMarking).flatMap((m) => Object.keys(m ?? {})));
  for (const [cid, vid] of Object.entries(b ?? {})) {
    if (!caseCats.has(cid)) continue;
    const c = lang.grammar.categories.find((x) => x.id === cid)!;
    return { prep: casePrep(c, vid), caseName: c.values.find((v) => v.id === vid)?.name.toLowerCase() };
  }
  return {};
}

// ------------------------------------------------------------ English forms

const head = (gloss: string) => {
  const g = gloss.trim().replace(/^to\s+/i, '');
  const [h, ...rest] = g.split(/\s+/);
  return { head: h?.toLowerCase() ?? '', rest: rest.join(' ') };
};
function pastOf(v: string, w?: Word): string {
  return w?.english?.past || englishPast(v);
}
const ppOf = (v: string, w?: Word) => w?.english?.pastParticiple || (w?.english?.past && !IRREGULAR_VERBS[v] ? w.english.past : englishPastParticiple(v));
const ingOf = (v: string, w?: Word) => w?.english?.ing || englishIng(v);
const thirdOf = englishThird;
function pluralOf(noun: string, w?: Word): string {
  return w?.english?.plural || englishPlural(noun);
}

/** The English forms a word gets without overrides: what the word editor shows as placeholders. */
export function automaticEnglish(gloss: string): { past: string; pastParticiple: string; ing: string; plural: string } {
  const h = head(gloss);
  const tail = h.rest ? ' ' + h.rest : '';
  return { past: pastOf(h.head) + tail, pastParticiple: ppOf(h.head) + tail, ing: ingOf(h.head) + tail, plural: pluralOf(gloss.trim()) };
}

/** English verb words for one verb: helpers first, main verb last; the subject goes after `subjAt` words (0 = before all). */
export function englishVerb(gloss: string, f: VerbFeatures & { negative?: boolean; question?: boolean; subordinate?: boolean }, w?: Word): { words: string[]; subjAt: number } {
  const { head: v, rest } = head(gloss);
  const p = f.person ?? 3;
  const pl = !!f.plural;
  const finite = (verb: string, tense: 'past' | 'present') => {
    if (verb === 'be') return tense === 'past' ? (p === 1 && !pl) || (p === 3 && !pl) ? 'was' : 'were' : p === 1 && !pl ? 'am' : p === 3 && !pl ? 'is' : 'are';
    if (verb === 'have') return tense === 'past' ? 'had' : p === 3 && !pl ? 'has' : 'have';
    if (tense === 'past') return verb === v ? pastOf(v, w) : PAST[verb] ?? verb + 'ed';
    return p === 3 && !pl ? (verb === v && w?.english ? thirdOf(v) : thirdOf(verb)) : verb;
  };
  // the chain: [modal] [have] [be: progressive] [be: passive] main
  const chain: { verb: string; kind: 'modal' | 'have' | 'prog' | 'pass' | 'main' }[] = [];
  const mood = f.mood === 'subjunctive' && f.subordinate ? 'indicative' : f.mood;
  // a command is never perfect: "be praised!", not "have been praised!"
  if (mood === 'imperative' && f.aspect === 'perfect') f = { ...f, aspect: 'simple' };
  // "to be" in the imperfect is "was", not "was being"
  if (v === 'be' && f.aspect === 'progressive' && f.voice !== 'passive') f = { ...f, aspect: 'simple' };
  if (mood === 'conditional') chain.push({ verb: 'would', kind: 'modal' });
  else if (mood === 'subjunctive') chain.push({ verb: f.tense === 'past' ? 'might' : 'may', kind: 'modal' });
  else if (f.tense === 'future' && mood !== 'imperative' && mood !== 'infinitive') chain.push({ verb: 'will', kind: 'modal' });
  if (f.aspect === 'perfect') chain.push({ verb: 'have', kind: 'have' });
  if (f.aspect === 'progressive') chain.push({ verb: 'be', kind: 'prog' });
  if (f.voice === 'passive') chain.push({ verb: 'be', kind: 'pass' });
  chain.push({ verb: v, kind: 'main' });
  const words: string[] = [];
  chain.forEach((c, i) => {
    const prev = chain[i - 1];
    let form: string;
    if (c.kind === 'modal') form = c.verb;
    else if (prev?.kind === 'modal') form = c.verb;
    else if (prev?.kind === 'have') form = c.verb === v && c.kind === 'main' ? ppOf(v, w) : c.verb === 'be' ? 'been' : c.verb;
    else if (prev?.kind === 'prog') form = c.kind === 'main' ? ingOf(v, w) : 'being';
    else if (prev?.kind === 'pass') form = c.kind === 'main' ? ppOf(v, w) : c.verb;
    else if (mood === 'imperative' || mood === 'infinitive') form = c.verb;
    else form = finite(c.verb, f.tense === 'past' ? 'past' : 'present');
    words.push(form);
  });
  if (mood === 'infinitive') words.unshift('to');
  let subjAt = 0;
  const firstIsAux = chain.length > 1 || v === 'be';
  if (f.negative || (f.question && mood !== 'imperative')) {
    if (mood === 'imperative') {
      // "Do not be praised!", "Do not run!"
      if (f.negative) words.unshift('do', 'not');
    } else if (firstIsAux) {
      if (f.negative) words.splice(mood === 'infinitive' ? 0 : 1, 0, 'not');
      if (f.question) subjAt = 1;
    } else if (mood !== 'infinitive') {
      const doForm = f.tense === 'past' ? 'did' : p === 3 && !pl ? 'does' : 'do';
      words.splice(0, words.length, doForm, ...(f.negative ? ['not'] : []), v);
      if (f.question) subjAt = 1;
    } else if (f.negative) words.unshift('not');
  }
  if (rest) words.push(rest);
  return { words, subjAt };
}

// ------------------------------------------------------------ conlang → English

/**
 * The English pronoun for a pronoun's form: person, number and gender from its values ("1", "PL", "F"),
 * subject or object form. Undefined when the word doesn't inflect for person.
 */
/** my, your, his, her, its, our, their: a pronoun's form said as an owner. */
export function englishPossessive(lang: LanguageDoc, b: Bundle | undefined): string | undefined {
  const p = englishPronoun(lang, b, false);
  return p ? ({ I: 'my', we: 'our', you: 'your', he: 'his', she: 'her', it: 'its', they: 'their' } as Record<string, string>)[p] : undefined;
}

/** Whether a category value is masculine, feminine or neuter, by its abbreviation or name (not "First"). */
export function genderOf(c: Category, vid: ID): 'm' | 'f' | 'n' | undefined {
  const v = c.values.find((x) => x.id === vid);
  if (!v) return undefined;
  const a = v.abbr.toUpperCase();
  if (a === 'M' || a === 'MASC' || /^masc/i.test(v.name)) return 'm';
  if (a === 'F' || a === 'FEM' || /^fem/i.test(v.name)) return 'f';
  if (a === 'N' || a === 'NEUT' || /^neut/i.test(v.name)) return 'n';
  return undefined;
}

export function englishPronoun(lang: LanguageDoc, b: Bundle | undefined, asObject: boolean): string | undefined {
  if (!b) return undefined;
  let person: 1 | 2 | 3 | undefined;
  let plural = false;
  let gender: 'm' | 'f' | 'n' | undefined;
  for (const [cid, vid] of Object.entries(b)) {
    const c = lang.grammar.categories.find((x) => x.id === cid);
    const v = c?.values.find((x) => x.id === vid);
    if (!c || !v) continue;
    const np = numberPerson(c, vid);
    if (np.person) person = np.person;
    if (np.plural !== undefined) plural = np.plural;
    if (np.person === undefined && np.plural === undefined) gender = genderOf(c, vid) ?? gender;
  }
  if (!person) return undefined;
  if (person === 1) return plural ? (asObject ? 'us' : 'we') : asObject ? 'me' : 'I';
  if (person === 2) return 'you';
  if (plural) return asObject ? 'them' : 'they';
  if (gender === 'm') return asObject ? 'him' : 'he';
  if (gender === 'f') return asObject ? 'her' : 'she';
  return 'it';
}

const COMPARATIVE: Record<string, string> = { good: 'better', well: 'better', bad: 'worse', badly: 'worse', far: 'farther', little: 'less', much: 'more', many: 'more', old: 'older' };
/** "good" → "better", "big" → "bigger", "happy" → "happier", "beautiful" → "more beautiful". */
export function englishComparative(adj: string): string {
  const words = adj.trim().split(/\s+/);
  const a = words.pop()!.toLowerCase();
  const pre = words.length ? words.join(' ') + ' ' : '';
  if (COMPARATIVE[a]) return pre + COMPARATIVE[a];
  const vowels = (a.replace(/e$/, '').match(/[aeiouy]+/g) ?? []).length; // a silent final e: "wise" is one syllable
  if (vowels >= 3 || /(ful|ous|ive|ing|ed|al|ic|less)$/.test(a)) return `${pre}more ${a}`;
  if (vowels === 2 && !/(y|le|er|ow)$/.test(a)) return `${pre}more ${a}`;
  if (/e$/.test(a)) return pre + a + 'r';
  if (/[^aeiou]y$/.test(a)) return pre + a.slice(0, -1) + 'ier';
  if (/^[^aeiou]*[aeiou][bdgmnpt]$/.test(a)) return pre + a + a.slice(-1) + 'er';
  return pre + a + 'er';
}

const SUPERLATIVE: Record<string, string> = { good: 'best', well: 'best', bad: 'worst', badly: 'worst', far: 'farthest', little: 'least', much: 'most', many: 'most' };
/** "good" → "best", "big" → "biggest", "beautiful" → "most beautiful". */
export function englishSuperlative(adj: string): string {
  const words = adj.trim().split(/\s+/);
  const a = words.pop()!.toLowerCase();
  const pre = words.length ? words.join(' ') + ' ' : '';
  if (SUPERLATIVE[a]) return pre + SUPERLATIVE[a];
  const c = englishComparative(a);
  if (c.startsWith('more ')) return pre + 'most ' + a;
  return pre + c.replace(/er$/, 'est');
}

/** "orders the boy to read", "wants the girl to come", "sent the soldiers to fight": someone "to" do something, with no "that". */
const TO_VERB = (w: Word) => w.meanings.some((m) => /^(to )?(order|command|tell|want|wish|force|compel|allow|permit|forbid|urge|ask|persuade|teach|send)$/i.test(m.gloss.trim()));
/** A verb meaning must / can / should / have to / be able to, said as English's own helper verb. */
const MODAL_GLOSS = /^(to )?(must|can|should|have to|be able to|ought to|may)$/i;
function modalWords(gloss: string, f: VerbFeatures & { negative?: boolean; question?: boolean }): { words: string[]; to: boolean; subjAt: number } {
  const g = gloss.replace(/^to /i, '').toLowerCase();
  const p3 = (f.person ?? 3) === 3 && !f.plural;
  const neg = !!f.negative;
  const past = f.tense === 'past';
  const fut = f.tense === 'future';
  // "would be able to run", "would have to run"
  if (f.mood === 'conditional' && /^(can|be able to|must|have to)$/.test(g)) return { words: ['would', ...(neg ? ['not'] : []), ...(/can|able/.test(g) ? ['be', 'able'] : ['have'])], to: true, subjAt: f.question ? 1 : 0 };
  if (g === 'can') {
    if (fut) return { words: ['will', ...(neg ? ['not'] : []), 'be', 'able'], to: true, subjAt: f.question ? 1 : 0 };
    return { words: [past ? 'could' : 'can', ...(neg ? ['not'] : [])].map((x, i, a) => (a.length === 2 && x === 'can' ? 'cannot' : x)).filter((x, i, a) => !(a[0] === 'cannot' && x === 'not')), to: false, subjAt: f.question ? 1 : 0 };
  }
  if (g === 'be able to') {
    const be = past ? (p3 || f.person === 1 && !f.plural ? 'was' : 'were') : f.person === 1 && !f.plural ? 'am' : p3 ? 'is' : 'are';
    return { words: fut ? ['will', ...(neg ? ['not'] : []), 'be', 'able'] : [be, ...(neg ? ['not'] : []), 'able'], to: true, subjAt: f.question ? 1 : 0 };
  }
  if (g === 'must' || g === 'have to') {
    if (g === 'must' && !past && !fut) return { words: ['must', ...(neg ? ['not'] : [])], to: false, subjAt: f.question ? 1 : 0 };
    if (fut) return { words: ['will', ...(neg ? ['not'] : []), 'have'], to: true, subjAt: f.question ? 1 : 0 };
    if (neg || f.question) return { words: [past ? 'did' : p3 ? 'does' : 'do', ...(neg ? ['not'] : []), 'have'], to: true, subjAt: f.question ? 1 : 0 };
    return { words: [past ? 'had' : p3 ? 'has' : 'have'], to: true, subjAt: 0 };
  }
  if (g === 'ought to') return { words: ['ought', ...(neg ? ['not'] : [])], to: true, subjAt: f.question ? 1 : 0 };
  // should, may
  return { words: [g === 'may' && past ? 'might' : g, ...(neg ? ['not'] : [])], to: false, subjAt: f.question ? 1 : 0 };
}

const FREQ_ADV = new Set(['never', 'always', 'often', 'sometimes', 'usually', 'already', 'still', 'just', 'seldom', 'rarely', 'ever', 'also', 'soon', 'almost', 'even']);

const OBJ_PRONOUN: Record<string, string> = { i: 'me', we: 'us', he: 'him', she: 'her', they: 'them', who: 'whom' };
const cleanGloss = (g?: string) => (g ?? '').replace(/^=|=$/g, '').replace(/\./g, ' ').trim();

/** The sentence before, and the one before that (what its own "it" is about). */
export type ReadBefore = CheckResult & { before?: CheckResult; subject?: SubjectSaid | null };
/** Who a sentence is about, for a sentence after it that leaves its subject out or says it with a pronoun. */
export interface SubjectSaid {
  said: 'he' | 'she' | 'it';
  gender?: 'm' | 'f' | 'n';
  wordId?: ID;
  /** said with a pronoun, or left out again */
  pronoun?: boolean;
}

/**
 * The English the checker reads in a sentence: "People were walking in the building."
 * Empty when there's nothing to read. Words it doesn't know show as [word].
 * `before` is the sentence just before it in the same paragraph: a subject left out, or a pronoun, can be about it.
 */
export function renderEnglish(lang: LanguageDoc, r: CheckResult, before?: ReadBefore): string {
  return renderWith(lang, r, before).text;
}

/** The English, and who the sentence is about. */
export function renderWith(lang: LanguageDoc, r: CheckResult, before?: ReadBefore): { text: string; subject?: SubjectSaid } {
  let subject: SubjectSaid | undefined;
  const text = renderSentence(lang, r, before, (s) => void (subject = s));
  return { text, ...(subject ? { subject } : {}) };
}

function renderSentence(lang: LanguageDoc, r: CheckResult, before: ReadBefore | undefined, about: (s: SubjectSaid | undefined) => void): string {
  const syn = resolveSyntax(lang);
  const ctx = sentenceContext(lang);
  const toks = r.tokens;
  const wordAt = (i: number) => (toks[i]?.wordId ? ctx.byId.get(toks[i].wordId!) : undefined);
  const linksTo = (i: number, type?: string) => r.links.filter((l) => l.to === i && (!type || l.type === type));
  const linkFrom = (i: number, type?: string) => r.links.find((l) => l.from === i && (!type || l.type === type) && !l.shared);
  const pronPos = new Set(pronounPos(lang).map((p) => p.id));
  const isPronoun = (w?: Word) => !!w && pronPos.has(w.posId);
  const used = new Set<number>();
  // the question word (or one meaning "(question)", written on its own or onto another word) only makes it a question
  const isQWord = (k: number) => !!toks[k].wordId && (toks[k].wordId === syn.question?.particleWordId || /^\(?(question|\?)\)?$/i.test(cleanGloss(primaryGloss(wordAt(k)!) ?? '').trim()));
  const qWordToks = toks.map((_, k) => k).filter((k) => toks[k].wordId && isQWord(k));
  for (const k of qWordToks) used.add(k);
  const question = !!r.question || qWordToks.length > 0 || /\?\s*$/.test(toks.map((t) => t.text).join(' '));
  // the word joining two nouns, by its English meaning ("aut" = or, "neque" = nor, "sed" = but), and a word for
  // the pair before the first ("neque puer neque puella" = neither the boy nor the girl, "non puer sed puella")
  const negAt = (k: number) => !!toks[k]?.wordId && (toks[k].wordId === syn.negation?.particleWordId || toks[k].wordId === syn.negation?.commandWordId);
  const joinOf = (a: number, b: number): { word: string; open?: string; openTok?: number } => {
    const [lo, hi] = a < b ? [a, b] : [b, a];
    // a list with commas and no joining word: "the language, the customs and the laws" (the last one takes "and")
    // "kor mater es pater es": the joining word after each but the first
    const post = r.links.find((l) => l.type === 'and' && l.from === hi && l.to === lo)?.joinTok;
    if (post !== undefined) return { word: cleanGloss(primaryGloss(wordAt(post)!)).toLowerCase(), openTok: post };
    const asList = hi === lo + 1 && r.links.some((l) => l.type === 'and' && l.to === hi);
    let word = asList ? ',' : 'and';
    for (let k = lo + 1; k < hi; k++) {
      const w = wordAt(k);
      const g = w && coordinates(w) ? primaryGloss(w).toLowerCase() : '';
      if (/^(and|or|nor|but)$/.test(g)) {
        word = g;
        used.add(k);
      }
    }
    // (past the words describing it, "et bonus puer et puella", and its owners)
    const partOf = (k: number, n: number): boolean => r.links.some((l) => l.from === k && (l.type === 'modifier' || l.type === 'possessor') && (l.to === n || (l.type === 'possessor' && l.to !== k && partOf(l.to, n))));
    let before = lo - 1;
    while (partOf(before, lo)) before--;
    // in a list of three ("kor ato mater ato pater"), only its first pair opens it, and nothing closes a pair mid-list
    const midList = r.links.some((l) => l.type === 'and' && ((l.from === lo && l.to < lo) || (l.to === lo && l.from < lo)));
    const bw = before >= 0 && !midList ? wordAt(before) : undefined;
    // (and past those of the second: "kor es mater bona es")
    let after = hi + 1;
    while (partOf(after, hi)) after++;
    const listGoesOn = r.links.some((l) => l.type === 'and' && Math.max(l.from, l.to) > after && Math.min(l.from, l.to) <= hi);
    if (word === 'nor' && midList) return { word };
    if (word === 'nor') return bw && coordinates(bw) && /^(nor|neither)$/i.test(primaryGloss(bw)) ? { word, open: 'neither', openTok: before } : { word, open: 'neither' };
    if (word === 'or' && bw && coordinates(bw) && /^(or|either)$/i.test(primaryGloss(bw))) return { word, open: 'either', openTok: before };
    // "ato kor ato mater" / "kor es mater es": the and-word before the first, or after the second, is "both"
    if (word === 'and') {
      const aw = listGoesOn || midList ? undefined : wordAt(after);
      // ("both" is for two: three or more are just a list)
      if (bw && coordinates(bw) && /^(and|both)$/i.test(primaryGloss(bw))) return listGoesOn ? { word, openTok: before } : { word, open: 'both', openTok: before };
      if (aw && coordinates(aw) && /^and$/i.test(primaryGloss(aw)) && toks.slice(lo + 1, hi).some((x) => x.wordId === aw.id)) return { word, open: 'both', openTok: after };
    }
    if (word === 'but' && negAt(before)) return { word, open: 'not', openTok: before };
    // "kor le ser mater": a "not" that follows what it negates
    if (word === 'but' && negAt(lo + 1)) return { word, open: 'not', openTok: lo + 1 };
    return { word };
  };
  const genderAt = (t: CheckedToken): 'm' | 'f' | 'n' | undefined => {
    const w = t.wordId ? ctx.byId.get(t.wordId) : undefined;
    return Object.entries({ ...(w ? fixedOf(w) : {}), ...(t.bundle ?? {}) })
      .map(([c, v]) => { const cat = lang.grammar.categories.find((x) => x.id === c); return cat ? genderOf(cat, v) : undefined; })
      .find(Boolean);
  };
  const nounsOf = (ts: CheckedToken[], g: 'm' | 'f' | 'n' | undefined): Word[] =>
    ts.map((t) => ({ t, w: t.wordId ? ctx.byId.get(t.wordId) : undefined }))
      .filter(({ t, w }) => t.kind === 'noun' && w && !isPronoun(w) && !w.special && !w.participleOf && !nounNumber(lang, t.bundle) && genderAt(t) === g)
      .map(({ w }) => w!);
  /** the nouns of the sentence before that a pronoun can be about; with only a pronoun there, those of the one before it */
  const nounsLike = (b: ReadBefore, g: 'm' | 'f' | 'n' | undefined): Word[] => {
    const own = nounsOf(b.tokens, g);
    return own.length || !b.before || !b.tokens.some((t) => t.wordId && isPronoun(ctx.byId.get(t.wordId)) && genderAt(t) === g) ? own : nounsOf(b.before.tokens, g);
  };
  /** who the sentence before is about */
  const was = (): SubjectSaid | undefined => (!before || before.exclaim ? undefined : before.subject !== undefined ? (before.subject ?? undefined) : renderWith(lang, before, before.before).subject);
  const saysIt = (pool: Word[]) => pool.length > 0 && pool.every((w) => w.kinds?.length && !w.kinds.includes('person'));
  /** a pronoun in English; "it" when the noun it can stand for is a thing, whatever its gender ("the earth …, it …") */
  const saidPronoun = (i: number, asObject: boolean): string | undefined => {
    const p = englishPronoun(lang, toks[i].bundle, asObject);
    if (!p || !/^(he|him|she|her)$/.test(p)) return p;
    const g = genderAt(toks[i]);
    const own = r.clauses.find((c) => c.toks.includes(i));
    const head = own?.head !== undefined ? linkFrom(own.head, 'relative')?.to : undefined;
    // "He sees the earth and he runs": the pronoun that is the subject before it goes on, unless this one is the object of
    // the same "he" ("he sees the mountain and climbs it")
    const mine = own && r.links.find((l) => l.type === 'subject' && own.toks.includes(l.from) && own.toks.includes(l.to));
    if (!asObject || (mine && mine.from !== i && !(isPronoun(wordAt(mine.from)) && genderAt(toks[mine.from]) === g))) {
      const lastSubject = r.links.filter((l) => l.type === 'subject' && l.from < i && !own?.toks.includes(l.from) && !nounNumber(lang, toks[l.from].bundle) && genderAt(toks[l.from]) === g).map((l) => l.from).sort((a, b) => b - a)[0];
      if (lastSubject !== undefined && isPronoun(wordAt(lastSubject))) return saidPronoun(lastSubject, false) === 'it' ? 'it' : p;
      if (lastSubject === undefined && !nounsOf(toks.filter((_, k) => k < i && k !== head && !own?.toks.includes(k)), g).length && was()?.pronoun && was()!.gender === g) return was()!.said === 'it' ? 'it' : p;
    }
    const here = nounsOf(toks.filter((_, k) => k < i && k !== head && !own?.toks.includes(k)), g);
    return saysIt(here.length ? here : before ? nounsLike(before, g) : []) ? 'it' : p;
  };
  /** participle phrases said before their clause */
  const fronted: string[] = [];
  const nounNot = new Set<number>();
  for (const l of r.links) if (l.type === 'and') {
    const j = joinOf(l.from, l.to);
    if (j.openTok !== undefined) {
      used.add(j.openTok);
      if (j.open === 'not') nounNot.add(j.openTok);
    }
  }
  const nots = toks.flatMap((_, k) => (!nounNot.has(k) && negAt(k) ? [k] : []));
  if (nots.length) used.add(nots[0]);
  // "kor is gerre le dikt" (says that he does not run): a "not" beside the infinitive is the infinitive's own; with "can"
  // and "must" it is the whole verb's ("cannot run")
  const infNot = new Map<number, number>();
  for (const k of nots)
    infinitiveNot(syn, k, (i) => {
      const l = r.links.find((x) => x.from === i && x.type === 'complement' && toks[i]?.kind === 'verb');
      const mw = l && wordAt(l.to);
      if (!l || !mw) return false;
      if (MODAL_GLOSS.test(cleanGloss(primaryGloss(mw)))) {
        // "says that he cannot run": "can" hangs on another verb itself, so the "not" is its own
        if (linkFrom(l.to, 'complement') === undefined) return false;
        infNot.set(l.to, k);
        return true;
      }
      infNot.set(i, k);
      return true;
    });
  const infNots = new Set(infNot.values());

  // a comparative adjective ("better") and what it's compared with ("than the girl")
  const cmpRule = resolveSyntax(lang).comparison;
  // "the best": a degree value meaning superlative
  const isSuperlative = (i: number) =>
    Object.entries(toks[i].bundle ?? {}).some(([c, v]) => {
      const cat = lang.grammar.categories.find((x) => x.id === c);
      return !!cat && valueMeans(cat, v) === 'superlative';
    });
  const isComparative = (i: number) => !!cmpRule?.degree && Object.keys(cmpRule.degree).length > 0 && Object.entries(cmpRule.degree).every(([c, v]) => toks[i].bundle?.[c] === v);
  const adjText = (i: number): string => {
    const w = wordAt(i);
    if (isPronoun(w)) return pronounWord(i, false, true);
    const g = w ? cleanGloss(primaryGloss(w)) : `[${toks[i].text}]`;
    if (isSuperlative(i)) return englishSuperlative(g);
    if (!isComparative(i)) return g;
    const than = r.links.filter((l) => l.to === i && l.type === 'comparison');
    for (const l of than) used.add(l.from);
    // the word for "than" itself
    toks.forEach((t, k) => {
      if (t.wordId && cmpRule?.wordId && t.wordId === cmpRule.wordId) used.add(k);
    });
    return [englishComparative(g), ...than.map((l) => 'than ' + np(l.from, true))].join(' ');
  };
  // participles of absolute phrases: rendered as their own clause, not as adjectives
  const absPtcp = new Set<number>();
  for (const l of r.links.filter((x) => x.type === 'absolute')) {
    const p = r.links.find((x) => x.to === l.from && x.type === 'modifier' && wordAt(x.from)?.participleOf);
    if (p) absPtcp.add(p.from);
  }
  const absMode = resolveSyntax(lang).absolute?.english ?? 'tense';
  // with "to be", the subject's adjectives are what's said of it: "the house is good", not "the good house is"
  // "Qui cantat, bonus est" (he who sings is good): a relative clause with no noun before it is the subject of the
  // clause after it, when that one says none: "he who …", "those who …", "that which …"
  const headlessRel = new Set<number>();
  const headlessSubject = new Map<number, () => string>();
  r.clauses.forEach((c, k) => {
    const next = r.clauses[k + 1];
    if (c.kind || !next || next.kind) return;
    const rt = c.toks.find((t) => wordAt(t)?.special === 'relative' && !r.links.some((l) => l.from === t && l.type === 'relative'));
    const nextVerb = next.toks.find((t) => toks[t].role === 'verb');
    if (rt === undefined || nextVerb === undefined || r.links.some((l) => l.to === nextVerb && l.type === 'subject')) return;
    headlessRel.add(k);
    const b = toks[rt].bundle ?? {};
    const plural = nounNumber(lang, b);
    const g = Object.entries(b).map(([cid, vid]) => lang.grammar.categories.find((x) => x.id === cid)?.values.find((x) => x.id === vid)).find((x) => x && /^(masc|fem|neut)/i.test(x.name));
    const lead = plural ? 'those' : g && /^neut/i.test(g.name) ? 'that' : g && /^fem/i.test(g.name) ? 'she' : 'he';
    headlessSubject.set(k + 1, () => `${lead} ${clause(k, true)}`);
  });
  // a clause with no subject of its own, after a comma or a joining word like "and", right after a clause with a subject
  // and a verb in the same person and number: it shares that subject
  const sharesSubject = (ci: number, f: Partial<VerbFeatures>): boolean => {
    const cl = r.clauses[ci];
    const prev = r.clauses[ci - 1];
    if (!prev || cl.kind || prev.kind || f.mood === 'imperative' || f.mood === 'infinitive') return false;
    if (cl.joiner !== undefined && !coordinates(wordAt(cl.joiner)!)) return false;
    // not after a clause of its own kind ("since that had been announced, [he] hastens")
    if (prev.joiner !== undefined && !coordinates(wordAt(prev.joiner)!)) return false;
    if (cl.toks.some((k) => toks[k].kind === 'noun' && r.links.some((l) => l.from === k && l.type === 'subject'))) return false;
    const pv = prev.toks.find((k) => toks[k].role === 'verb');
    if (pv === undefined) return false;
    const pf = verbFeatures(lang, toks[pv].bundle ?? {});
    // the one before has the subject, or shares it itself ("runs, sees and sings")
    if (!r.links.some((l) => l.to === pv && l.type === 'subject' && toks[l.from].kind === 'noun') && !sharesSubject(ci - 1, pf)) return false;
    return (pf.person ?? 3) === (f.person ?? 3) && !!pf.plural === !!f.plural && (f.person ?? 3) === 3;
  };
  const asPredicate = new Set<number>();
  for (const l of r.links.filter((x) => x.type === 'subject')) {
    const vw = wordAt(l.to);
    if (!vw || !isCopula(vw) || r.links.some((x) => x.to === l.to && x.type === 'object')) continue;
    // "Who is the good boy?": "who" is what's said of him, so the adjective describes him
    if (r.links.some((x) => x.to === l.to && x.type === 'complement' && wordAt(x.from)?.special === 'question')) continue;
    for (const m of r.links.filter((x) => x.to === l.from && x.type === 'modifier')) {
      const mw = wordAt(m.from);
      // "rit domeb kor bono" (there is a good boy in the house): with "to be" first, an adjective right after its noun
      // on the adjectives' usual side describes it
      const beFirst = existentialMode(syn) === 'beFirst' && l.to < l.from;
      const attributive = beFirst && (syn.adjective === 'after' ? m.from === l.from + 1 : m.from === l.from - 1);
      if (mw && !mw.participleOf && !isPronoun(mw) && !isArticle(syn, mw) && !attributive) asPredicate.add(m.from);
    }
  }
  // "Galyu rin omna divoru" (all Gaul is divided): with "to be" and no other predicate, a passive participle parted from its
  // noun, or the one next to the verb, is what's said of the subject; the other adjectives describe it
  const ptcpPredicate = (l: { from: number; to: number }): number | undefined => {
    const ps = r.links.filter((x) => x.to === l.from && x.type === 'modifier' && !absPtcp.has(x.from) && !!wordAt(x.from)?.participleOf && participleDef(lang, wordAt(x.from)!)?.english === 'ed').map((x) => x.from);
    if (!ps.length || r.links.some((x) => x.to === l.to && x.type === 'complement')) return undefined;
    const others = r.links.filter((x) => x.to === l.from && x.type === 'modifier' && !ps.includes(x.from) && !isPronoun(wordAt(x.from)) && !isArticle(syn, wordAt(x.from))).map((x) => x.from);
    return ps.find((p) => {
      if (p < l.to !== l.from < l.to) return true;
      return others.every((o) => o < l.to === l.from < l.to && Math.abs(o - l.to) > Math.abs(p - l.to)) && !r.links.some((x) => x.to === l.to && ['location', 'oblique'].includes(x.type));
    });
  };
  for (const l of r.links.filter((x) => x.type === 'subject')) {
    const vw = wordAt(l.to);
    if (!vw || !isCopula(vw)) continue;
    const p = ptcpPredicate(l);
    if (p === undefined) continue;
    for (const m of r.links.filter((x) => x.to === l.from && x.type === 'modifier')) asPredicate.delete(m.from);
    asPredicate.add(p);
  }
  // "Is pagus appellabatur Tigurinus" (that canton was called Tigurine): with a passive "call", "make", what's said of
  // the subject comes after the verb, when it stands after the verb
  for (const l of r.links.filter((x) => x.type === 'subject')) {
    const vw = wordAt(l.to);
    if (!vw || linkingOf(vw) !== 'object' || verbFeatures(lang, toks[l.to].bundle ?? {}, vw).voice !== 'passive') continue;
    for (const m of r.links.filter((x) => x.to === l.from && x.type === 'modifier' && x.from > l.to && x.from > l.from)) {
      const mw = wordAt(m.from);
      if (mw && !mw.participleOf && !isPronoun(mw) && !isArticle(syn, mw)) asPredicate.add(m.from);
    }
  }

  // who the clause is about: for "himself" and "his own"
  const subjectOfClause = (i: number): { person: 1 | 2 | 3; plural: boolean; gender?: 'm' | 'f' | 'n'; personKind: boolean } => {
    const cl = r.clauses.find((c) => c.toks.includes(i));
    const vt = cl?.toks.find((k) => toks[k].role === 'verb');
    const sl = vt !== undefined ? r.links.find((l) => l.to === vt && l.type === 'subject') : undefined;
    if (sl && sl.from !== i) {
      const sw = wordAt(sl.from);
      const b = toks[sl.from].bundle ?? {};
      const pf = verbFeatures(lang, b);
      const gender = Object.entries({ ...(sw ? fixedOf(sw) : {}), ...b }).map(([c, v]) => {
        const cat = lang.grammar.categories.find((x) => x.id === c);
        return cat ? genderOf(cat, v) : undefined;
      }).find(Boolean);
      if (isPronoun(sw) && pf.person) return { person: pf.person, plural: !!pf.plural, gender, personKind: true };
      return { person: 3, plural: nounNumber(lang, b), gender, personKind: !!sw?.kinds?.includes('person') };
    }
    const vf = vt !== undefined ? verbFeatures(lang, toks[vt].bundle ?? {}) : undefined;
    return { person: vf?.person ?? 3, plural: !!vf?.plural, personKind: false };
  };
  const fixedOf = (w: Word) => Object.fromEntries(Object.entries(w.fixed ?? {}).filter(([, v]) => typeof v === 'string')) as Bundle;
  /** "who" or "what", "someone" or "something": what the verb needs for this word's role decides; else the first */
  const personOrThing = (i: number): string | undefined => {
    const w = wordAt(i)!;
    const gl = w.meanings.map((m) => cleanGloss(m.gloss).toLowerCase());
    const thingG = gl.find((g) => /^(what|something|which)$/.test(g));
    const personG = gl.find((g) => /^(who|someone|somebody)$/.test(g));
    if (!thingG || !personG) return undefined;
    // in the neuter it's a thing: "eɪpae" = something, "ōpēnae" = what
    const neuter = Object.entries(toks[i].bundle ?? {}).some(([c, x]) => {
      const cat = lang.grammar.categories.find((y) => y.id === c);
      return !!cat && genderOf(cat, x) === 'n';
    });
    if (neuter) return thingG;
    const l = r.links.find((x) => x.from === i && (x.type === 'subject' || x.type === 'object'));
    const vw = l ? wordAt(l.to) : undefined;
    const req = vw ? (l!.type === 'subject' ? vw.subjectKinds : vw.objectKinds) : undefined;
    // only a verb done by (or to) things alone makes it "what": one that living things or agents do is "who"
    return req?.length && !req.some((k) => ['person', 'living', 'agent', 'animal'].includes(k)) ? thingG : personG;
  };
  /** A pronoun with no person of its own, said in English: this / these, that / those, himself, his own… */
  const pronounWord = (i: number, asObject: boolean, asModifier = false): string => {
    const w = wordAt(i)!;
    const g = cleanGloss(primaryGloss(w)).toLowerCase();
    const plural = nounNumber(lang, toks[i].bundle);
    if (g === 'this') return plural ? 'these' : 'this';
    if (g === 'that') return plural ? 'those' : 'that';
    if (plural && !asModifier && /^(other|another)$/.test(g)) return 'others';
    if (g === 'self' || g === 'own') {
      const s = subjectOfClause(i);
      const who = s.person === 1 ? (s.plural ? 'we' : 'I') : s.person === 2 ? 'you' : s.plural ? 'they' : s.gender === 'f' && s.personKind ? 'she' : s.gender === 'm' && s.personKind ? 'he' : s.personKind ? 'he' : 'it';
      if (g === 'own') return `${{ I: 'my', we: 'our', you: 'your', they: 'their', she: 'her', he: 'his', it: 'its' }[who]} own`;
      return { I: 'myself', we: 'ourselves', you: s.plural ? 'yourselves' : 'yourself', they: 'themselves', she: 'herself', he: 'himself', it: 'itself' }[who]!;
    }
    if (asModifier) return g;
    const pt = personOrThing(i);
    if (pt === 'something' || pt === 'what') return plural ? 'some things' : pt;
    if (plural && g === 'someone') return 'some people';
    if (plural && g === 'something') return 'some things';
    return asObject ? (OBJ_PRONOUN[g] ?? g) : g;
  };
  const gdvTo = new Set<number>();
  /** the relative clauses on a noun: "who runs", and a verb joined to it ("and walks") */
  const relClausesOf = (i: number) => r.clauses.map((c, k) => ({ c, k })).filter(({ c }) => c.kind === 'relative' && c.head !== undefined && linkFrom(c.head, 'relative')?.to === i).map(({ k }) => k);
  /** who / whom for people, which for things, from the noun the relative clause hangs on */
  const relativeWord = (i: number, asObject: boolean): string => {
    const ante = linkFrom(i, 'relative')?.to;
    const aw = ante !== undefined ? wordAt(ante) : undefined;
    const ag = aw ? cleanGloss(primaryGloss(aw)).toLowerCase() : '';
    const personal = !!aw && (aw.kinds?.includes('person') || (isPronoun(aw) && !/^(this|that|something|it)$/.test(ag) && (ag !== 'that' && ag !== 'this')));
    const thing = !!aw && !personal;
    return thing ? 'which' : asObject ? 'whom' : 'who';
  };
  const np = (i: number, asObject = false): string => {
    used.add(i);
    const t = toks[i];
    const w = wordAt(i);
    if (!w) return `[${t.text}]`;
    const base = primaryGloss(w);
    // "Das ist das Haus": a relative word outside a relative clause points at something ("that", "those")
    if (w.special === 'relative' && linkFrom(i, 'relative') === undefined && !r.clauses.some((c) => c.kind === 'relative' && c.toks.includes(i)) && (() => { const sl = linkFrom(i, 'subject'); const vw = sl && wordAt(sl.to); return !!vw && isCopula(vw) && (r.links.some((l) => l.to === sl!.to && l.type === 'complement') || r.links.some((l) => l.to === i && l.type === 'modifier' && l.from > sl!.to)); })()) return nounNumber(lang, t.bundle) ? 'those' : 'that';
    if (w.special === 'relative') return relativeWord(i, asObject);
    if (isPronoun(w)) {
      // a pronoun keeps what hangs on it: "someone who runs", "this and that"
      const qb = w.special === 'question' ? (personOrThing(i) ?? base) : base;
      let s = saidPronoun(i, asObject) ?? (w.special ? (asObject && qb === 'who' ? 'whom' : asObject ? (OBJ_PRONOUN[qb.toLowerCase()] ?? qb) : qb) : pronounWord(i, asObject));
      for (const k of relClausesOf(i)) s += ' ' + clause(k, true);
      for (const l of linksTo(i, 'and')) s += ` ${joinOf(i, l.from).word} ` + np(l.from, asObject);
      const o = linksTo(i, 'and')[0];
      return o && joinOf(i, o.from).open ? `${joinOf(i, o.from).open} ${s}` : s;
    }
    const plural = nounNumber(lang, t.bundle);
    const wdef = w.participleOf ? participleDef(lang, w) : undefined;
    if (wdef?.kind === 'gerund' || wdef?.kind === 'supine') return cleanGloss(base);
    // a gerundive with its noun in place of a gerund and object: "ad urbem capiendam" = for taking the city
    const gdv = linksTo(i, 'modifier').find((l) => {
      const mw = wordAt(l.from);
      return !!mw?.participleOf && participleDef(lang, mw)?.kind === 'gerundive';
    });
    if (gdv) {
      used.add(gdv.from);
      const gw = wordAt(gdv.from)!;
      const vw = ctx.byId.get(gw.participleOf!.verbId);
      const h = head(vw ? primaryGloss(vw) : primaryGloss(gw));
      // "ad eas res conficiendas" (to carry out these things): its "this" / "that" stays
      const dem = linksTo(i, 'modifier').find((l) => l.from !== gdv.from && isPronoun(wordAt(l.from)));
      if (dem) used.add(dem.from);
      const detW = dem ? adjText(dem.from) : 'the';
      // after "to" / "for": "to carry out the things"
      if (gdvTo.has(i)) return ['to', h.head, h.rest, detW, plural ? pluralOf(base, w) : base].filter(Boolean).join(' ');
      return [ingOf(h.head), h.rest, detW, plural ? pluralOf(base, w) : base].filter(Boolean).join(' ');
    }
    // the language's own article: "a" / "an", "the", "no" ("kein Haus" = no house); none means "the"
    const artLink = linksTo(i, 'modifier').find((l) => isArticle(syn, wordAt(l.from)));
    if (artLink) used.add(artLink.from);
    const artGloss = artLink ? cleanGloss(primaryGloss(wordAt(artLink.from)!)).toLowerCase() : undefined;
    const mods = linksTo(i, 'modifier').filter((l) => !absPtcp.has(l.from) && !asPredicate.has(l.from) && l.from !== artLink?.from).map((l) => {
      used.add(l.from);
      return adjText(l.from);
    });
    const noun = plural ? pluralOf(base, w) : base;
    const ands = linksTo(i, 'and').map((l) => ({ text: np(l.from, asObject), ...joinOf(i, l.from) }));
    // a pronoun owner is "my", "his"…; others follow: "the house of the man"
    const ownerLinks = linksTo(i, 'possessor');
    const possWord = (j: number) => (wordAt(j)?.special === 'relative' || wordAt(j)?.special === 'question' ? 'whose' : isPronoun(wordAt(j)) ? (saidPronoun(j, false) === 'it' ? 'its' : englishPossessive(lang, toks[j].bundle)) : undefined);
    const det = ownerLinks.map((l) => possWord(l.from)).find(Boolean);
    // (one joined to another owner is said with it: "the house of the boy and the girl")
    const saidWith = (j: number) => r.links.some((x) => x.type === 'and' && x.from === j && ownerLinks.some((o) => o.from === x.to && !possWord(o.from)));
    const owners = ownerLinks.filter((l) => !possWord(l.from) && !saidWith(l.from)).map((l) => np(l.from));
    for (const l of ownerLinks) if (possWord(l.from)) used.add(l.from);
    // a name has no "the" ("Marcus"), but a people in the plural does ("the Romans")
    const proper = /^[A-Z]/.test(base) && !plural;
    // "this girl", "his own house": a pronoun before the noun takes the place of "the"
    const pronMods = linksTo(i, 'modifier').filter((l) => isPronoun(wordAt(l.from))).map((l) => adjText(l.from));
    // participles of more than one word ("having been praised"), or with their own object ("praising the boy"), follow the noun
    const after: string[] = [];
    for (const l of linksTo(i, 'modifier')) {
      const mw = wordAt(l.from);
      if (!mw?.participleOf || absPtcp.has(l.from) || asPredicate.has(l.from)) continue;
      const pobj = r.links.filter((x) => x.to === l.from && x.type === 'object');
      const pag = r.links.filter((x) => x.to === l.from && x.type === 'agent');
      const text = adjText(l.from);
      const said = [text, ...pobj.map((o) => np(o.from, true)), ...pag.map((o) => 'by ' + np(o.from, true))].join(' ');
      // "Seeing the girl, the boy …": set off by commas, it's said first
      if (r.clauses.some((c) => c.phrase?.includes(l.from))) fronted.push(said);
      else if (/\s/.test(text) || pobj.length || pag.length) after.push(said);
    }
    // "the king himself": an intensive pronoun follows its noun; "all the enemies": "all" and "both" come before "the"
    const selfMods = pronMods.filter((m) => /self$|selves$/.test(m));
    const detMods = pronMods.filter((m) => !selfMods.includes(m));
    const quant = mods.filter((m) => /^(all|both|half)$/.test(m));
    // "the things belonging to others": a describing word said in several English words ("-ing …", "of …") follows the noun
    const longMods = mods.filter((m) => !pronMods.includes(m) && /^\w+ing (to|of|with|from|for|in)\b/.test(m) && !after.some((a) => a === m || a.startsWith(m + ' ')));
    after.unshift(...longMods);
    const otherMods = mods.filter((m) => !pronMods.includes(m) && !quant.includes(m) && !fronted.some((a) => a === m || a.startsWith(m + ' ')) && !after.some((a) => a === m || a.startsWith(m + ' ')));
    const artWord = artGloss === undefined ? undefined : /^(a|an)$/.test(artGloss) ? (plural ? '' : 'a') : artGloss === 'no' ? 'no' : /^(some)$/.test(artGloss) ? 'some' : 'the';
    let s = [...quant, det ?? (detMods.length ? detMods.join(' ') : proper ? '' : (artWord ?? 'the')), ...otherMods, noun, ...selfMods].filter(Boolean).join(' ');
    // "a apple" → "an apple"
    s = s.replace(/^((?:all |both )?)a ([aeiou])/i, '$1an $2');
    if (after.length) s += after.some((a) => /^(having|about)\b/.test(a)) ? `, ${after.join(', ')},` : ` ${after.join(' ')}`;
    if (owners.length) s += ' of ' + owners.join(' and ');
    // A relative clause follows its noun: "the mother whom the father praises".
    for (const k of relClausesOf(i)) s += ' ' + clause(k, true);
    for (const a of ands) s += a.word === ',' ? `, ${a.text}` : ` ${a.word} ${a.text}`;
    if (ands[0]?.open) s = `${ands[0].open} ${s}`;
    return s;
  };

  const pp = (i: number, prep?: string) => {
    // "ad eas res conficiendas": "to" with a gerundive is the infinitive's "to"
    const toGdv = !!prep && /^(to|towards?|for)$/i.test(prep) && linksTo(i, 'modifier').some((l) => { const mw = wordAt(l.from); return !!mw?.participleOf && participleDef(lang, mw)?.kind === 'gerundive'; });
    if (toGdv) gdvTo.add(i);
    const s = np(i, true);
    return prep && !toGdv ? `${prep} ${s}` : s;
  };

  /** a phrase in a case of its own beside a verb: "with the sword", "to the girl", "by the boy" */
  const obliqueText = (l: { from: number; type: string }, passive: boolean): string => {
    // with a passive verb, the bare instrumental is who does it: "praised by the boy" (otherwise "with")
    const agent = passive ? passiveAgent(lang, syn) : undefined;
    if (agent?.case && Object.entries(agent.case).every(([c, x]) => toks[l.from].bundle?.[c] === x)) return pp(l.from, 'by');
    // a case with many uses (the Latin ablative), not told its English: as the instrument, a thing is "with" ("fight with swords")
    const explicit = Object.entries(toks[l.from].bundle ?? {}).some(([cid, vid]) => lang.grammar.categories.find((c) => c.id === cid)?.values.find((x) => x.id === vid)?.english?.prep);
    const thing = !wordAt(l.from)?.kinds?.some((k) => k === 'place' || k === 'person');
    if (l.type === 'instrument' && !explicit && thing) return pp(l.from, 'with');
    return pp(l.from, prepOfBundle(lang, syn, toks[l.from].bundle).prep ?? (l.type === 'indirect' ? 'to' : l.type === 'location' ? 'in' : 'with'));
  };
  /** the English of a preposition or postposition here: "by" and "from" in one word is "by" only beside a passive verb */
  const adpositionText = (i: number, passive: boolean): string => {
    const pg = cleanGloss(toks[i].gloss);
    if (!/^by$/i.test(pg) || passive) return pg;
    return wordAt(i)?.meanings.map((m) => cleanGloss(m.gloss)).find((g) => !/^by$/i.test(g)) ?? pg;
  };
  const joinedNoun = (k: number) => r.links.some((x) => x.from === k && x.type === 'and');
  /** what an infinitive hangs on another: "to flee" in "tries to flee" */
  const innerInf = (i: number) => r.links.find((x) => x.to === i && x.type === 'complement' && toks[x.from].kind === 'verb')?.from;
  /** an infinitive with its own object, phrases and infinitive, after the verb it hangs on ("to", or not after "can") */
  const infText = (i: number, to: boolean): string[] => {
    used.add(i);
    const g = wordAt(i) ? primaryGloss(wordAt(i)!) : `[${toks[i].text}]`;
    const not = infNot.has(i) ? ['not'] : [];
    if (not.length) used.add(infNot.get(i)!);
    const iw = wordAt(i);
    const inner = innerInf(i);
    if (inner !== undefined && MODAL_GLOSS.test(cleanGloss(g))) return [...not, ...(to ? ['to'] : []), ...(/must|have/.test(g) ? ['have'] : ['be', 'able']), ...infText(inner, true)];
    if (verbFeatures(lang, toks[i].bundle ?? {}, iw).voice === 'passive') return [...not, ...(to ? ['to'] : []), 'be', ppOf(head(g).head, iw), head(g).rest, ...infRest(i)];
    return [...not, ...(to ? ['to'] : []), head(g).head, head(g).rest, ...infRest(i)];
  };
  /** what follows an infinitive: its object, its phrases, and the infinitive that hangs on it */
  const infRest = (i: number): string[] => {
    const passive = verbFeatures(lang, toks[i].bundle ?? {}, wordAt(i)).voice === 'passive';
    const out = r.links.filter((x) => x.to === i && x.type === 'object' && !joinedNoun(x.from)).map((o) => np(o.from, true));
    for (const x of r.links) if (x.to === i && ['indirect', 'location', 'instrument', 'oblique'].includes(x.type) && !joinedNoun(x.from)) out.push(obliqueText(x, passive));
    // with several halves ("came through the river and took the city"), each keeps its own prepositional phrases
    const cl = r.clauses.find((c) => c.toks.includes(i));
    const infs = cl ? cl.toks.filter((k) => toks[k].kind === 'verb' && linkFrom(k, 'complement')) : [];
    if (cl && infs.length > 1)
      for (const k of cl.toks) {
        if (toks[k].role !== 'adposition' || used.has(k)) continue;
        const its = /V$/.test(syn.wordOrder) ? infs.find((x) => x > k) : [...infs].reverse().find((x) => x < k);
        const n = r.links.find((l) => l.to === k && l.type === 'adposition');
        if (its !== i || !n || used.has(n.from)) continue;
        used.add(k);
        out.push(pp(n.from, adpositionText(k, passive)));
      }
    const inner = innerInf(i);
    if (inner !== undefined) {
      const s0 = r.links.find((x) => x.to === inner && x.type === 'subject');
      const w = wordAt(i);
      // "orders the soldiers to fight", "says that the king runs"
      if (s0 && !(w && TO_VERB(w))) {
        const plural = nounNumber(lang, toks[s0.from].bundle);
        used.add(inner);
        out.push('that', np(s0.from), ...englishVerb(primaryGloss(wordAt(inner)!), { tense: 'present', aspect: 'simple', mood: 'indicative', voice: 'active', person: 3, plural, negative: infNot.has(inner) }, wordAt(inner)).words, ...infRest(inner));
      } else out.push(...(s0 ? [np(s0.from, true)] : []), ...infText(inner, true));
    }
    return out;
  };
  /** what's left of a clause that isn't said yet: phrases with a preposition, times and adverbs */
  const clausePhrases = (cl: CheckResult['clauses'][number], passive: boolean): string[] => {
    const out: string[] = [];
    for (const i of cl.toks) {
      if (toks[i].role !== 'adposition' || used.has(i)) continue;
      const n = r.links.find((l) => l.to === i && l.type === 'adposition');
      if (!n || used.has(n.from)) continue;
      used.add(i);
      out.push(pp(n.from, adpositionText(i, passive)));
    }
    for (const i of cl.toks)
      if (!used.has(i) && toks[i].wordId && (toks[i].kind === 'adverb' || (toks[i].kind === 'other' && !negAt(i))) && toks[i].role !== 'joiner' && toks[i].role !== 'auxiliary' && !coordinates(wordAt(i)!)) {
        used.add(i);
        out.push(cleanGloss(primaryGloss(wordAt(i)!)));
      }
    return out;
  };
  /** "Riri astoranon. Kakubon tarad." (He would sing …): the subject of the sentence just before, when the verb fits it */
  const subjectBefore = (vw: Word, passive: boolean): string => {
    const s = was();
    const sw = s?.wordId ? ctx.byId.get(s.wordId) : undefined;
    if (!s || (sw && ['mismatch', 'wrong'].includes(fits(lang, vw, passive ? 'object' : 'subject', sw)))) return 'it';
    return s.said;
  };
  const singularWord = (sw: Word, g: 'm' | 'f' | 'n' | undefined) => (!sw.kinds?.includes('person') ? 'it' : ({ m: 'he', f: 'she', n: 'it' } as const)[g ?? 'n']);
  /** the genders that what's said of a clause's subject can have ("pene" = good, of a neuter noun), when nothing says the subject */
  const saidGenders = (cl: CheckResult['clauses'][number]): Set<string> | undefined => {
    const a = cl.toks.find((k) => toks[k].kind === 'adjective' && toks[k].text && !isPronoun(wordAt(k)) && !r.links.some((l) => l.from === k));
    if (a === undefined || !genderAt(toks[a])) return undefined;
    const rest = (b: Bundle) => JSON.stringify(Object.entries(b).filter(([c, v]) => { const cat = lang.grammar.categories.find((x) => x.id === c); return !cat || !genderOf(cat, v); }).sort());
    const own = rest(toks[a].bundle ?? {});
    const all = glossText(lang, toks[a].text).flatMap((t) => t.readings).filter((e) => e.wordId === toks[a].wordId && e.bundle && rest(e.bundle) === own).map((e) => genderAt({ ...toks[a], bundle: e.bundle! }));
    return new Set([genderAt(toks[a])!, ...all.filter((x) => !!x)] as string[]);
  };
  /** A subject left out: the one before it, unless what's said of it has another gender ("… sees the house. Is good (neuter)"). */
  const leftOutSubject = (ci: number, verbTok: number): SubjectSaid => {
    const said = droppedSubject(ci, verbTok) as SubjectSaid['said'];
    const gs = saidGenders(r.clauses[ci]);
    const mine = said === 'he' ? 'm' : said === 'she' ? 'f' : undefined;
    const from = r.clauses[ci - 1] ? undefined : was();
    if (!gs || (mine ?? from?.gender) === undefined || gs.has((mine ?? from!.gender)!)) return { said, gender: mine ?? from?.gender, wordId: from?.wordId, pronoun: true };
    const earlier = toks.slice(0, Math.min(...r.clauses[ci].toks));
    for (const ts of [earlier, before?.tokens ?? []])
      for (const g of gs as Set<'m' | 'f' | 'n'>) {
        const n = nounsOf(ts, g).pop();
        if (n) return { said: singularWord(n, g), gender: g, wordId: n.id, pronoun: true };
      }
    return { said: 'it', pronoun: true };
  };
  /**
   * A subject left out in the 3rd person singular is the subject of the clause before ("When the mother came, she opened
   * the door", "the boy whom she loves"), when the verb fits it: he, she or it.
   */
  const droppedSubject = (ci: number, verbTok: number, seen = 0): string => {
    const cl = r.clauses[ci];
    const before = cl.kind === 'relative' && cl.parent !== undefined ? cl.parent : ci - 1;
    const b = r.clauses[before];
    const vw = wordAt(verbTok);
    if (!b && !cl.kind && vw && !vw.impersonal) return subjectBefore(vw, verbFeatures(lang, toks[verbTok].bundle ?? {}, vw).voice === 'passive');
    if (!b || seen > 5 || !vw || vw.impersonal || (cl.kind && cl.kind !== 'relative')) return 'it';
    const bv = b.toks.find((k) => toks[k].role === 'verb');
    if (bv === undefined) return 'it';
    const sl = r.links.find((l) => l.to === bv && l.type === 'subject');
    if (!sl) return b.kind ? 'it' : droppedSubject(before, bv, seen + 1);
    const n = sl.from;
    const sw = wordAt(n);
    const b0 = { ...(sw ? fixedOf(sw) : {}), ...(toks[n].bundle ?? {}) };
    if (!sw || sw.special || nounNumber(lang, b0) || r.links.some((l) => l.to === n && l.type === 'and')) return 'it';
    // not the noun the relative clause is about ("the boy whom … loves" isn't loved by himself)
    if (cl.head !== undefined && linkFrom(cl.head, 'relative')?.to === n) return 'it';
    const passive = verbFeatures(lang, toks[verbTok].bundle ?? {}, vw).voice === 'passive';
    if (['mismatch', 'wrong'].includes(fits(lang, vw, passive ? 'object' : 'subject', sw))) return 'it';
    if (isPronoun(sw)) return englishPronoun(lang, b0, false)?.replace(/^(I|we|you|they)$/, 'it') ?? 'it';
    const g = Object.entries(b0).map(([c, v]) => { const cat = lang.grammar.categories.find((x) => x.id === c); return cat ? genderOf(cat, v) : undefined; }).find(Boolean);
    return !sw.kinds?.includes('person') ? 'it' : g === 'f' ? 'she' : g === 'm' ? 'he' : 'it';
  };

  /** verbs already said: a clause that takes its verb from another leaves it out ("the boy sees the girl, the girl the man") */
  const saidVerbs = new Set<number>();
  const rootOf = (i: number) => toks[i].repeats ?? i;
  /** clauses said with "would" */
  const saidWould = new Set<number>();
  const clause = (ci: number, embedded = false): string => {
    const cl = r.clauses[ci];
    const verbTok = cl.toks.find((i) => toks[i].role === 'verb');
    const words: string[] = [];
    if (verbTok === undefined) {
      // "to be" left out ("tiri peni" = the boy is good): the noun and what's said of it
      if ((syn.copulaDrop ?? 'never') !== 'never') {
        const ns = cl.toks.filter((k) => toks[k].kind === 'noun' && !linkFrom(k));
        if (ns.length) {
          const head = ns[0];
          const adjs = linksTo(head, 'modifier').filter((l) => !isPronoun(wordAt(l.from)));
          // a second noun completes it only in the same case ("kor materm" isn't "the boy is a mother")
          const caseIds = Object.keys(syn.roleMarking.subject ?? {});
          const second = ns.length > 1 && caseIds.every((c) => toks[ns[1]].bundle?.[c] === toks[head].bundle?.[c]) ? ns[1] : undefined;
          if (adjs.length || second !== undefined) {
            const adjWords = adjs.map((l) => adjText(l.from));
            for (const l of adjs) used.add(l.from);
            const plural = nounNumber(lang, toks[head].bundle);
            const subjText = adjs.length ? np(head).replace(new RegExp(`\\b(${adjWords.join('|')}) `, 'g'), '') : np(head);
            const p2 = second !== undefined ? np(second) : '';
            const pred = adjs.length ? adjWords.join(' and ') : p2.replace(/^the /, /^the [aeiou]/i.test(p2) ? 'an ' : 'a ');
            return `${subjText} ${plural ? 'are' : 'is'} ${pred}`;
          }
          // "Книга здесь" (the book is here), "Книга для брата" (the book is for the brother)
          const advs = cl.toks.filter((k) => toks[k].kind === 'adverb' && !used.has(k));
          const adps = cl.toks.filter((k) => toks[k].role === 'adposition' || toks[k].kind === 'adposition');
          if (advs.length || adps.length) {
            const plural = nounNumber(lang, toks[head].bundle);
            const subjText = np(head);
            const rest: string[] = [];
            for (const k of adps) {
              used.add(k);
              const n = r.links.find((l) => l.to === k && l.type === 'adposition');
              if (n && !used.has(n.from)) rest.push(pp(n.from, cleanGloss(toks[k].gloss)));
            }
            for (const k of advs) {
              used.add(k);
              rest.push(cleanGloss(primaryGloss(wordAt(k)!)));
            }
            return `${subjText} ${plural ? 'are' : 'is'} ${rest.join(' ')}`;
          }
        }
      }
      // no verb: just the phrases. Beside a command it's who is called: "Tir, geris!" = "Boy, run!"
      const vocCase = (k: number) => Object.entries(toks[k].bundle ?? {}).some(([cid, vid]) => /^vocative/i.test(lang.grammar.categories.find((x) => x.id === cid)?.values.find((x) => x.id === vid)?.name ?? ''));
      const nounToks = cl.toks.filter((k) => toks[k].kind === 'noun');
      const ci1 = r.clauses.indexOf(cl);
      const nextCl = r.clauses[ci1 + 1];
      const beforeOwnSubject = nounToks.length === 1 && cl.toks.length === 1 && !!nextCl && !nextCl.kind && nextCl.toks.some((k) => r.links.some((l) => l.from === k && l.type === 'subject'));
      const calling = beforeOwnSubject || (nounToks.length > 0 && nounToks.every(vocCase)) || r.clauses.some((c) => c !== cl && c.toks.some((k) => toks[k].role === 'verb' && verbFeatures(lang, toks[k].bundle ?? {}).mood === 'imperative'));
      for (const i of cl.toks) if (!used.has(i) && toks[i].kind === 'noun' && !linkFrom(i)) words.push(calling ? np(i).replace(/\bthe /g, '') : np(i));
      return words.join(' ');
    }
    used.add(verbTok);
    const v = wordAt(verbTok);
    const vt = toks[verbTok];
    // obligation: a gerundive with "to be" ("mihi legendum est" = I have to read; "delenda est" = must be destroyed)
    if (v?.participleOf && participleDef(lang, v)?.kind === 'gerundive') {
      const aux = r.links.find((l) => l.to === verbTok && l.type === 'auxiliary');
      if (aux) used.add(aux.from);
      const tf = verbFeatures(lang, aux ? (toks[aux.from].bundle ?? {}) : {});
      const past = tf.tense === 'past';
      const future = tf.tense === 'future';
      const vw = ctx.byId.get(v.participleOf.verbId);
      const h = head(vw ? primaryGloss(vw) : primaryGloss(v));
      const agentL = r.links.find((l) => l.to === verbTok && l.type === 'agent');
      const subjL = r.links.find((l) => l.to === verbTok && l.type === 'subject');
      const have = (who: string, plural: boolean) => (future ? 'will have' : past ? 'had' : plural || /^(i|you|we|they)$/i.test(who) ? 'have' : 'has');
      const j = cl.joiner !== undefined ? cleanGloss(toks[cl.joiner].gloss) : '';
      const notTok = nots.find((k) => cl.toks.includes(k) && !infNots.has(k));
      if (notTok !== undefined) used.add(notTok);
      // "is not to be strengthened": what mustn't be done
      const must = (who: string, plural: boolean) => (notTok === undefined ? have(who, plural) : future ? 'will not have' : /^i$/i.test(who) ? (past ? 'was not' : 'am not') : plural || /^(you|we|they)$/i.test(who) ? (past ? 'were not' : 'are not') : past ? 'was not' : 'is not');
      // who does it, with no setting for it: the one it's given to ("by the soldiers"), unless something is given
      const rest = () => [
        ...r.links.filter((l) => l.to === verbTok && ['indirect', 'location', 'instrument', 'oblique', 'time'].includes(l.type) && !joinedNoun(l.from) && !used.has(l.from)).map((l) => (l.type === 'indirect' && !agentL && vw?.valency !== 'ditransitive' && wordAt(l.from)?.kinds?.includes('person') ? pp(l.from, 'by') : l.type === 'time' ? pp(l.from, 'in') : obliqueText(l, true))),
        ...clausePhrases(cl, true),
      ];
      if (agentL) {
        const who = np(agentL.from);
        const thing = subjL ? np(subjL.from, true) : '';
        return [j, who, must(who, nounNumber(lang, toks[agentL.from].bundle)), 'to', h.head, h.rest, thing, ...rest()].filter(Boolean).join(' ');
      }
      const who = subjL ? np(subjL.from) : 'it';
      return [j, who, must(who, subjL ? nounNumber(lang, toks[subjL.from].bundle) : false), 'to be', ppOf(h.head, vw), h.rest, ...rest()].filter(Boolean).join(' ');
    }
    const f = verbFeatures(lang, vt.bundle ?? {}, v);
    const subjLink = r.links.find((l) => l.to === verbTok && l.type === 'subject');
    const objLinks = r.links.filter((l) => l.to === verbTok && l.type === 'object');
    const intransitive = v?.valency === 'intransitive';
    let subject = '';
    if (subjLink) {
      const sw = wordAt(subjLink.from);
      if (subjLink.shared) subject = '';
      else if (sw?.special === 'relative') subject = np(subjLink.from);
      else {
        subject = np(subjLink.from);
        f.plural = f.plural ?? nounNumber(lang, toks[subjLink.from].bundle);
        // "the boy and the girl sing", but "the boy or the girl sings": or / nor / but take the number of the nearest
        const ors = r.links.filter((l) => l.to === subjLink.from && l.type === 'and');
        const chain = (k: number): number[] => r.links.filter((l) => l.to === k && l.type === 'and').flatMap((l) => [l.from, ...chain(l.from)]);
        const words = chain(subjLink.from).map((k) => joinOf(k, r.links.find((l) => l.from === k && l.type === 'and')!.to).word);
        if (words.some((w) => w === 'and' || w === ',')) f.plural = true;
        else if (ors.length) f.plural = nounNumber(lang, toks[ors[ors.length - 1].from].bundle);
      }
    } else if (!headlessSubject.has(ci) && sharesSubject(ci, f)) {
      // "The boy runs, sees and sings": the next verbs in a list share the subject
      subject = '';
    } else if (headlessSubject.has(ci) && (f.person ?? 3) === 3) {
      subject = headlessSubject.get(ci)!();
    } else if (f.mood !== 'imperative' && f.mood !== 'infinitive') {
      const person = f.person ?? 3;
      subject = person === 1 ? (f.plural ? 'we' : 'I') : person === 2 ? 'you' : f.plural ? 'they' : leftOutSubject(ci, verbTok).said;
    }
    const relHead = cl.kind === 'relative' && cl.head !== undefined ? cl.head : undefined;
    // what the relative clause starts with: "who", "whom", "to whom", "with whom", "in which", "whose house"
    const relOwned = relHead !== undefined ? r.links.find((l) => l.from === relHead && l.type === 'possessor')?.to : undefined;
    const relFrontTok = relOwned ?? relHead;
    const relIsSubject = relFrontTok !== undefined && subjLink?.from === relFrontTok;
    let relFront = '';
    if (relHead !== undefined) {
      // "quarum unam" (one of which): an adjective standing for a noun takes "of which" / "of whom", not "whose"
      if (relOwned !== undefined && toks[relOwned].kind === 'adjective') {
        used.add(relHead);
        used.add(relOwned);
        const hw = wordAt(relHead);
        const ant = r.links.find((l) => l.from === relHead && l.type === 'relative')?.to;
        const who = ant !== undefined && wordAt(ant)?.kinds?.includes('person') ? 'whom' : 'which';
        relFront = `${adjText(relOwned)} of ${hw ? who : 'which'}`;
      } else if (relOwned !== undefined) relFront = np(relOwned, !relIsSubject);
      else {
        const rl = r.links.find((l) => l.from === relHead && l.to === verbTok);
        const adp = r.links.find((l) => l.from === relHead && l.type === 'adposition');
        const prep = adp ? cleanGloss(toks[adp.to].gloss) : rl && ['indirect', 'location', 'instrument', 'oblique'].includes(rl.type) ? (prepOfBundle(lang, syn, toks[relHead].bundle).prep ?? (rl.type === 'indirect' ? 'to' : rl.type === 'location' ? 'in' : 'with')) : '';
        if (adp) used.add(adp.to);
        relFront = [prep, np(relHead, !relIsSubject || !!prep)].filter(Boolean).join(' ');
      }
    }
    // "If the boy came, I would sing": a past (imperfect) subjunctive in an "if" sentence is an unreal condition
    let unrealIf = false;
    const ifClause = (c: typeof cl) => c.joiner !== undefined && /^if$/i.test(cleanGloss(toks[c.joiner].gloss));
    const unrealF = unrealForms(lang, syn);
    // with a word for "would" (бы), only a clause that has it
    const wouldTok = unrealF?.wordId ? cl.toks.find((k) => toks[k].wordId === unrealF.wordId) : undefined;
    if (wouldTok !== undefined) used.add(wouldTok);
    const isUnreal = !!unrealF && (!unrealF.wordId || wouldTok !== undefined) && Object.entries(ifClause(cl) ? unrealF.ifBundle : unrealF.mainBundle).every(([c, x]) => vt.bundle?.[c] === x);
    // "Я бы пел" (I would sing): the word for "would" alone, with no "if"
    if (isUnreal && wouldTok !== undefined && !r.clauses.some(ifClause)) Object.assign(f, { mood: 'conditional', aspect: 'simple', tense: 'present' });
    // "if the boy had come, I would have sung": those forms in the pluperfect
    const hadB = unrealF && !unrealF.wordId && r.clauses.some(ifClause) && (ifClause(cl) || cl.joiner === undefined) && !cl.kind ? bareWouldHave(lang, syn) : undefined;
    if (hadB && Object.entries(hadB).every(([c, x]) => vt.bundle?.[c] === x)) Object.assign(f, ifClause(cl) ? { mood: 'indicative', aspect: 'perfect', tense: 'past' } : { mood: 'conditional', aspect: 'perfect', tense: 'present' });
    if (isUnreal && r.clauses.some(ifClause)) {
      if (ifClause(cl)) {
        Object.assign(f, { mood: 'indicative', aspect: 'simple', tense: 'past' });
        unrealIf = true;
      }
      else Object.assign(f, { mood: 'conditional', aspect: 'simple', tense: 'present' });
    }
    // "E kakabio" with no "if" (I would sing): the same form in a clause of its own, or a word for "would"
    // (and in a relative clause, "the boy who would run sings": after a past verb it can be the sequence of tenses, "qui
    // curreret", so there it stays a past)
    const wouldF = (embedded && cl.kind !== 'relative') || r.clauses.some(ifClause) ? undefined : bareWould(lang, syn);
    const saysWould = (c: typeof cl): boolean => {
      const k = c.toks.find((i) => toks[i].role === 'verb');
      if (!wouldF || k === undefined || (c.joiner !== undefined && !coordinates(wordAt(c.joiner)!))) return false;
      if (wouldF.wordId && !c.toks.some((i) => toks[i].wordId === wouldF.wordId)) return false;
      if (!Object.entries(wouldF.bundle ?? {}).every(([cid, x]) => toks[k].bundle?.[cid] === x)) return false;
      if (!c.kind) return true;
      const outer = c.kind === 'relative' && c.parent !== undefined ? r.clauses[c.parent] : undefined;
      const ok = outer?.toks.find((i) => toks[i].role === 'verb');
      return !!outer && ok !== undefined && (saysWould(outer) || verbFeatures(lang, toks[ok].bundle ?? {}, wordAt(ok)).tense !== 'past');
    };
    // "I would have sung": that form in the pluperfect
    const wouldHaveB = wouldF && !cl.kind && (cl.joiner === undefined || coordinates(wordAt(cl.joiner)!)) ? bareWouldHave(lang, syn) : undefined;
    if (wouldHaveB && f.mood !== 'conditional' && Object.entries(wouldHaveB).every(([c, x]) => vt.bundle?.[c] === x)) Object.assign(f, { mood: 'conditional', aspect: 'perfect', tense: 'present' });
    else if (wouldF && f.mood !== 'conditional' && saysWould(cl)) {
      const wt = wouldF.wordId ? cl.toks.find((k) => toks[k].wordId === wouldF.wordId) : undefined;
      if (wt !== undefined) used.add(wt);
      Object.assign(f, { mood: 'conditional', aspect: 'simple', tense: 'present' });
    }
    // a question: the sentence's "?", or a quotation's own
    const isQ = cl.kind === 'quote' ? cl.marks?.punct === '?' : question;
    // a question word in it ("who runs?", "whom does the boy see?"): as subject, no inversion; otherwise first
    const qTok0 = cl.kind === 'question' && cl.head !== undefined ? cl.head : !embedded && (!cl.kind || cl.kind === 'quote') ? cl.toks.find((i) => wordAt(i)?.special === 'question') : undefined;
    // "Whose house is good?": the question word owns a noun; that noun is what's asked about
    const qOwned = qTok0 !== undefined ? r.links.find((l) => l.from === qTok0 && l.type === 'possessor')?.to : undefined;
    const qTok = qOwned ?? qTok0;
    const qIsSubject = qTok !== undefined && subjLink?.from === qTok;
    const mainQuestion = isQ && !embedded && (!cl.kind || cl.kind === 'quote') && cl.joiner === undefined && !qIsSubject;
    // each clause has its own "not"
    const negTok = nots.find((k) => cl.toks.includes(k) && !infNots.has(k));
    const negative = negTok !== undefined;
    if (negTok !== undefined) used.add(negTok);
    const vp = englishVerb(v ? primaryGloss(v) : `[${vt.text}]`, { ...f, negative, question: mainQuestion, subordinate: !!cl.kind || (cl.joiner !== undefined && !coordinates(wordAt(cl.joiner)!)) }, v);
    // "would run and sing": the second verb of one subject doesn't say "would" again
    if (!subject && vp.words[0] === 'would' && !negative && cl.joiner !== undefined && cleanGloss(primaryGloss(wordAt(cl.joiner)!)).toLowerCase() === 'and' && saidWould.has(ci - 1)) vp.words = vp.words.slice(1);
    if (vp.words[0] === 'would' || (!subject && saidWould.has(ci - 1) && f.mood === 'conditional')) saidWould.add(ci);
    // "kor leste gert leste kakt": a joining word right before the verb opens a pair of verbs (neither / both / either)
    let clauseOpen = '';
    const pairTok = cl.toks.find((k) => k < verbTok && k !== cl.joiner && !used.has(k) && wordAt(k) && coordinates(wordAt(k)!) && !r.links.some((l) => l.type === 'and' && (l.from > k ? l.to < k : false)) && !r.links.some((l) => l.type === 'and' && (l.from === k + 1 || l.to === k + 1)));
    if (pairTok !== undefined) {
      const g = cleanGloss(primaryGloss(wordAt(pairTok)!)).toLowerCase();
      const open = g === 'nor' || g === 'neither' ? 'neither' : g === 'or' || g === 'either' ? 'either' : g === 'and' || g === 'both' ? 'both' : undefined;
      if (open) {
        used.add(pairTok);
        // before the subject: "Neither the boy runs nor the mother sings"
        if (subjLink && pairTok < subjLink.from && pairTok === Math.min(...cl.toks.filter((k) => k !== cl.joiner))) clauseOpen = open;
        else vp.words = [open, ...vp.words];
      }
    }
    // "if the boy were good": "to be" in an unreal condition is "were"
    if (unrealIf && v && isCopula(v)) vp.words = vp.words.map((x) => (x === 'was' ? 'were' : x));
    // "must run", "could run", "has to run": a modal verb with an infinitive is English's own helper
    const modalInf = v && MODAL_GLOSS.test(cleanGloss(primaryGloss(v))) && (v.complement?.type === 'infinitive' || v.complement?.type === 'accInf') ? r.links.find((l) => l.to === verbTok && l.type === 'complement' && toks[l.from].kind === 'verb') : undefined;
    let modalTo = false;
    const takesInf = r.links.filter((l) => l.to === verbTok && l.type === 'complement' && toks[l.from].kind === 'verb').map((l) => l.from);
    const again = saidVerbs.has(rootOf(verbTok)) && !!subjLink && !subjLink.shared && !mainQuestion && !takesInf.some((k) => r.links.some((l) => l.to === k && l.type === 'subject'));
    if (!negative) for (const k of cl.toks) if (toks[k].kind === 'verb' && !again) saidVerbs.add(rootOf(k));
    if (modalInf && v) {
      const m = modalWords(cleanGloss(primaryGloss(v)), { ...f, negative, question: mainQuestion });
      vp.words = m.words;
      vp.subjAt = m.subjAt;
      modalTo = m.to;
    }
    const fullVerb = vp.words;
    // "but the girl does not", "is not", "cannot"
    if (again) vp.words = negative ? vp.words.slice(0, vp.words.findIndex((x) => /^(not|cannot)$/.test(x)) + 1) : [];
    // complements: the object and the rest
    const tail: string[] = [];
    // "let's": a present subjunctive, 1st person plural, as an exclamation
    const hort = hortativeForm(lang, syn);
    // with a word for "let's" (давай), only a clause that has it
    const hortTok = hort?.wordId ? cl.toks.find((k) => toks[k].wordId === hort.wordId) : undefined;
    const letUs = !embedded && !cl.kind && cl.joiner === undefined && !!hort && (!hort.wordId || hortTok !== undefined) && (!hort.needsExclaim || !!r.exclaim) && Object.entries(hort.bundle).every(([c, x]) => vt.bundle?.[c] === x);
    if (letUs && hortTok !== undefined) used.add(hortTok);
    // "there is": "to be" first in its clause, with a subject and nothing said of it
    // a word for "there" (set in the "There is" setting) before "to be" says it too
    const thereTok = syn.thereWordId ? cl.toks.find((k) => toks[k].wordId === syn.thereWordId) : undefined;
    if (thereTok !== undefined) used.add(thereTok);
    const firstTok = Math.min(...cl.toks.filter((k) => k !== cl.joiner && k !== thereTok));
    const thereIs = existentialMode(syn) === 'beFirst' && !embedded && !!v && isCopula(v) && verbTok === firstTok && !!subjLink && !r.links.some((l) => l.to === subjLink.from && l.type === 'modifier' && asPredicate.has(l.from)) && !r.links.some((l) => l.to === verbTok && l.type === 'complement') && !cl.toks.some((k) => toks[k].kind === 'adjective' && !r.links.some((l) => l.from === k));
    let qText = '';
    if (qTok !== undefined && !qIsSubject) {
      const ql = r.links.find((l) => l.from === qTok && l.to === verbTok);
      const prep = ql && ['indirect', 'location', 'instrument', 'oblique'].includes(ql.type) ? (prepOfBundle(lang, syn, toks[qTok].bundle).prep ?? (ql.type === 'indirect' ? 'to' : '')) : '';
      // "Who are you?": said of the subject, not an object
      qText = [prep, np(qTok, ql?.type !== 'complement')].filter(Boolean).join(' ');
      used.add(qTok);
    }
    // a noun joined to another by "and" is said with it ("the boy and the father")
    const joinedTok = (k: number) => r.links.some((x) => x.from === k && x.type === 'and');
    for (const l of objLinks) {
      if (l.from === relHead || l.from === relFrontTok || l.from === qTok || joinedTok(l.from)) continue;
      if (l.shared) {
        const ow = wordAt(l.from);
        tail.push(nounNumber(lang, toks[l.from].bundle) ? 'them' : ow?.kinds?.includes('person') ? 'them' : 'it');
        continue;
      }
      // An intransitive verb's "object" is a place it goes to: "walking to the building".
      if (intransitive) tail.push(pp(l.from, prepOfBundle(lang, syn, toks[l.from].bundle).prep));
      else tail.push(np(l.from, true));
    }
    // "for three years", "on that day", "in the third year": a time with no preposition
    for (const l of r.links.filter((x) => x.to === verbTok && x.type === 'time')) {
      const tb = toks[l.from].bundle ?? {};
      const objCase = syn.roleMarking.object ?? {};
      const howLong = Object.keys(objCase).length > 0 && Object.entries(objCase).every(([c, x]) => tb[c] === x);
      const g = cleanGloss(primaryGloss(wordAt(l.from)!)).toLowerCase();
      tail.push(pp(l.from, howLong ? 'for' : /^(day|night|morning|evening|monday|tuesday|wednesday|thursday|friday|saturday|sunday)$/.test(g) ? 'on' : 'in'));
    }
    for (const l of r.links.filter((x) => x.to === verbTok && ['indirect', 'location', 'instrument', 'oblique'].includes(x.type))) {
      if (l.from === relHead || (l.from === qTok && !qIsSubject) || joinedTok(l.from)) continue;
      // an impersonal verb's affected person: "it is allowed for the father"
      if (v?.impersonal && l.type === 'indirect') {
        tail.push(pp(l.from, 'for'));
        continue;
      }
      tail.push(obliqueText(l, f.voice === 'passive'));
    }
    // "is good", "is a king": what's said of the subject
    // (not with a subject shared with the clause before: what's said there isn't said again)
    if (subjLink && !subjLink.shared)
      // (of two joined subjects, it may agree with the second: "the house and the girl are good")
      for (const m of r.links.filter((x) => (x.to === subjLink.from || r.links.some((y) => y.to === verbTok && y.type === 'subject' && y.from === x.to && joinedNoun(x.to))) && x.type === 'modifier' && asPredicate.has(x.from))) {
        used.add(m.from);
        const mw = wordAt(m.from);
        const md = mw?.participleOf ? participleDef(lang, mw) : undefined;
        const mv = mw?.participleOf ? ctx.byId.get(mw.participleOf.verbId) : undefined;
        // "ist gekommen": one of a verb that takes no object is what it has done ("has come")
        const HAS: Record<string, string> = { is: 'has', are: 'have', am: 'have', was: 'had', were: 'had' };
        if (md && mv?.valency === 'intransitive' && md.english === 'ed') vp.words = vp.words.map((x) => HAS[x] ?? x);
        tail.push(md && mv ? englishParticiple(primaryGloss(mv), md.english, 'plain') : (isSuperlative(m.from) ? 'the ' : '') + adjText(m.from));
        if (md) for (const a of r.links) if (a.to === m.from && a.type === 'agent' && !used.has(a.from)) tail.push('by ' + np(a.from, true));
      }
    else if (v && isCopula(v))
      // "bono rio": the subject is in the verb's ending, the adjective is what's said of it ("I am good")
      for (const k of cl.toks) {
        if (used.has(k) || toks[k].kind !== 'adjective' || r.links.some((l) => l.from === k)) continue;
        used.add(k);
        // a participle said of the subject is plain: "Be praised!", not "be having been praised"
        const kw = wordAt(k);
        const kd = kw?.participleOf ? participleDef(lang, kw) : undefined;
        const kv = kw?.participleOf ? ctx.byId.get(kw.participleOf.verbId) : undefined;
        tail.push(kd && kv ? englishParticiple(primaryGloss(kv), kd.english, 'plain') : (isSuperlative(k) ? 'the ' : '') + adjText(k));
      }
    // infinitives and accusative + infinitive hang on the verb
    let halves = 0;
    for (const l of r.links.filter((x) => x.to === verbTok && x.type === 'complement')) {
      const inf = l.from;
      if (inf === qTok) continue;
      if (toks[inf].kind === 'noun' && !wordAt(inf)?.participleOf) {
        const pw = wordAt(inf);
        // "ist der König" (is the king): the language's own article says which; with none, "a king"
        // (and "the house of the father": one with an owner is "the")
        const hasArt = r.links.some((x) => x.to === inf && ((x.type === 'modifier' && isArticle(syn, wordAt(x.from))) || x.type === 'possessor'));
        tail.push(hasArt || nounNumber(lang, toks[inf].bundle) || !pw || /^[A-Z]/.test(primaryGloss(pw)) ? np(inf) : np(inf).replace(/^the /, /^[aeiou]/i.test(primaryGloss(pw)) ? 'an ' : 'a '));
        continue;
      }
      if (r.clauses.some((c, k) => k !== ci && c.toks.includes(inf))) continue;
      used.add(inf);
      const iw0 = wordAt(inf);
      // a supine ("came to watch") says its verb
      const iw = iw0?.participleOf ? (ctx.byId.get(iw0.participleOf.verbId) ?? iw0) : iw0;
      const isubj = r.links.find((x) => x.to === inf && x.type === 'subject');
      const g = iw ? primaryGloss(iw) : `[${toks[inf].text}]`;
      // the second half of "said that the enemies came and the soldiers fled": joined by the word between the two
      const lastInf = Math.max(-1, ...r.links.filter((x) => x.to === verbTok && x.type === 'complement' && toks[x.from].kind === 'verb' && x.from < inf).map((x) => x.from));
      const later = toks[inf].kind === 'verb' && halves++ > 0;
      const joinTok = later ? toks.findIndex((x, k) => k > lastInf && k < inf && x.role === 'joiner' && !!wordAt(k) && coordinates(wordAt(k)!) && !r.links.some((y) => y.type === 'and' && Math.min(y.from, y.to) < k && Math.max(y.from, y.to) > k)) : -1;
      if (joinTok >= 0) used.add(joinTok);
      const and = later ? [joinTok >= 0 ? cleanGloss(primaryGloss(wordAt(joinTok)!)).toLowerCase() : 'and'] : [];
      const ownNot = infNot.has(inf);
      if (ownNot) used.add(infNot.get(inf)!);
      const not = ownNot ? ['not'] : [];
      if (isubj) {
        // "says (that) the mother praises …"
        // the infinitive's own tense, told from the main verb: says → runs / ran / will run; said → ran / had run / would run
        const iv = verbFeatures(lang, toks[inf].bundle ?? {}, iw);
        const before = iv.aspect === 'perfect' || iv.tense === 'past';
        const after = iv.tense === 'future';
        const mainPast = f.tense === 'past';
        const sp = verbFeatures(lang, toks[isubj.from].bundle ?? {});
        const sf: VerbFeatures = {
          tense: after ? (mainPast ? 'present' : 'future') : before || mainPast ? 'past' : 'present',
          aspect: before && mainPast ? 'perfect' : 'simple',
          mood: after && mainPast ? 'conditional' : 'indicative',
          voice: iv.voice,
          person: isPronoun(wordAt(isubj.from)) ? (sp.person ?? 3) : 3,
          plural: isPronoun(wordAt(isubj.from)) ? !!sp.plural : nounNumber(lang, toks[isubj.from].bundle),
        };
        // "that the son is good": with "to be", what's said of its subject follows
        const ipred = iw && isCopula(iw) ? r.links.filter((x) => x.to === isubj.from && x.type === 'modifier' && asPredicate.has(x.from)) : [];
        for (const x of ipred) used.add(x.from);
        // "sees the girl run": after a verb of seeing or making, the plain verb, with no "that"
        const seeMake = !!v && !before && !after && v.meanings.some((m) => /^(to )?(see|hear|watch|feel|notice|make|let|observe)$/i.test(m.gloss.trim()));
        // "orders the boy to read", "wants the girl to come"
        const toVerb = !!v && !before && !after && TO_VERB(v);
        const who = isubj.shared ? '' : np(isubj.from, seeMake || toVerb);
        const inner = innerInf(inf);
        const modal = inner !== undefined && MODAL_GLOSS.test(cleanGloss(g)) ? modalWords(cleanGloss(g), { ...sf, negative: ownNot }) : undefined;
        if (seeMake) tail.push([...and, who, ...not, head(g).head, head(g).rest, ...infRest(inf)].filter(Boolean).join(' '));
        else if (toVerb && iv.voice !== 'passive') tail.push([...and, who, ...infText(inf, true)].filter(Boolean).join(' '));
        // "says that he can run"
        else if (modal) tail.push([...(later ? and : ['that']), who, ...modal.words, ...infText(inner!, modal.to)].filter(Boolean).join(' '));
        else tail.push([...(later ? and : ['that']), who, ...englishVerb(g, { ...sf, negative: ownNot }, iw).words, ...ipred.map((x) => adjText(x.from)), ...infRest(inf)].filter(Boolean).join(' '));
      } else if (modalInf && inf === modalInf.from) {
        // the modal's verb: "must run", "has to run"
        if (!again || !saidVerbs.has(rootOf(inf))) vp.words = [...vp.words, ...(modalTo ? ['to'] : []), head(g).head, head(g).rest].filter(Boolean);
        tail.unshift(...infRest(inf));
      } else if (iw0?.participleOf) tail.push([...not, 'to', head(g).head, head(g).rest, ...infRest(inf)].filter(Boolean).join(' '));
      else if (again && saidVerbs.has(rootOf(inf))) tail.push(...infRest(inf));
      else tail.push([...and, ...infText(inf, true)].filter(Boolean).join(' '));
    }
    // prepositions / postpositions in this clause
    for (const i of cl.toks) {
      if (toks[i].role !== 'adposition') continue;
      used.add(i);
      const n = r.links.find((l) => l.to === i && l.type === 'adposition');
      if (n && !used.has(n.from)) tail.push(pp(n.from, adpositionText(i, f.voice === 'passive')));
    }
    // indirect questions after "ask"
    r.clauses.forEach((c, k) => {
      if (c.kind === 'question' && c.parent === ci) tail.push(clause(k, true));
    });
    // nouns left over in a case with a meaning ("in the building")
    for (const i of cl.toks) if (!used.has(i) && toks[i].kind === 'noun' && !linkFrom(i)) tail.push(pp(i, prepOfBundle(lang, syn, toks[i].bundle).prep));
    // adverbs and other words, by their meaning
    const preAdv: string[] = [];
    let lastAdv: { tok: number; list: string[]; at: number } | undefined;
    for (const i of cl.toks)
      if (!used.has(i) && toks[i].wordId && (toks[i].kind === 'adverb' || toks[i].kind === 'other') && toks[i].role !== 'joiner' && !(wordAt(i) && coordinates(wordAt(i)!))) {
        const g = cleanGloss(primaryGloss(wordAt(i)!));
        // "diu atque acriter" (long and fiercely): two adverbs with a joining word between them are said together
        const between = lastAdv ? Array.from({ length: i - lastAdv.tok - 1 }, (_, k) => lastAdv!.tok + 1 + k).find((k) => wordAt(k) && coordinates(wordAt(k)!)) : undefined;
        if (lastAdv && between !== undefined) {
          used.add(between);
          lastAdv.list[lastAdv.at] = `${lastAdv.list[lastAdv.at]} ${cleanGloss(primaryGloss(wordAt(between)!))} ${g}`;
          lastAdv = { ...lastAdv, tok: i };
          continue;
        }
        // "never runs", "has always run": how often goes before the verb, after a helper; other adverbs after
        const list = FREQ_ADV.has(g.toLowerCase()) ? preAdv : tail;
        list.push(g);
        lastAdv = { tok: i, list, at: list.length - 1 };
      }
    if (preAdv.length) {
      const k = vp.subjAt > 0 ? vp.subjAt : vp.words.length > 1 && !/^(not)$/.test(vp.words[1]) ? 1 : 0;
      vp.words.splice(k, 0, ...preAdv);
    }
    // absolute phrases: "after the city had been taken", "while the father was speaking"
    const absolutes = r.links
      .filter((l) => l.to === verbTok && l.type === 'absolute')
      .map((l) => {
        const pl = r.links.find((x) => x.to === l.from && x.type === 'modifier' && absPtcp.has(x.from));
        const pw = pl && wordAt(pl.from);
        const vw = pw?.participleOf && ctx.byId.get(pw.participleOf.verbId);
        const def = pw && participleDef(lang, pw);
        if (pl) used.add(pl.from);
        const noun = np(l.from);
        if (!vw || !def) return noun;
        const { head: hv, rest } = head(primaryGloss(vw));
        const plural = nounNumber(lang, toks[l.from].bundle);
        const past = f.tense === 'past';
        const tail = rest ? ' ' + rest : '';
        // a participle worded "having …" / "about to …": "the girl having been praised, …"
        if (participleWording(def) !== 'plain') return `${noun} ${englishParticiple(primaryGloss(vw), def.english, participleWording(def))}`;
        if (absMode === 'with') return `with ${noun} ${def.english === 'ed' ? ppOf(hv, vw) : ingOf(hv)}${tail}`;
        if (def.english === 'ed') return `after ${noun} ${past ? 'had' : plural ? 'have' : 'has'} been ${ppOf(hv, vw)}${tail}`;
        return `while ${noun} ${past ? (plural ? 'were' : 'was') : plural ? 'are' : 'is'} ${ingOf(hv)}${tail}`;
      });
    // (nothing else said of this subject, or "not" and more: the verb is said again)
    if (again && (negative ? tail.some(Boolean) : !tail.some(Boolean) && !vp.words.length)) vp.words = fullVerb;
    // (an indirect question's word goes first, through qText above)
    const qWord = '';
    let core: string[];
    if (relHead !== undefined && !cl.toks.includes(relHead)) {
      // "…who runs and walks": the joined verb shares the relative word
      core = [...vp.words, ...tail];
    } else if (relHead !== undefined) {
      core = relIsSubject ? [relFront, ...vp.words, ...tail] : [relFront, subject, ...vp.words, ...tail];
    } else if (letUs) {
      // "Gerest!": "Let's run!", "Let's not run!"
      core = ["let's", ...(negative ? ['not'] : []), head(v ? primaryGloss(v) : vt.text).head, head(v ? primaryGloss(v) : '').rest, ...tail].filter(Boolean);
    } else if (thereIs) {
      // "Rin dulaeb tiri": "There is a boy in the house"
      const vw = vp.words;
      const indef = /^the /.test(subject) ? (f.plural ? subject.slice(4) : subject.replace(/^the /, /^the [aeiou]/i.test(subject) ? 'an ' : 'a ')) : subject;
      // "there is not a boy" → "there is no boy"
      const neg = vw.includes('not') && !vp.subjAt;
      const vw2 = neg ? vw.filter((x) => x !== 'not') : vw;
      const ind2 = neg ? indef.replace(/^(a|an) /, '').replace(/^/, 'no ') : indef;
      core = [...vw2.slice(0, vp.subjAt), 'there', ...vw2.slice(vp.subjAt), ind2, ...tail].filter(Boolean);
    } else {
      const vw = vp.words;
      core = [qText, ...vw.slice(0, vp.subjAt), subject, ...vw.slice(vp.subjAt), ...tail].filter(Boolean);
    }
    if (qWord) core = [qWord, ...core.filter((x) => x !== qWord)];
    const j = cl.joiner !== undefined ? cleanGloss(toks[cl.joiner].gloss) : '';
    // "Virtutis enim laus …" (for the praise …): a joining word that isn't one of the clause-joiners, said first
    const linkWord = !j ? cl.toks.find((k) => !used.has(k) && k !== cl.joiner && wordAt(k) && !coordinates(wordAt(k)!) && /conj/i.test(lang.grammar.partsOfSpeech.find((p) => p.id === wordAt(k)!.posId)?.name ?? '') && !r.links.some((l) => l.from === k || l.to === k)) : undefined;
    if (linkWord !== undefined) used.add(linkWord);
    const lw = linkWord !== undefined ? cleanGloss(primaryGloss(wordAt(linkWord)!)) : '';
    const phrase = cl.phrase ? fronted.splice(0) : [];
    const main = [...(phrase.length && (j || lw) ? [j, lw, phrase.join(', ') + ',', clauseOpen] : [phrase.length ? phrase.join(', ') + ',' : '', j, lw, clauseOpen]), ...core].filter(Boolean).join(' ');
    return absolutes.length ? `${absolutes.join(', ')}, ${main}` : main;
  };

  const parts: { text: string; quote?: NonNullable<CheckResult['clauses'][number]['marks']> }[] = [];
  let lastSpan: number | undefined;
  r.clauses.forEach((c, k) => {
    if (headlessRel.has(k)) return;
    if (c.kind === 'quote') {
      // a quotation's later clauses ("…, but the boy walks") stay inside its marks
      const prev = parts[parts.length - 1];
      if (prev?.quote && c.span !== undefined && c.span === lastSpan) prev.text = `${prev.text}, ${clause(k)}`.replace(/, (and|or|but) /g, ' $1 ');
      else parts.push({ text: clause(k), quote: c.marks ?? { open: '“', close: '”', punct: '' } });
      lastSpan = c.span;
      return;
    }
    lastSpan = undefined;
    if (c.kind) return; // relative and question clauses go inside the clause they belong to
    parts.push({ text: clause(k) });
  });
  // who it was about: the subject of its last main clause
  {
    const ci = r.clauses.map((c, k) => (c.kind ? -1 : k)).filter((k) => k >= 0 && r.clauses[k].toks.some((t) => toks[t].role === 'verb')).pop();
    const v = ci === undefined ? undefined : r.clauses[ci].toks.find((t) => toks[t].role === 'verb')!;
    const sl = v === undefined ? undefined : r.links.find((l) => l.to === v && l.type === 'subject');
    if (v !== undefined && !sl) {
      const f = verbFeatures(lang, toks[v].bundle ?? {}, wordAt(v));
      const s = !f.plural && (f.person ?? 3) === 3 && f.mood !== 'imperative' && f.mood !== 'infinitive' && !wordAt(v)?.impersonal ? leftOutSubject(ci!, v) : undefined;
      if (s && (s.said !== 'it' || s.wordId)) about(s);
    } else if (sl) {
      const sw = wordAt(sl.from);
      const g = genderAt(toks[sl.from]);
      if (sw && !nounNumber(lang, toks[sl.from].bundle) && !r.links.some((l) => l.to === sl.from && l.type === 'and')) {
        if (isPronoun(sw)) {
          const said = saidPronoun(sl.from, false);
          if (said && /^(he|she|it)$/.test(said)) about({ said: said as SubjectSaid['said'], gender: g, pronoun: true });
        } else if (!sw.special) about({ said: singularWord(sw, g), gender: g, wordId: sw.id });
      }
    }
  }
  const cap = (x: string) => (x ? x[0].toUpperCase() + x.slice(1) : x);
  // quotations keep their marks: “I like to run,” he said. / He said, “I like to run.”
  if (parts.some((p) => p.quote)) {
    const out: string[] = [];
    parts.forEach((p, k) => {
      const t = p.text.replace(/\s+/g, ' ').trim();
      if (!t) return;
      if (p.quote) {
        const last = k === parts.length - 1;
        const inner = p.quote.punct && p.quote.punct !== ',' ? p.quote.punct : last ? '.' : ',';
        out.push(`${k > 0 ? ', ' : ''}${p.quote.open}${cap(t)}${inner}${p.quote.close}`);
      } else out.push(`${k > 0 ? ' ' : ''}${k > 0 ? t : cap(t)}${k === parts.length - 1 ? (question ? '?' : '.') : ''}`);
    });
    return out.join('').replace(/^, /, '').replace(/\s+/g, ' ').trim();
  }
  // "and" between clauses written as a coordinating word already sits at the start of the clause
  let s = parts.map((p) => p.text).filter(Boolean).join(', ').replace(/, (and|or|but|nor) /g, ' $1 ');
  s = s.replace(/\s+/g, ' ').trim();
  if (!s) return '';
  // a phrase set off by commas at the end of the sentence needs no closing comma
  s = s.replace(/,\s*,/g, ',').replace(/,\s*$/, '');
  // "says that the child reads": no comma before "that"
  s = s.replace(/, that /g, ' that ');
  return s[0].toUpperCase() + s.slice(1) + (question ? '?' : r.exclaim ? '!' : '.');
}

// ------------------------------------------------------------ English reader

interface Lex {
  words: string[];
  kind: 'noun' | 'verb' | 'adj' | 'prep' | 'joiner' | 'other';
  wordId?: ID;
  /** verbs: which form this is */
  form?: 'base' | 'past' | 'pp' | 'ing' | 'third';
  plural?: boolean;
  meaning?: number;
  /** adjectives: the comparative ("better", "taller") */
  comparative?: boolean;
  /** adjectives: the superlative ("best", "tallest") */
  superlative?: boolean;
}

/** Words that start an absolute-like phrase in English: "after the city had been taken". */
const ABS_JOIN = ['after', 'with', 'once', 'before'];
const DET = new Set(['the', 'a', 'an', 'this', 'that', 'these', 'those', 'some', 'my', 'your', 'his', 'her', 'its', 'our', 'their', 'every', 'each', 'all']);
const PRON: Record<string, { person: 1 | 2 | 3; plural: boolean; object?: boolean }> = {
  i: { person: 1, plural: false }, me: { person: 1, plural: false, object: true }, we: { person: 1, plural: true }, us: { person: 1, plural: true, object: true },
  you: { person: 2, plural: false }, he: { person: 3, plural: false }, him: { person: 3, plural: false, object: true }, she: { person: 3, plural: false },
  her: { person: 3, plural: false, object: true }, it: { person: 3, plural: false }, they: { person: 3, plural: true }, them: { person: 3, plural: true, object: true },
};
const PREPS = ['in', 'into', 'to', 'toward', 'towards', 'from', 'with', 'of', 'at', 'on', 'onto', 'by', 'for', 'through', 'under', 'over', 'out of', 'by means of', 'about', 'without', 'near', 'behind', 'before', 'after', 'across', 'along', 'around', 'against', 'between', 'among', 'as', 'than', 'upon', 'within', 'inside', 'beside'];
const JOIN = ['and', 'but', 'or', 'nor', 'because', 'so that', 'if', 'when', 'while', 'although', 'so', 'then', 'that'];
const AUX = new Set(['must', 'ought',  'will', 'would', 'may', 'might', 'shall', 'should', 'can', 'could', 'have', 'has', 'had', 'be', 'been', 'being', 'am', 'is', 'are', 'was', 'were', 'do', 'does', 'did', 'not', "n't", 'to']);

/** Every way the dictionary's words can appear in English, for reading English back. */
function lexicon(lang: LanguageDoc, syn: ResolvedSyntax): Lex[] {
  const out: Lex[] = [];
  const add = (phrase: string, l: Omit<Lex, 'words'>) => {
    const words = phrase.toLowerCase().trim().split(/\s+/).filter(Boolean);
    if (words.length) out.push({ ...l, words });
  };
  // a word tagged "Don't use when translating" comes last: it's read (so "the house" is still the subject), but never
  // built: the builder leaves a gap
  for (const w of usableFirst(lang, lang.words)) {
    const k = wordKind(syn, w);
    w.meanings.forEach((m, mi) => {
      const g = m.gloss.trim();
      if (!g) return;
      if (k === 'noun') {
        add(g, { kind: 'noun', wordId: w.id, plural: false, meaning: mi });
        add(mi === 0 ? pluralOf(g, w) : pluralOf(g), { kind: 'noun', wordId: w.id, plural: true, meaning: mi });
      } else if (k === 'verb') {
        const { head: v, rest } = head(g);
        const tail = rest ? ' ' + rest : '';
        add(v + tail, { kind: 'verb', wordId: w.id, form: 'base', meaning: mi });
        add(pastOf(v, mi === 0 ? w : undefined) + tail, { kind: 'verb', wordId: w.id, form: 'past', meaning: mi });
        add(ppOf(v, mi === 0 ? w : undefined) + tail, { kind: 'verb', wordId: w.id, form: 'pp', meaning: mi });
        add(ingOf(v, mi === 0 ? w : undefined) + tail, { kind: 'verb', wordId: w.id, form: 'ing', meaning: mi });
        add(thirdOf(v) + tail, { kind: 'verb', wordId: w.id, form: 'third', meaning: mi });
      } else if (k === 'adjective') {
        add(g, { kind: 'adj', wordId: w.id, meaning: mi });
        add(englishComparative(g), { kind: 'adj', wordId: w.id, meaning: mi, comparative: true });
        add(englishSuperlative(g), { kind: 'adj', wordId: w.id, meaning: mi, superlative: true });
      }
      else if (k === 'adposition') add(g, { kind: 'prep', wordId: w.id, meaning: mi });
      else if (syn.connectorWordIds.includes(w.id)) add(g, { kind: 'joiner', wordId: w.id, meaning: mi });
      else add(g, { kind: 'other', wordId: w.id, meaning: mi });
    });
  }
  return out;
}

export interface EnglishNoun {
  wordIds: ID[];
  text: string;
  plural: boolean;
  /** subject, object, or the preposition before it */
  rel: string;
  pronoun?: { person: 1 | 2 | 3; plural: boolean };
  /** a pronoun word with no person: this / that, someone, himself (self), who? (question), or the relative word */
  pronWord?: { wordId: ID; kind: 'demonstrative' | 'reflexive' | 'indefinite' | 'question' | 'relative' };
  /** "this girl", "his own house": pronoun words describing the noun */
  pronMods?: ID[];
  /** "the good boy": adjectives describing the noun */
  adjIds?: ID[];
  /** of those, the ones said as superlatives ("the best boy") */
  supIds?: ID[];
  /** joined to the noun before it by "and" ("the boy and the man"): one role for both */
  joined?: boolean;
  /** the joining word, when not "and" */
  joinedBy?: 'or' | 'nor' | 'but';
  /** "neither the boy …", "either …", "not the boy but …": said before the first of the pair */
  pairOpen?: 'neither' | 'either' | 'both' | 'not';
  /** "the girl having been praised, …": an absolute phrase */
  absolute?: boolean;
  /** "Whose house …?": owned by the question word */
  ownerQuestion?: boolean;
  /** "the girl praising the boy", "the girl praised by the boy": the participle's own object or doer */
  ptcpObject?: EnglishNoun;
  ptcpAgent?: EnglishNoun;
  /** "the girl who runs": a relative clause on this noun, and the relative word's place in it */
  relative?: { reading: EnglishClauseReading; role: string; more?: EnglishClauseReading[] };
  /** "both the house of the boy and the girl": the noun it's joined to, when not the one right before it */
  joinHead?: EnglishNoun;
  /** "my", "his"…: who owns it */
  owner?: { text: string; pronoun: { person: 1 | 2 | 3; plural: boolean } };
}
export interface EnglishInfinitive {
  wordIds: ID[];
  text: string;
  nouns: EnglishNoun[];
  negative?: boolean;
  /** "wants to try to flee": one that hangs on it */
  infinitive?: EnglishInfinitive;
}
export interface EnglishClauseReading {
  joiner?: string;
  /** it follows a comma: "said that he came, and the girl left" */
  afterComma?: boolean;
  /** "the girl to the forest": its verb is left out, and is that of the clause beside it ("modal": only the "can" is) */
  leftOut?: 'verb' | 'modal';
  /** "but the girl does not", "and the girl will": a helper with no verb after it */
  onlyHelper?: { word: string; not: boolean };
  /** its verb was put back from the clause beside it */
  verbCopied?: boolean;
  /** an adjective with no noun and no verb ("the girl bad"), for a "to be" left out */
  lone?: { ids: ID[]; text: string };
  /** after "is": "the house is good" (an adjective), "the man is a king" (a noun) */
  predicate?: { wordIds: ID[]; text: string; kind: 'adj' | 'noun'; plural?: boolean; comparative?: boolean; superlative?: boolean; adjIds?: ID[]; pronMods?: ID[] };
  verb?: { wordIds: ID[]; text: string; features: Partial<VerbFeatures>; negative: boolean };
  nouns: EnglishNoun[];
  /** words that are in the dictionary as something else, or not at all */
  unknown: string[];
  /** "wants to praise the mother": an infinitive after the verb, with its own nouns */
  infinitive?: EnglishInfinitive;
  /** "asks who opened the door": a question that hangs on the verb of the clause before */
  asked?: boolean;
  /** "put" with I / you / we / they: present or past? */
  tenseNote?: string;
  /** "there is a boy in the house" */
  there?: boolean;
  /** "let's run" */
  letUs?: boolean;
  /** "Neither the boy runs nor …": the pair word before the whole clause */
  clausePair?: 'neither' | 'either' | 'both';
  /** "quickly and well": the word joining the adverbs */
  advJoin?: string;
  /** "neither runs nor sings": the pair word before the first of two verbs */
  verbPair?: 'neither' | 'either' | 'both';
  /** adverbs ("never", "quickly") */
  adverbs?: ID[];
}

/**
 * What else a word could mean in this sentence, in English: the other forms that fit just as well
 * ("esd" → you, it), leaving out those that read the same in English (me as masculine or feminine).
 */
export function alternativeEnglish(lang: LanguageDoc, r: CheckResult, i: number): { text: string; reading: number }[] {
  const t = r.tokens[i];
  if (!t?.wordId) return [];
  const say = (wordId: string, b: Bundle) => formEnglish(lang, wordId, b, t.role === 'object' || t.role === 'indirect');
  const mine = say(t.wordId, t.bundle ?? {});
  const out: { text: string; reading: number }[] = [];
  // "openo" = who or what, "eipo" = someone or something: the other meaning, told in the note
  const w = sentenceContext(lang).byId.get(t.wordId);
  if (w && (w.special === 'question' || pronounPos(lang).some((p) => p.id === w.posId)) && w.meanings.length > 1) {
    const gl = w.meanings.map((m) => cleanGloss(m.gloss).toLowerCase());
    if (gl.some((g) => /^(what|something)$/.test(g)) && gl.some((g) => /^(who|someone)$/.test(g)))
      for (const g of gl) if (g !== mine.toLowerCase() && g !== 'whom' && !(mine === 'whom' && g === 'who')) out.push({ text: g, reading: -1 });
  }
  for (const a of t.alternatives ?? []) {
    const text = say(a.wordId, a.bundle);
    if (text && text !== mine && !out.some((o) => o.text === text)) out.push({ text, reading: a.reading });
  }
  return out;
}

/**
 * Let a sentence's own English settle what the conlang leaves open: where a word could be read another way
 * ("bal" = stone or queen, "esd" = me or you) and only one of the readings appears in the English, pick it.
 * Returns the choices to check the sentence with; picks the author made stay as they are.
 */
export function settleWithEnglish(lang: LanguageDoc, text: string, english: string, choices: Record<number, number> = {}): Record<number, number> {
  const words = new Set(plainEnglish(english).toLowerCase().match(/[a-z']+/g) ?? []);
  const has = (phrase: string) => {
    const ws = phrase.toLowerCase().match(/[a-z']+/g) ?? [];
    return ws.length > 0 && ws.every((w) => words.has(w));
  };
  const out = { ...choices };
  const r = checkSentence(lang, text, choices);
  r.tokens.forEach((t, i) => {
    if (out[-(i + 1)] !== undefined || !t.wordId) return;
    const alts = alternativeEnglish(lang, r, i);
    if (!alts.length) return;
    const mine = formEnglish(lang, t.wordId, t.bundle ?? {}, t.role === 'object' || t.role === 'indirect');
    if (has(mine)) return;
    const fit = alts.filter((a) => a.reading >= 0 && has(a.text));
    if (fit.length === 1) out[-(i + 1)] = fit[0].reading;
  });
  return out;
}

/** One form of a word in English: a pronoun as I/me/you…, a noun with its number, a verb with its tense. */
export function formEnglish(lang: LanguageDoc, wordId: string, b: Bundle, asObject = false): string {
  const w = sentenceContext(lang).byId.get(wordId);
  if (!w) return '';
  const pos = lang.grammar.partsOfSpeech.find((p) => p.id === w.posId);
  const pron = pos && pronounPos(lang).includes(pos) ? englishPronoun(lang, b, asObject) : undefined;
  if (pron) return pron;
  const g = cleanGloss(primaryGloss(w));
  const k = wordKind(resolveSyntax(lang), w);
  if (k === 'noun') return nounNumber(lang, b) ? pluralOf(g, w) : g;
  if (k === 'verb') {
    const f = verbFeatures(lang, b, w);
    return englishVerb(head(g).head, { ...f, person: f.person ?? 3, plural: f.plural ?? false }, w).words.join(' ');
  }
  return `${g} (${bundleLabel(lang, b)})`;
}

// "he's seen the house", "it's been good": "has", not "is"
const HAS_AFTER = /^ (not )?((been|got|had|become)\b|(\w+ed|\w+en|done|gone|made|heard|found|said|told|built|lost|left|held|kept|brought|bought|sent|won|read|led|put|cut) (the|an?|this|these|those|his|her|its|my|your|our|their|me|him|us|them|it)\b)/i;
/** English as Word types it, with the plain apostrophe ("don’t", "the boy’s"), and short forms in full. ‘ … ’ stays a quotation. */
export function plainEnglish(english: string): string {
  let s = english.replace(/(\p{L})[’ʼ‘`´](?=\p{L})/gu, "$1'").replace(/ʼ/g, "'");
  // "the boys’ house": no quotation is open
  s = s.replace(/([sS])’(?=\s+\p{L})/gu, (m, x: string, at: number) => (s.slice(0, at).lastIndexOf('‘') > s.slice(0, at).lastIndexOf('’') ? m : `${x}'`));
  return s
    .replace(/\bwon't\b/gi, (m) => (m[0] === 'W' ? 'Will not' : 'will not'))
    .replace(/\bcan't\b/gi, (m) => (m[0] === 'C' ? 'Can not' : 'can not'))
    .replace(/\b(I|you|he|she|it|we|they|who|there|that|what|where)'(s|re|m|ll|ve)\b/gi, (_m, w: string, x: string, at: number) => `${w} ${{ s: HAS_AFTER.test(s.slice(at + _m.length)) ? 'has' : 'is', re: 'are', m: 'am', ll: 'will', ve: 'have' }[x.toLowerCase()]}`);
}

/** Read plain English: clauses, each with its verb (and tense from its helpers), subject, object and phrases. */
export function readEnglish(lang: LanguageDoc, typed: string): EnglishClauseReading[] {
  const english = plainEnglish(typed);
  const syn = resolveSyntax(lang);
  const lex = lexicon(lang, syn);
  // the language's pronoun words, by their English: this, that, own, self, someone, something; relative and question words
  const pronSet = new Set(pronounPos(lang).map((p) => p.id));
  const pronByGloss = (g: string) => lang.words.find((x) => pronSet.has(x.posId) && !x.special && x.meanings.some((m) => cleanGloss(m.gloss).toLowerCase() === g));
  const relWord = lang.words.find((x) => x.special === 'relative');
  const qWord = lang.words.find((x) => x.special === 'question');
  const question = /\?\s*["”»]?\s*$/.test(english);
  let pendingMods: ID[] = [];
  // "whose" before the next noun, in a question
  let ownerQuestion = false;
  // the noun whose participle takes the next noun as its object ("praising the boy") or doer ("praised by the boy")
  let ptcpOwner: EnglishNoun | undefined;
  // the participle of a verb said this way in English ("running", "praised", "having been praised", "about to praise")
  const ptcpCtx = sentenceContext(lang);
  const participleFor = (verbIds: ID[], kind: 'ing' | 'ed', wording: 'plain' | 'having' | 'aboutTo') =>
    ptcpCtx.participles.find((p) => {
      const d = participleDef(lang, p);
      return !!d && verbIds.includes(p.participleOf!.verbId) && (d.kind ?? 'participle') === 'participle' && d.english === kind && participleWording(d) === wording;
    }) ??
    // no participle with that wording: another of the same kind ("praised" from a perfect passive one)
    ptcpCtx.participles.find((p) => {
      const d = participleDef(lang, p);
      return !!d && verbIds.includes(p.participleOf!.verbId) && (d.kind ?? 'participle') === 'participle' && d.english === kind;
    });
  // "having been praised" / "having praised" / "about to praise" from token k: the participle, and how many tokens it took
  const participlePhrase = (k: number): { id: ID; len: number } | undefined => {
    const a = toks[k]?.text;
    const verbIdsAt = (j: number, forms: Lex['form'][]) => [...new Set((toks[j]?.lex ?? []).filter((l) => l.kind === 'verb' && forms.includes(l.form)).map((l) => l.wordId!))];
    if (a === 'having' && toks[k + 1]?.text === 'been') {
      const ids = verbIdsAt(k + 2, ['pp', 'past']);
      const p = ids.length ? participleFor(ids, 'ed', 'having') : undefined;
      return p ? { id: p.id, len: 3 } : undefined;
    }
    if (a === 'having') {
      const ids = verbIdsAt(k + 1, ['pp', 'past']);
      const p = ids.length ? participleFor(ids, 'ing', 'having') : undefined;
      return p ? { id: p.id, len: 2 } : undefined;
    }
    if (a === 'about' && toks[k + 1]?.text === 'to') {
      const be = toks[k + 2]?.text === 'be';
      const ids = verbIdsAt(k + (be ? 3 : 2), be ? ['pp', 'past'] : ['base']);
      const p = ids.length ? participleFor(ids, be ? 'ed' : 'ing', 'aboutTo') : undefined;
      return p ? { id: p.id, len: be ? 4 : 3 } : undefined;
    }
    return undefined;
  };
  // the next noun is joined to the one before by "and"
  let andNext = false;
  let pendingNo: ID | undefined;
  let joinNext: 'and' | 'or' | 'nor' | 'but' = 'and';
  let pairWord: 'neither' | 'either' | 'both' | 'not' | undefined;
  // the pair word came right after "of" ("of both the boy and the girl"): the pair is of owners
  let pairAfterOf = false;
  // the token being read
  let at = 0;
  const joinIfAnd = (n: EnglishNoun) => {
    if (pendingNo) {
      n.pronMods = [...(n.pronMods ?? []), pendingNo];
      pendingNo = undefined;
    }
    if (ptcpOwner && ptcpOwner !== n) {
      if (n.rel === 'by') {
        ptcpOwner.ptcpAgent = n;
        n.rel = 'ptcpAgent';
      } else {
        ptcpOwner.ptcpObject = n;
        n.rel = 'ptcpObject';
      }
      ptcpOwner = undefined;
      lastNoun = cur.nouns.find((x) => x.rel === 'subject') ?? lastNoun;
    }
    if (ownerQuestion && !n.pronWord) {
      n.ownerQuestion = true;
      ownerQuestion = false;
    }
    if (!andNext) return;
    n.joined = true;
    if (joinNext !== 'and') n.joinedBy = joinNext;
    // "the house of the boy and the girl": both are owners, unless the pair word stood before the house ("both the house
    // of the boy and the girl") or the verb is plural after a singular house ("… are good")
    let partner = lastNoun;
    if (lastNoun?.rel === 'of') {
      const head = [...cur.nouns].reverse().find((x) => x.rel !== 'of');
      // ("the sword of the king and the house of the boy": the house goes with the sword)
      if (head && (toks[at + 1]?.text === 'of' || (pairWord && !pairAfterOf) || (!pairWord && !lastNoun.joined && head.rel === 'subject' && !head.plural && !head.joined && pluralVerbAhead(at)))) {
        partner = head;
        n.joinHead = head;
      }
    }
    if (pairWord && partner) partner.pairOpen = pairWord;
    joinNext = 'and';
    pairWord = undefined;
    pairAfterOf = false;
    if (partner) n.rel = partner.rel;
    andNext = false;
  };
  const raw = english
    .toLowerCase()
    .replace(/\bcannot\b/g, 'can not')
    .replace(/n't\b/g, ' not')
    .replace(/[“”‘’"()]/g, ' ')
    .split(/\s+|(?=[,;:.!?])/)
    // "the boy's house", "the boys' house": the owner's mark apart
    .flatMap((x) => (/^[a-z]+'s$/.test(x) && !/^(let|that|it|he|she|who|what|there|here|where|how)'s$/.test(x) ? [x.slice(0, -2), "'s"] : /^[a-z]+s'$/.test(x) ? [x.slice(0, -1), "'s"] : [x.replace(/^'+|'+$/g, '')]))
    .filter(Boolean);
  // longest dictionary phrase at each position, words split off by punctuation
  type Tok = { text: string; lex: Lex[]; punct?: boolean };
  const toks: Tok[] = [];
  for (let i = 0; i < raw.length; ) {
    if (/^[,;:.!?]+$/.test(raw[i])) {
      toks.push({ text: raw[i], lex: [], punct: true });
      i++;
      continue;
    }
    let best: Lex[] = [];
    let len = 1;
    for (let n = Math.min(4, raw.length - i); n >= 1; n--) {
      const seq = raw.slice(i, i + n);
      const hits = lex.filter((l) => l.words.length === n && l.words.every((w, k) => w === seq[k]));
      if (hits.length) {
        best = hits;
        len = n;
        break;
      }
    }
    if (!best.length) {
      // inflected English the dictionary has as a base form: "buildings" → building
      const bases = englishBases(raw[i]);
      best = lex.filter((l) => l.words.length === 1 && bases.includes(l.words[0]) && l.words[0] !== raw[i]).map((l) => ({ ...l, plural: l.kind === 'noun' ? true : l.plural }));
    }
    toks.push({ text: raw.slice(i, i + len).join(' '), lex: best });
    i += len;
  }
  // … said as "the house of the boy"
  for (let k = 0; k < toks.length; k++) {
    if (toks[k].text !== "'s") continue;
    const noun = (x?: Tok) => !!x?.lex.some((l) => l.kind === 'noun');
    const word = (x?: Tok) => !!x && !x.punct && (DET.has(x.text) || x.lex.some((l) => l.kind === 'adj'));
    let from = k - 1;
    const back = () => { while (word(toks[from - 1])) from--; };
    back();
    while (toks[from - 1]?.text === 'of' && noun(toks[from - 2])) { from -= 2; back(); }
    let to = k + 1;
    while (toks[to] && !noun(toks[to]) && word(toks[to])) to++;
    const plain = (text: string): Tok => ({ text, lex: lex.filter((l) => l.words.length === 1 && l.words[0] === text) });
    if (noun(toks[k - 1]) && noun(toks[to])) toks.splice(from, to - from + 1, plain('the'), ...toks.slice(k + 1, to + 1), plain('of'), ...toks.slice(from, k));
    else toks.splice(k--, 1);
  }
  const isVerbLex = (x: Tok | undefined) => !!x?.lex.some((l) => l.kind === 'verb');
  const isNounLex = (x: Tok | undefined) => !!x?.lex.some((l) => l.kind === 'noun');
  const describes = (x: Tok | undefined) => !!x && (DET.has(x.text) || x.lex.some((l) => l.kind === 'adj'));
  // a verb (or its helper) at token k, not a noun spelled the same after "the", nor a participle describing a noun
  const verbAt = (k: number) => {
    const x = toks[k];
    if (!x || x.punct || (isNounLex(x) && describes(toks[k - 1]))) return false;
    if (AUX.has(x.text) && x.text !== 'not') return x.text !== 'to' || isVerbLex(toks[k + 1]);
    if (!isVerbLex(x)) return false;
    // "the girl praising the boy", "the running girl"
    return x.lex.some((l) => l.kind === 'verb' && l.form !== 'ing');
  };
  const PAIR = ['neither', 'either', 'both'];
  const REL = ['who', 'whom', 'which', 'whose'];
  /** Whether the noun phrase starting at k has a verb of its own ("… and the girl runs"), rather than being one more of the
   * nouns before it ("… and the girl and runs", "… and the girl."). */
  const ownVerbFrom = (k: number): boolean => {
    let relVerbs = 0;
    let inRel = false;
    for (; k < toks.length; k++) {
      const x = toks[k];
      if (x.punct) {
        // "the girl, the man and the king run": the list goes on
        if (x.text === ',' && !inRel && (describes(toks[k + 1]) || isNounLex(toks[k + 1]) || !!PRON[toks[k + 1]?.text ?? ''])) continue;
        return false;
      }
      if (REL.includes(x.text) || (x.text === 'that' && isNounLex(toks[k - 1]) && verbAt(k + 1))) {
        inRel = true;
        relVerbs = 0;
        continue;
      }
      if (['and', 'or', 'nor', 'but'].includes(x.text)) {
        let n = k + 1;
        while (PAIR.includes(toks[n]?.text ?? '') || toks[n]?.text === 'not') n++;
        // "… and the girl and runs": the verb after the joining word is the first subject's
        if (verbAt(n) && !(describes(toks[n]) || PRON[toks[n].text])) {
          if (inRel) {
            // "the girl who sings and runs"
            relVerbs = 0;
            continue;
          }
          return false;
        }
        continue;
      }
      if (!verbAt(k)) continue;
      // "who is praised", "who has seen": the helper goes with its verb
      if (AUX.has(x.text) && isVerbLex(toks[k + 1])) continue;
      if (!inRel) return true;
      if (++relVerbs > 1) return true;
    }
    return false;
  };
  /** The next verb after token k says its subject is plural ("are", "run"); undefined words ("ran", "will") don't. */
  const pluralVerbAhead = (k: number): boolean => {
    for (k++; k < toks.length; k++) {
      const x = toks[k];
      if (x.punct || REL.includes(x.text)) return false;
      if (!verbAt(k)) continue;
      if (AUX.has(x.text)) return ['are', 'were', 'have', 'do'].includes(x.text);
      const forms = x.lex.filter((l) => l.kind === 'verb').map((l) => l.form);
      return forms.includes('base') && !forms.includes('past');
    }
    return false;
  };
  const HAVE = ['have', 'has', 'had'];
  // a past participle: "seen", and one spelled like the plain verb ("had run")
  const ppAt = (x: Tok | undefined) => !!x?.lex.some((l) => l.kind === 'verb' && (l.form === 'pp' || l.form === 'past'));
  /** "has a dog", "who has the sword that the king gave": "have" with no participle or "to" after it is the verb itself */
  const haveIsVerb = (k: number, hasSubject: boolean): boolean => {
    if (!HAVE.includes(toks[k]?.text ?? '') || !isVerbLex(toks[k])) return false;
    // "… and the girl has not"
    if (clauses.length || toks.slice(0, k).some((x) => ['and', 'but'].includes(x.text))) {
      const e = toks[k + 1]?.text === 'not' ? k + 2 : k + 1;
      if (!toks[e] || toks[e].punct) return false;
    }
    for (let x = k + 1; x < toks.length && !toks[x].punct; x++) {
      const y = toks[x];
      if (y.text === 'to' || y.text === 'been' || ppAt(y)) return false;
      // "Has the boy seen …?": past the subject; otherwise the first noun after it is what's had
      if (REL.includes(y.text) || (y.text === 'that' && isNounLex(toks[x - 1])) || (hasSubject && (DET.has(y.text) || PRON[y.text] || isNounLex(y) || y.text === 'that'))) return true;
    }
    return true;
  };
  // multi-word prepositions and joiners
  const clauses: EnglishClauseReading[] = [];
  let cur: EnglishClauseReading = { nouns: [], unknown: [] };
  let verbSeen = false;
  let aux: string[] = [];
  let prep: string | undefined;
  let lastNoun: EnglishNoun | undefined;
  let det = '';
  let detAdjs: ID[] = [];
  let detCmp = false;
  let detSup = false;
  // adjectives said as superlatives ("the best"), for their noun
  let supIds: ID[] = [];
  // adjectives left without a noun before a preposition or article: "is better than the girl"
  let predStash: { ids: ID[]; text: string; cmp: boolean } | undefined;
  const stashPred = () => {
    if (detAdjs.length && det) predStash = { ids: detAdjs, text: det, cmp: detCmp };
    det = '';
    detAdjs = [];
    detCmp = false;
    detSup = false;
  };
  const BE = ['am', 'is', 'are', 'was', 'were', 'be', 'been', "'s", "'re", "'m"];
  // the dictionary's "to be", the ones usable for translation first
  const beIds = lang.words.filter((w) => !notForTranslation(lang, w) && wordKind(syn, w) === 'verb' && w.meanings.some((m) => /^(to )?be$/i.test(m.gloss.trim()))).map((w) => w.id);
  // "wants to praise the mother": each infinitive of the clause, and where its own nouns start
  let infs: { inf: EnglishInfinitive; from: number }[] = [];
  // the helpers of the clause before, for a verb that goes on with them ("would run and sing")
  let lastAux: string[] = [];
  // whether the clause's verb was negative before a "not" that comes after it; a "not" before "to run"
  let notBefore = false;
  let infinitiveNegative = false;
  const flush = () => {
    // "the house is good", "the god is": no other verb, so "is" is the verb
    // the same when "is" was read as the dictionary's own "to be" ("that the son is good")
    const beRead = !!cur.verb && !cur.predicate && cur.verb.wordIds.length > 0 && cur.verb.wordIds.every((id) => beIds.includes(id));
    if ((!cur.verb && aux.some((a) => BE.includes(a))) || beRead) {
      // "has been good": the perfect of "to be" ("been" is its participle, not a passive)
      const beenPerf = aux.includes('been') && aux.some((a) => ['has', 'have', 'had'].includes(a));
      if (!beRead) cur.verb = { wordIds: beIds, text: aux.filter((a) => a !== 'not').join(' '), features: beenPerf ? featuresFromEnglish(aux.filter((a) => a !== 'been'), 'pp') : featuresFromEnglish(aux, 'base'), negative: aux.includes('not') };
      if (detAdjs.length && det) cur.predicate = { wordIds: detAdjs, text: det, kind: 'adj', ...(detCmp ? { comparative: true } : {}), ...(detSup ? { superlative: true } : {}) };
      else if (predStash) cur.predicate = { wordIds: predStash.ids, text: predStash.text, kind: 'adj', ...(predStash.cmp ? { comparative: true } : {}) };
      // a second noun before any verb: "the man is a king"
      // (a noun joined to another isn't a second one)
      const subjects = cur.nouns.filter((n) => n.rel === 'subject' && !n.joined);
      if (!cur.predicate && subjects.length > 1) {
        const pn = subjects[subjects.length - 1];
        const after = cur.nouns[cur.nouns.indexOf(pn) + 1];
        // "Who is that?", "Who are you?": what's asked about is the subject (the verb goes with it), "who" is said of it
        if (subjects[0].pronWord?.kind === 'question') subjects[0].rel = 'subjectComplement';
        // "That is my house", "the house of the father", "the boy who runs", "the boy and the girl": a whole noun phrase,
        // with its owner, its "of …", its relative clause, what's joined to it, and article
        else if (pn.owner || pn.relative || after?.rel === 'of' || after?.joined) {
          pn.rel = 'subjectComplement';
          for (let k = cur.nouns.indexOf(pn) + 1; cur.nouns[k]?.joined && cur.nouns[k].rel === 'subject'; k++) cur.nouns[k].rel = 'subjectComplement';
        }
        else {
          cur.nouns = cur.nouns.filter((n) => n !== pn);
          cur.predicate = { wordIds: pn.wordIds, text: pn.text, kind: 'noun', plural: pn.plural, ...(pn.adjIds?.length ? { adjIds: pn.adjIds } : {}), ...(pn.pronMods?.length ? { pronMods: pn.pronMods } : {}) };
        }
      }
    }
    // "after the city had been taken", "with the city taken": the noun is the subject of its own little clause
    const first = cur.nouns[0];
    if (cur.verb && first && ABS_JOIN.includes(first.rel) && !cur.nouns.some((n) => n.rel === 'subject')) {
      cur.joiner ??= first.rel;
      first.text = first.text.slice(first.rel.length + 1);
      first.rel = 'subject';
      if (!/\s/.test(cur.verb.text)) cur.verb.features = /ing$/.test(cur.verb.text) ? { ...cur.verb.features, aspect: 'progressive', voice: 'active' } : { ...cur.verb.features, aspect: 'perfect', voice: 'passive' };
    }
    if (cur.infinitive) {
      infs.forEach(({ inf, from }, k) => {
        inf.nouns = cur.nouns.slice(from, infs[k + 1]?.from).map((n) => (n.rel === 'subject' ? { ...n, rel: 'object' } : n));
      });
      cur.nouns = cur.nouns.slice(0, infs[0].from);
    }
    if (!cur.verb && cur.nouns.length && aux.length && aux.every((a) => /^(do|does|did|can|could|will|would|shall|should|must|may|might|have|has|had|not)$/.test(a))) cur.onlyHelper = { word: aux.find((a) => a !== 'not') ?? 'do', not: aux.includes('not') };
    if (!cur.verb && cur.nouns.length && detAdjs.length && det) cur.lone = { ids: detAdjs, text: det };
    if (cur.verb || cur.nouns.length) clauses.push(cur);
    cur = { nouns: [], unknown: [] };
    infs = [];
    lastAux = aux;
    verbSeen = false;
    aux = [];
    prep = undefined;
    lastNoun = undefined;
    det = '';
    detAdjs = [];
    detCmp = false;
    detSup = false;
    predStash = undefined;
  };
  const isPrep = (i: number): [string, number] | null => {
    for (const n of [3, 2, 1]) {
      const s = toks.slice(i, i + n).map((t) => t.text).join(' ');
      if (PREPS.includes(s) || toks[i].lex.some((l) => l.kind === 'prep' && l.words.join(' ') === s)) return [s, n];
    }
    return null;
  };
  const isJoin = (i: number): [string, number] | null => {
    // "for three years", "since that day": a word that can also be a preposition is one when no verb follows it
    if (['for', 'since', 'before', 'after', 'until'].includes(toks[i].text) && PREPS.includes(toks[i].text)) {
      let k = i + 1;
      while (k < toks.length && !toks[k].punct && !toks[k].lex.some((l) => l.kind === 'verb' && l.form !== 'ing') && !AUX.has(toks[k].text)) k++;
      if (k >= toks.length || toks[k].punct) return null;
    }
    for (const n of [2, 1]) {
      const s = toks.slice(i, i + n).map((t) => t.text).join(' ');
      if (JOIN.includes(s) || toks[i].lex.some((l) => l.kind === 'joiner' && l.words.join(' ') === s)) return [s, n];
    }
    return null;
  };
  /** Whether "the girl to the forest", "the girl the man" stands here to its end: a noun, then what answers to a phrase of the
   * clause before (the same preposition, or an object), and no verb. */
  const leftOutFrom = (k: number, said = false, cur1 = cur): boolean => {
    let end = k;
    while (toks[end] && !toks[end].punct) end++;
    // "but the girl does not"
    const tail = toks.slice(k, end).map((x) => x.text).join(' ').match(/ (do|does|did|can|could|will|would|shall|should|must|may|might|have|has|had)( not)?$/);
    const not = !!tail;
    if (tail) end -= tail[2] ? 2 : 1;
    for (let x = k; x < end; x++) if (verbAt(x) || REL.includes(toks[x].text) || JOIN.includes(toks[x].text)) return false;
    const noun = (x: number): number => {
      while (x < end && (DET.has(toks[x].text) || (toks[x].lex.some((l) => l.kind === 'adj') && !isNounLex(toks[x])))) x++;
      return isNounLex(toks[x]) || PRON[toks[x]?.text ?? ''] ? x + 1 : -1;
    };
    const n1 = noun(k);
    if (not) return n1 === end;
    if (n1 < 0 || n1 >= end) return false;
    // "the girl great"
    if (said) return toks.slice(n1, end).every((x) => x.lex.some((l) => l.kind === 'adj'));
    const v = cur1.verb?.wordIds.map((id) => ptcpCtx.byId.get(id)).find(Boolean);
    const pr = isPrep(n1);
    if (pr) return pr[0] !== 'of' && pr[0] !== 'than' && !cur1.nouns.some((n) => n.rel === 'object') && cur1.nouns.some((n) => n.rel === pr[0]) && noun(n1 + pr[1]) > 0;
    return cur1.nouns.some((n) => n.rel === 'object') && v?.valency !== 'ditransitive' && noun(n1) === end;
  };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    at = i;
    if (t.punct) {
      // "The girl, having been praised, runs": the participle describes the noun before it
      if (t.text === ',' && lastNoun && cur.nouns[cur.nouns.length - 1] === lastNoun) {
        const pp = participlePhrase(i + 1);
        if (pp) {
          lastNoun.adjIds = [...(lastNoun.adjIds ?? []), pp.id];
          i += pp.len;
          if (toks[i + 1]?.text === ',') i++;
          // "having praised the boy,": the noun after it is the participle's own
          else ptcpOwner = lastNoun;
          continue;
        }
      }
      // "They fight with the Germans, who live over the river": the comma before "who" ends nothing
      if (t.text === ',' && lastNoun && cur.nouns[cur.nouns.length - 1] === lastNoun && isNounLex(toks[i - 1]) && REL.includes(toks[i + 1]?.text ?? '') && !(question && toks[i + 1].text === 'whose')) continue;
      // "Boy, run!": a noun on its own before a comma and a command is who is called
      if (t.text === ',' && !verbSeen && cur.nouns.length === 1 && !aux.length && toks[i + 1]?.lex.some((l) => l.kind === 'verb' && l.form === 'base')) {
        cur.nouns[0].rel = 'vocative';
        continue;
      }
      // "the boy, the girl and the man": a comma in a list of nouns that ends with "and" / "or"
      if (t.text === ',' && lastNoun && cur.nouns[cur.nouns.length - 1] === lastNoun) {
        const nounish = (x: Tok) => DET.has(x.text) || !!PRON[x.text] || x.text === ',' || x.lex.some((l) => l.kind === 'noun' || l.kind === 'adj');
        let k = i + 1;
        while (k < toks.length && nounish(toks[k]) && !['and', 'or', 'nor'].includes(toks[k].text)) k++;
        // ("the king the city and the mountain" after "The boy sees the girl," is a clause that shares the verb)
        const twoNouns = verbSeen && toks.slice(i + 1, k).some((x, n) => n > 0 && x.text !== ',' && DET.has(x.text) && isNounLex(toks[i + n]));
        if (k > i + 1 && !twoNouns && ['and', 'or', 'nor'].includes(toks[k]?.text ?? '') && toks[k + 1] && nounish(toks[k + 1])) {
          andNext = true;
          joinNext = toks[k].text as typeof joinNext;
          continue;
        }
        // "the swords, the horses, the ships": a list to the end of the sentence, with no "and"
        if (verbSeen) {
          let stop = i;
          while (toks[stop] && (!toks[stop].punct || toks[stop].text === ',')) stop++;
          const parts: Tok[][] = [[]];
          for (const x of toks.slice(i + 1, stop)) if (x.punct) parts.push([]); else parts[parts.length - 1].push(x);
          const one = (p: Tok[]) => p.length > 0 && isNounLex(p[p.length - 1]) && p.slice(0, -1).every((x) => DET.has(x.text) || (x.lex.some((l) => l.kind === 'adj') && !isNounLex(x)));
          if (parts.every(one) && (parts.length > 1 || lastNoun.joined)) {
            andNext = true;
            continue;
          }
        }
        // "the boy, the girl, and the man": the comma before the last one doesn't end the clause
        if (verbSeen && lastNoun.joined && ['and', 'or', 'nor'].includes(toks[i + 1]?.text ?? '') && toks[i + 2] && nounish(toks[i + 2]) && !ownVerbFrom(i + 2)) continue;
      }
      // a clause with only "to be" ("if the boy were good,") ends at its comma too
      if (/[,;:]/.test(t.text) && (verbSeen || aux.some((a) => BE.includes(a)))) {
        flush();
        cur.afterComma = true;
      }
      // "The boy sees the girl, the king the city, …": a clause with its verb left out ends there too
      else if (t.text === ',' && clauses.length && cur.nouns.length > 1 && !cur.joiner) {
        flush();
        cur.afterComma = true;
      }
      continue;
    }
    const w = t.text;
    // "The girl having been praised, the boy sings": noun + participle phrase + comma, before any verb, is an absolute phrase
    if (!verbSeen && lastNoun && cur.nouns[cur.nouns.length - 1] === lastNoun && (w === 'having' || w === 'about')) {
      const pp = participlePhrase(i);
      if (pp) {
        lastNoun.adjIds = [...(lastNoun.adjIds ?? []), pp.id];
        i += pp.len - 1;
        if (toks[i + 1]?.text === ',') {
          lastNoun.absolute = true;
          lastNoun.rel = 'absolute';
          lastNoun = undefined;
          i++;
        }
        continue;
      }
    }
    // "there is / are …": the noun after "is" is the subject, and "be" comes first
    // "is there …?": the same in a question
    if (w === 'there' && !verbSeen && !cur.nouns.length && (BE.includes(toks[i + 1]?.text ?? '') || (BE.includes(toks[i - 1]?.text ?? '') && aux.includes(toks[i - 1].text)))) {
      cur.there = true;
      continue;
    }
    // "there is no boy": the language's word for "no" on the noun when it has one, else its "not"
    if (w === 'no' && toks[i + 1] && (DET.has(toks[i + 1].text) || toks[i + 1].lex.some((l) => l.kind === 'noun' || l.kind === 'adj'))) {
      const noW = lang.words.find((x) => x.meanings.some((m) => /^(no|none)$/i.test(m.gloss.trim())) && wordKind(syn, x) !== 'verb');
      if (noW) pendingNo = noW.id;
      else if (cur.verb) cur.verb.negative = true;
      else aux.push('not');
      continue;
    }
    // "let's run" / "let us run"
    if (!verbSeen && !cur.nouns.length && (w === "let's" || (w === 'let' && toks[i + 1]?.text === 'us'))) {
      cur.letUs = true;
      if (w === 'let') i++;
      continue;
    }
    // "that"/"who"/"which" after a noun: a relative clause, read on its own and hung on the noun
    const asksNow = !!qWord && verbSeen && ['who', 'whom', 'what', 'whose'].includes(w) && !!cur.verb?.wordIds.some((id) => { const v = ptcpCtx.byId.get(id); return !!v && takesQuestion(v); }) && isVerbLex(toks[i - 1]);
    // "The king asks who opened the door": a question that hangs on "ask"
    if (asksNow) {
      flush();
      cur.asked = true;
    }
    const afterNoun = !!lastNoun && cur.nouns[cur.nouns.length - 1] === lastNoun && ((toks[i - 1]?.text === ',' && isNounLex(toks[i - 2])) || toks[i - 1]?.lex.some((l) => l.kind === 'noun') || PRON[toks[i - 1]?.text ?? ''] || !!lastNoun.pronWord || (!!prep && toks[i - 2]?.lex.some((l) => l.kind === 'noun')));
    if (relWord && !andNext && (['who', 'whom', 'which', 'whose'].includes(w) || (w === 'that' && (toks[i + 1]?.lex.some((l) => l.kind === 'verb') || (PAIR.includes(toks[i + 1]?.text ?? '') && isVerbLex(toks[i + 2])) || DET.has(toks[i + 1]?.text ?? '') || !!PRON[toks[i + 1]?.text ?? '']))) && afterNoun) {
      // its words: up to a comma, or up to the main clause's verb when that hasn't come yet
      let end = i + 1;
      let relVerb = false;
      // the main clause has its verb already ("I see the boy who …", "That is the boy who …")
      const mainVerb = verbSeen || (cur.nouns.length > 1 && aux.some((a) => BE.includes(a)));
      // relative clauses inside it ("the soldier who has the sword that the king gave runs"), each with a verb to come
      let nested = 0;
      for (; end < toks.length; end++) {
        const x = toks[end];
        if (x.punct && /[,;:.!?]/.test(x.text)) break;
        // "I see the boy who runs and the girl sings": a noun with a verb of its own after "and" is a new clause
        if (mainVerb && relVerb && ['and', 'but', 'or'].includes(x.text) && (describes(toks[end + 1]) || isNounLex(toks[end + 1]) || !!PRON[toks[end + 1]?.text ?? '']) && ownVerbFrom(end + 1)) break;
        // "both the boy who sings and the girl run": a noun after "and", right after the relative clause's verb (or with
        // "both" before the first), is joined to the first one
        if (relVerb && !nested && ['and', 'or', 'nor'].includes(x.text) && (describes(toks[end + 1]) || isNounLex(toks[end + 1]) || !!PRON[toks[end + 1]?.text ?? '']) && (verbAt(end - 1) || (!mainVerb && !!pairWord && pairWord !== 'not'))) break;
        if (end > i + 1 && (REL.includes(x.text) || (x.text === 'that' && isNounLex(toks[end - 1]))) && (isNounLex(toks[end - 1]) || PREPS.includes(toks[end - 1].text))) {
          nested++;
          continue;
        }
        // "is praised", "has seen": the helper isn't a verb of its own ("has the sword": here it is)
        const helper = AUX.has(x.text) && (!!toks[end + 1]?.lex.some((l) => l.kind === 'verb') || (HAVE.includes(x.text) && !haveIsVerb(end, true)));
        // ("who came to fight": "to fight" isn't one either)
        const isV = !helper && !(relVerb && toks[end - 1]?.text === 'to') && x.lex.some((l) => l.kind === 'verb') && !(x.lex.some((l) => l.kind === 'noun') && DET.has(toks[end - 1]?.text ?? ''));
        if (isV) {
          // "who runs and sings is good", "who neither runs nor sings is good": a verb after a joining word goes on with the
          // relative clause, when the main clause's own verb is still to come
          let p = end - 1;
          while (AUX.has(toks[p]?.text ?? '') || PAIR.includes(toks[p]?.text ?? '')) p--;
          const goesOn = ['and', 'or', 'nor', 'but'].includes(toks[p]?.text ?? '') && toks.slice(end + 1).some((_, k) => verbAt(end + 1 + k));
          if (relVerb && nested && !goesOn) {
            nested--;
            continue;
          }
          if (relVerb && !mainVerb && !goesOn) {
            // "who runs would sing", "who runs is praised": the main verb's helpers go with it
            while (AUX.has(toks[end - 1]?.text ?? '') && toks[end - 1].text !== 'to') end--;
            break;
          }
          // ("the man whom the boy who runs sees": the inner one's verb comes first)
          if (nested && !goesOn) nested--;
          else relVerb = true;
        }
      }
      // its first word that isn't a pair word or an adverb ("who neither runs …", "who never runs")
      let first = i + 1;
      const advLex = (x: Tok | undefined) => !!x && !AUX.has(x.text) && x.lex.length > 0 && x.lex.every((l) => l.kind === 'other' && !!l.wordId && lang.words.find((y) => y.id === l.wordId)?.posId === syn.posMap.adverb);
      while (first < end - 1 && (PAIR.includes(toks[first].text) || advLex(toks[first]))) first++;
      const role = prep ? prep : w === 'whom' ? 'object' : w === 'whose' ? 'possessor' : toks[first]?.lex.some((l) => l.kind === 'verb') || AUX.has(toks[first]?.text ?? '') ? 'subject' : 'object';
      const head = lastNoun!;
      // "with whom": the preposition was the relative word's, not a noun's
      if (prep) prep = undefined;
      const [inner, ...more] = readEnglish(lang, toks.slice(i + 1, end).map((x) => x.text).join(' '));
      if (inner) head.relative = { reading: inner, role, ...(more.length ? { more } : {}) };
      i = end - 1;
      if (toks[end]?.text === ',' && !verbSeen) i = end; // the comma closing it isn't the main clause's
      continue;
    }
    // "Whose house is good?": the question word owns the next noun
    if (qWord && w === 'whose' && (question || i === 0 || asksNow)) {
      ownerQuestion = true;
      continue;
    }
    // question words: "Who runs?", "Whom does the boy see?"
    if (qWord && ['who', 'whom', 'what'].includes(w) && (question || i === 0 || asksNow)) {
      const next = toks[i + 1];
      // "Who is good?", "Who is in the house?": the question word is the subject of "is"
      // ("Who is that?", "Who are you?" too, with no other verb: not "Who is the boy seeing?")
      const stop = toks.findIndex((x, k) => k > i + 1 && (x.punct || REL.includes(x.text) || (x.text === 'that' && isNounLex(toks[k - 1]))));
      const beOnly = w !== 'whom' && !prep && !toks.slice(i + 2, stop < 0 ? undefined : stop).some((x, k) => isVerbLex(x) && !(isNounLex(x) && describes(toks[i + 1 + k])) && !(describes(toks[i + 1 + k]) && (isNounLex(toks[i + 3 + k]) || describes(toks[i + 3 + k]))));
      const beNext = !!next && BE.includes(next.text) && (beOnly || !(toks[i + 2] && (DET.has(toks[i + 2].text) || PRON[toks[i + 2].text])));
      // "Who has the sword?", "Who will sing?": not "Who has the boy seen?", "Who will the boy see?"
      const after2 = toks[i + 2]?.text === 'not' ? toks[i + 3] : toks[i + 2];
      const helperOwn = !!next && AUX.has(next.text) && !BE.includes(next.text) && !!after2 && !DET.has(after2.text) && !PRON[after2.text] && isVerbLex(after2);
      const asSubject = beNext || (w !== 'whom' && !!next && ((isVerbLex(next) && !AUX.has(next.text)) || haveIsVerb(i + 1, false) || helperOwn));
      const n: EnglishNoun = { wordIds: [qWord.id], text: w, plural: false, rel: prep ?? (asSubject ? 'subject' : w === 'who' && next && !AUX.has(next.text) ? 'subject' : verbSeen || !asSubject ? 'object' : 'subject'), pronWord: { wordId: qWord.id, kind: 'question' } };
      if (asSubject) lastNoun = n;
      cur.nouns.push(n);
      lastNoun = n;
      prep = undefined;
      continue;
    }
    // this / that / these / those, own: before a noun they describe it; alone they are pronouns
    // "That is the house": before a verb, at the start, "that" points at something; with no word for it, the relative
    // word that also points ("das", "der")
    const thatSubject = /^(that|those)$/.test(w) && !verbSeen && !cur.nouns.length && !!toks[i + 1]?.lex.some((l) => l.kind === 'verb');
    const demo = /^(this|these)$/.test(w) ? pronByGloss('this') : /^(that|those)$/.test(w) ? (pronByGloss('that') ?? (thatSubject ? lang.words.find((x) => x.special === 'relative' && !notForTranslation(lang, x)) : undefined)) : w === 'own' ? pronByGloss('own') : undefined;
    const nextIsNoun = !!toks[i + 1]?.lex.some((l) => (l.kind === 'noun' || l.kind === 'adj') && !(l.wordId && pronSet.has(lang.words.find((x) => x.id === l.wordId)?.posId ?? ''))) || toks[i + 1]?.text === 'own';
    const joinerThat = w === 'that' && verbSeen && !!toks[i + 1] && (/^(this|that|these|those)$/.test(toks[i + 1].text) || DET.has(toks[i + 1].text) || !!PRON[toks[i + 1].text] || (isNounLex(toks[i + 1]) && toks[i + 1].lex.every((l) => l.kind !== 'noun' || l.plural)));
    const afterAnd = andNext;
    // "Is that your house?", "Is that not the boy?", "Is that good?": "that" is what's asked about
    const beBefore = BE.includes(toks[i - 1]?.text === 'not' ? toks[i - 2]?.text : toks[i - 1]?.text);
    const adjEnds = nextIsNoun && !toks[i + 1].lex.some((l) => l.kind === 'noun') && (!toks[i + 2] || !!toks[i + 2].punct);
    const thatAsked = w === 'that' && beBefore && !verbSeen && !cur.nouns.length && !!toks[i + 1] && (DET.has(toks[i + 1].text) || toks[i + 1].text === 'not' || adjEnds);
    if (demo && !joinerThat && (w !== 'that' || !toks[i + 1] || nextIsNoun || toks[i + 1]?.punct || afterAnd || thatSubject || thatAsked)) {
      if ((nextIsNoun && !thatAsked) || w === 'own') pendingMods.push(demo.id);
      else {
        const n: EnglishNoun = { wordIds: [demo.id], text: w, plural: /^(these|those)$/.test(w), rel: prep ?? (verbSeen ? 'object' : 'subject'), pronWord: { wordId: demo.id, kind: 'demonstrative' } };
        joinIfAnd(n);
        cur.nouns.push(n);
        lastNoun = n;
        prep = undefined;
      }
      continue;
    }
    // "the boy himself": right after its noun, "himself" is the emphatic one (Latin ipse), not the reflexive. It's said by
    // a word meaning "himself" if the language has one; otherwise it's left out (and listed), and the noun stays
    if (/^(himself|herself|itself|themselves)$/.test(w) && lastNoun && cur.nouns[cur.nouns.length - 1] === lastNoun && toks[i - 1]?.text === lastNoun.text.split(' ').pop() && !verbSeen && !lastNoun.pronoun) {
      const emph = lang.words.find((x) => wordKind(syn, x) !== 'verb' && x.meanings.some((m) => /^(himself|herself|itself|themselves)$/i.test(cleanGloss(m.gloss))));
      // (with none, the final check lists it as not used)
      if (emph) lastNoun.pronMods = [...(lastNoun.pronMods ?? []), emph.id];
      continue;
    }
    // himself, myself…: the reflexive; someone, something
    const refl = /^(myself|yourself|himself|herself|itself|ourselves|yourselves|themselves|oneself)$/.test(w) ? pronByGloss('self') : undefined;
    const indef = /^(someone|somebody)$/.test(w) ? pronByGloss('someone') : w === 'something' ? pronByGloss('something') : undefined;
    if (refl || indef) {
      const pw = (refl ?? indef)!;
      const n: EnglishNoun = { wordIds: [pw.id], text: w, plural: /selves$/.test(w), rel: prep ?? (verbSeen ? 'object' : 'subject'), pronWord: { wordId: pw.id, kind: refl ? 'reflexive' : 'indefinite' } };
      joinIfAnd(n);
      cur.nouns.push(n);
      lastNoun = n;
      prep = undefined;
      continue;
    }
    const j = joinerThat || !t.lex.some((l) => l.kind === 'noun' || l.kind === 'verb') ? isJoin(i) : null;
    if (j && (verbSeen || cur.nouns.length || j[0] !== 'that')) {
      // "the father and the mother": "and" between two nouns keeps one clause
      const next = toks[i + j[1]];
      const nounNext = next && (DET.has(next.text) || PRON[next.text] || next.lex.some((l) => l.kind === 'noun' || l.kind === 'adj'));
      const nounJoin = ['and', 'or', 'nor', 'but'].includes(j[0]);
      // "quickly and well": two adverbs joined stay in this clause
      if (['and', 'or'].includes(j[0]) && toks[i - 1]?.lex.some((l) => l.kind === 'other' && l.wordId && lang.words.find((x) => x.id === l.wordId && wordKind(syn, x) === 'adverb')) && toks[i + j[1]]?.lex.some((l) => l.wordId && lang.words.some((x) => x.id === l.wordId && wordKind(syn, x) === 'adverb'))) {
        cur.advJoin = j[0];
        i += j[1] - 1;
        continue;
      }
      // "The boy is good and the girl (is) great": what's said of the boy is there already, so a new clause starts
      if (nounJoin && lastNoun && !verbSeen && nounNext && detAdjs.length && aux.some((a) => BE.includes(a)) && (leftOutFrom(i + j[1], true) || (!toks[i + j[1]].lex.some((l) => l.kind === 'adj') && ownVerbFrom(i + j[1])))) {
        flush();
        cur.joiner = j[0];
        i += j[1] - 1;
        continue;
      }
      // "…, the girl the man and the man the house": a third half without its verb
      const verbless = !verbSeen && !aux.length && cur.nouns.length > 1 && !cur.joiner && clauses.length ? [...clauses].reverse().find((c) => c.verb) : undefined;
      if (nounJoin && lastNoun && nounNext && verbless && leftOutFrom(i + j[1], false, verbless)) {
        flush();
        cur.joiner = j[0];
        i += j[1] - 1;
        continue;
      }
      if (nounJoin && lastNoun && !verbSeen && nounNext) {
        andNext = true;
        joinNext = j[0] as typeof joinNext;
        i += j[1] - 1;
        continue;
      }
      // "The boy runs to the house and the girl to the forest": the verb isn't said again
      if (nounJoin && verbSeen && nounNext && leftOutFrom(i + j[1])) {
        flush();
        cur.joiner = j[0];
        i += j[1] - 1;
        continue;
      }
      // ("sees the house and the girl and runs": the girl is seen too; "sees the house and the girl runs" is two clauses)
      if (nounJoin && verbSeen && nounNext && (!toks.slice(i + j[1]).some((x) => x.lex.some((l) => l.kind === 'verb')) || (!!lastNoun && !ownVerbFrom(i + j[1])))) {
        andNext = true;
        joinNext = j[0] as typeof joinNext;
        i += j[1] - 1;
        continue;
      }
      flush();
      if (toks[i - 1]?.text === ',') cur.afterComma = true;
      cur.joiner = j[0];
      i += j[1] - 1;
      continue;
    }
    // "her" is a possessive only before a noun or adjective ("her house"); otherwise the pronoun ("sees her")
    const herAlone = w === 'her' && !toks[i + 1]?.lex.some((l) => l.kind === 'noun' || l.kind === 'adj');
    if (DET.has(w) && !(w === 'that' && !toks[i + 1]) && !herAlone) {
      if (detAdjs.length) stashPred();
      det = w;
      continue;
    }
    const pr = isPrep(i);
    if (pr && !t.lex.some((l) => l.kind === 'noun' || l.kind === 'verb')) {
      if (detAdjs.length) stashPred();
      prep = pr[0];
      i += pr[1] - 1;
      continue;
    }
    if (PRON[w] && !(w === 'her' && toks[i + 1]?.lex.some((l) => l.kind === 'noun'))) {
      const p = PRON[w];
      const n: EnglishNoun = { wordIds: [], text: w, plural: p.plural, rel: prep ?? (verbSeen ? 'object' : 'subject'), pronoun: { person: p.person, plural: p.plural } };
      joinIfAnd(n);
      cur.nouns.push(n);
      lastNoun = n;
      prep = undefined;
      continue;
    }
    // "is able to run": "able" belongs with the helpers
    if (w === 'able' && toks[i + 1]?.text === 'to' && !verbSeen) {
      aux.push('able');
      continue;
    }
    // "neither the boy nor the girl", "either …", "not the boy but the girl": a word before the first of a pair
    const nounAt = (k: number) => !!toks[k] && (DET.has(toks[k].text) || !!PRON[toks[k].text] || toks[k].lex.some((l) => l.kind === 'noun' || l.kind === 'adj'));
    // "Both boys run", "Neither boy runs": with no "and" / "nor" to come, it's about the noun itself: a word of the
    // language's own for it, or listed as missing
    const partner = w === 'both' ? 'and' : w === 'neither' ? 'nor' : 'or';
    if ((w === 'neither' || w === 'either' || w === 'both') && nounAt(i + 1) && !toks.slice(i + 2).some((x) => x.text === partner)) {
      const qw = lang.words.find((x) => !notForTranslation(lang, x) && x.meanings.some((m) => cleanGloss(m.gloss).toLowerCase() === w) && !syn.connectorWordIds.includes(x.id));
      // (with none, the final check lists it)
      if (qw) pendingMods.push(qw.id);
      continue;
    }
    if ((w === 'neither' || w === 'either' || w === 'both') && nounAt(i + 1)) {
      pairWord = w;
      pairAfterOf = prep === 'of';
      continue;
    }
    // "neither runs nor sings", "both runs and sings": before the first of two verbs
    if ((w === 'neither' || w === 'either' || w === 'both') && toks[i + 1]?.lex.some((l) => l.kind === 'verb')) {
      cur.verbPair = w;
      continue;
    }
    if (w === 'not' && nounAt(i + 1) && toks.slice(i + 1).some((x) => x.text === 'but') && !verbSeen && !aux.length) {
      pairWord = 'not';
      continue;
    }
    // "has a dog": "have" with no verb after it is the verb itself
    const haveMain = haveIsVerb(i, cur.nouns.length > 0 || !question);
    // "says he can run", "said the girl had run": after another verb, the helper waits for its own ("run")
    if (AUX.has(w) && w !== 'to' && verbSeen && !haveMain && isVerbLex(t)) {
      let k = i + 1;
      while (AUX.has(toks[k]?.text ?? '') && toks[k].text !== 'to') k++;
      if (isVerbLex(toks[k]) && !(isNounLex(toks[k]) && describes(toks[k - 1]))) continue;
    }
    if (AUX.has(w) && !verbSeen && !haveMain) {
      // "to" before a verb is an infinitive marker; otherwise a preposition
      if (w === 'to' && !toks[i + 1]?.lex.some((l) => l.kind === 'verb')) {
        prep = 'to';
        continue;
      }
      aux.push(w);
      continue;
    }
    if (w === 'not') {
      // "wants not to run"
      if (cur.verb && verbSeen && toks[i + 1]?.text === 'to' && toks[i + 2]?.lex.some((l) => l.kind === 'verb')) infinitiveNegative = true;
      else if (cur.verb) {
        notBefore = !!cur.verb.negative;
        cur.verb.negative = true;
      } else aux.push('not');
      continue;
    }
    const verbs = t.lex.filter((l) => l.kind === 'verb');
    const nouns = t.lex.filter((l) => l.kind === 'noun');
    const adjs = t.lex.filter((l) => l.kind === 'adj');
    const prevDet = i > 0 && (DET.has(toks[i - 1].text) || toks[i - 1].lex.some((l) => l.kind === 'adj'));
    // "the girl praising the boy runs", "the girl praised by the boy": a verb form right after a noun, when the clause has
    // (or will have) its own verb, is a participle on that noun
    const afterItsNoun = !!lastNoun && cur.nouns[cur.nouns.length - 1] === lastNoun && toks[i - 1]?.lex.some((l) => l.kind === 'noun');
    const laterVerb = toks.slice(i + 1).some((x) => x.lex.some((l) => l.kind === 'verb' && (l.form === 'third' || l.form === 'past' || l.form === 'base')));
    if (verbs.length && afterItsNoun && (verbSeen || laterVerb) && !aux.length) {
      const ing = verbs.filter((v) => v.form === 'ing').map((v) => v.wordId!);
      const ed = toks[i + 1]?.text === 'by' ? verbs.filter((v) => v.form === 'pp' || v.form === 'past').map((v) => v.wordId!) : [];
      const p = (ing.length && participleFor(ing, 'ing', 'plain')) || (ed.length && participleFor(ed, 'ed', 'plain')) || undefined;
      if (p) {
        lastNoun!.adjIds = [...(lastNoun!.adjIds ?? []), p.id];
        ptcpOwner = lastNoun;
        continue;
      }
    }
    // "the running girl", "the praised mother": a verb form between "the" (or an adjective) and a noun is a participle
    if (verbs.length && (prevDet || detAdjs.length) && toks[i + 1]?.lex.some((l) => l.kind === 'noun' || l.kind === 'adj')) {
      const ing = verbs.filter((v) => v.form === 'ing').map((v) => v.wordId!);
      const ed = verbs.filter((v) => v.form === 'pp' || v.form === 'past').map((v) => v.wordId!);
      const p = (ing.length && participleFor(ing, 'ing', 'plain')) || (ed.length && participleFor(ed, 'ed', 'plain')) || undefined;
      if (p) {
        det = [det, t.text].filter(Boolean).join(' ');
        detAdjs = [...new Set([...detAdjs, p.id])];
        continue;
      }
    }
    // a second verb after the clause's own: "wants to praise", or "says the mother praises" ("that" understood)
    if (verbs.length && verbSeen && cur.verb && (!cur.infinitive || (prep === 'to' && toks[i - 1]?.text === 'to')) && !(nouns.length && prevDet)) {
      const ids = [...new Set(verbs.map((v) => v.wordId!))];
      if ((prep === 'to' && toks[i - 1]?.text === 'to') || / to$/.test(cur.verb.text)) {
        const inf: EnglishInfinitive = { wordIds: ids, text: `to ${t.text}`, nouns: [], ...(infinitiveNegative ? { negative: true } : {}) };
        const last = infs[infs.length - 1];
        if (last) last.inf.infinitive = inf;
        else cur.infinitive = inf;
        infs.push({ inf, from: cur.nouns.length });
        infinitiveNegative = false;
        prep = undefined;
        continue;
      }
      const finite = verbs.find((v) => v.form === 'third' || v.form === 'past') ?? (lastNoun && lastNoun.rel === 'object' ? verbs[0] : undefined);
      if (finite && lastNoun && lastNoun.rel === 'object' && cur.nouns[cur.nouns.length - 1] === lastNoun) {
        const subj = cur.nouns.pop()!;
        // "says (that) he would run", "says he does not run": the helpers before this verb are its own
        const own: string[] = [];
        for (let k = i - 1; AUX.has(toks[k]?.text ?? '') && toks[k].text !== 'to'; k--) own.unshift(toks[k].text);
        if (own.includes('not')) cur.verb.negative = notBefore;
        flush();
        aux = own;
        cur.joiner = 'that';
        cur.nouns.push({ ...subj, rel: 'subject' });
        lastNoun = cur.nouns[0];
        // fall through: this verb is the new clause's own
      }
    }
    if (verbs.length && !verbSeen && !(nouns.length && (prevDet || prep))) {
      verbSeen = true;
      // "Neither the boy runs nor the girl sings": a "neither" before a subject with its own verb belongs to the clause
      if (pairWord && pairWord !== 'not') {
        cur.clausePair = pairWord;
        pairWord = undefined;
      }
      // "has to read": that "to" belongs to the verb, not to a noun after it
      if (prep === 'to') {
        // back in its place: "has to be read" (has, to, be), not "has be to"
        const hv = aux.findIndex((x) => ['have', 'has', 'had'].includes(x));
        if (hv >= 0) aux.splice(hv + 1, 0, 'to');
        else aux.push('to');
        prep = undefined;
      }
      // "read" is base, past and past participle at once: the helpers before it say which ("has been read" → participle)
      // "The boy who would run and sing", "I will run and sing": the helper goes on for a plain verb after "and"
      const goingOn = !aux.length && !!cur.joiner && ['and', 'or', 'but'].includes(cur.joiner) && !cur.nouns.length && verbs[0].form === 'base' ? lastAux.filter((a) => ['would', 'will', 'shall', 'may', 'might', 'can', 'could', 'must', 'should'].includes(a)) : [];
      if (goingOn.length === 1) aux.push(goingOn[0]);
      // "The boy can run, the girl sing": the plain verb after "the girl" takes the "can" of the clause before
      const s1 = cur.nouns.find((n) => n.rel === 'subject');
      if (!aux.length && clauses.length && s1 && !s1.plural && (!s1.pronoun || (s1.pronoun.person === 3 && !s1.pronoun.plural)) && !cur.nouns.some((n) => n.joined) && verbs.some((v) => v.form === 'base') && !verbs.some((v) => v.form === 'past' || v.form === 'third') && (!cur.joiner || ['and', 'but', 'or'].includes(cur.joiner))) {
        const m = lastAux.filter((a) => ['would', 'will', 'may', 'might', 'can', 'could', 'must', 'should'].includes(a));
        if (m.length === 1 && !lastAux.includes('not')) {
          aux.push(m[0]);
          if (['can', 'could', 'must', 'should'].includes(m[0])) cur.leftOut = 'modal';
        }
      }
      const has = (...xs: string[]) => aux.some((x) => xs.includes(x));
      const pick = (form: Lex['form']) => verbs.find((v) => v.form === form);
      // "put", "cut", "spread": base and past alike. With he / she / it / a noun and no -s, it can only be the past;
      // with I / you / we / they it could be either, and the reading says so.
      const subjN = cur.nouns.find((n) => n.rel === 'subject');
      const third = !!subjN && !subjN.plural && (!subjN.pronoun || subjN.pronoun.person === 3);
      const both = !aux.length && pick('base') && pick('past') && pick('base')!.words.join(' ') === pick('past')!.words.join(' ');
      if (both && !third && subjN) cur.tenseNote = `“${t.text}” could be present or past; read as present.`;
      const chosen =
        (has('am', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had') && pick('pp')) ||
        (has('to', 'will', 'shall', 'would', 'may', 'might', 'must', 'can', 'could', 'should', 'do', 'does', 'did') && pick('base')) ||
        (both && third && pick('past')) ||
        // "submitted" with no helper is the past, not the participle
        (!aux.length && verbs.every((v) => v.form === 'past' || v.form === 'pp') && pick('past')) ||
        verbs[0];
      const f = featuresFromEnglish(aux, chosen.form!);
      cur.verb = { wordIds: [...new Set(verbs.map((v) => v.wordId!))], text: [...aux.filter((a) => a !== 'not'), t.text].join(' '), features: f, negative: aux.includes('not') };
      continue;
    }
    if (nouns.length) {
      const n: EnglishNoun = { wordIds: [...new Set(nouns.map((x) => x.wordId!))], text: [prep, det, t.text].filter(Boolean).join(' '), plural: nouns.every((x) => x.plural), rel: prep ?? (verbSeen ? 'object' : 'subject') };
      if (pendingMods.length) {
        n.pronMods = pendingMods;
        pendingMods = [];
      }
      // adjectives before it ("the good boy") describe it
      if (detAdjs.length) n.adjIds = detAdjs;
      if (supIds.length) {
        n.supIds = supIds;
        supIds = [];
      }
      joinIfAnd(n);
      const ownerWord = det.split(' ')[0];
      const POSS: Record<string, { person: 1 | 2 | 3; plural: boolean }> = { my: { person: 1, plural: false }, your: { person: 2, plural: false }, his: { person: 3, plural: false }, her: { person: 3, plural: false }, its: { person: 3, plural: false }, our: { person: 1, plural: true }, their: { person: 3, plural: true } };
      if (POSS[ownerWord]) n.owner = { text: ownerWord, pronoun: POSS[ownerWord] };
      det = '';
      detAdjs = [];
      // "the house of the man": a possessor, not a phrase of its own
      if (prep === 'of' && lastNoun) n.rel = 'of';
      cur.nouns.push(n);
      lastNoun = n;
      prep = undefined;
      continue;
    }
    if (adjs.length) {
      det = [det, t.text].filter(Boolean).join(' ');
      detAdjs = [...new Set([...detAdjs, ...adjs.map((a) => a.wordId!)])];
      if (adjs.some((a) => a.comparative)) detCmp = true;
      if (adjs.some((a) => a.superlative)) {
        detSup = true;
        supIds.push(...adjs.filter((a) => a.superlative).map((a) => a.wordId!));
      }
      continue;
    }
    // adverbs ("never", "quickly")
    const advs = t.lex.filter((l) => l.kind === 'other' && l.wordId && lang.words.find((x) => x.id === l.wordId)?.posId === syn.posMap.adverb);
    if (advs.length) {
      cur.adverbs = [...(cur.adverbs ?? []), advs[0].wordId!];
      continue;
    }
    if (!t.lex.length && !AUX.has(w)) cur.unknown.push(w);
  }
  flush();
  return clauses;
}

function featuresFromEnglish(aux: string[], form: Lex['form']): Partial<VerbFeatures> {
  let a = aux.filter((x) => x !== 'not');
  // "has to", "must": obligation, not the perfect; what follows them decides the rest ("has to be read" → passive)
  const t = a.indexOf('to');
  if (t > 0 && ['have', 'has', 'had'].includes(a[t - 1])) a = [...a.slice(0, t - 1), ...a.slice(t + 1)];
  a = a.filter((x) => x !== 'must' && x !== 'ought');
  const f: Partial<VerbFeatures> = { voice: 'active', aspect: 'simple', mood: 'indicative' };
  const has = (...xs: string[]) => a.some((x) => xs.includes(x));
  if (a.includes('to') && form === 'base' && a.length === 1) f.mood = 'infinitive';
  if (has('will', 'shall')) f.tense = 'future';
  else if (has('would')) f.mood = 'conditional';
  else if (has('may', 'might')) f.mood = 'subjunctive';
  if (has('have', 'has', 'had') && (form === 'pp' || form === 'past')) f.aspect = 'perfect';
  if (form === 'ing' && has('am', 'is', 'are', 'was', 'were', 'be', 'been')) f.aspect = 'progressive';
  if ((form === 'pp' || form === 'past') && has('am', 'is', 'are', 'was', 'were', 'be', 'been', 'being') && !(has('have', 'has', 'had') && !has('been'))) f.voice = 'passive';
  if (!f.tense) {
    const first = a.find((x) => x !== 'to');
    if (first && ['was', 'were', 'had', 'did', 'might'].includes(first)) f.tense = 'past';
    else if (first && ['am', 'is', 'are', 'has', 'have', 'do', 'does', 'may'].includes(first)) f.tense = 'present';
    else if (!first) f.tense = form === 'past' ? 'past' : form === 'third' || form === 'base' ? 'present' : undefined;
  }
  if (!a.length && form === 'third') {
    f.person = 3;
    f.plural = false;
  }
  return f;
}

// ------------------------------------------------------------ intention check

export interface EnglishIssue extends SentenceIssue {
  /** stable key for "Mark as intended" */
  code: string;
}

type RNoun = { tok: number; wordId: ID; rel: string; plural: boolean; caseName?: string };
type RClause = { verbTok?: number; verbId?: ID; features?: VerbFeatures; nouns: RNoun[]; kind?: string };

function readingOf(lang: LanguageDoc, r: CheckResult): RClause[] {
  const syn = resolveSyntax(lang);
  const ctx = sentenceContext(lang);
  // An absolute phrase reads as a little clause of its own: its participle's verb, its noun as the subject.
  const absolute = (l: { from: number; to: number }): RClause | undefined => {
    const pl = r.links.find((x) => x.to === l.from && x.type === 'modifier' && ctx.byId.get(r.tokens[x.from].wordId ?? '')?.participleOf);
    const pw = pl && ctx.byId.get(r.tokens[pl.from].wordId ?? '');
    const def = pw && participleDef(lang, pw);
    if (!pl || !pw || !def) return undefined;
    const t = r.tokens[l.from];
    return {
      verbTok: pl.from,
      verbId: pw.participleOf!.verbId,
      features: { tense: 'past', aspect: def.english === 'ed' ? 'perfect' : 'progressive', mood: 'indicative', voice: def.english === 'ed' ? 'passive' : 'active' },
      nouns: [{ tok: l.from, wordId: t.wordId!, rel: 'subject', plural: nounNumber(lang, t.bundle) }],
      kind: 'absolute',
    };
  };
  return r.clauses.flatMap((c): RClause[] => {
    if (c.kind === 'absolute') return [];
    const verbTok = c.toks.find((i) => r.tokens[i].role === 'verb');
    const abs = verbTok === undefined ? [] : r.links.filter((l) => l.to === verbTok && l.type === 'absolute').flatMap((l) => absolute(l) ?? []);
    const vw = verbTok !== undefined ? ctx.byId.get(r.tokens[verbTok].wordId ?? '') : undefined;
    const nouns: RNoun[] = [];
    for (const i of c.toks) {
      const t = r.tokens[i];
      if (t.kind !== 'noun' || !t.wordId) continue;
      const l = r.links.find((x) => x.from === i && !x.shared);
      if (l?.type === 'absolute' || l?.type === 'agent') continue;
      const pc = prepOfBundle(lang, syn, t.bundle);
      let rel: string;
      if (!l) rel = pc.prep ?? 'other';
      else if (l.type === 'adposition') rel = cleanGloss(r.tokens[l.to].gloss);
      else if (l.type === 'subject') rel = l.to === verbTok ? 'subject' : 'other';
      else if (l.type === 'object') rel = l.to === verbTok ? (vw?.valency === 'intransitive' ? pc.prep ?? 'object' : 'object') : 'other';
      else if (l.type === 'indirect') rel = pc.prep ?? 'to';
      else if (l.type === 'oblique') rel = pc.prep ?? 'other';
      else if (l.type === 'location' || l.type === 'instrument') rel = pc.prep ?? (l.type === 'location' ? 'in' : 'with');
      else if (l.type === 'possessor') rel = 'of';
      else rel = 'other';
      nouns.push({ tok: i, wordId: t.wordId, rel, plural: nounNumber(lang, t.bundle), caseName: pc.caseName });
    }
    // obligation (gerundive + "to be"): its verb; who has to do it is the subject in English, the thing done the object
    if (vw?.participleOf && participleDef(lang, vw)?.kind === 'gerundive') {
      const agent = r.links.find((l) => l.to === verbTok && l.type === 'agent');
      if (agent) {
        const t = r.tokens[agent.from];
        for (const n of nouns) if (n.rel === 'subject') n.rel = 'object';
        nouns.push({ tok: agent.from, wordId: t.wordId!, rel: 'subject', plural: nounNumber(lang, t.bundle) });
      }
      return [...abs, { verbTok, verbId: vw.participleOf.verbId, features: { ...verbFeatures(lang, {}), voice: agent ? 'active' : 'passive' }, nouns, kind: 'obligation' }];
    }
    return [...abs, { verbTok, verbId: vw?.id, features: verbTok !== undefined ? verbFeatures(lang, r.tokens[verbTok].bundle ?? {}, vw) : undefined, nouns, kind: c.kind }];
  });
}

const relText = (rel: string) => (rel === 'subject' ? 'the subject' : rel === 'object' ? 'the object' : `“${rel} …”`);
/** "imperfect (“was walking”)", "perfect (“has walked”)", "simple past (“walked”)". */
const aspectText = (f: Partial<VerbFeatures>, gloss = 'walk', w?: Word) => {
  const past = f.tense === 'past';
  const plural = !!f.plural;
  const passive = f.voice === 'passive';
  const v = head(gloss).head || 'walk';
  const eng = englishVerb(v, { tense: f.tense ?? 'present', aspect: f.aspect ?? 'simple', mood: 'indicative', voice: f.voice ?? 'active', person: 3, plural }, w).words.join(' ');
  if (f.aspect === 'progressive') return `${past ? 'imperfect' : 'ongoing'} (“${eng}”)`;
  if (f.aspect === 'perfect') return `${past ? 'pluperfect' : 'perfect'} (“${eng}”)`;
  return `${past ? 'simple past' : f.tense === 'future' ? 'simple future' : 'simple present'}${passive ? ' passive' : ''} (“${eng}”)`;
};
const tenseText = (f: Partial<VerbFeatures>) =>
  [f.tense === 'future' ? 'future' : f.tense === 'past' ? 'past' : 'present', f.aspect === 'perfect' ? 'perfect' : '', f.voice === 'passive' ? 'passive' : ''].filter(Boolean).join(' ');

/**
 * Compare the author's English with what the sentence says. Only differences in meaning are
 * named: another word, role, place relation, tense, voice, mood, number or person. English the
 * reader can't follow is left alone.
 */
export function checkEnglish(lang: LanguageDoc, r: CheckResult, english: string): EnglishIssue[] {
  if (!english.trim()) return [];
  const ctx = sentenceContext(lang);
  const R = readingOf(lang, r);
  const E = readEnglish(lang, english);
  const out: EnglishIssue[] = [];
  const sp = (tok: number) => r.tokens[tok].text;
  const gl = (id: ID) => primaryGloss(ctx.byId.get(id)!);
  const usedE = new Set<EnglishClauseReading>();
  const progressive = lang.grammar.categories.some((c) => c.values.some((v) => ['imperfect', 'progressive'].includes(valueMeans(c, v.id) ?? '')));
  for (const rc of R) {
    if (!rc.verbId) continue;
    // the English clause with the same verb, else the one in the same place
    let ec = E.find((e) => !usedE.has(e) && e.verb?.wordIds.includes(rc.verbId!));
    if (!ec) {
      // an absolute phrase pairs only with an English "after / while / with …" clause; English that leaves it out is fine
      const k = R.filter((x) => x.verbId && x.kind !== 'absolute').indexOf(rc);
      const cand =
        rc.kind === 'absolute'
          ? E.find((e) => !usedE.has(e) && e.verb && [...ABS_JOIN, 'while', 'when', 'as'].includes(e.joiner ?? ''))
          : E.filter((e) => e.verb && !(e.joiner && [...ABS_JOIN, 'while'].includes(e.joiner) && R.some((x) => x.kind === 'absolute')))[k];
      if (cand && !usedE.has(cand) && cand.verb!.wordIds.length) {
        usedE.add(cand);
        out.push({
          severity: 'warning',
          kind: 'english',
          token: rc.verbTok!,
          code: `verb:${rc.verbId}:${cand.verb!.wordIds[0]}`,
          message: `Your English has “${cand.verb!.text}” (${gl(cand.verb!.wordIds[0])}), but “${sp(rc.verbTok!)}” means “${gl(rc.verbId)}”.`,
        });
      }
      continue;
    }
    usedE.add(ec);
    const ef = ec.verb!.features;
    // "I would sing" said with the form unreal "if" sentences use, or with a word for "would"
    const wf = ef.mood === 'conditional' ? bareWould(lang, resolveSyntax(lang)) : undefined;
    const would = !!wf && (!wf.wordId || r.tokens.some((t) => t.wordId === wf.wordId)) && Object.entries(wf.bundle ?? {}).every(([c, x]) => r.tokens[rc.verbTok!].bundle?.[c] === x);
    const rf = rc.features!;
    const sub = !!rc.kind || ec !== E[0];
    // an absolute phrase's English is worded freely ("after … had been", "with … taken"): only its word, voice and noun count
    const abs = rc.kind === 'absolute' || rc.kind === 'obligation';
    // "has walked" vs a past form: the perfect message below names both, so the tense one would only confuse.
    const perfectDiffers = !abs && !!ef.aspect && rf.mood !== 'infinitive' && (ef.aspect === 'perfect') !== (rf.aspect === 'perfect');
    if (!abs && !perfectDiffers && ef.tense && rf.mood !== 'infinitive' && ef.mood !== 'conditional' && ef.mood !== 'subjunctive' && ef.tense !== rf.tense)
      out.push({ severity: 'warning', kind: 'english', token: rc.verbTok!, code: `tense:${rc.verbTok}:${ef.tense}`, message: `Your English is in the ${ef.tense} (“${ec.verb!.text}”), but “${sp(rc.verbTok!)}” is ${tenseText(rf)}.` });
    if (ef.voice && ef.voice !== rf.voice)
      out.push({ severity: 'warning', kind: 'english', token: rc.verbTok!, code: `voice:${rc.verbTok}`, message: `Your English is ${ef.voice} (“${ec.verb!.text}”), but “${sp(rc.verbTok!)}” is ${rf.voice}.` });
    if (perfectDiffers)
      out.push({ severity: 'warning', kind: 'english', token: rc.verbTok!, code: `perfect:${rc.verbTok}`, message: `Your English ${ef.aspect === 'perfect' ? 'is' : 'isn’t'} perfect (“${ec.verb!.text}”), but “${sp(rc.verbTok!)}” is ${aspectText(rf, gl(rc.verbId!), ctx.byId.get(rc.verbId!))}.` });
    // "walked" vs "was walking": only when the language has its own ongoing form, so a plain past isn't nagged.
    if (!abs && !would && progressive && ef.aspect && rf.mood !== 'infinitive' && ef.aspect !== 'perfect' && rf.aspect !== 'perfect' && (ef.aspect === 'progressive') !== (rf.aspect === 'progressive'))
      out.push({
        severity: 'warning',
        kind: 'english',
        token: rc.verbTok!,
        code: `aspect:${rc.verbTok}:${ef.aspect}`,
        message: `Your English is ${ef.aspect === 'progressive' ? 'ongoing' : 'not ongoing'} (“${ec.verb!.text}”), but “${sp(rc.verbTok!)}” is ${aspectText(rf, gl(rc.verbId!), ctx.byId.get(rc.verbId!))}.`,
      });
    if (!abs && !sub && !would && ef.mood === 'conditional' && rf.mood !== 'conditional')
      out.push({ severity: 'warning', kind: 'english', token: rc.verbTok!, code: `mood:${rc.verbTok}`, message: `Your English says “would”, but “${sp(rc.verbTok!)}” isn’t conditional.` });
    // the subject's person and number, when the English has a pronoun or the sentence has none
    const eSubj = ec.nouns.find((n) => n.rel === 'subject');
    if (!abs && eSubj?.pronoun && rf.person && (eSubj.pronoun.person !== rf.person || (rf.plural !== undefined && eSubj.pronoun.plural !== rf.plural)) && !rc.nouns.some((n) => n.rel === 'subject'))
      out.push({ severity: 'warning', kind: 'english', token: rc.verbTok!, code: `person:${rc.verbTok}:${eSubj.text}`, message: `Your English says “${eSubj.text}”, but “${sp(rc.verbTok!)}” is ${rf.person === 1 ? 'first' : rf.person === 2 ? 'second' : 'third'} person ${rf.plural ? 'plural' : 'singular'}.` });
    // nouns: the same word in another role or relation, another number, or another word in the same role
    for (const rn of rc.nouns) {
      const en = ec.nouns.find((n) => n.wordIds.includes(rn.wordId));
      if (en) {
        if (en.rel !== rn.rel && !(rn.rel === 'other' || en.rel === 'of' || rn.rel === 'of')) {
          const what = rn.rel === 'subject' || rn.rel === 'object' ? `the ${rn.rel}${rn.caseName ? ` (${rn.caseName})` : ''}` : `${rn.caseName ?? ''} (“${rn.rel}”)`.trim();
          out.push({
            severity: 'warning',
            kind: 'english',
            token: rn.tok,
            code: `rel:${rn.tok}:${en.rel}`,
            message: `Your English says ${en.rel === 'subject' || en.rel === 'object' ? `“${gl(rn.wordId)}” is ${relText(en.rel)}` : `“${en.text}”`}, but “${sp(rn.tok)}” is ${what}.`,
          });
        }
        if (en.plural !== rn.plural)
          out.push({ severity: 'warning', kind: 'english', token: rn.tok, code: `num:${rn.tok}`, message: `Your English has “${en.rel !== 'subject' && en.rel !== 'object' ? en.text.slice(en.rel.length + 1) : en.text}” (${en.plural ? 'plural' : 'singular'}), but “${sp(rn.tok)}” is ${rn.plural ? 'plural' : 'singular'}.` });
        continue;
      }
      const other = ec.nouns.find((n) => n.rel === rn.rel && n.wordIds.length && !rc.nouns.some((x) => n.wordIds.includes(x.wordId)));
      if (other)
        out.push({ severity: 'warning', kind: 'english', token: rn.tok, code: `word:${rn.tok}:${other.wordIds[0]}`, message: `Your English has “${other.text}” (${gl(other.wordIds[0])}), but “${sp(rn.tok)}” means “${gl(rn.wordId)}”.` });
    }
  }
  return out;
}

/** The key that keeps a warning dismissed until the sentence or its English changes. */
export const intentionKey = (sentence: string, english: string, code: string) => `${sentence.trim()}\u0001${english.trim()}\u0001${code}`;

// ------------------------------------------------------------ English → conlang

/** A sentence in the language for plain English, built by the sentence builder; empty when the English can't be read. */
export interface EnglishDifferences {
  /** words typed that the result doesn't say */
  lost: string[];
  /** words said differently: typed → read back */
  changed: [string, string][];
  /** words the reading adds */
  added: string[];
}

/** Little words a reading may add or drop without changing what's said. */
const SAME_ANYWAY = new Set(['the', 'a', 'an', 'that', 'which', 'who', 'whom', 'it']);
const CONTRACT: [RegExp, string][] = [[/\bcan't\b/g, 'can not'], [/\bcannot\b/g, 'can not'], [/\bwon't\b/g, 'will not'], [/n't\b/g, ' not'], [/'re\b/g, ' are'], [/'m\b/g, ' am'], [/'ve\b/g, ' have'], [/'ll\b/g, ' will'], [/\blet's\b/g, 'let us']];

/**
 * What a reading back changes from the English typed: words lost, said differently ("sees" → "saw") or added.
 * Wording alone doesn't count: a / the, contractions, who / which / that, the order of clauses.
 */
export function compareEnglish(typed: string, readBack: string): EnglishDifferences {
  const words = (x: string) => {
    let t = plainEnglish(x).toLowerCase();
    for (const [re, to] of CONTRACT) t = t.replace(re, to);
    t = t.replace(/\bnot (a|an|any)\b/g, 'no').replace(/([a-z])'s\b/g, '$1 of').replace(/s'(?= [a-z])/g, 's of');
    return (t.match(/[a-z']+/g) ?? []).filter((w) => !SAME_ANYWAY.has(w)).map((w) => ({ w, base: englishBases(w)[1] ?? englishBases(w)[0] ?? w }));
  };
  const a = words(typed);
  const b = words(readBack);
  const left = [...b];
  const lost: string[] = [];
  const changed: [string, string][] = [];
  const pending: { w: string; base: string }[] = [];
  for (const x of a) {
    const k = left.findIndex((y) => y.w === x.w);
    if (k >= 0) left.splice(k, 1);
    else pending.push(x);
  }
  for (const x of pending) {
    const k = left.findIndex((y) => y.base === x.base || englishBases(y.w).includes(x.base) || englishBases(x.w).includes(y.base));
    if (k >= 0) {
      changed.push([x.w, left[k].w]);
      left.splice(k, 1);
    } else lost.push(x.w);
  }
  // "gives the girl the book" / "gives the book to the girl": an added "to" is only wording
  return { lost, changed, added: left.map((y) => y.w).filter((w) => w !== 'to') };
}

/** Puts back a verb said once ("The boy runs to the house, the girl to the forest"), for building each clause. */
function fillLeftOut(lang: LanguageDoc, E: EnglishClauseReading[]): void {
  const joins = (c: EnglishClauseReading) => !c.asked && (!c.joiner || ['and', 'or', 'but', 'nor'].includes(c.joiner));
  E.forEach((c, k) => {
    if (c.verb || !joins(c) || !c.nouns.length || c.nouns[0].rel !== 'subject' || c.unknown.length || c.there) return;
    const before = E[k - 1];
    const lender = before?.verb?.wordIds.length && (joins(before) || c.joiner === undefined) ? before : !before && !c.joiner && E[1]?.verb?.wordIds.length && !E[1].joiner && E[1].nouns.some((n) => n.rel === 'subject') ? E[1] : undefined;
    if (!lender?.verb || lender.letUs || lender.there || !lender.nouns.some((n) => n.rel === 'subject')) return;
    const w = lang.words.find((x) => x.id === lender.verb!.wordIds[0]);
    const second = c.nouns.find((n, i) => i > 0 && n.rel === 'subject' && !n.joined);
    const be = !!w && isCopula(w);
    if (c.nouns.length < 2 && !c.lone && !c.adverbs?.length && !c.onlyHelper) return;
    if (c.lone && !be) return;
    const h = c.onlyHelper?.word;
    // "can", "must", "may": only what the other half says too
    const said = lender.verb!.text.split(' ')[0];
    const same = (...xs: string[]) => xs.includes(h!) && xs.includes(said);
    if (h && !/^(do|does|did|will|shall|would|have|has|had)$/.test(h) && !same('can', 'could') && !same('must', 'should') && !same('may', 'might')) return;
    if (h && !/^(do|does|did)$/.test(h) && /^(can|could|must|should|may|might)$/.test(said) && !same('can', 'could') && !same('must', 'should') && !same('may', 'might')) return;
    if (second && be) return;
    // an object needs one beside the other verb
    if (second && ![...lender.nouns, ...(lender.infinitive?.nouns ?? [])].some((n) => n.rel === 'object')) return;
    if (second) for (const n of c.nouns.slice(c.nouns.indexOf(second))) if (n.rel === 'subject') n.rel = 'object';
    const { person: _p, plural: _n, ...features } = lender.verb.features;
    if (lender.infinitive && !c.infinitive) {
      // "The boy wants to see the city, the girl the house": the infinitive too, with the girl's own object
      const its = c.nouns.slice(1);
      if (lender.infinitive.infinitive || !its.length || !its.every((n) => n.rel === 'of' || n.joined || lender.infinitive!.nouns.some((m) => m.rel === n.rel))) return;
      c.infinitive = { ...lender.infinitive, negative: false, nouns: its };
      c.nouns = c.nouns.slice(0, 1);
    }
    // "The boy runs and the girl will not": its own time
    const own: Partial<VerbFeatures> = !h ? {} : /^(will|shall)$/.test(h) ? { tense: 'future', mood: 'indicative', aspect: 'simple' } : h === 'would' ? { tense: undefined, mood: 'conditional' } : /^(have|has|had)$/.test(h) ? { tense: h === 'had' ? 'past' : 'present', mood: 'indicative', aspect: 'perfect' } : h === 'did' ? { tense: 'past', mood: 'indicative' } : /^(do|does)$/.test(h) ? { tense: 'present', mood: 'indicative' } : {};
    const asSaid = Object.entries(own).every(([k, v]) => (features as Record<string, unknown>)[k] === v);
    c.verb = { ...lender.verb, features: { ...features, ...own }, negative: !!c.onlyHelper?.not };
    if (c.lone) c.predicate = { wordIds: c.lone.ids, text: c.lone.text, kind: 'adj' };
    if (lender === before && asSaid && (!h || c.onlyHelper!.not)) c.leftOut = 'verb';
    c.verbCopied = true;
  });
}

export function englishToConlang(lang: LanguageDoc, typed: string, before?: string): { text: string; gloss: string; missing: string[]; notes?: string[]; readBack?: string; differences?: EnglishDifferences } {
  let english = plainEnglish(typed);
  // ‘Go,’ he said: a quotation like “Go,” he said, with its own marks
  const single = /(?:^|[^\p{L}])‘(?=\p{L})[^“”"]*[\p{L}.,!?…]’(?!\p{L})/u.test(english) && !/[“”"«»]/.test(english);
  if (single) {
    // (an apostrophe inside a word is plain by now)
    const doubled = english.replace(/(^|[^\p{L}])‘(?=\p{L})/gu, '$1“').replace(/’(?!\p{L})/gu, '”');
    const r = englishToConlang(lang, doubled, before);
    const back = (x: string) => x.replace(/“/g, '‘').replace(/”/g, '’');
    return { ...r, text: back(r.text), ...(r.readBack ? { readBack: back(r.readBack) } : {}) };
  }
  english = english.replace(/[‘’]/g, "'");
  const opts: BuildOptions = { before };
  let r = englishToConlangQuoted(lang, english, opts);
  if (!r.text) return r;
  // read the result back and say what it lost or changed (nothing, when it only words it differently)
  let readBack = renderEnglish(lang, checkSentence(lang, r.text));
  let d = compareEnglish(english, readBack);
  // a verb left out in the second half ("mon gorunm stu") that doesn't read back: said in full
  if (opts.leftOut && d.lost.length + d.changed.length + d.added.length) {
    const full = englishToConlangQuoted(lang, english, { before, full: true });
    const back = renderEnglish(lang, checkSentence(lang, full.text));
    const df = compareEnglish(english, back);
    if (full.text && df.lost.length + df.changed.length <= d.lost.length + d.changed.length) [r, readBack, d] = [full, back, df];
  }
  return { ...r, readBack, ...(d.lost.length || d.changed.length || d.added.length ? { differences: d } : {}) };
}

interface BuildOptions {
  /** the English sentence just before, for what "it" stands for */
  before?: string;
  /** say every verb, also one the English leaves out */
  full?: boolean;
  /** set when a verb was left out */
  leftOut?: boolean;
}

function englishToConlangQuoted(lang: LanguageDoc, english: string, opts: BuildOptions): { text: string; gloss: string; missing: string[]; notes?: string[] } {
  // direct speech: the quotation and the words around it are translated apart, then put back with the marks as typed
  const q = english.match(/^\s*([“"«„])([^”"»]+?)([.,!?]?)([”"»])\s*(.*)$/) ?? undefined;
  const qEnd = !q ? english.match(/^(.*?)[,:]?\s*([“"«„])([^”"»]+?)([.,!?]?)([”"»])\s*$/) : undefined;
  if (q || qEnd) {
    const [open, inner, punct, close, outer] = q ? [q[1], q[2], q[3], q[4], q[5]] : [qEnd![2], qEnd![3], qEnd![4], qEnd![5], qEnd![1]];
    const a = englishToConlangPlain(lang, inner, opts);
    const b = outer.trim() ? englishToConlangPlain(lang, outer, opts) : undefined;
    const body = (x: string) => x.replace(/[.!?]$/, '');
    const quote = (last: boolean) => `${open}${body(a.text)}${punct && punct !== ',' ? punct : last ? '.' : ','}${close}`;
    // the words after a quotation keep English's own capitals: “…,” he said → “…,” is dalnon
    const lowerStart = (x: string) => (/^[a-z]/.test(outer.trim()) ? x[0].toLowerCase() + x.slice(1) : x);
    const text = !b?.text ? quote(true) : q ? `${quote(false)} ${lowerStart(b.text)}` : `${body(b.text)}, ${quote(true)}`;
    return { text, gloss: [a.gloss, b?.gloss].filter(Boolean).join(' '), missing: [...new Set([...a.missing, ...(b?.missing ?? [])])], ...(a.notes || b?.notes ? { notes: [...(a.notes ?? []), ...(b?.notes ?? [])] } : {}) };
  }
  return englishToConlangPlain(lang, english, opts);
}

/** For each English word left as a gap because its only word is tagged "Don't use when translating": say which. */
function gapNotesFor(lang: LanguageDoc, missing: string[]): string[] {
  const notes: string[] = [];
  for (const m of [...new Set(missing)]) {
    const bases = [m, ...englishBases(m)];
    const w = lang.words.find((x) => notForTranslation(lang, x) && x.meanings.some((mm) => bases.includes(cleanGloss(mm.gloss).toLowerCase().replace(/^to /, ''))));
    if (w) notes.push(`“${spell(w.lemma, lang.orthography)}” means “${primaryGloss(w)}”, but it’s tagged ${w.tags.map((id) => lang.tags.find((x) => x.id === id && x.noTranslate)?.name).filter(Boolean).join(', ')}, so it’s left out.`);
  }
  return notes;
}

function englishToConlangPlain(lang: LanguageDoc, english: string, opts: BuildOptions): { text: string; gloss: string; missing: string[]; notes?: string[] } {
  const syn = resolveSyntax(lang);
  const ctx = sentenceContext(lang);
  const E = readEnglish(lang, english);
  fillLeftOut(lang, E);
  // "the mountain runs, it sings": the nouns each clause can mean by "it", nearest last
  const nounsOf = (cs: EnglishClauseReading[]): EnglishNoun[] => cs.flatMap((c) => [...c.nouns.filter((n) => n.rel !== 'subject'), ...(c.infinitive?.nouns ?? []), ...c.nouns.filter((n) => n.rel === 'subject')]);
  const earlier = opts.before ? nounsOf(readEnglish(lang, opts.before)) : [];
  /** the gender of the thing "it" stands for, unless a person of that gender could be meant too */
  const thingGender = (ec: EnglishClauseReading): 'm' | 'f' | 'n' | undefined => {
    const k = E.indexOf(ec);
    const own = nounsOf(E.slice(0, Math.max(0, k)));
    const list = (ns: EnglishNoun[]) => ns.filter((n) => !n.plural && !n.pronoun && !n.pronWord && n.wordIds.length).map((n) => {
      const w = ctx.byId.get(n.wordIds[0])!;
      const g = Object.entries(fixedValues(lang, w, ctx)).map(([c, v]) => { const cat = lang.grammar.categories.find((x) => x.id === c); return cat ? genderOf(cat, v) : undefined; }).find(Boolean);
      return { g, thing: !!w.kinds?.length && !w.kinds.includes('person') };
    });
    const pool = list(own).some((x) => x.thing) ? list(own) : list(earlier);
    const it = [...pool].reverse().find((x) => x.thing);
    return it?.g && !pool.some((x) => !x.thing && x.g === it.g) ? it.g : undefined;
  };
  // notes on the English itself (no subject, a verb that doesn't agree), given with the result
  const earlyNotes: string[] = [];
  const verbPos = lang.grammar.partsOfSpeech.find((p) => p.id === syn.posMap.verb);
  const caseCats = new Set(Object.values(syn.roleMarking).flatMap((m) => Object.keys(m ?? {})));
  const numberFor = (w: Word, plural: boolean): Bundle => {
    const pos = lang.grammar.partsOfSpeech.find((p) => p.id === w.posId);
    for (const cid of pos?.categoryIds ?? []) {
      const c = lang.grammar.categories.find((x) => x.id === cid);
      const v = c?.values.find((x) => numberPerson(c, x.id).plural === plural);
      if (c && v && c.values.some((x) => numberPerson(c, x.id).plural !== undefined)) return { [c.id]: v.id };
    }
    return {};
  };
  const caseFor = (prep: string): Bundle | undefined => {
    for (const cid of caseCats) {
      const c = lang.grammar.categories.find((x) => x.id === cid)!;
      const v = c.values.find((x) => casePrep(c, x.id) === prep);
      if (v) return { [cid]: v.id };
    }
    return undefined;
  };
  const missing: string[] = [];
  const texts: string[] = [];
  const glosses: string[] = [];
  const usedIds: ID[] = [];
  // the language's personal pronoun: a pronoun word that inflects for person
  const pronounWord = usableFirst(
    lang,
    lang.words.filter((w) => !notForTranslation(lang, w)).filter((w) => {
      const pos = lang.grammar.partsOfSpeech.find((p) => p.id === w.posId);
      return pos && pronounPos(lang).includes(pos) && posCategories(lang, pos).some((c) => c.values.some((v) => numberPerson(c, v.id).person));
    }),
  )[0];
  // "after the city had been taken" / "while the father was speaking" with no word of its own for the joiner: an absolute phrase
  const absCase = absoluteCase(lang, syn);
  let pending: NonNullable<ClauseSpec['absolutes']> = [];
  // "wants to praise" and "says (that) the mother praises": built as an infinitive on the main verb.
  // The clause it becomes is worked out first, then hung on its main clause.
  const embeddedIn = new Map<EnglishClauseReading, EnglishClauseReading>();
  const work: EnglishClauseReading[] = [];
  // relative clauses ("the girl who runs"): built first, then put after their noun
  const relOf = new Map<EnglishClauseReading, { head: EnglishNoun; role: string; outer: EnglishClauseReading; goesOn?: boolean }>();
  const relText = new Map<EnglishNoun, string>();
  const relWordE = lang.words.find((w) => w.special === 'relative');
  const addRelatives = (ec: EnglishClauseReading) => {
    for (const n of ec.nouns) {
      if (!n.relative) continue;
      const { reading, role, more = [] } = n.relative;
      for (const x of [reading, ...more]) {
        addRelatives(x);
        if (x.infinitive) addInfinitive(x.infinitive, x);
      }
      if (!relWordE) {
        missing.push(n.relative.role === 'possessor' ? 'whose' : 'who');
        continue;
      }
      relOf.set(reading, { head: n, role, outer: ec });
      work.push(reading);
      // "who runs and sings": the later verbs share the relative word
      for (const x of more) {
        relOf.set(x, { head: n, role, outer: ec, goesOn: true });
        work.push(x);
      }
    }
  };
  // "wants to try to flee": each infinitive a clause of its own, the innermost worked out first
  const addInfinitive = (x: EnglishInfinitive, host: EnglishClauseReading) => {
    const inf: EnglishClauseReading = { nouns: x.nouns, unknown: [], verb: { wordIds: x.wordIds, text: x.text, features: { tense: 'present' }, negative: !!x.negative } };
    addRelatives(inf);
    if (x.infinitive) addInfinitive(x.infinitive, inf);
    embeddedIn.set(inf, host);
    work.push(inf);
  };
  /** "asks who opened the door": the question → the clause it hangs on */
  const askedIn = new Map<EnglishClauseReading, EnglishClauseReading>();
  for (let k = 0; k < E.length; k++) {
    const ec = E[k];
    addRelatives(ec);
    const vw = ec.verb?.wordIds[0] ? ctx.byId.get(ec.verb.wordIds[0]) : undefined;
    if (ec.infinitive) addInfinitive(ec.infinitive, ec);
    // "ordered the enemies to stand and the envoys to run": the second half hangs on the same verb
    while (ec.infinitive && vw?.complement?.type === 'accInf' && E[k + 1] && ['and', 'or', 'but'].includes(E[k + 1].joiner ?? '') && E[k + 1].verb?.wordIds.length && E[k + 1].verb!.features.mood === 'infinitive' && E[k + 1].nouns.some((n) => n.rel === 'subject')) {
      const half = E[++k];
      addRelatives(half);
      if (half.infinitive) addInfinitive(half.infinitive, half);
      half.verb!.features = { tense: 'present' };
      embeddedIn.set(half, ec);
      work.push(half);
    }
    const next = E[k + 1];
    // "sees the girl run": a verb of seeing or making takes the object and an infinitive, as "say" does with "that"
    const seeMakeV = !!vw && !vw.complement && vw.meanings.some((m) => /^(to )?(see|hear|watch|feel|notice|make|let|observe)$/i.test(m.gloss.trim())) && !!next?.verb?.text && !/\b(is|are|was|were|has|had|have|will|\w+s|\w+ed)$/.test(next.verb.text);
    if (next && next.joiner === 'that' && (vw?.complement?.type === 'accInf' || seeMakeV) && next.verb?.wordIds.length) {
      const embed = (x: EnglishClauseReading) => {
        addRelatives(x);
        if (x.infinitive) addInfinitive(x.infinitive, x);
        embeddedIn.set(x, ec);
        work.push(x);
        k++;
      };
      embed(next);
      // "said that the enemies came and the king fled": both halves are said, with no comma between and nothing in its
      // tense against it ("says … and the king fled", "said … and the king flees" can be a new statement)
      const saidToo = (x: EnglishClauseReading) => !x.afterComma && !x.leftOut && vw?.complement?.type === 'accInf' && (ec.verb!.features.tense === 'past') === (x.verb!.features.tense === 'past' || x.verb!.features.mood === 'conditional');
      // "said that the enemies came and took the city": what follows with no subject of its own is said too
      while (!seeMakeV && E[k + 1] && ['and', 'or', 'but'].includes(E[k + 1].joiner ?? '') && E[k + 1].verb?.wordIds.length && !E[k + 1].clausePair && (!E[k + 1].nouns.some((n) => n.rel === 'subject') || saidToo(E[k + 1]))) embed(E[k + 1]);
      work.push(ec);
      continue;
    }
    if (next?.asked && next.verb?.wordIds.length) {
      addRelatives(next);
      askedIn.set(next, ec);
      work.push(next);
      k++;
    }
    work.push(ec);
  }
  const askedWords = new Map<EnglishClauseReading, string>();
  const infSpecs = new Map<EnglishClauseReading, { spec: ClauseSpec; features: Partial<VerbFeatures>; text: string; joiner?: string }[]>();
  // the infinitive's values: its mood, and a tense told from the main verb (says → runs / ran / will run; said → ran / had run / would run)
  const infBundle = (verbId: ID, emb: Partial<VerbFeatures>, main: Partial<VerbFeatures>): Bundle | undefined => {
    const w = ctx.byId.get(verbId);
    const cats = posCategories(lang, lang.grammar.partsOfSpeech.find((p) => p.id === w?.posId));
    const b: Bundle = {};
    for (const c of cats) {
      const iv = c.values.find((v) => valueMeans(c, v.id) === 'infinitive');
      if (iv) b[c.id] = iv.id;
    }
    if (!Object.keys(b).length) return undefined;
    // "that the city is held": the passive infinitive, when it has a form of its own
    if (emb.voice === 'passive' && w && !w.deponent) {
      const vc = cats.find((c) => c.values.some((v) => valueMeans(c, v.id) === 'passive'));
      const pv = vc?.values.find((v) => valueMeans(vc, v.id) === 'passive');
      if (vc && pv && inflect(lang, w, completeBundle(lang, w, { ...b, [vc.id]: pv.id }), ctx).ipa !== inflect(lang, w, completeBundle(lang, w, b), ctx).ipa) b[vc.id] = pv.id;
    }
    const mainPast = main.tense === 'past';
    // a tense this infinitive has no form of its own for: without this the dictionary form would stand in ("venio dixit")
    // (nor one that is the present infinitive's: "had run" would vanish in it)
    const presentOf = (x: Bundle) => ({ ...x, ...Object.fromEntries(cats.flatMap((c) => c.values.filter((v) => valueMeans(c, v.id) === 'present').slice(0, 1).map((v) => [c.id, v.id]))) });
    const hasForm = (x: Bundle) => {
      const r = w && inflect(lang, w, completeBundle(lang, w, x), ctx);
      return !!w && !!r && !r.missing && (r.overridden || r.ipa !== effectiveLemma(w, ctx)) && (bundleWants(lang, x, ['present']) || r.ipa !== inflect(lang, w, completeBundle(lang, w, presentOf(x)), ctx).ipa);
    };
    const before = mainPast ? emb.aspect === 'perfect' : emb.tense === 'past' || emb.aspect === 'perfect';
    const after = mainPast ? emb.mood === 'conditional' : emb.tense === 'future';
    const want = after ? ['future'] : before ? ['perfect', 'past', 'pluperfect'] : ['present'];
    for (const c of cats) {
      if (b[c.id]) continue;
      const values = (ms: string[]) => ms.flatMap((m) => c.values.filter((v) => valueMeans(c, v.id) === m).slice(0, 1));
      const wanted = values(want);
      const tv = wanted.find((v) => hasForm({ ...b, [c.id]: v.id })) ?? values(['present'])[0] ?? wanted[0];
      if (tv && wanted.length) b[c.id] = tv.id;
    }
    return b;
  };
  const hasConditional = posBundles(lang, verbPos).some((b) => Object.entries(b).some(([cid, vid]) => { const c = lang.grammar.categories.find((x) => x.id === cid); return !!c && valueMeans(c, vid) === 'conditional'; }));
  let prevSubject: EnglishNoun | undefined;
  let prevCommand = false;
  const pairJoinSpellings: string[] = [];
  // words written with a capital wherever they stand ("Mann")
  const capWords = new Set<string>();
  const lowerFirst = (x: string) => (capWords.has(x.split(/[\s,]/)[0]) ? x : x[0].toLowerCase() + x.slice(1));
  let prevWasSubordinate = false;
  for (const ec of work) {
    const joinWord = ec.joiner && lang.words.find((w) => syn.connectorWordIds.includes(w.id) && w.meanings.some((m) => m.gloss.trim().toLowerCase() === ec.joiner));
    const absSubj = ec.nouns.find((n) => n.rel === 'subject' && n.wordIds.length);
    if (absCase && ec.verb?.wordIds.length && absSubj && !joinWord && ec.joiner && [...ABS_JOIN, 'while', 'when', 'as'].includes(ec.joiner)) {
      const passive = ec.verb.features.voice === 'passive';
      const kind = passive ? 'ed' : ec.verb.features.aspect === 'progressive' ? 'ing' : undefined;
      const ptcp = kind && [...ctx.byId.values()].find((w) => w.participleOf?.verbId === ec.verb!.wordIds[0] && participleDef(lang, w)?.english === kind);
      const nw = ctx.byId.get(absSubj.wordIds[0]);
      if (ptcp && nw) {
        pending.push({ case: absCase, noun: { wordId: nw.id, bundle: numberFor(nw, absSubj.plural), modifiers: [{ wordId: ptcp.id }] } });
        continue;
      }
    }
    if (!ec.verb?.wordIds.length) {
      // "is" with no word for "be" in the dictionary
      if (ec.verb) missing.push(ec.verb.text.split(' ').some((x) => ['am', 'is', 'are', 'was', 'were', 'be', 'been'].includes(x)) ? 'be' : ec.verb.text);
      // a verb that isn't in the dictionary ("zorped") is among the unknown words: say so, rather than give nothing
      missing.push(...ec.unknown);
      if (!ec.verb && !ec.unknown.length) missing.push('a verb');
      continue;
    }
    missing.push(...ec.unknown);
    const vId = ec.verb.wordIds[0];
    // "there is a boy in the house": the noun after "is" is the subject
    if (ec.there && existentialMode(syn) === 'beFirst') {
      const n0 = ec.nouns.find((n) => n.rel === 'object');
      if (n0 && !ec.nouns.some((n) => n.rel === 'subject')) n0.rel = 'subject';
    }
    const subjE = ec.nouns.find((n) => n.rel === 'subject');
    // a command: no subject and the plain verb ("Sing!", "Don't praise the mother!", "Be praised!"), spoken to "you"
    const vw = ec.verb.text.split(' ');
    // "Sees the boy.": a verb with -s or in the past isn't a command; the subject is just not said
    const notCommandForm = vw.length === 1 && (ec.verb.features.person === 3 || ec.verb.features.tense === 'past');
    if (!subjE && notCommandForm && !ec.joiner && !embeddedIn.has(ec) && !relOf.has(ec) && !askedIn.has(ec) && ec === E[0]) earlyNotes.push(`“${english.trim()}” has no subject; it's read as “it …”.`);
    // "The boy see the girl", "The boys sees …": the verb doesn't agree with its subject (built as if it did)
    if (subjE && !ec.verbCopied && vw.length === 1 && ec.verb.features.tense === 'present' && ec.verb.features.mood === 'indicative') {
      const sp = subjE.pronoun;
      const joinedSubj = ec.nouns.filter((n) => n.joined && n.rel === 'subject');
      const nearest = joinedSubj.length && joinedSubj.every((n) => n.joinedBy) ? joinedSubj[joinedSubj.length - 1] : undefined;
      const third = nearest ? !nearest.plural : (sp ? sp.person === 3 && !sp.plural : !subjE.plural) && !joinedSubj.length;
      const be = ({ is: true, are: false, am: false } as Record<string, boolean>)[vw[0]];
      const saysThird = be ?? ec.verb.features.person === 3;
      if (third !== saysThird && !subjE.pronWord) earlyNotes.push(`In “${english.trim()}”, “${ec.verb.text}” doesn't agree with “${subjE.text}”; it's read as if it did.`);
    }
    // ("take the sword and run!": the verb after "and" too)
    const isCommand: boolean = !subjE && !notCommandForm && (!ec.joiner || (prevCommand && ['and', 'or', 'but'].includes(ec.joiner))) && !askedIn.has(ec) && !ec.letUs && !embeddedIn.has(ec) && !relOf.has(ec) && (vw.length === 1 || (vw[0] === 'do' && vw.length === 2) || (vw[0] === 'be' && vw.length === 2) || (vw[0] === 'do' && vw[1] === 'be' && vw.length === 3));
    // "The girls run and see the boy": a verb after "and" with no subject of its own agrees with the one before
    const sharedS = !subjE && !isCommand && ec.joiner && ['and', 'or', 'but'].includes(ec.joiner) ? prevSubject : undefined;
    const person = ec.letUs ? 1 : (subjE?.pronoun?.person ?? sharedS?.pronoun?.person ?? (isCommand ? 2 : 3));
    const plural = ec.letUs ? true : subjE ? (subjE.pronoun?.plural ?? subjE.plural) : sharedS ? (sharedS.pronoun?.plural ?? sharedS.plural) : false;
    if (subjE && !embeddedIn.has(ec) && !askedIn.has(ec)) prevSubject = subjE;
    if (!embeddedIn.has(ec) && !relOf.has(ec) && !askedIn.has(ec)) prevCommand = isCommand;
    // "let's run": the present subjunctive, 1st person plural
    // "If the boy came, I would sing": both halves in the past (imperfect) subjunctive
    const unreal = E.some((c) => c.joiner === 'if') && E.some((c) => c.verb?.features.mood === 'conditional') && (ec.joiner === 'if' ? ec.verb.features.tense === 'past' : ec.verb.features.mood === 'conditional');
    // "I would sing", with no "if" and no conditional of its own: the form unreal "if" sentences use, or a word for "would"
    const wouldAlone = !unreal && ec.verb.features.mood === 'conditional' && !embeddedIn.has(ec) && !hasConditional;
    // (not after "that", "because": there it isn't read as "would"; nor when the verb's form is the plain statement's too)
    // "I would have sung": the same in the pluperfect, for a language that has one
    const wouldHave = wouldAlone && ec.verb.features.aspect === 'perfect' ? bareWouldHave(lang, syn) : undefined;
    const wouldF = wouldAlone && (ec.verb.features.aspect !== 'perfect' || wouldHave) && !(ec.joiner && !['and', 'or', 'but', 'nor'].includes(ec.joiner)) ? (wouldHave ? { bundle: wouldHave } as ReturnType<typeof bareWould> : bareWould(lang, syn)) : undefined;
    const sameAsPlain = (id: ID, voice: VerbFeatures['voice']) => {
      const w = ctx.byId.get(id);
      if (!wouldF?.bundle || wouldF.wordId || !w) return false;
      const plain = { ...wouldF.bundle };
      for (const [cid, vid] of Object.entries(plain)) {
        const c = lang.grammar.categories.find((x) => x.id === cid);
        const ind = c && valueMeans(c, vid) === 'subjunctive' ? c.values.find((v) => valueMeans(c, v.id) === 'indicative') : undefined;
        if (ind) plain[cid] = ind.id;
      }
      const rest = posBundles(lang, verbPos).find((b) => Object.entries(wouldF.bundle!).every(([c, x]) => b[c] === x) && (() => { const f = verbFeatures(lang, b, w); return f.voice === voice && (f.person ?? person) === person && (f.plural ?? plural) === plural; })());
      return !!rest && inflect(lang, w, rest, ctx).ipa === inflect(lang, w, { ...rest, ...plain }, ctx).ipa;
    };
    const wouldForm = sameAsPlain(vId, ec.verb.features.voice ?? 'active') ? undefined : wouldF;
    if ((wouldAlone && !wouldForm) || (unreal && ec.joiner !== 'if' && !hasConditional && !unrealForms(lang, syn))) missing.push('would');
    const impfAspect: VerbFeatures['aspect'] = lang.grammar.categories.some((c) => c.values.some((v) => valueMeans(c, v.id) === 'imperfect')) ? 'progressive' : 'simple';
    const want: VerbFeatures = unreal || wouldForm?.bundle
      ? { tense: 'past', aspect: wouldHave ? 'perfect' : impfAspect, mood: 'subjunctive', voice: ec.verb.features.voice ?? 'active', person, plural }
      : ec.letUs
      ? { tense: 'present', aspect: 'simple', mood: 'subjunctive', voice: 'active', person, plural }
      : { tense: ec.verb.features.tense ?? 'present', aspect: ec.verb.features.aspect ?? 'simple', mood: ec.verb.features.mood ?? 'indicative', voice: ec.verb.features.voice ?? 'active', person, plural };
    // the verb form whose English meaning is closest
    let best: Bundle = {};
    let bestScore = -1;
    const pastPick = englishPastValue(lang, syn);
    for (const b of posBundles(lang, verbPos)) {
      const vw = ctx.byId.get(vId);
      const f = verbFeatures(lang, b, vw);
      // a deponent verb uses its passive forms
      const depBonus = vw?.deponent && verbFeatures(lang, b).voice === 'passive' && f.voice === 'active' ? 1 : 0;
      // "made": the plain past builds the form the language names for it (the perfect when it has a perfect and an imperfect)
      const pastBonus = pastPick && want.tense === 'past' && want.aspect === 'simple' && Object.entries(pastPick).every(([c, x]) => b[c] === x) ? 8 : 0;
      // "has seen", "had seen": with no perfect of its own the language's past (or perfect) stands in, never the present
      const perfectMiss = want.aspect === 'perfect' && f.tense === 'present' && f.aspect === 'simple' ? -6 : 0;
      // "has seen" is not "had seen": a present perfect takes the perfect (or the past standing in), never the pluperfect
      const pluMiss = (want.aspect === 'perfect' && want.tense === 'present' && f.tense === 'past' && f.aspect === 'perfect' ? -5 : 0) + (want.tense !== 'future' && f.tense === 'future' ? -5 : 0);
      // a value named "perfect" whose "In English" says past (Teles, German "hat gesehen") is still the one for "has seen"
      const namedPerfect = want.aspect === 'perfect' && want.tense === 'present' && Object.entries(b).some(([cid, vid]) => { const c = lang.grammar.categories.find((x) => x.id === cid); const v = c?.values.find((x) => x.id === vid); return !!v && (/^perfect$/i.test(v.name) || /^(PRF|PERF)$/i.test(v.abbr)); }) ? 2 : 0;
      const score =
        depBonus + pastBonus + perfectMiss + pluMiss + namedPerfect +
        (f.tense === want.tense ? 4 : 0) + (f.aspect === want.aspect ? 3 : 0) + (f.mood === want.mood ? 3 : 0) + (f.voice === want.voice ? 2 : 0) + (f.person === undefined || f.person === want.person ? 1 : 0) + (f.plural === undefined || f.plural === want.plural ? 1 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = b;
      }
    }
    // the degree value meaning "superlative" (the best)
    const supBundle = ((): Bundle => {
      for (const c of lang.grammar.categories) {
        const v = c.values.find((x) => valueMeans(c, x.id) === 'superlative');
        if (v) return { [c.id]: v.id };
      }
      return {};
    })();
    // "let's" and unreal "if": the forms the language's settings name
    const hortF = ec.letUs ? hortativeForm(lang, syn) : undefined;
    const hortB = hortF?.bundle;
    if (ec.letUs && !hortB) missing.push("let's");
    if (hortB) best = { ...best, ...hortB };
    const unrealB = unreal ? unrealForms(lang, syn) : undefined;
    if (unrealB) best = { ...best, ...(ec.joiner === 'if' ? unrealB.ifBundle : unrealB.mainBundle) };
    // "If the boy had come, I would have sung": the same forms in the pluperfect, for a language that has one
    const hadB = unrealB && ec.verb.features.aspect === 'perfect' ? bareWouldHave(lang, syn) : undefined;
    if (hadB) best = { ...best, ...hadB };
    if (wouldForm?.bundle) best = { ...best, ...wouldForm.bundle };
    // "asks who runs": the form that verb's questions take ("rogat quis currat")
    const asker = askedIn.get(ec)?.verb?.wordIds[0];
    if (asker) for (const [c, vs] of Object.entries(ctx.byId.get(asker)?.complement?.needs ?? {})) if (vs?.length && !vs.includes(best[c])) best = { ...best, [c]: vs[0] };
    const spec: ClauseSpec = { verb: { wordId: vId, bundle: best }, adpositional: [], obliques: [], absolutes: pending };
    // a clause after "that", "because", "if": verb-second languages put its verb last
    if (ec.joiner && !['and', 'or', 'but', 'nor'].includes(ec.joiner)) spec.subordinate = true;
    else if (prevWasSubordinate && !embeddedIn.has(ec) && !relOf.has(ec)) spec.afterSubordinate = true;
    prevWasSubordinate = !!spec.subordinate && !embeddedIn.has(ec) && !relOf.has(ec);
    // "давай играть", "читал бы": a word for "let's" before the verb, for "would" after it
    if (hortF?.wordId) spec.preVerb = [hortF.wordId];
    if (unrealB?.wordId) spec.postVerb = [unrealB.wordId];
    if (wouldForm?.wordId) spec.postVerb = [wouldForm.wordId];
    // "neither runs nor sings": the joining word (nor / and / or) before the first verb too
    if (ec.clausePair) {
      const g = ec.clausePair === 'neither' ? 'nor' : ec.clausePair === 'both' ? 'and' : 'or';
      const pw = lang.words.find((x) => syn.connectorWordIds.includes(x.id) && x.meanings.some((m) => cleanGloss(m.gloss).toLowerCase() === g || cleanGloss(m.gloss).toLowerCase() === ec.clausePair));
      if (pw) spec.clauseFirst = pw.id;
      else missing.push(ec.clausePair);
    }
    if (ec.verbPair) {
      const g = ec.verbPair === 'neither' ? 'nor' : ec.verbPair === 'both' ? 'and' : 'or';
      const pw = lang.words.find((x) => syn.connectorWordIds.includes(x.id) && x.meanings.some((m) => cleanGloss(m.gloss).toLowerCase() === g || cleanGloss(m.gloss).toLowerCase() === ec.verbPair));
      if (pw) {
        spec.pairWord = pw.id;
        pairJoinSpellings.push(spell(pw.lemma, lang.orthography).toLowerCase());
      }
    }
    // conditions say "not" as statements do
    if (unreal || wouldForm || ec.joiner === 'if' || asker) spec.plainNot = true;
    // a command: "Don't praise the mother!" (no subject, the plain verb, "do not" / "don't")
    if (isCommand) spec.mood = 'command';
    // a question, in a language that turns questions round ("Does the boy see …?")
    // (not when the question word is the subject: "Who sees the girl?")
    else if (syn.question?.invert && /\?\s*$/.test(english) && !embeddedIn.has(ec) && !relOf.has(ec) && !asker && !ec.joiner && subjE?.pronWord?.kind !== 'question') spec.mood = 'question';
    // "Be praised!": the passive participle with the command form of "to be"
    if (isCommand && want.voice === 'passive') {
      // the passive participle (not the gerundive): a plain one if there is one, else any (a perfect one)
      const passives = ctx.participles.filter((w) => w.participleOf?.verbId === vId && participleDef(lang, w)?.english === 'ed' && (participleDef(lang, w)?.kind ?? 'participle') === 'participle');
      const ptcp = passives.find((w) => participleWording(participleDef(lang, w)!) === 'plain') ?? passives[0];
      const beW = lang.words.find((w) => isCopula(w));
      if (ptcp && beW) {
        // the command form of "be", spoken to "you"
        const cmd = posBundles(lang, verbPos).find((b) => {
          const f = verbFeatures(lang, b, beW);
          // a command form may have no person or voice of its own (switched off): that fits too
          return f.mood === 'imperative' && (f.person === undefined || f.person === 2) && !f.plural && verbFeatures(lang, b).voice !== 'passive';
        });
        spec.verb = { wordId: beW.id, bundle: cmd ?? {} };
        spec.predicate = { wordId: ptcp.id };
        usedIds.push(vId);
      }
    }
    if (ec.there && existentialMode(syn) === 'beFirst') spec.existential = true;
    if (ec.adverbs?.length) spec.adverbs = ec.adverbs.map((id) => ({ wordId: id }));
    // "kost es mol": the language's word for "and" between two adverbs
    if (ec.advJoin && ec.adverbs && ec.adverbs.length >= 2) {
      const jw = lang.words.find((x) => syn.connectorWordIds.includes(x.id) && x.meanings.some((m) => cleanGloss(m.gloss).toLowerCase() === ec.advJoin));
      if (jw) spec.adverbJoin = jw.id;
      else missing.push(ec.advJoin);
    }
    // "Today the boy sees …": an adverb first in the sentence
    if (ec === E[0] && ec.adverbs?.length) {
      const first = english.trim().split(/\s+/)[0]?.toLowerCase().replace(/[^a-z']/g, '');
      const fa = ec.adverbs.find((id) => ctx.byId.get(id)?.meanings.some((m) => cleanGloss(m.gloss).toLowerCase() === first));
      if (fa) spec.frontAdverb = fa;
    }
    // "not": the language's own negation; with none set up, say "not" is missing rather than give the positive sentence
    if (ec.verb.negative) {
      const neg = syn.negation;
      if (neg?.particleWordId && lang.words.some((w) => w.id === neg.particleWordId)) spec.negative = true;
      else if (neg?.commandWordId && spec.mood === 'command') spec.negative = true;
      else if (neg?.verbBundle && Object.keys(neg.verbBundle).length) spec.negative = true;
      else missing.push('not');
    }
    // "the house is good": the adjective (or noun) said of the subject
    if (ec.predicate?.wordIds.length) {
      const pw = ctx.byId.get(ec.predicate.wordIds[0]);
      const degree = ec.predicate.comparative ? syn.comparison?.degree : undefined;
      if (ec.predicate.comparative && !(degree && Object.keys(degree).length)) missing.push(`${ec.predicate.text} (no comparative set up)`);
      if (pw) spec.predicate = { wordId: pw.id, bundle: ec.predicate.kind === 'noun' ? numberFor(pw, !!ec.predicate.plural) : { ...(degree ?? {}), ...(ec.predicate.superlative ? supBundle : {}) } };
      // "Das ist das Haus": the article the English gives the noun after "to be"
      if (pw && spec.predicate && ec.predicate.kind === 'noun' && syn.posMap.article) {
        const det = ec.predicate.text.match(/(?:^|\s)(the|a|an)\s/i)?.[1]?.toLowerCase();
        const g = det === 'an' ? 'a' : det;
        const arts = g ? lang.words.filter((x) => x.posId === syn.posMap.article && !notForTranslation(lang, x) && x.meanings.some((m) => cleanGloss(m.gloss).toLowerCase() === g)) : [];
        const art = arts.find((x) => spell(x.lemma, lang.orthography).toLowerCase() === det) ?? arts[0];
        if (art) spec.predicate.modifiers = [{ wordId: art.id }, ...(spec.predicate.modifiers ?? [])];
      }
      if (ec.predicate.superlative && !Object.keys(supBundle).length) missing.push(`${ec.predicate.text} (no superlative set up)`);
      // "the good house" after "is": its adjectives too
      const pm = [...(ec.predicate.pronMods ?? []), ...(ec.predicate.adjIds ?? [])];
      if (pw && pm.length) spec.predicate!.modifiers = pm.map((id) => ({ wordId: id }));
    } else if (ec.predicate) missing.push(ec.predicate.text);
    pending = [];
    const pronounPhrase = (n: Pick<EnglishNoun, 'pronoun' | 'text'>): PhraseSpec | undefined => {
      const pw = pronounWord;
      if (!pw || !n.pronoun) return undefined;
      const b: Bundle = {};
      // he / she / it (his, her, its): only a gender category's own values, never "First" for feminine
      const want = /^(he|him|his)$/.test(n.text) ? 'm' : /^(she|her|hers)$/.test(n.text) ? 'f' : /^(it|its)$/.test(n.text) ? (thingGender(ec) ?? 'n') : undefined;
      for (const c of posCategories(lang, lang.grammar.partsOfSpeech.find((p) => p.id === pw.posId))) {
        const v = c.values.find((x) => {
          const np = numberPerson(c, x.id);
          return np.person === n.pronoun!.person || (np.person === undefined && np.plural === n.pronoun!.plural && np.plural !== undefined);
        });
        if (v) b[c.id] = v.id;
        const gv = want && c.values.find((x) => genderOf(c, x.id) === want);
        if (gv) b[c.id] = gv.id;
      }
      return { wordId: pw.id, bundle: b };
    };
    // "my house": a word of its own for "my" if there is one, else the pronoun as owner, else say it's missing
    const ownerOf = (n: EnglishNoun, p: PhraseSpec) => {
      // "Whose house is good?": the question word in the possessor case
      if (n.ownerQuestion) {
        const qw = lang.words.find((w) => w.special === 'question');
        if (qw && syn.roleMarking.possessor && Object.keys(syn.roleMarking.possessor).length) p.possessor = { wordId: qw.id };
        else missing.push('whose');
      }
      if (!n.owner) return;
      // "his own house": "own" says whose it is (the subject's) by itself
      const ownW = lang.words.find((x) => x.meanings.some((m) => cleanGloss(m.gloss).toLowerCase() === 'own'));
      if (ownW && n.pronMods?.includes(ownW.id)) return;
      const own = lang.words.find((w) => !notForTranslation(lang, w) && w.meanings.some((m) => cleanGloss(m.gloss).toLowerCase() === n.owner!.text));
      if (own) {
        p.modifiers = [...(p.modifiers ?? []), { wordId: own.id, bundle: {} }];
        return;
      }
      const pp = syn.roleMarking.possessor && Object.keys(syn.roleMarking.possessor).length ? pronounPhrase(n.owner) : undefined;
      if (pp) p.possessor = pp;
      else {
        // no possessor case set (English): the pronoun in a case named genitive or possessive, said before the noun
        const base = pronounPhrase(n.owner);
        const pw = base && ctx.byId.get(base.wordId);
        const gen = pw && posCategories(lang, lang.grammar.partsOfSpeech.find((x) => x.id === pw.posId)).flatMap((c) => c.values.filter((v) => /^(genitive|possessive)/i.test(v.name) || /^(GEN|POSS)$/i.test(v.abbr)).map((v) => [c.id, v.id] as const))[0];
        if (base && gen && !Object.keys(syn.roleMarking.subject ?? {}).length && !Object.keys(syn.roleMarking.object ?? {}).length) p.modifiers = [{ wordId: base.wordId, bundle: { ...base.bundle, [gen[0]]: gen[1] } }, ...(p.modifiers ?? [])];
        else missing.push(n.owner.text);
      }
    };
    // a gender value by meaning (m / f / n), for pronoun words
    const genderValue = (want: 'm' | 'f' | 'n') => {
      for (const c of lang.grammar.categories) {
        const v = c.values.find((x) => genderOf(c, x.id) === want);
        if (v) return { [c.id]: v.id } as Bundle;
      }
      return {};
    };
    // the subject's gender and number, for "himself" and "his own"
    const subjectLike = (): Bundle => {
      const sN = ec.nouns.find((x) => x.rel === 'subject');
      if (!sN) return {};
      if (sN.pronoun) {
        const g = /^(he|him)$/.test(sN.text) ? 'm' : /^(she|her)$/.test(sN.text) ? 'f' : /^it$/.test(sN.text) ? (thingGender(ec) ?? 'n') : undefined;
        return g ? genderValue(g) : {};
      }
      const sw = sN.wordIds[0] ? ctx.byId.get(sN.wordIds[0]) : undefined;
      return sw ? { ...fixedValues(lang, sw, ctx) } : {};
    };
    const phrase = (n: EnglishNoun): PhraseSpec | undefined => {
      const w = n.wordIds[0] && ctx.byId.get(n.wordIds[0]);
      if (!w) return undefined;
      const p: PhraseSpec = { wordId: w.id, bundle: numberFor(w, n.plural) };
      if (n.pronWord?.kind === 'reflexive') p.bundle = { ...subjectLike(), ...numberFor(w, n.plural || !!ec.nouns.find((x) => x.rel === 'subject')?.plural) };
      else if (n.pronWord?.kind === 'demonstrative' || n.pronWord?.kind === 'indefinite') p.bundle = { ...genderValue(/^some(one|body)$/.test(n.text) ? 'm' : 'n'), ...p.bundle };
      else if (n.pronWord?.kind === 'question') p.bundle = { ...genderValue(n.text === 'what' ? 'n' : 'm'), ...p.bundle };
      if (n.pronMods?.length) p.modifiers = n.pronMods.map((id) => ({ wordId: id }));
      // "the boy", "a dog": the language's own article, when it has them (a name or a pronoun takes none)
      if (syn.posMap.article && !n.pronoun && !n.pronWord && !pronounPos(lang).some((pp) => pp.id === w.posId) && !/^[A-Z]/.test(primaryGloss(w))) {
        // "the garden", "in the garden": the first article in the phrase
        const det = n.text.match(/(?:^|\s)(the|a|an)\s/i)?.[1]?.toLowerCase();
        const g = det === 'an' ? 'a' : det;
        const arts = g ? lang.words.filter((x) => x.posId === syn.posMap.article && x.meanings.some((m) => cleanGloss(m.gloss).toLowerCase() === g)) : [];
        // two words for "a" (English a / an): the one written as the English has it
        const art = arts.find((x) => spell(x.lemma, lang.orthography).toLowerCase() === det) ?? arts[0];
        if (art && !p.modifiers?.some((m) => ctx.byId.get(m.wordId)?.posId === syn.posMap.article)) p.modifiers = [{ wordId: art.id }, ...(p.modifiers ?? [])];
      }
      // "the good boy": its adjectives, agreeing with it
      if (n.adjIds?.length) p.modifiers = [...(p.modifiers ?? []), ...n.adjIds.map((id) => ({ wordId: id, ...(n.supIds?.includes(id) ? { bundle: supBundle } : {}) }))];
      // the participle's own object or doer ("praising the boy", "praised by the boy")
      const pm = p.modifiers?.find((m) => ctx.byId.get(m.wordId)?.participleOf);
      if (pm && n.ptcpObject) pm.object = n.ptcpObject.pronoun ? pronounPhrase(n.ptcpObject) : phrase(n.ptcpObject);
      if (pm && n.ptcpAgent) pm.agent = n.ptcpAgent.pronoun ? pronounPhrase(n.ptcpAgent) : phrase(n.ptcpAgent);
      return p;
    };
    // "sing her the song": of two objects the first is the indirect one; "to her" / "to the boy" with a person is indirect too
    const objs = ec.nouns.filter((x) => x.rel === 'object' && !x.joined);
    const personLike = (x: EnglishNoun) => !!x.pronoun || !!x.wordIds.some((id) => ctx.byId.get(id)?.kinds?.includes('person'));
    // "remains king", "made Marcus consul": a verb that says something of its subject or object takes the second
    // noun in the same case (subject / object), not as an object or recipient
    const linkV = ctx.byId.get(vId);
    const linkKind = linkV ? linkingOf(linkV) : undefined;
    if (linkKind === 'subject' && objs.length === 1) objs[0].rel = 'subjectComplement';
    if (linkKind === 'object' && objs.length === 2) objs[1].rel = 'objectComplement';
    else if (syn.roleMarking.indirect && Object.keys(syn.roleMarking.indirect).length) {
      if (objs.length === 2) objs[0].rel = 'indirect';
      for (const x of ec.nouns) if (x.rel === 'to' && personLike(x)) x.rel = 'indirect';
    } else if (objs.length === 2) objs[0].rel = 'indirect'; // no cases: the recipient by its place ("gives the child an apple")
    // "the boy and the man": a noun joined by "and" goes with the one before it
    let lastPhrase: PhraseSpec | undefined;
    // the noun each one hangs its joined nouns on: the first of its list
    const phraseOf = new Map<EnglishNoun, PhraseSpec>();
    // each noun's own phrase
    const ownPhrase = new Map<EnglishNoun, PhraseSpec>();
    const joinTo = (n: EnglishNoun, p: PhraseSpec | undefined) => {
      const first = n.joinHead ?? ec.nouns[ec.nouns.indexOf(n) - 1];
      // "the house of the boy and the girl": joined to the boy, not to the house
      const to = (first && phraseOf.get(first)) ?? lastPhrase;
      if (!n.joined || !to || !p) return false;
      to.and = [...(to.and ?? []), p];
      phraseOf.set(n, to);
      if (n.joinedBy) to.join = n.joinedBy;
      if (first?.pairOpen === 'not') to.notFirst = true;
      if (first?.pairOpen === 'either') to.eitherFirst = true;
      if (first?.pairOpen === 'both') to.bothFirst = true;
      return true;
    };
    let vocative = '';
    for (const n of ec.nouns) {
      // a participle's own object or doer goes with its participle
      if (n.rel === 'ptcpObject' || n.rel === 'ptcpAgent') continue;
      // "Boy, run!": who is called, in the vocative case if there is one, set off by a comma
      if (n.rel === 'vocative') {
        const vwd = n.wordIds[0] ? ctx.byId.get(n.wordIds[0]) : undefined;
        if (!vwd) {
          missing.push(n.text);
          continue;
        }
        const voc = lang.grammar.categories.map((c) => ({ c, v: c.values.find((x) => /vocative/i.test(x.name) || /^VOC$/i.test(x.abbr)) })).find((x) => x.v);
        const b = { ...numberFor(vwd, n.plural), ...(voc ? { [voc.c.id]: voc.v!.id } : (syn.roleMarking.subject ?? {})) };
        vocative = spell(inflect(lang, vwd, b, ctx).ipa, lang.orthography);
        usedIds.push(vwd.id);
        continue;
      }
      // "The girl having been praised, …": an absolute phrase in the language's absolute case
      if (n.absolute) {
        const p = phrase(n);
        if (p && absCase) spec.absolutes = [...(spec.absolutes ?? []), { case: absCase, noun: p }];
        else missing.push(n.text);
        continue;
      }
      // "praised by the boy": with a passive verb, who does it is in the instrumental
      const agentM = n.rel === 'by' && want.voice === 'passive' ? passiveAgent(lang, syn) : undefined;
      if (agentM) {
        const p = n.pronoun ? pronounPhrase(n) : phrase(n);
        if (!p) {
          missing.push(n.text);
          continue;
        }
        if (joinTo(n, p)) continue;
        lastPhrase = p;
        if (p && agentM.wordId) {
          spec.adpositional!.push({ wordId: agentM.wordId, noun: p });
          continue;
        }
        if (p && agentM.case) {
          spec.obliques!.push({ case: agentM.case, noun: p });
          continue;
        }
      }
      if (n.pronoun) {
        // the language's own pronoun when it has one; a subject may be left to the verb, anything else must be said
        const pp = pronounPhrase(n);
        if (joinTo(n, pp)) continue;
        if (pp) lastPhrase = pp;
        if (pp) {
          if (n.rel === 'subject') spec.subject = pp;
          else if (n.rel === 'object') spec.object = pp;
          else if (n.rel === 'indirect') spec.indirect = pp;
          else {
            const cs = caseFor(n.rel);
            if (cs) spec.obliques!.push({ case: cs, noun: pp });
            else missing.push(n.text);
          }
        } else if (n.rel !== 'subject') missing.push(n.text);
        continue;
      }
      if (!n.wordIds.length) {
        missing.push(n.text);
        continue;
      }
      const p = phrase(n)!;
      ownerOf(n, p);
      ownPhrase.set(n, p);
      if (joinTo(n, p)) continue;
      // "the house of the father": the owner of the noun before it, in the possessor case
      // ("the brother of the friend of the king": of the last one said)
      const prevOwn = ownPhrase.get(ec.nouns[ec.nouns.indexOf(n) - 1]);
      const lastOwned = prevOwn && !prevOwn.possessor ? prevOwn : lastPhrase;
      const ownerOfPrev = n.rel === 'of' && lastOwned && !lastOwned.possessor && syn.roleMarking.possessor && Object.keys(syn.roleMarking.possessor).length ? lastOwned : undefined;
      if (ownerOfPrev) {
        ownerOfPrev.possessor = p;
        phraseOf.set(n, p);
        continue;
      }
      lastPhrase = p;
      if (n.rel === 'subject') spec.subject = p;
      else if (n.rel === 'object') spec.object = p;
      else if (n.rel === 'subjectComplement') spec.predicate = p;
      else if (n.rel === 'objectComplement') spec.objectComplement = p;
      else if (n.rel === 'indirect') spec.indirect = p;
      else if (n.rel === 'than' && syn.comparison && (syn.comparison.wordId || syn.comparison.case)) spec.comparison = p;
      else {
        // a preposition word with this meaning, else a case that means it
        // "for three years", "on that day": a time takes the object's or the instrument's case, with no word for it
        const timeN = n.wordIds.some((id) => ctx.byId.get(id)?.kinds?.includes('time'));
        const timeCase = timeN ? (n.rel === 'for' ? syn.roleMarking.object : ['on', 'in', 'at', 'during'].includes(n.rel) ? syn.roleMarking.instrument : undefined) : undefined;
        const adp = timeCase && Object.keys(timeCase).length ? undefined : lang.words.find((w) => wordKind(syn, w) === 'adposition' && w.meanings.some((m) => m.gloss.trim().toLowerCase() === n.rel));
        const cs = timeCase && Object.keys(timeCase).length ? timeCase : caseFor(n.rel);
        if (adp) spec.adpositional!.push({ wordId: adp.id, meaning: adp.meanings.findIndex((m) => m.gloss.trim().toLowerCase() === n.rel), noun: p });
        else if (cs) spec.obliques!.push({ case: cs, noun: p });
        else missing.push(n.text);
      }
    }
    // the infinitives that hang on it: "wants to run", "says that he runs"
    {
      const made: { wordId?: ID; joiner?: string; inf: InfinitiveSpec }[] = [];
      for (const emb of infSpecs.get(ec) ?? []) {
        const ib = infBundle(emb.spec.verb.wordId, emb.features, ec.verb.features);
        // "says that he would sing": only a future infinitive after a past verb says "would" ("said that he would sing")
        const future = !!ib && bundleWants(lang, ib, ['future']);
        if (ib && emb.features.mood === 'conditional' && !(ec.verb.features.tense === 'past' && future)) missing.push('would');
        if (ib && emb.features.tense === 'future' && !future) missing.push('will');
        const had = emb.features.aspect === 'perfect' ? emb.text.split(' ').find((x) => /^(had|has|have)$/.test(x)) : undefined;
        if (ib && had && bundleWants(lang, ib, ['present'])) missing.push(had);
        // "says that he does not run": the infinitive's own "not"
        const ownNot = !!emb.spec.negative && !!syn.negation?.particleWordId;
        if (ib && emb.spec.negative && !ownNot) missing.push('not');
        if (!ib) {
          missing.push(emb.text);
          continue;
        }
        const { subject, object, indirect, adpositional, obliques, adverbs, predicate, comparison, infinitive } = emb.spec;
        made.push({ joiner: emb.joiner, inf: { verb: { wordId: emb.spec.verb.wordId, bundle: ib }, ...(ownNot ? { negative: true } : {}), subject, object, indirect, adpositional, obliques, adverbs, predicate, comparison, infinitive } });
      }
      const [first, ...halves] = made;
      if (first) spec.infinitive = first.inf;
      for (const h of halves) {
        const joins = (g?: string) => lang.words.find((w) => syn.connectorWordIds.includes(w.id) && w.meanings.some((m) => m.gloss.trim().toLowerCase() === g));
        // (no word for "or": joined by "and", with "or" listed)
        const jw = joins(h.joiner) ?? joins('and');
        if (!joins(h.joiner)) missing.push(h.joiner ?? 'and');
        if (!jw) continue;
        first.inf.and = [...(first.inf.and ?? []), { wordId: jw.id, infinitive: h.inf }];
      }
    }
    // "can run", "must run", "has to run": the language's verb for can / must with the verb as its infinitive
    let embFeatures = ec.verb.features;
    {
      const ew = ` ${ec.verb.text.toLowerCase()} `;
      const key = / (can|could|cannot) /.test(ew) ? 'can' : / must /.test(ew) ? 'must' : / should /.test(ew) ? 'should' : / able /.test(ew) ? 'be able to' : / (has|have|had) to /.test(ew) ? 'have to' : undefined;
      const vIsModal = MODAL_GLOSS.test(cleanGloss(primaryGloss(ctx.byId.get(vId)!)));
      // (what it says of the time, when it hangs on another verb itself: "said that he could run")
      if (key && embeddedIn.has(ec) && !vIsModal) embFeatures = { ...embFeatures, aspect: 'simple', tense: / (could|had|was|were) /.test(ew) ? 'past' : embFeatures.tense === 'future' ? 'future' : 'present' };
      if (key && !vIsModal) {
        const SAME: Record<string, string[]> = { can: ['can', 'be able to'], 'be able to': ['be able to', 'can'], must: ['must', 'have to'], 'have to': ['have to', 'must'], should: ['should', 'ought to'] };
        const modal = SAME[key].map((g) => lang.words.find((w) => wordKind(syn, w) === 'verb' && w.meanings.some((m) => cleanGloss(m.gloss).replace(/^to /, '').toLowerCase() === g))).find(Boolean);
        // no verb for "must": the gerundive with "to be" ("liber legendus est" = the book has to be read; "mihi liber
        // legendus est" = I have to read the book, the one who must in the obligation case)
        const gdv = !modal && (key === 'have to' || key === 'must') ? ctx.participles.find((w) => w.participleOf?.verbId === vId && participleDef(lang, w)?.kind === 'gerundive') : undefined;
        const be = gdv ? lang.words.find((w) => wordKind(syn, w) === 'verb' && isCopula(w)) : undefined;
        const passiveE = ec.verb.features.voice === 'passive' || / to be \w+(ed|en|n)\b/.test(ew) || / be (read|done|made|seen|taken|given|written|said|kept|held|won|built|sent)\b/.test(ew);
        const agentCase = syn.obligationAgentCase && Object.keys(syn.obligationAgentCase).length ? syn.obligationAgentCase : syn.roleMarking.indirect;
        if (gdv && be && (passiveE || (spec.object && agentCase))) {
          const tense: VerbFeatures['tense'] = / (had|was|were) /.test(ew) ? 'past' : / will /.test(ew) ? 'future' : 'present';
          let newSubj = spec.subject;
          if (!passiveE) {
            if (spec.subject) spec.obliques!.push({ case: agentCase!, noun: spec.subject });
            newSubj = spec.object;
            spec.object = undefined;
          }
          const sw = newSubj ? ctx.byId.get(newSubj.wordId) : undefined;
          const sPlural = newSubj?.bundle ? nounNumber(lang, newSubj.bundle) : false;
          let cb: Bundle = {};
          let cs = -1;
          for (const b of posBundles(lang, verbPos)) {
            const f = verbFeatures(lang, b, be);
            const sc = (f.tense === tense ? 4 : 0) + (f.aspect === 'simple' ? 2 : 0) + (f.mood === 'indicative' ? 3 : 0) + (f.voice === 'active' ? 2 : 0) + (f.person === undefined || f.person === (passiveE ? person : 3) ? 1 : 0) + (f.plural === undefined || f.plural === (passiveE ? plural : sPlural) ? 1 : 0);
            if (sc > cs) {
              cs = sc;
              cb = b;
            }
          }
          spec.subject = newSubj;
          spec.predicate = { wordId: gdv.id };
          // "I would have to read the book": built as "have to", with "would" listed
          if (ec.verb.features.mood === 'conditional' && !embeddedIn.has(ec)) missing.push('would');
          spec.verb = { wordId: be.id, bundle: cb };
          usedIds.push(vId);
          if (sw) usedIds.push(sw.id);
        } else if (!modal) missing.push(key);
        else {
          const tense: VerbFeatures['tense'] = / (could|had|was|were) /.test(ew) ? 'past' : / will /.test(ew) ? 'future' : 'present';
          const would = ec.verb.features.mood === 'conditional';
          let mb: Bundle = {};
          let ms = -1;
          for (const b of posBundles(lang, verbPos)) {
            const f = verbFeatures(lang, b, modal);
            const sc = (f.tense === tense ? 4 : 0) + (f.aspect === 'simple' ? 2 : 0) + (f.mood === (would && hasConditional ? 'conditional' : 'indicative') ? 3 : 0) + (f.voice === 'active' ? 2 : 0) + (f.person === undefined || f.person === person ? 1 : 0) + (f.plural === undefined || f.plural === plural ? 1 : 0);
            if (sc > ms) {
              ms = sc;
              mb = b;
            }
          }
          // "I would be able to run": "would" goes on the verb for "can"
          if (would && !embeddedIn.has(ec)) {
            const wb = unreal ? unrealForms(lang, syn)?.mainBundle : wouldF && !sameAsPlain(modal.id, 'active') ? (wouldF.bundle ?? {}) : undefined;
            if (wb) mb = { ...mb, ...wb };
            else if (!hasConditional) missing.push('would');
          }
          const ib = infBundle(vId, { tense: 'present', aspect: 'simple' }, { tense: 'present' });
          if (!ib) missing.push(ec.verb.text);
          else {
            spec.infinitive = { verb: { wordId: vId, bundle: ib }, ...(spec.object ? { object: spec.object } : {}), ...(spec.infinitive ? { infinitive: spec.infinitive } : {}) };
            spec.object = undefined;
            spec.verb = { wordId: modal.id, bundle: mb };
            usedIds.push(vId);
          }
        }
      }
    }
    // a relative clause's own relative word: it agrees with its noun in gender and number, its case from its role here
    const relInfo = relOf.get(ec);
    if (relInfo && relWordE) {
      const hw = relInfo.head.wordIds[0] ? ctx.byId.get(relInfo.head.wordIds[0]) : undefined;
      const rp: PhraseSpec = { wordId: relWordE.id, bundle: { ...(hw ? fixedValues(lang, hw, ctx) : {}), ...numberFor(relWordE, relInfo.head.plural) } };
      const role = relInfo.role;
      if (role === 'subject') spec.subject = rp;
      else if (role === 'object') spec.object = rp;
      else if (relInfo.goesOn) {
        // "with whom I walk and run": said once
      } else if (role === 'possessor') {
        const owned = spec.subject ?? spec.object;
        if (owned) owned.possessor = rp;
      } else {
        const adp = lang.words.find((w) => wordKind(syn, w) === 'adposition' && w.meanings.some((m) => m.gloss.trim().toLowerCase() === role));
        const cs = caseFor(role);
        if (role === 'to' && syn.roleMarking.indirect) spec.indirect = rp;
        else if (adp) spec.adpositional!.push({ wordId: adp.id, meaning: adp.meanings.findIndex((m) => m.gloss.trim().toLowerCase() === role), noun: rp });
        else if (cs) spec.obliques!.push({ case: cs, noun: rp });
        else missing.push(role);
      }
    }
    // a word tagged "Don't use when translating" is left out wherever it is, and listed (the rest of the sentence stays
    // as it is: "The house is good" keeps its 3rd person, it doesn't turn into "Be good!")
    {
      const gap = (id: ID | undefined) => {
        const w = id ? ctx.byId.get(id) : undefined;
        if (!w || !notForTranslation(lang, w)) return false;
        missing.push(cleanGloss(primaryGloss(w)).toLowerCase());
        return true;
      };
      const scrub = (p: PhraseSpec | undefined): PhraseSpec | undefined => {
        if (!p) return p;
        const and = (p.and ?? []).map(scrub).filter((x): x is PhraseSpec => !!x);
        if (gap(p.wordId)) return and.length ? { ...and[0], and: and.slice(1) } : undefined;
        return {
          ...p,
          ...(p.modifiers ? { modifiers: p.modifiers.filter((m) => !gap(m.wordId)).map((m) => ({ ...m, ...(m.object ? { object: scrub(m.object) } : {}), ...(m.agent ? { agent: scrub(m.agent) } : {}) })) } : {}),
          ...(p.possessor ? { possessor: scrub(p.possessor) } : {}),
          ...(p.and ? { and } : {}),
        };
      };
      for (const k of ['subject', 'object', 'indirect', 'predicate', 'objectComplement', 'comparison'] as const) if (spec[k]) spec[k] = scrub(spec[k]);
      spec.obliques = (spec.obliques ?? []).map((o) => ({ ...o, noun: scrub(o.noun)! })).filter((o) => o.noun);
      spec.adpositional = (spec.adpositional ?? []).filter((a) => !gap(a.wordId)).map((a) => ({ ...a, noun: scrub(a.noun)! })).filter((a) => a.noun);
      if (spec.adverbs) spec.adverbs = spec.adverbs.filter((a) => !gap(a.wordId));
    }
    // an infinitive's clause waits for its main clause
    if (embeddedIn.has(ec)) {
      const host = embeddedIn.get(ec)!;
      infSpecs.set(host, [...(infSpecs.get(host) ?? []), { spec, features: embFeatures, text: ec.verb.text, joiner: ec.joiner }]);
      continue;
    }
    // "Regnum tenet" (he holds the kingdom): a subject pronoun left out, as the language's setting says
    {
      const mode = syn.subjectPronouns ?? 'never';
      const sw = spec.subject ? ctx.byId.get(spec.subject.wordId) : undefined;
      const isPron = !!subjE?.pronoun && !!sw && pronounPos(lang).some((pp) => pp.id === sw.posId) && !spec.subject?.and?.length && !spec.subject?.modifiers?.length;
      const verbShows = posCategories(lang, verbPos).some((c) => c.values.some((v) => numberPerson(c, v.id).person !== undefined));
      if (isPron && (mode === 'always' || (mode === 'verbShows' && verbShows)) && !relInfo) spec.subject = undefined;
    }
    const b = buildClause(lang, spec);
    // the verb said once: "mon gorunm stu" after "kor domm stu gert"
    if (ec.leftOut && !opts.full && !b.errors.length && (syn.copulaDrop ?? 'never') === 'never' && (!spec.negative || ec.onlyHelper)) {
      const kept = b.words.filter((x) => !(x.role === 'verb' && (ec.leftOut === 'verb' || x.wordId === spec.verb.wordId)) && !(ec.leftOut === 'verb' && ec.infinitive && x.wordId === spec.infinitive?.verb.wordId));
      if (kept.length > 1 && kept.length < b.words.length) {
        opts.leftOut = true;
        usedIds.push(spec.verb.wordId);
        b.words = kept;
        const sp = kept.map((x) => x.spelling).join(' ');
        b.text = sp[0].toUpperCase() + sp.slice(1) + b.text.slice(-1);
      }
    }
    if (b.errors.length) {
      missing.push(ec.verb.text);
      continue;
    }
    // "who runs and sings": the relative word only told the later verb its person and number
    if (relInfo?.goesOn) b.words = b.words.filter((x) => x.wordId !== relWordE?.id);
    // the relative word, a question word (and what it's joined to) stand first in their clause
    const frontId = relInfo ? relWordE?.id : lang.words.find((w) => w.special === 'question' && b.words.some((x) => x.wordId === w.id))?.id;
    if (frontId) {
      const k = b.words.findIndex((x) => x.wordId === frontId);
      if (k > 0) {
        // with what belongs to it: its postposition ("werot ti"), or the noun it owns ("werop dom")
        let to = k + 1;
        if (b.words[to]?.role === 'adposition') to++;
        const from = k;
        const moved = b.words.slice(from, to);
        b.words = [...moved, ...b.words.slice(0, from), ...b.words.slice(to)];
        const sp = b.words.map((x) => x.spelling).join(' ');
        b.text = sp[0].toUpperCase() + sp.slice(1) + b.text.slice(-1);
      }
    }
    usedIds.push(...b.words.map((w) => w.wordId));
    // put each relative clause after its noun (and the words describing it), set off by commas; the nouns of an infinitive
    // that hangs on this clause are among its words
    const hanging = (x: EnglishClauseReading): EnglishNoun[] => [...x.nouns, ...[...embeddedIn].filter(([, host]) => host === x).flatMap(([y]) => hanging(y))];
    const heads = hanging(ec).filter((n) => relText.has(n));
    const parts = b.words.map((x) => x.spelling);
    // what "says that the girl is good" says of her isn't one of the words describing her
    const saidOf = new Set<ID>();
    for (const list: InfinitiveSpec[] = spec.infinitive ? [spec.infinitive] : []; list.length; ) {
      const x = list.pop()!;
      if (x.predicate) saidOf.add(x.predicate.wordId);
      list.push(...(x.infinitive ? [x.infinitive] : []), ...(x.and ?? []).map((a) => a.infinitive));
    }
    for (const n of heads) {
      const id = n.wordIds[0];
      let k = b.words.findIndex((x) => x.wordId === id);
      // "he who sings is good" with the "he" left out: the relative clause starts the sentence ("Qui cantat, bonus est")
      if (k < 0 && n.rel === 'subject' && parts.length) {
        parts[0] = `${relText.get(n)}, ${parts[0]}`;
        continue;
      }
      if (k < 0) continue;
      // the words describing it, not what's said of it ("kor, wero gerre tart, bono rit": the boy who can run is good)
      // (not the next noun's article: "Sul tiri, wero gerin, sul taras pumin")
      while (b.words[k + 1]?.role === 'modifier' && !(saidOf.has(b.words[k + 1].wordId) && !n.adjIds?.includes(b.words[k + 1].wordId)) && !isArticle(syn, ctx.byId.get(b.words[k + 1].wordId)) && !(spec.predicate && b.words[k + 1].wordId === spec.predicate.wordId && b.words.slice(k + 2).every((x) => x.role === 'verb' || x.role === 'particle'))) k++;
      parts[k] = `${parts[k]}, ${relText.get(n)}${k === parts.length - 1 ? '' : ','}`;
    }
    // "asks who opened the door": the question before the verb where the verb comes last, otherwise after it all
    for (const [q, host] of askedIn) {
      if (host !== ec || !askedWords.has(q)) continue;
      const vk = b.words.findIndex((x) => x.role === 'verb');
      if (/V$/.test(syn.wordOrder) && !syn.verbSecond && vk > 0) parts[vk - 1] = `${parts[vk - 1]} ${askedWords.get(q)}`;
      else if (parts.length) parts[parts.length - 1] = `${parts[parts.length - 1]} ${askedWords.get(q)}`;
    }
    if (askedIn.has(ec)) {
      askedWords.set(ec, parts.join(' '));
      glosses.push(b.gloss);
      continue;
    }
    if (relInfo) {
      const sp = parts.join(' ');
      if (relInfo.goesOn && ec.joiner && !joinWord) missing.push(ec.joiner);
      if (relInfo.goesOn && joinWord) usedIds.push(joinWord.id);
      relText.set(relInfo.head, relInfo.goesOn ? [relText.get(relInfo.head), joinWord ? spell(joinWord.lemma, lang.orthography) : '', sp].filter(Boolean).join(' ') : sp);
      glosses.push(b.gloss);
      continue;
    }
    if (heads.length || [...askedIn.values()].includes(ec)) {
      const sp = parts.join(' ');
      b.text = sp[0].toUpperCase() + sp.slice(1) + b.text.slice(-1);
    }
    const joiner = joinWord;
    if (joiner) usedIds.push(joiner.id);
    let body = b.text.slice(0, -1);
    for (const x of b.words) if (x.spelling && x.spelling[0] !== x.spelling[0].toLowerCase()) capWords.add(x.spelling);
    if (vocative) body = `${vocative[0].toUpperCase()}${vocative.slice(1)}, ${lowerFirst(body)}`;
    texts.push(joiner ? `${spell(joiner.lemma, lang.orthography)} ${lowerFirst(body)}` : body);
    glosses.push(b.gloss);
  }
  // nothing could be built: what stopped it (an unknown verb) is listed, not every other word
  if (!texts.length) {
    const gn = gapNotesFor(lang, missing);
    return { text: '', gloss: '', missing: [...new Set(missing)], ...(gn.length ? { notes: gn } : {}) };
  }
  // a clause after the first doesn't start with a capital ("Sid kor gerin, mater kakun"), unless it's a name
  const nameStart = (x: string) => capWords.has(x.split(/[\s,]/)[0]) || lang.words.some((w) => /^[A-Z]/.test(spell(w.lemma, lang.orthography)) && x.startsWith(spell(w.lemma, lang.orthography)));
  let t = texts.map((x, k) => (k === 0 || nameStart(x) ? x : x[0].toLowerCase() + x.slice(1))).join(', ');
  // "kor leste gert leste kakt": no comma inside a pair of verbs
  for (const sp of pairJoinSpellings) t = t.split(`, ${sp} `).join(` ${sp} `);
  // nothing English vanishes: a word the dictionary has that wasn't used, and isn't a little word English needs, is listed
  {
    const lexAll = lexicon(lang, syn);
    const byWord = new Map<string, Lex[]>();
    for (const l of lexAll) if (l.words.length === 1) byWord.set(l.words[0], [...(byWord.get(l.words[0]) ?? []), l]);
    // a participle counts for its verb ("having been praised" uses "praise")
    const used = new Set([...usedIds, ...usedIds.filter((x) => x.includes('~')).map((x) => x.split('~')[0])]);
    const LITTLE = new Set(['having', 'been', 'being', 'about', 'able', 'more', 'most', 'there', "let's", 'let', 'if', 'the', 'a', 'an', 'of', 'to', 'not', "don't", "doesn't", "didn't", "isn't", "aren't", "wasn't", "weren't", "can't", 'cannot', "won't", 'that', 'than', 'and', 'my', 'your', 'his', 'her', 'its', 'our', 'their', 'whose', 'who', 'whom', 'which', 'what', ...AUX, ...PREPS, ...Object.keys(PRON)]);
    const reflexive = /^(myself|yourself|himself|herself|itself|ourselves|yourselves|themselves|oneself)$/;
    const englishWords = plainEnglish(english).toLowerCase().replace(/([a-z])'s\b/g, '$1').replace(/s'(?= [a-z])/g, 's').replace(/[“”"«»„]/g, ' ').match(/[a-z']+/g) ?? [];
    // "so that" said by one word: its "so" isn't left over
    const inPhrase = new Set<number>();
    for (const id of used)
      for (const m of ctx.byId.get(id)?.meanings ?? []) {
        const ws = cleanGloss(m.gloss).toLowerCase().split(/\s+/);
        if (ws.length > 1) englishWords.forEach((_, k) => { if (ws.every((x, d) => englishWords[k + d] === x)) ws.forEach((_, d) => inPhrase.add(k + d)); });
      }
    for (const [wi, word] of englishWords.entries()) {
      if (inPhrase.has(wi)) continue;
      if (LITTLE.has(word) || missing.includes(word) || englishBases(word).some((b) => missing.includes(b)) || missing.some((m) => m.split(/\s+/).includes(word))) continue;
      // "no" said by the language's "not"
      if (word === 'no' && syn.negation?.particleWordId) continue;
      // a joining word is fine when the language has one for it ("neither" may be said by the "nor" word)
      if (/^(or|nor|but|neither|either|both)$/.test(word)) {
        const has = (g: string) => lang.words.some((x) => x.meanings.some((m) => m.gloss.trim().toLowerCase() === g));
        // "Both boys run" (no "and" to come) needs a word of its own for "both"
        const asPair = word !== 'both' && word !== 'neither' ? true : englishWords.slice(wi + 1).includes(word === 'both' ? 'and' : 'nor');
        if (!(has(word) || (asPair && ((word === 'neither' && has('nor')) || (word === 'either' && has('or')) || (word === 'both' && has('and')))))) missing.push(word);
        continue;
      }
      const ls = byWord.get(word) ?? [];
      if (reflexive.test(word) || /^(someone|somebody|something|this|these|those|own)$/.test(word)) {
        const g = reflexive.test(word) ? 'self' : /^some(one|body)$/.test(word) ? 'someone' : word === 'something' ? 'something' : word === 'these' ? 'this' : word === 'those' ? 'that' : word;
        const pw = lang.words.find((x) => x.meanings.some((m) => cleanGloss(m.gloss).toLowerCase() === g));
        // "the king himself": a word meaning "himself" itself (Latin ipse) says it too
        const emph = lang.words.find((x) => x.meanings.some((m) => cleanGloss(m.gloss).toLowerCase() === word));
        if ((!pw || !used.has(pw.id)) && !(emph && used.has(emph.id))) missing.push(word);
        continue;
      }
      if (ls.length && !ls.some((l) => l.wordId && used.has(l.wordId))) missing.push(word);
      // a word with no entry at all ("when", "because", "all") isn't dropped without a word either
      else if (!ls.length && !lexAll.some((l) => l.words.includes(word))) missing.push(word);
    }
  }
  // a word kept out of translation was the only one for its meaning
  // a gap left for a word tagged "Don't use when translating": say which word it is
  const notes = gapNotesFor(lang, missing);
  notes.push(...E.flatMap((c) => (c.tenseNote ? [c.tenseNote] : [])), ...earlyNotes);
  return { text: t[0].toUpperCase() + t.slice(1) + (/\?\s*$/.test(english) ? '?' : /!\s*$/.test(english) ? '!' : '.'), gloss: glosses.join(' '), missing: [...new Set(missing)], ...(notes.length ? { notes } : {}) };
}
