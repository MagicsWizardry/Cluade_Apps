/**
 * Phase 2: training data. Builds grammatically correct English/conlang
 * sentence pairs from the dictionary and grammar, turns approved texts into
 * aligned corpus lines, and exports both as JSONL or TSV for fine-tuning.
 */
import { notForTranslation } from './tags';
import { expandKinds, fits, requirement, type MeaningRole } from './meanings';
import { englishClause, englishNP, meaningOf, pronoun, sentenceCase, valueMeanings, type EnglishNP, type ValueMeaning } from './english';
import { fixedValues, lemmaContext, participleDef, posCategories, primaryGloss } from './morphology';
import { glossText } from './gloss';
import { englishPronoun, englishVerb, genderOf, settleWithEnglish, verbFeatures } from './translate';
import { valueMeans } from './casemeaning';
import { seededRng } from './phonotactics';
import { buildClause, checkSentence, coordinates, isCopula, orderRule, pronounPos, resolveSyntax, type ClauseSpec, type PhraseSpec } from './syntax';
import type { Bundle, Category, CorpusLine, GeneratorSettings, ID, LanguageDoc, SentenceType, Text, Word } from './types';

export interface SentencePair {
  conlang: string;
  english: string;
  ipa: string;
  gloss: string;
  type: SentenceType;
  wordIds: ID[];
  tagIds: ID[];
  source: 'generated' | 'corpus';
}

export const defaultGeneratorSettings = (): GeneratorSettings => ({
  count: 1000,
  seed: 1,
  typeWeights: { narration: 3, description: 2, dialogue: 2, question: 2, command: 1 },
  minWords: 2,
  maxWords: 12,
  compoundChance: 0.2,
  connectorWordIds: [],
  topicTagIds: [],
  includeApprovedCorpus: true,
  format: 'jsonl-chat',
});

type Rng = () => number;
const pick = <T,>(rng: Rng, xs: T[]): T => xs[Math.floor(rng() * xs.length)];

function weighted<T>(rng: Rng, items: [T, number][]): T | undefined {
  const total = items.reduce((s, [, w]) => s + Math.max(0, w), 0);
  if (total <= 0) return undefined;
  let r = rng() * total;
  for (const [x, w] of items) {
    r -= Math.max(0, w);
    if (r <= 0) return x;
  }
  return items[items.length - 1][0];
}

interface Pools {
  nouns: Word[];
  intransitive: Word[];
  transitive: Word[];
  adjectives: Word[];
  adverbs: Word[];
  /** the personal pronoun, said as I / me / she… */
  pronoun?: Word;
  /** pronoun words with no person, by their English: this, that, self, someone, something */
  pronWords: Partial<Record<'this' | 'that' | 'self' | 'someone' | 'something', Word>>;
  weight: (w: Word) => number;
}

function pools(lang: LanguageDoc, topicTagIds: ID[]): Pools {
  const syn = resolveSyntax(lang);
  // Relative pronouns, question words and clitics only appear where their grammar puts them.
  // impersonal verbs ("it rains") take no subject, so they don't fit the generator's subject–verb sentences
  const usable = (w: Word) => w.meanings.some((m) => m.gloss.trim()) && !w.special && !w.clitic && !w.impersonal;
  // words tagged "Don't use when translating" are left out, unless nothing else is left
  const by = (pos?: ID | ID[]) => {
    const all = lang.words.filter((w) => usable(w) && (Array.isArray(pos) ? pos.includes(w.posId) : w.posId === pos));
    const ok = all.filter((w) => !notForTranslation(lang, w));
    return ok.length ? ok : all;
  };
  const verbs = by(syn.posMap.verb);
  const topics = new Set(topicTagIds);
  // pronouns are said as I, me, she…: never as a noun with their gloss ("the personal pronouns")
  const pronPos = pronounPos(lang);
  const pronIds = new Set(pronPos.map((x) => x.id));
  const pronoun = by(pronPos.map((x) => x.id)).find((w) => posCategories(lang, pronPos.find((x) => x.id === w.posId)).some((c) => c.values.some((v) => /^[123]/.test(v.abbr) || /^(first|second|third|1st|2nd|3rd)/i.test(v.name))));
  const pw = (g: string) => by(pronPos.map((x) => x.id)).find((w) => !w.special && w.meanings.some((m) => m.gloss.trim().toLowerCase() === g));
  return {
    nouns: by(syn.posMap.noun).filter((w) => !pronIds.has(w.posId)),
    pronoun,
    pronWords: { this: pw('this'), that: pw('that'), self: pw('self'), someone: pw('someone'), something: pw('something') },
    intransitive: verbs.filter((v) => v.valency !== 'transitive' && v.valency !== 'ditransitive'),
    transitive: verbs.filter((v) => v.valency !== 'intransitive'),
    adjectives: by(syn.posMap.adjective),
    adverbs: by(syn.posMap.adverb),
    weight: (w) => (topics.size && w.tags.some((t) => topics.has(t)) ? 4 : 1),
  };
}

const choose = (rng: Rng, words: Word[], p: Pools, avoid: Set<ID> = new Set(), strict = false) => {
  const list = words.filter((w) => !avoid.has(w.id));
  if (!list.length && strict) return undefined;
  return weighted(rng, (list.length ? list : words).map((w) => [w, p.weight(w)] as [Word, number]));
};

/** Values of a category with a given English meaning, e.g. the past-tense value. */
function valuesWhere(cat: Category | undefined, vm: Map<string, ValueMeaning>, test: (m: ValueMeaning) => boolean) {
  return cat ? cat.values.filter((v) => test(vm.get(`${cat.id}=${v.id}`) ?? {})) : [];
}

interface GenCtx {
  lang: LanguageDoc;
  rng: Rng;
  p: Pools;
  vm: Map<string, ValueMeaning>;
  syn: ReturnType<typeof resolveSyntax>;
  /** the verbs' participles (adjective-like words) */
  participles: Word[];
}

/** A noun phrase in both languages. */
function makeNP(g: GenCtx, o: { adjChance: number; maxAdj: number; possChance: number; avoid: Set<ID>; fit?: (w: Word) => boolean }): { spec: PhraseSpec; en: EnglishNP; ids: ID[] } | null {
  const { lang, rng, p, vm } = g;
  const pool = o.fit ? p.nouns.filter(o.fit) : p.nouns;
  if (!pool.length) return null;
  const n = choose(rng, pool, p, o.avoid);
  if (!n) return null;
  o.avoid.add(n.id);
  const pos = lang.grammar.partsOfSpeech.find((x) => x.id === n.posId);
  const bundle: Bundle = {};
  let plural = false;
  for (const c of posCategories(lang, pos)) {
    const nums = valuesWhere(c, vm, (m) => m.plural !== undefined);
    if (nums.length) {
      const v = rng() < 0.3 ? nums.find((x) => vm.get(`${c.id}=${x.id}`)?.plural) : nums.find((x) => !vm.get(`${c.id}=${x.id}`)?.plural);
      if (v) {
        bundle[c.id] = v.id;
        plural = !!vm.get(`${c.id}=${v.id}`)?.plural;
      }
    }
  }
  const ids = [n.id];
  const mods: PhraseSpec[] = [];
  const adjs: string[] = [];
  // sometimes "this river" / "those birds"
  let demo: string | undefined;
  const dw = rng() < 0.5 ? p.pronWords.this : p.pronWords.that;
  if (dw && rng() < 0.12) {
    mods.push({ wordId: dw.id });
    ids.push(dw.id);
    demo = dw === p.pronWords.this ? (plural ? 'these' : 'this') : plural ? 'those' : 'that';
  }
  for (let k = 0; k < o.maxAdj && p.adjectives.length && rng() < o.adjChance; k++) {
    const a = choose(rng, p.adjectives, p, o.avoid, true);
    if (!a) break;
    o.avoid.add(a.id);
    mods.push({ wordId: a.id });
    adjs.push(primaryGloss(a));
    ids.push(a.id);
  }
  // Sometimes a participle: "the praising priest", "the praised gods". It must make sense with the
  // noun: an active one needs a noun that can do the verb, a passive one a noun it can be done to.
  if (g.participles.length && o.maxAdj > 0 && rng() < o.adjChance * 0.4) {
    const ok = g.participles.filter((pw) => {
      const v = lang.words.find((x) => x.id === pw.participleOf!.verbId);
      const d = v && participleDef(lang, pw);
      if (!v || !d || o.avoid.has(v.id)) return false;
      const f = fits(lang, v, d.english === 'ing' ? 'subject' : 'object', n);
      return f !== 'mismatch' && f !== 'wrong';
    });
    if (ok.length) {
      const pw = pick(rng, ok);
      o.avoid.add(pw.participleOf!.verbId);
      mods.push({ wordId: pw.id });
      adjs.push(primaryGloss(pw));
      ids.push(pw.participleOf!.verbId);
    }
  }
  let possessor: PhraseSpec | undefined;
  let possEn: string | undefined;
  if (g.syn.roleMarking.possessor && rng() < o.possChance) {
    const pn = makeNP(g, { adjChance: 0, maxAdj: 0, possChance: 0, avoid: o.avoid });
    if (pn) {
      possessor = pn.spec;
      possEn = pn.en.text;
      ids.push(...pn.ids);
    }
  }
  return {
    spec: { wordId: n.id, bundle, modifiers: mods, possessor },
    en: demo && !possEn ? englishNP(primaryGloss(n), { plural, adjectives: [demo, ...adjs], article: 'none' }) : englishNP(primaryGloss(n), { plural, adjectives: adjs, possessor: possEn, article: 'the' }),
    ids,
  };
}

/** A personal pronoun in both languages: its form for a person, number and gender, and I / me / she… */
function makePronoun(g: GenCtx, asObject: boolean, notPerson?: number): { spec: PhraseSpec; en: EnglishNP } | null {
  const { lang, rng, p, vm } = g;
  const w = p.pronoun;
  if (!w) return null;
  const persons = ([1, 2, 3] as const).filter((x) => x !== notPerson || x === 3);
  const person = persons[Math.floor(rng() * persons.length)];
  const plural = rng() < 0.3;
  const bundle: Bundle = {};
  const cats = posCategories(lang, lang.grammar.partsOfSpeech.find((x) => x.id === w.posId));
  for (const c of cats) {
    const pv = c.values.find((v) => vm.get(`${c.id}=${v.id}`)?.person === person);
    if (pv) bundle[c.id] = pv.id;
    const nv = c.values.find((v) => vm.get(`${c.id}=${v.id}`)?.plural === plural && vm.get(`${c.id}=${v.id}`)?.person === undefined);
    if (nv && !pv) bundle[c.id] = nv.id;
    const gs = c.values.filter((v) => genderOf(c, v.id));
    if (gs.length && !pv && !nv) bundle[c.id] = gs[Math.floor(rng() * gs.length)].id;
  }
  const text = englishPronoun(lang, bundle, asObject);
  if (!text) return null;
  return { spec: { wordId: w.id, bundle }, en: { text, plural, person } };
}

/** The tense-like values of a category, by their "In English" meaning (future perfect, imperfect…) or their name. */
const TENSE_MEANS = new Set(['past', 'present', 'future', 'imperfect', 'perfect', 'pluperfect', 'futurePerfect', 'progressive']);
const PAST_MEANS = new Set(['past', 'imperfect', 'perfect', 'pluperfect']);

/** One clause in both languages. */
function makeClause(g: GenCtx, type: SentenceType): { spec: ClauseSpec; english: string; mood: ClauseSpec['mood']; ids: ID[] } | null {
  const { lang, rng, p, vm, syn } = g;
  const avoid = new Set<ID>();
  const mood: ClauseSpec['mood'] = type === 'question' ? 'question' : type === 'command' ? 'command' : 'statement';
  const transitive = p.transitive.length && (!p.intransitive.length || rng() < 0.55);
  const verb = choose(rng, transitive ? p.transitive : p.intransitive, p);
  if (!verb) return null;
  avoid.add(verb.id); // no "the praising man praises"
  const ids = [verb.id];
  const vpos = lang.grammar.partsOfSpeech.find((x) => x.id === verb.posId);
  const vcats = posCategories(lang, vpos);
  const vb: Bundle = {};
  // Tense: narration prefers the past; other types vary.
  let tense: 'past' | 'present' | 'future' = 'present';
  for (const c of vcats) {
    const means = (v: { id: ID }) => valueMeans(c, v.id);
    const tenses = c.values.filter((v) => TENSE_MEANS.has(means(v) ?? '') || vm.get(`${c.id}=${v.id}`)?.tense !== undefined);
    if (!tenses.length) continue;
    const pasts = tenses.filter((v) => PAST_MEANS.has(means(v) ?? '') || vm.get(`${c.id}=${v.id}`)?.tense === 'past');
    const present = tenses.find((x) => means(x) === 'present' || vm.get(`${c.id}=${x.id}`)?.tense === 'present');
    const v = type === 'narration' && pasts.length && rng() < 0.8 ? pick(rng, pasts) : mood === 'command' ? present ?? tenses[0] : pick(rng, tenses);
    vb[c.id] = v.id;
    tense = vm.get(`${c.id}=${v.id}`)?.tense ?? 'present';
  }
  void tense;
  // Only nouns that make sense with this verb (unmarked words are always allowed).
  const fitFor = (role: MeaningRole) => (w: Word) => {
    const f = fits(lang, verb, role, w);
    return f !== 'mismatch' && f !== 'wrong';
  };
  const subjReq = expandKinds(requirement(verb, 'subject'));
  const personCat = vcats.find((c) => valuesWhere(c, vm, (m) => m.person !== undefined).length > 0);
  // Subject: a noun, or a dropped pronoun (I / we / you) carried by the verb.
  let subject: { spec?: PhraseSpec; en: EnglishNP } | undefined;
  const wantPronoun = personCat && (!subjReq.size || subjReq.has('person')) && (type === 'dialogue' ? rng() < 0.75 : type === 'command' ? true : rng() < 0.12);
  if (wantPronoun && personCat) {
    const person: 1 | 2 = mood === 'command' ? 2 : rng() < 0.5 ? 1 : 2;
    const v = valuesWhere(personCat, vm, (m) => m.person === person)[0];
    if (v) {
      vb[personCat.id] = v.id;
      const plural = !!vm.get(`${personCat.id}=${v.id}`)?.plural;
      subject = { en: { text: pronoun(person, plural), plural, person } };
    }
  }
  // sometimes a pronoun said outright: "She praises the man"
  const objReq = expandKinds(requirement(verb, 'object'));
  // or "someone" / "something"
  const indef = !subject && rng() < 0.05 ? ((!subjReq.size || subjReq.has('person')) ? p.pronWords.someone : p.pronWords.something) : undefined;
  if (indef) {
    subject = { spec: { wordId: indef.id, bundle: {} }, en: { text: indef === p.pronWords.someone ? 'someone' : 'something', plural: false, person: 3 } };
    ids.push(indef.id);
  }
  if (!subject && p.pronoun && (!subjReq.size || subjReq.has('person')) && rng() < 0.15) {
    const pr = makePronoun(g, false);
    if (pr) {
      subject = pr;
      ids.push(p.pronoun.id);
    }
  }
  if (!subject) {
    const np = makeNP(g, { adjChance: type === 'description' ? 0.85 : 0.3, maxAdj: type === 'description' ? 2 : 1, possChance: 0.12, avoid, fit: fitFor('subject') });
    if (!np) return null;
    subject = { spec: np.spec, en: np.en };
    ids.push(...np.ids);
  }
  let object: { spec: PhraseSpec; en: string } | undefined;
  // "the mother praises herself": the object is the subject again
  const sw = subject.spec ? lang.words.find((x) => x.id === subject!.spec!.wordId) : undefined;
  if (transitive && p.pronWords.self && sw && sw.id !== p.pronWords.someone?.id && sw.id !== p.pronWords.something?.id && fits(lang, verb, 'object', sw) !== 'mismatch' && rng() < 0.08) {
    const fixed = fixedValues(lang, sw);
    const g = Object.entries(fixed).map(([c, v]) => {
      const cat = lang.grammar.categories.find((x) => x.id === c);
      return cat ? genderOf(cat, v) : undefined;
    }).find(Boolean);
    const plural = !!subject.en.plural;
    const nb: Bundle = { ...fixed };
    for (const c of posCategories(lang, lang.grammar.partsOfSpeech.find((x) => x.id === p.pronWords.self!.posId))) {
      const v = c.values.find((x) => vm.get(`${c.id}=${x.id}`)?.plural === plural);
      if (v) nb[c.id] = v.id;
    }
    const person = !!sw.kinds?.includes('person');
    object = { spec: { wordId: p.pronWords.self.id, bundle: nb }, en: plural ? 'themselves' : !person ? 'itself' : g === 'f' ? 'herself' : 'himself' };
    ids.push(p.pronWords.self.id);
  }
  if (transitive && !object && p.pronoun && (!objReq.size || objReq.has('person')) && rng() < 0.15) {
    const pr = makePronoun(g, true, subject.en.person);
    if (pr) {
      object = { spec: pr.spec, en: pr.en.text };
      ids.push(p.pronoun.id);
    }
  }
  if (transitive && !object) {
    const np = makeNP(g, { adjChance: type === 'description' ? 0.6 : 0.25, maxAdj: 1, possChance: 0.12, avoid, fit: fitFor('object') });
    if (!np) return null;
    if (np) {
      object = { spec: np.spec, en: np.en.text };
      ids.push(...np.ids);
    }
  }
  const adverbs: PhraseSpec[] = [];
  const advEn: string[] = [];
  if (p.adverbs.length && rng() < 0.15) {
    const a = choose(rng, p.adverbs, p);
    if (a) {
      adverbs.push({ wordId: a.id });
      advEn.push(primaryGloss(a));
      ids.push(a.id);
    }
  }
  const negative = !!(syn.negation?.particleWordId || syn.negation?.verbBundle) && rng() < 0.12;
  // Word order follows the language's preferences: always the usual order, usually it (share of the time), or any.
  const ORDERS = ['SOV', 'SVO', 'VSO', 'VOS', 'OVS', 'OSV'] as const;
  const usualOrder = syn.wordOrder === 'free' ? 'SOV' : syn.wordOrder;
  const vary = <T,>(which: 'clause' | 'adjective' | 'genitive', usual: T, others: readonly T[]): T => {
    const r = orderRule(syn, which);
    if (r.strength === 'always' || (r.strength === 'usually' && rng() < r.share)) return usual;
    const rest = others.filter((x) => x !== usual);
    return r.strength === 'free' && rng() < 1 / others.length ? usual : pick(rng, rest);
  };
  const order = mood === 'statement' ? vary('clause', usualOrder, ORDERS) : usualOrder;
  // "to be" says something of the subject: "the waters are bad", "the child will be a king"
  let predicate: PhraseSpec | undefined;
  let predEn = '';
  if (isCopula(verb)) {
    const useAdj = p.adjectives.length && (rng() < 0.7 || !p.nouns.length || !subject.spec);
    if (useAdj) {
      const a = choose(rng, p.adjectives, p, avoid, true);
      if (a) {
        predicate = { wordId: a.id };
        predEn = primaryGloss(a);
        ids.push(a.id);
      }
    } else {
      // a noun after "to be" needs a subject said outright, or it would read as the subject itself
      const n = subject.spec ? choose(rng, p.nouns.filter((x) => !avoid.has(x.id)), p, avoid, true) : undefined;
      if (n) {
        const plural = !!subject.en.plural;
        const nb: Bundle = {};
        for (const c of posCategories(lang, lang.grammar.partsOfSpeech.find((x) => x.id === n.posId))) {
          const v = c.values.find((x) => vm.get(`${c.id}=${x.id}`)?.plural === plural);
          if (v) nb[c.id] = v.id;
        }
        predicate = { wordId: n.id, bundle: nb };
        predEn = englishNP(primaryGloss(n), { plural, article: 'a' }).text;
        ids.push(n.id);
      }
    }
    if (!predicate) return null; // never a bare "the child will be"
  }
  const spec: ClauseSpec = {
    verb: { wordId: verb.id, bundle: vb }, subject: subject.spec, object: object?.spec, predicate, adverbs, negative, mood,
    order, adjective: vary('adjective', syn.adjective, ['before', 'after'] as const), genitive: vary('genitive', syn.genitive, ['before', 'after'] as const),
  };
  // the verb's English from its form's "In English" meanings: "will have walked", "had praised", "was singing"
  const f = verbFeatures(lang, vb, verb);
  const vf = { ...f, mood: mood === 'command' ? ('imperative' as const) : f.mood, person: subject.en.person ?? 3, plural: !!subject.en.plural, negative, question: mood === 'question' };
  const vwords = englishVerb(primaryGloss(verb), vf, verb);
  const tail = [object?.en, predEn, ...advEn].filter(Boolean);
  const words =
    mood === 'command' ? [...vwords.words, ...tail]
    : mood === 'question' && vwords.subjAt > 0 ? [...vwords.words.slice(0, vwords.subjAt), subject.en.text, ...vwords.words.slice(vwords.subjAt), ...tail]
    : [subject.en.text, ...vwords.words, ...tail];
  const english = words.join(' ');
  return { spec, english, mood, ids };
}

/**
 * Generate sentence pairs. Deterministic for a given seed and language, so a
 * run can be repeated. Duplicates are removed.
 */
export function generatePairs(lang: LanguageDoc, settings: Partial<GeneratorSettings> = {}): SentencePair[] {
  const s = { ...defaultGeneratorSettings(), ...settings };
  const rng = seededRng(s.seed);
  const syn = resolveSyntax(lang);
  const participles = lemmaContext(lang).participles.filter((w) => {
    const v = lang.words.find((x) => x.id === w.participleOf?.verbId);
    // English puts a one-word participle before the noun ("the singing bird"); multi-word glosses would read oddly.
    // Only real participles describe nouns (not gerunds, gerundives or supines), and none of a word kept out of translation.
    const kind = participleDef(lang, w)?.kind ?? 'participle';
    // not "the rained mothers" or "the being stone": no impersonal verbs or "to be", and a passive one only of a verb that takes an object
    const passive = participleDef(lang, w)?.english !== 'ing';
    const sensible = v && !v.impersonal && !isCopula(v) && !(passive && v.valency === 'intransitive');
    return v && sensible && kind === 'participle' && !notForTranslation(lang, v) && /^(to\s+)?\S+$/i.test(primaryGloss(v));
  });
  const g: GenCtx = { lang, rng, p: pools(lang, s.topicTagIds), vm: valueMeanings(lang), syn, participles };
  const connectors = (s.connectorWordIds.length ? s.connectorWordIds : syn.connectorWordIds).map((id) => lang.words.find((w) => w.id === id)).filter((w): w is Word => !!w);
  const types = Object.entries(s.typeWeights).filter(([, w]) => (w ?? 0) > 0) as [SentenceType, number][];
  if (!types.length || !g.p.nouns.length || !(g.p.transitive.length + g.p.intransitive.length)) return [];
  const out: SentencePair[] = [];
  const seen = new Set<string>();
  const tagsOf = (ids: ID[]) => [...new Set(ids.flatMap((id) => lang.words.find((w) => w.id === id)?.tags ?? []))];
  let attempts = 0;
  while (out.length < s.count && attempts < s.count * 8) {
    attempts++;
    const type = weighted(rng, types)!;
    const c1 = makeClause(g, type);
    if (!c1) continue;
    const b1 = buildClause(lang, c1.spec);
    if (b1.errors.length) continue;
    let conlang = b1.text;
    let english = sentenceCase(c1.english, c1.mood ?? 'statement');
    let ipa = b1.ipa;
    let gloss = b1.gloss;
    let ids = c1.ids;
    let words = b1.words.length;
    if (c1.mood === 'statement' && connectors.length && rng() < s.compoundChance) {
      const c2 = makeClause(g, type);
      if (c2 && c2.mood === 'statement') {
        const conn = pick(rng, connectors);
        // A clause rule ("cum" + subjunctive) sets what the joined clause's verb needs.
        const mi = conn.meanings.length > 1 ? Math.floor(rng() * conn.meanings.length) : 0;
        const needs = Object.entries(conn.meanings[mi]?.clauseNeeds ?? {}).filter(([, vs]) => vs?.length);
        if (needs.length) c2.spec.verb = { ...c2.spec.verb, bundle: { ...(c2.spec.verb.bundle ?? {}), ...Object.fromEntries(needs.map(([c, vs]) => [c, vs[Math.floor(rng() * vs.length)]])) } };
        // Tense pairs ("if" clauses) or the sequence of tenses pick the joined clause's tense.
        const own = conn.meanings[mi]?.tensePairs;
        const vb2 = c2.spec.verb.bundle ?? {};
        const seqRule = !coordinates(conn) && syn.sequence && Object.entries(syn.sequence.when ?? {}).every(([c, vs]) => !vs?.length || vs.includes(vb2[c])) ? syn.sequence : undefined;
        const rule = own?.pairs.length ? own : seqRule;
        const mt = rule && c1.spec.verb.bundle?.[rule.tense];
        const allowed = rule && mt ? [...new Set(rule.pairs.filter((r) => r.main.includes(mt)).flatMap((r) => r.sub))] : [];
        // (its English is already in its own tense, so a clause in the wrong tense isn't joined)
        const tenseOk = !rule || !allowed.length || allowed.includes(vb2[rule.tense]);
        const b2 = buildClause(lang, c2.spec);
        const built = buildClause(lang, { verb: { wordId: conn.id } }).words[0];
        const connGloss = conn.meanings[mi]?.gloss || primaryGloss(conn);
        const cs = built && { ...built, gloss: built.gloss.replace(primaryGloss(conn).replace(/\s+/g, '.'), connGloss.replace(/\s+/g, '.')) };
        if (!b2.errors.length && cs && tenseOk) {
          const low = `${b2.text[0].toLowerCase()}${b2.text.slice(1)}`;
          if (syn.joinerPosition === 'end') {
            // "[clause it introduces] joiner, [main clause]"
            conlang = `${b2.text.slice(0, -1)} ${cs.spelling}, ${b1.text[0].toLowerCase()}${b1.text.slice(1)}`;
            ipa = `${b2.ipa} ${cs.ipa} ${b1.ipa}`;
            gloss = `${b2.gloss} ${cs.gloss} ${b1.gloss}`;
          } else if (conn.clitic === 'before') {
            // "and" written onto the first word of the joined clause: … puellaque …
            const attach = (x: string, add: string) => x.replace(/^[^\s,.!?;:]+/, (m) => m + add);
            conlang = `${b1.text.slice(0, -1)} ${attach(low, cs.spelling)}`;
            ipa = `${b1.ipa} ${attach(b2.ipa, cs.ipa)}`;
            gloss = `${b1.gloss} ${attach(b2.gloss, '=' + cs.gloss)}`;
          } else {
            conlang = `${b1.text.slice(0, -1)} ${cs.spelling} ${low}`;
            ipa = `${b1.ipa} ${cs.ipa} ${b2.ipa}`;
            gloss = `${b1.gloss} ${cs.gloss} ${b2.gloss}`;
          }
          english = sentenceCase(`${c1.english} ${connGloss} ${c2.english}`, 'statement');
          ids = [...ids, conn.id, ...c2.ids];
          words += b2.words.length + 1;
        }
      }
    }
    if (words < s.minWords || words > s.maxWords) continue;
    if (type === 'dialogue') {
      conlang = `“${conlang}”`;
      english = `“${english}”`;
    }
    if (seen.has(conlang)) continue;
    seen.add(conlang);
    out.push({ conlang, english, ipa, gloss, type, wordIds: [...new Set(ids)], tagIds: tagsOf(ids), source: 'generated' });
  }
  return out;
}

// -------------------------------------------------------------------- corpus

/** A stable fingerprint of everything that decides a form. */
export function grammarHash(lang: LanguageDoc): string {
  const str = JSON.stringify([lang.grammar, lang.orthography, lang.phonology]);
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function splitSentences(s: string): string[] {
  return (
    s
      .replace(/\s+/g, ' ')
      .match(/[^.!?…]+[.!?…]+["”’)]*|[^.!?…]+$/g)
      ?.map((x) => x.trim())
      .filter(Boolean) ?? []
  );
}

/** Align a text with its translation, sentence by sentence when the counts match, else as one line. */
export function corpusLines(lang: LanguageDoc, text: Pick<Text, 'body' | 'translation'>): CorpusLine[] {
  const a = splitSentences(text.body);
  const b = splitSentences(text.translation);
  const pairs = a.length === b.length && a.length > 0 ? a.map((x, i) => [x, b[i]]) : [[text.body.trim(), text.translation.trim()]];
  return pairs
    .filter(([c]) => c)
    .map(([conlang, english]) => {
      // the translation settles words the conlang leaves open ("bal" = stone or queen)
      const r = checkSentence(lang, conlang, english ? settleWithEnglish(lang, conlang, english) : {});
      return {
        conlang,
        english,
        ipa: glossText(lang, conlang)
          .filter((t) => t.text)
          .map((t) => t.ipa)
          .join(' '),
        gloss: r.gloss,
        wordIds: [...new Set(r.tokens.flatMap((t) => (t.wordId ? [t.wordId] : [])))],
      };
    });
}

export interface CorpusCheck {
  /** problems found in the text now */
  issues: ReturnType<typeof checkSentence>['issues'];
  /** for approved texts: the grammar changed since approval and some lines read differently now */
  staleLines: number[];
}

export function checkCorpusText(lang: LanguageDoc, t: Text): CorpusCheck {
  const issues = splitSentences(t.body).flatMap((s) => checkSentence(lang, s).issues);
  const stale: number[] = [];
  if (t.approved && t.approved.grammarHash !== grammarHash(lang)) {
    const now = corpusLines(lang, t);
    t.approved.lines.forEach((l, i) => {
      const n = now.find((x) => x.conlang === l.conlang);
      if (!n || n.gloss !== l.gloss || n.gloss.includes('???')) stale.push(i);
    });
  }
  return { issues, staleLines: stale };
}

export function approvedPairs(lang: LanguageDoc): SentencePair[] {
  return lang.texts
    .filter((t) => t.status === 'approved' && t.approved)
    .flatMap((t) =>
      t.approved!.lines.map((l) => ({
        conlang: l.conlang,
        english: l.english,
        ipa: l.ipa,
        gloss: l.gloss,
        type: t.genre ?? 'other',
        wordIds: l.wordIds,
        tagIds: t.tagIds ?? [],
        source: 'corpus' as const,
      })),
    );
}

// -------------------------------------------------------------------- export

export interface ExportOptions {
  format: GeneratorSettings['format'];
  /** translation directions to include */
  directions?: ('to-conlang' | 'to-english')[];
  /** how many times each approved line is repeated, so the author's own style weighs more */
  corpusWeight?: number;
  /** include the interlinear gloss in the assistant's answer */
  withGloss?: boolean;
}

export function exportPairs(lang: LanguageDoc, pairs: SentencePair[], o: ExportOptions): string {
  const dirs = o.directions ?? ['to-conlang', 'to-english'];
  const weight = Math.max(1, o.corpusWeight ?? 3);
  const expanded = pairs.flatMap((p) => (p.source === 'corpus' ? Array.from({ length: weight }, () => p) : [p]));
  const name = lang.name;
  if (o.format === 'tsv') {
    const esc = (s: string) => s.replace(/[\t\n]/g, ' ');
    return ['english\tconlang\tipa\tgloss\ttype\tsource', ...expanded.map((p) => [p.english, p.conlang, p.ipa, p.gloss, p.type, p.source].map(esc).join('\t'))].join('\n') + '\n';
  }
  if (o.format === 'jsonl-pairs') return expanded.map((p) => JSON.stringify({ english: p.english, [name]: p.conlang, ipa: p.ipa, gloss: p.gloss, type: p.type, source: p.source })).join('\n') + '\n';
  const system = `You are fluent in ${name}, a constructed language. Translate faithfully and use correct ${name} grammar.`;
  const lines: string[] = [];
  expanded.forEach((p, i) => {
    const dir = dirs[i % dirs.length];
    const user = dir === 'to-conlang' ? `Translate into ${name}: ${p.english}` : `Translate into English: ${p.conlang}`;
    const answer = dir === 'to-conlang' ? (o.withGloss ? `${p.conlang}\n${p.gloss}` : p.conlang) : p.english;
    lines.push(JSON.stringify({ messages: [{ role: 'system', content: system }, { role: 'user', content: user }, { role: 'assistant', content: answer }] }));
  });
  return lines.join('\n') + '\n';
}

export interface Coverage {
  pairs: number;
  byType: Record<string, number>;
  wordsUsed: number;
  wordsTotal: number;
  unusedWords: Word[];
}

export function coverage(lang: LanguageDoc, pairs: SentencePair[]): Coverage {
  const used = new Set(pairs.flatMap((p) => p.wordIds));
  const byType: Record<string, number> = {};
  for (const p of pairs) byType[p.type] = (byType[p.type] ?? 0) + 1;
  return { pairs: pairs.length, byType, wordsUsed: used.size, wordsTotal: lang.words.length, unusedWords: lang.words.filter((w) => !used.has(w.id)) };
}
