/**
 * Phase 2: basic syntax. Builds simple clauses in the right word order with
 * the right case and agreement, and checks a sentence against the same
 * settings. This is what lets an AI choose words and structure while the
 * engine makes and checks every form.
 */
import { englishParticiple } from './english';
import { describeNoun, describeRequirement, fits, markKey, requirement, type MeaningRole } from './meanings';
import { bundleLabel, initialChangeFor, reduceBundle, effectiveLemma, fixedCategoryIds, fixedValues, helperCell, helperFormFor, inflect, sentenceContext, participleDef, posCategories, primaryGloss, type LemmaContext } from './morphology';
import { glossLines, glossText, type FormEntry } from './gloss';
import { spell } from './orthography';
import { casePrep, genderOf, valueMeans } from './casemeaning';
import { searchDictionary } from './search';
import { chooseReadings, type Said } from './context';
import { participleWording } from './english';
import type { Bundle, Category, ClauseRole, ID, LanguageDoc, OrderStrength, PartOfSpeech, SentenceType, Syntax, VerbComplement, Word } from './types';

// ------------------------------------------------------------------ settings

export type ResolvedSyntax = Syntax & {
  posMap: { noun: ID[]; verb?: ID; adjective?: ID; adverb?: ID; particle?: ID; adposition?: ID; article?: ID };
  nounAgreement: Bundle;
  connectorWordIds: ID[];
};

const findPos = (lang: LanguageDoc, re: RegExp) => lang.grammar.partsOfSpeech.filter((p) => re.test(p.name) || re.test(p.abbr));
/** Parts of speech that are pronouns, by name or abbreviation: "Pronoun", "Personal Pronoun", "pron", "ppro". */
export const pronounPos = (lang: LanguageDoc) => lang.grammar.partsOfSpeech.filter((p) => /pronoun/i.test(p.name) || /^(pron|ppro|pro)$/i.test(p.abbr));

function valueByAbbr(c: Category, ...abbrs: string[]) {
  return c.values.find((v) => abbrs.includes(v.abbr.toUpperCase()));
}

/** Sensible settings guessed from the grammar, used until the author sets their own. */
export function guessSyntax(lang: LanguageDoc): Syntax {
  const cats = lang.grammar.categories;
  const roleMarking: Syntax['roleMarking'] = {};
  const mark = (role: ClauseRole, ...abbrs: string[]) => {
    for (const c of cats) {
      const v = valueByAbbr(c, ...abbrs);
      if (v) {
        roleMarking[role] = { [c.id]: v.id };
        return;
      }
    }
  };
  mark('subject', 'NOM', 'ABS', 'ERG');
  mark('object', 'ACC', 'ABS', 'OBJ');
  mark('indirect', 'DAT');
  mark('possessor', 'GEN', 'POSS');
  mark('location', 'LOC');
  mark('instrument', 'INS', 'INST');
  const verb = findPos(lang, /^(verb|v)$/i)[0];
  const nouns = findPos(lang, /^(noun|n|pronoun|pron)$/i);
  const verbCats = new Set(verb?.categoryIds ?? []);
  const nounCats = new Set(nouns.flatMap((n) => n.categoryIds));
  const agree: ID[] = [];
  const nounAgreement: Bundle = {};
  for (const c of cats) {
    if (!verbCats.has(c.id)) continue;
    const third = valueByAbbr(c, '3');
    if (third) {
      agree.push(c.id);
      nounAgreement[c.id] = third.id;
    } else if (nounCats.has(c.id) && !Object.values(roleMarking).some((m) => m && c.id in m)) agree.push(c.id);
  }
  return {
    wordOrder: 'SOV',
    adjective: 'after',
    genitive: 'before',
    adposition: 'post',
    roleMarking,
    verbAgreesWith: agree,
    nounAgreement,
  };
}

export function resolveSyntax(lang: LanguageDoc): ResolvedSyntax {
  const s = lang.grammar.syntax ?? guessSyntax(lang);
  const pm = s.posMap ?? {};
  const connectors =
    s.connectorWordIds ?? lang.words.filter((w) => w.meanings.some((m) => /^(and|but|or|because|so|then)$/i.test(m.gloss.trim()))).map((w) => w.id);
  // "Девочка хорошая": with no present forms of "to be" (most of them marked as not existing), it's left out in the present
  let copulaDrop = s.copulaDrop;
  if (copulaDrop === undefined) {
    const be = lang.words.find((w) => w.meanings.some((m) => /^(to )?be$/i.test(m.gloss.trim())));
    const tc = lang.grammar.categories.find((c) => c.values.some((v) => valueMeans(c, v.id) === 'present'));
    const prs = tc?.values.find((v) => valueMeans(tc, v.id) === 'present');
    if (be && tc && prs) {
      // the active indicative present cells only (a verb with no passive isn't "left out")
      const passiveIds = new Set(lang.grammar.categories.flatMap((c) => c.values.filter((v) => valueMeans(c, v.id) === 'passive').map((v) => `${c.id}=${v.id}`)));
      const nonInd = new Set(lang.grammar.categories.flatMap((c) => c.values.filter((v) => ['imperative', 'infinitive', 'subjunctive', 'conditional'].includes(valueMeans(c, v.id) ?? '')).map((v) => `${c.id}=${v.id}`)));
      const cells = Object.entries(be.overrides ?? {}).filter(([k]) => { const parts = k.split('|'); return parts.includes(`${tc.id}=${prs.id}`) && !parts.some((x) => passiveIds.has(x) || nonInd.has(x)); });
      if (cells.length >= 3 && cells.filter(([, v]) => v === '').length >= cells.length / 2) copulaDrop = 'present';
    }
  }
  return {
    ...s,
    ...(copulaDrop ? { copulaDrop } : {}),
    nounAgreement: s.nounAgreement ?? {},
    connectorWordIds: connectors,
    posMap: {
      // nouns, and every pronoun part of speech ("Personal Pronoun", "ppro"), even when the list was set by hand
      noun: [...new Set([...(pm.noun?.length ? pm.noun : findPos(lang, /^(noun|n|pronoun|pron|proper noun)$/i).map((p) => p.id)), ...pronounPos(lang).map((p) => p.id)])],
      verb: pm.verb ?? findPos(lang, /^(verb|v)$/i)[0]?.id,
      adjective: pm.adjective ?? findPos(lang, /^(adjective|adj|a)$/i)[0]?.id,
      adverb: pm.adverb ?? findPos(lang, /^(adverb|adv)$/i)[0]?.id,
      particle: pm.particle ?? findPos(lang, /^(particle|part|conjunction|conj)$/i)[0]?.id,
      adposition: pm.adposition ?? findPos(lang, /^(preposition|postposition|adposition|prep|postp|adp)$/i)[0]?.id,
      // articles ("the", "der", "a"): their own words that agree with their noun
      article: pm.article ?? findPos(lang, /^(article|articles|determiner|det|art)$/i)[0]?.id,
    },
  };
}

/** The case of absolute phrases, or nothing when they're off. Unset: on, in the instrumental if the language has one. */
export function absoluteCase(lang: LanguageDoc, syn: Syntax): Record<ID, ID> | undefined {
  if (syn.absolute) return syn.absolute.enabled && Object.keys(syn.absolute.case).length ? syn.absolute.case : undefined;
  const roleCats = new Set(Object.values(syn.roleMarking).flatMap((m) => Object.keys(m ?? {})));
  for (const c of lang.grammar.categories) {
    if (!roleCats.has(c.id) && !/case/i.test(c.name)) continue;
    const v = c.values.find((x) => /^(INS|INST|INSTR)$/i.test(x.abbr) || /^instrumental/i.test(x.name));
    if (v) return { [c.id]: v.id };
  }
  return undefined;
}

/** Where participles go: their own setting, or where adjectives go. */
export const participleSide = (syn: Syntax): 'before' | 'after' => syn.participle ?? syn.adjective;

export type WordKind = 'noun' | 'verb' | 'adjective' | 'adverb' | 'particle' | 'adposition' | 'other';

export function kindOf(syn: ResolvedSyntax, posId: ID): WordKind {
  if (syn.posMap.noun.includes(posId)) return 'noun';
  if (posId === syn.posMap.verb) return 'verb';
  if (posId === syn.posMap.adjective) return 'adjective';
  // an article goes with its noun like an adjective (agreement, the noun it belongs to)
  if (syn.posMap.article && posId === syn.posMap.article) return 'adjective';
  if (posId === syn.posMap.adverb) return 'adverb';
  if (posId === syn.posMap.adposition) return 'adposition';
  if (posId === syn.posMap.particle) return 'particle';
  return 'other';
}

/** An article ("the", "der", "a", "kein"): a word of the language's article part of speech. */
export const isArticle = (syn: ResolvedSyntax, w: Word | undefined) => !!w && !!syn.posMap.article && w.posId === syn.posMap.article;

/** Like kindOf, but a word whose meanings take a case is a preposition whatever its part of speech. */
export function wordKind(syn: ResolvedSyntax, w: Word): WordKind {
  const k = kindOf(syn, w.posId);
  if ((k === 'other' || k === 'particle') && w.meanings.some((m) => m.governs && Object.keys(m.governs).length)) return 'adposition';
  // "leik" (no one), kept as a particle: it stands where a noun does
  if ((k === 'other' || k === 'particle') && w.meanings.length && w.meanings.every((m) => STANDS_FOR.test(m.gloss.trim()))) return 'noun';
  return k;
}
/** a word that stands for a person or thing with no article: no one, everything */
export const STANDS_FOR = /^(no one|nobody|nothing|everyone|everybody|everything|someone|somebody|something|anyone|anybody|anything)$/i;

/** The meanings of a preposition that take a case, with their index. */
export function governedCases(w: Word): { i: number; gloss: string; bundle: Record<ID, ID> }[] {
  return w.meanings.flatMap((m, i) => (m.governs && Object.keys(m.governs).length ? [{ i, gloss: m.gloss, bundle: m.governs }] : []));
}

/** The first value of each category the part of speech inflects for (the unmarked form). */
export function baseBundle(lang: LanguageDoc, pos: PartOfSpeech | undefined): Bundle {
  return Object.fromEntries(posCategories(lang, pos).map((c) => [c.id, c.values[0].id]));
}

const posOf = (lang: LanguageDoc, w: Word) => lang.grammar.partsOfSpeech.find((p) => p.id === w.posId);

/** Keep only categories the word's part of speech has, filling the rest with defaults. */
export function completeBundle(lang: LanguageDoc, w: Word, b: Bundle): Bundle {
  const pos = posOf(lang, w);
  const out = baseBundle(lang, pos);
  for (const c of posCategories(lang, pos)) if (b[c.id] && c.values.some((v) => v.id === b[c.id])) out[c.id] = b[c.id];
  // Fixed categories (a noun's gender) come from the word itself, so adjectives and verbs can agree with them.
  // Categories the form's own values switch off (an infinitive's person) are dropped.
  return reduceBundle(pos, { ...out, ...fixedValues(lang, w, sentenceContext(lang)) });
}

// ------------------------------------------------------------------- build

export interface PhraseSpec {
  wordId: ID;
  bundle?: Bundle;
  /** adjectives describing this noun */
  modifiers?: PhraseSpec[];
  /** a noun that owns this one ("the singer's house") */
  possessor?: PhraseSpec;
  /** nouns joined to this one by "and" ("the boy and the man"), in the same case */
  and?: PhraseSpec[];
  /** the word that joins this adjective to the one before ("good and old", "the good and tall boy") */
  joinId?: ID;
  /** the word joining them, by its English meaning (default "and") */
  join?: 'and' | 'or' | 'nor' | 'but' | 'rather than';
  /** "not the boy but the girl": "not" before the first */
  notFirst?: boolean;
  /** "either the boy or the girl" */
  eitherFirst?: boolean;
  /** "both the boy and the girl": the and-word before the first too */
  bothFirst?: boolean;
  /** a participle's own object ("praising the boy") */
  object?: PhraseSpec;
  /** a passive participle's doer ("praised by the boy") */
  agent?: PhraseSpec;
  /** where a participle happens ("running to the house") */
  places?: { wordId?: ID; meaning?: number; case?: Record<ID, ID>; noun: PhraseSpec }[];
  /** another noun for the same person, in the same case ("the man, a king,"; `bare`: with no commas, "Lucius Brutus") */
  beside?: PhraseSpec & { bare?: boolean };
}

/** An infinitive with what belongs to it. */
export interface InfinitiveSpec {
  verb: PhraseSpec;
  subject?: PhraseSpec;
  object?: PhraseSpec;
  indirect?: PhraseSpec;
  adpositional?: ClauseSpec['adpositional'];
  obliques?: ClauseSpec['obliques'];
  adverbs?: PhraseSpec[];
  predicate?: PhraseSpec;
  /** what a comparative predicate is compared with */
  comparison?: PhraseSpec;
  negative?: boolean;
  /** one that hangs on this one ("says that he can run", "that the king tries to flee") */
  infinitive?: InfinitiveSpec;
  /** the next half ("came through the river and took the city"), after the word that joins them */
  /** (an empty `wordId`: only a comma, "to stand, the other to run") */
  and?: { wordId: ID; infinitive: InfinitiveSpec }[];
}

/** "seeing the girl (and singing)" */
export interface ParticipialSpec { wordId: ID; agrees: PhraseSpec; object?: PhraseSpec; adpositional?: ClauseSpec['adpositional']; obliques?: ClauseSpec['obliques']; adverbs?: PhraseSpec[]; more?: ParticipialSpec; joinId?: ID }
export interface ClauseSpec {
  verb: PhraseSpec;
  subject?: PhraseSpec;
  object?: PhraseSpec;
  indirect?: PhraseSpec;
  location?: PhraseSpec;
  instrument?: PhraseSpec;
  adverbs?: PhraseSpec[];
  /** Prepositional phrases: the preposition, which of its meanings, and its noun. With `case` and no word, a noun in that
   * case ("to the house and to the river"); `join` is the word that joins it to the one before. */
  adpositional?: { wordId?: ID; meaning?: number; noun: PhraseSpec; case?: Record<ID, ID>; join?: ID; comma?: boolean }[];
  /** Nouns in a case with a meaning of its own ("in the building" as a locative). */
  obliques?: { case: Record<ID, ID>; noun: PhraseSpec }[];
  /** What is said of the subject with "to be": an adjective (agreeing with the subject) or a noun (in the subject's case). */
  predicate?: PhraseSpec;
  /** the subject, when it's left out: what's said of it still agrees with it */
  agrees?: PhraseSpec;
  /** "To sing is good": an infinitive as the subject */
  infinitiveSubject?: InfinitiveSpec;
  /** "made Marcus consul": what's said of the object, in the object's case */
  objectComplement?: PhraseSpec;
  /** what a comparative is compared with ("than the girl"), marked as the language's comparison setting says */
  comparison?: PhraseSpec;
  /**
   * An infinitive hanging on the verb: "wants to praise the mother", or with its own subject
   * (accusative + infinitive: "says the mother to praise"). The verb's bundle holds the infinitive's values.
   */
  infinitive?: InfinitiveSpec;
  /** "Seeing the girl, the boy ran": a participle that agrees with the subject, with what it takes, set off before the clause */
  participial?: ParticipialSpec;
  /** Absolute phrases set off before the clause: a noun with a participle among its modifiers, in this case. */
  absolutes?: { case: Record<ID, ID>; noun: PhraseSpec }[];
  negative?: boolean;
  mood?: 'statement' | 'question' | 'command';
  /** "not" as in a statement, even with a subjunctive (conditions) */
  plainNot?: boolean;
  /** "There is a boy in the house": "to be" first, then what's said of where, then the subject */
  existential?: boolean;
  /** in a clause after a joining word like "that", "because" (verb-second languages put the verb last there) */
  subordinate?: boolean;
  /** right after such a clause (verb-second languages start with the verb) */
  afterSubordinate?: boolean;
  /** the word joining two adverbs ("quickly and well") */
  adverbJoin?: ID;
  /** an adverb the English puts first ("Today the boy …") */
  frontAdverb?: ID;
  /** words right before / after the verb (a word for "let's", for "would") */
  preVerb?: ID[];
  /** "Neither the boy runs nor …": the word first in the clause */
  clauseFirst?: ID;
  /** "neither … nor" with whole parts: the word before all that's said of the subject */
  pairWord?: ID;
  postVerb?: ID[];
  /** Use this order instead of the language's usual one (the generator varies it in freer languages). */
  order?: 'SOV' | 'SVO' | 'VSO' | 'VOS' | 'OVS' | 'OSV';
  adjective?: 'before' | 'after';
  participle?: 'before' | 'after';
  genitive?: 'before' | 'after';
}

export interface BuiltWord {
  wordId: ID;
  ipa: string;
  spelling: string;
  bundle: Bundle;
  role: ClauseRole | 'verb' | 'modifier' | 'adverb' | 'particle' | 'adposition' | 'complement';
  morphs: string;
  gloss: string;
  /** written after a comma */
  comma?: boolean;
}

/** Words as text, with clitics written onto their neighbour (puellaque; in glosses girl=and). */
export function joinBuilt(lang: LanguageDoc, words: Pick<BuiltWord, 'wordId' | 'spelling' | 'ipa' | 'morphs' | 'gloss' | 'comma'>[], key: 'spelling' | 'ipa' | 'morphs' | 'gloss'): string {
  const mark = key === 'morphs' || key === 'gloss' ? '=' : '';
  let out = '';
  let glue = false;
  for (const w of words) {
    const c = lang.words.find((x) => x.id === w.wordId)?.clitic;
    if (c === 'before' && out) out += mark + w[key];
    else out += (out && !glue ? (w.comma && key === 'spelling' ? ', ' : ' ') : '') + w[key] + (c === 'after' ? mark : '');
    glue = c === 'after';
  }
  return out;
}

export interface BuiltClause {
  words: BuiltWord[];
  text: string;
  ipa: string;
  morphs: string;
  gloss: string;
  errors: string[];
}

function buildWord(lang: LanguageDoc, ctx: LemmaContext, w: Word, bundle: Bundle, role: BuiltWord['role'], errors?: string[], meaning?: number): BuiltWord {
  const b = completeBundle(lang, w, bundle);
  const f = inflect(lang, w, b, ctx);
  if (f.missing) errors?.push(`“${spell(w.lemma, lang.orthography)}” (${primaryGloss(w)}) has no ${bundleLabel(lang, b, 'name') || 'such'} form${f.gap ? `: ${f.gap}` : '.'}`);
  const tok = { text: spellWord(lang, w, f.ipa), trail: '', ipa: f.ipa, readings: [], unknownChars: [] };
  const entry: FormEntry = { wordId: w.id, ipa: f.ipa, bundle: b, key: '', morphemes: f.morphemes };
  const gl = glossLines(lang, tok, entry, w, meaning !== undefined ? w.meanings[meaning]?.gloss : undefined);
  return { wordId: w.id, ipa: f.ipa, spelling: tok.text, bundle: b, role, morphs: gl.morphs, gloss: gl.gloss };
}

/** A form written out: "der Mann", with a capital where the word (or its part of speech) always has one. */
export function spellWord(lang: LanguageDoc, w: Word, ipa: string): string {
  const s = spell(ipa, lang.orthography);
  return (w.capital ?? posOf(lang, w)?.capital) && s ? s[0].toUpperCase() + s.slice(1) : s;
}

/** Words that agree with a noun copy its values for the categories they share. */
function agreeWith(lang: LanguageDoc, w: Word, head: Bundle, own?: Bundle): Bundle {
  const out: Bundle = { ...(own ?? {}) };
  for (const c of posCategories(lang, posOf(lang, w))) if (head[c.id]) out[c.id] = head[c.id];
  return out;
}

export function buildClauseOld(lang: LanguageDoc, spec: ClauseSpec): BuiltClause {
  const syn = resolveSyntax(lang);
  const ctx = sentenceContext(lang);
  const errors: string[] = [];
  const get = (id: ID) => {
    const w = ctx.byId.get(id);
    if (!w) errors.push(`No word with id ${id}`);
    return w;
  };

  const phrase = (p: PhraseSpec | undefined, role: ClauseRole | 'complement', marking?: Record<ID, ID>): { words: BuiltWord[]; bundle: Bundle } | null => {
    if (!p) return null;
    const w = get(p.wordId);
    if (!w) return null;
    const bundle = completeBundle(lang, w, { ...(p.bundle ?? {}), ...(marking ?? (role === 'complement' ? {} : syn.roleMarking[role]) ?? {}) });
    const head = buildWord(lang, ctx, w, bundle, role, errors);
    // "der alte Mann", "ein alter Mann", "alter Wein": the ending an article (or none) asks of the adjectives
    // ("dieser", "mein": a pronoun before the noun counts as its article, with its own setting or none)
    const art = (p.modifiers ?? []).map((m) => ctx.byId.get(m.wordId)).find((x) => isArticle(syn, x) || (!!x && !x.participleOf && pronounPos(lang).some((pp) => pp.id === x.posId)));
    const adjAfter = (art ? art.adjectiveAfter : syn.adjectiveNoArticle) ?? {};
    const mods = (ptcp: boolean) =>
      (p.modifiers ?? []).flatMap((m) => {
        const mw = get(m.wordId);
        if (!mw || !!mw.participleOf !== ptcp) return [];
        const ownCats = new Set(posCategories(lang, posOf(lang, mw)).map((c) => c.id));
        const after = !isArticle(syn, mw) && wordKind(syn, mw) === 'adjective' ? Object.fromEntries(Object.entries(adjAfter).filter(([c]) => ownCats.has(c))) : {};
        const pw = buildWord(lang, ctx, mw, { ...after, ...agreeWith(lang, mw, bundle, m.bundle) }, 'modifier', errors);
        // "praising the boy", "praised by the boy": the participle's own object or doer, on the side its verb would have it
        const extra: BuiltWord[] = [];
        if (m.object) extra.push(...(phrase(m.object, 'complement', syn.roleMarking.object ?? {})?.words ?? []));
        for (const x of m.places ?? []) {
          const aw = x.wordId ? get(x.wordId) : undefined;
          const gc = aw ? governedCases(aw) : [];
          const np = phrase(x.noun, 'complement', (aw ? (gc.find((c) => c.i === x.meaning) ?? gc[0])?.bundle : x.case) ?? {});
          const adp = aw ? [buildWord(lang, ctx, aw, {}, 'adposition', errors, x.meaning)] : [];
          if (np) extra.push(...(syn.adposition === 'post' ? [...np.words, ...adp] : [...adp, ...np.words]));
        }
        if (m.agent) {
          const ag = passiveAgent(lang, syn);
          if (ag?.wordId) {
            const aw = get(ag.wordId);
            const np = phrase(m.agent, 'complement', {});
            if (aw && np) {
              const adp = buildWord(lang, ctx, aw, {}, 'adposition', errors);
              extra.push(...(syn.adposition === 'post' ? [...np.words, adp] : [adp, ...np.words]));
            }
          } else extra.push(...(phrase(m.agent, 'complement', ag?.case ?? syn.roleMarking.instrument ?? {})?.words ?? []));
        }
        const jw = m.joinId ? get(m.joinId) : undefined;
        const joinW = jw ? [buildWord(lang, ctx, jw, {}, 'particle', errors)] : [];
        return vFinalOrder(spec, syn) ? [...joinW, ...extra, pw] : [...joinW, pw, ...extra];
      });
    // "by praising the boy": a gerund's own object
    const own = p.object && w.participleOf ? (phrase(p.object, 'complement', syn.roleMarking.object ?? {})?.words ?? []) : [];
    const poss = p.possessor ? phrase(p.possessor, 'possessor') : null;
    const adjSide = spec.adjective ?? syn.adjective;
    const ptcpSide = spec.participle ?? syn.participle ?? adjSide;
    // an article comes first in its phrase, whichever side adjectives go ("der alte Mann", "el niño bueno")
    const allMods = mods(false);
    // ("dieser alte Mann", "mein guter Freund": with adjectives before the noun, a pronoun describing it comes first too)
    const artWords = allMods.filter((x) => isArticle(syn, ctx.byId.get(x.wordId)) || (adjSide === 'before' && x.role === 'modifier' && pronounPos(lang).some((pp) => pp.id === ctx.byId.get(x.wordId)?.posId) && !ctx.byId.get(x.wordId)?.participleOf));
    const adjWords = allMods.filter((x) => !artWords.includes(x));
    let words = adjSide === 'before' ? [...artWords, ...adjWords, head] : [...artWords, head, ...adjWords];
    words = ptcpSide === 'before' ? [...mods(true), ...words] : [...words, ...mods(true)];
    if (own.length) words = vFinalOrder(spec, syn) ? [...own, ...words] : [...words, ...own];
    if (poss) words = (spec.genitive ?? syn.genitive) === 'before' ? [...poss.words, ...words] : [...words, ...poss.words];
    const other = p.beside ? phrase({ ...p.beside, bundle: { ...bundle, ...(p.beside.bundle ?? {}) } }, role, marking)?.words : undefined;
    if (other?.length && p.beside!.bare) words = [...words, ...other];
    else if (other?.length) {
      const comma = (ws: BuiltWord[]) => ws.map((x, k) => (k === ws.length - 1 ? { ...x, spelling: `${x.spelling},` } : x));
      words = [...comma(words), ...comma(other)];
    }
    // "the boy and the man": the others in the same case, joined by the language's "and"
    if (p.and?.length) {
      const join = p.join ?? 'and';
      const conjPos = new Set(lang.grammar.partsOfSpeech.filter((x) => /conj|particle/i.test(x.name)).map((x) => x.id));
      const pool = [...syn.connectorWordIds.map((id) => ctx.byId.get(id)), ...lang.words.filter((w) => conjPos.has(w.posId))].filter((x): x is Word => !!x);
      const byGloss = (g: string) => pool.find((x) => x.meanings.some((m) => m.gloss.trim().toLowerCase() === g));
      // no word for "or": joined by "and" (and "or" is listed as missing)
      const andW = byGloss(join) ?? byGloss('and');
      if (!andW) errors.push(`No word for “${join}” among the words that join clauses`);
      // "neither … nor": a word for "neither" (or the "nor" word again) before the first; "not … but": "not" before the first
      const opener = join === 'nor' ? (byGloss('neither') ?? andW) : join === 'but' && p.notFirst && syn.negation?.particleWordId ? ctx.byId.get(syn.negation.particleWordId) : join === 'or' && p.eitherFirst ? (byGloss('either') ?? andW) : join === 'and' && p.bothFirst ? (byGloss('both') ?? andW) : undefined;
      if (opener) words = [buildWord(lang, ctx, opener, {}, 'particle', errors), ...words];
      for (const o of p.and) {
        const ow = phrase({ ...o, bundle: { ...(o.bundle ?? {}) } }, role, marking);
        if (!ow) continue;
        if (!andW) continue;
        else if (andW.clitic === 'before') {
          const last = buildWord(lang, ctx, andW, {}, 'particle', errors);
          ow.words[0] = { ...ow.words[0], spelling: ow.words[0].spelling + last.spelling, ipa: ow.words[0].ipa + last.ipa, gloss: ow.words[0].gloss + '=' + last.gloss };
        } else words = [...words, buildWord(lang, ctx, andW, {}, 'particle', errors)];
        words = [...words, ...ow.words];
      }
    }
    return { words, bundle };
  };

  const mood = spec.mood ?? 'statement';
  const subj = mood === 'command' && syn.command?.dropSubject !== false ? null : phrase(spec.subject, 'subject');
  // a verb that takes its object (or recipient) in another case: "utor gladio" (I use the sword), "credo amico"
  const vFrame = ctx.byId.get(spec.verb.wordId)?.caseFrame;
  const obj = phrase(spec.object, 'object', vFrame?.object && Object.keys(vFrame.object).length ? vFrame.object : undefined);
  const ind = phrase(spec.indirect, 'indirect', vFrame?.indirect && Object.keys(vFrame.indirect).length ? vFrame.indirect : undefined);
  const loc = phrase(spec.location, 'location');
  const ins = phrase(spec.instrument, 'instrument');
  // Prepositional phrases: the noun takes the case of the chosen meaning.
  const ppWords = (list: ClauseSpec['adpositional']) => (list ?? []).flatMap((pp) => {
    const jw = pp.join ? get(pp.join) : undefined;
    const joinW = jw ? [buildWord(lang, ctx, jw, {}, 'particle', errors)] : [];
    if (!pp.wordId) return [...joinW, ...(phrase(pp.noun, 'complement', pp.case ?? {})?.words ?? [])];
    const aw = get(pp.wordId);
    if (!aw) return [];
    const cases = governedCases(aw);
    const m = cases.find((c) => c.i === pp.meaning) ?? cases[0];
    // (a gerund with a word that asks for no case: as an object, so it isn't left without a form)
    const gerund = ctx.byId.get(pp.noun.wordId);
    const np = phrase(pp.noun, 'complement', m?.bundle ?? (gerund?.participleOf && participleDef(lang, gerund)?.kind === 'gerund' ? syn.roleMarking.object : undefined) ?? {});
    const a = buildWord(lang, ctx, aw, {}, 'adposition', errors, m?.i ?? pp.meaning);
    if (!np) return [...joinW, a];
    const all = [...joinW, ...(syn.adposition === 'post' ? [...np.words, a] : [a, ...np.words])];
    return pp.comma ? [{ ...all[0], comma: true }, ...all.slice(1)] : all;
  });
  const pps = ppWords(spec.adpositional);
  const oblWords = (list: ClauseSpec['obliques']) => (list ?? []).flatMap((o) => phrase(o.noun, 'complement', o.case)?.words ?? []);
  const obls = oblWords(spec.obliques);

  const vw = get(spec.verb.wordId);
  let verbWords: BuiltWord[] = [];
  if (vw) {
    let vb: Bundle = { ...(spec.verb.bundle ?? {}) };
    for (const cat of syn.verbAgreesWith) {
      const v = subj?.bundle[cat] ?? (subj ? syn.nounAgreement[cat] : undefined);
      if (v) vb[cat] = v;
    }
    // "the boy and the girl run": two subjects make a plural verb
    // "the boy or the girl sings": or / nor / but agree with the nearest, which is in its own number
    if (spec.subject?.and?.length && (spec.subject.join ?? 'and') !== 'and') {
      const last = spec.subject.and[spec.subject.and.length - 1];
      const lw = ctx.byId.get(last.wordId);
      if (lw) for (const cat of syn.verbAgreesWith) { const x = last.bundle?.[cat] ?? syn.nounAgreement[cat]; if (x) vb[cat] = x; }
    } else if (spec.subject?.and?.length)
      for (const cat of syn.verbAgreesWith) {
        const pl = lang.grammar.categories.find((c) => c.id === cat)?.values.find((v) => v.abbr.toUpperCase() === 'PL' || /^plural/i.test(v.name));
        if (pl) vb[cat] = pl.id;
      }
    if (mood === 'command') vb = { ...vb, ...(syn.command?.verbBundle ?? {}) };
    if (mood === 'question') vb = { ...vb, ...(syn.question?.verbBundle ?? {}) };
    if (spec.negative) vb = { ...vb, ...(syn.negation?.verbBundle ?? {}) };
    // a form made with a helper ("amata est"): the participle agrees with the subject, then the helper
    const hdef = helperFormFor(lang, vw, completeBundle(lang, vw, vb));
    const hc = hdef && helperCell(lang, vw, hdef, completeBundle(lang, vw, vb), ctx, subj ? { ...fixedValues(lang, get(spec.subject!.wordId)!, ctx), ...subj.bundle } : {});
    if (hc) {
      const pw = ctx.byId.get(hc.participle.wordId)!;
      const hw = ctx.byId.get(hc.helper.wordId)!;
      // the helper first where the verb comes before its object ("has seen", "wird sehen"), last where it comes after ("amata est")
      const ord0 = spec.order ?? (syn.wordOrder === 'free' ? 'SOV' : syn.wordOrder);
      const helperFirst = !!syn.verbSecond || ord0.indexOf('V') < ord0.indexOf('O');
      const pwB = buildWord(lang, ctx, pw, hc.participle.bundle, 'verb', errors);
      const hwB = buildWord(lang, ctx, hw, hc.helper.bundle, 'verb', errors);
      verbWords = helperFirst ? [hwB, pwB] : [pwB, hwB];
    } else verbWords = [buildWord(lang, ctx, vw, vb, 'verb', errors)];
    // "to be" left out ("tiri peni" = the boy is good): in a statement with something said of the subject
    const drop = syn.copulaDrop ?? 'never';
    if (drop !== 'never' && isCopula(vw) && (spec.predicate || spec.adverbs?.length || spec.adpositional?.length) && !spec.object && !spec.negative && mood === 'statement' && !spec.existential && (drop === 'always' || !bundleWants(lang, vb, ['past', 'future', 'perfect', 'imperative', 'subjunctive', 'infinitive']))) verbWords = [];
    // "does not run", "Does the boy see …?": a language that turns questions round and has a verb for "do" says "not" and
    // questions with it, the verb itself in its infinitive (not "to be", a helper form or a modal)
    const doW = syn.doSupport === 'none' ? undefined : (syn.doSupport ? ctx.byId.get(syn.doSupport) : syn.question?.invert ? lang.words.find((w) => wordKind(syn, w) === 'verb' && w.meanings.some((m) => /^(to )?do$/i.test(m.gloss.trim()))) : undefined);
    const infB0 = infinitiveBundle(lang, syn);
    if (doW && infB0 && !hc && verbWords.length === 1 && !isCopula(vw) && vw.id !== doW.id && !vw.complement && (spec.negative || (mood === 'question' && syn.question?.invert)) && mood !== 'command') {
      // the plain infinitive ("did not see"): the tense is the helper's, so the infinitive's own first form when it has no other
      let ib = reduceBundle(posOf(lang, vw), { ...vb, ...infB0 });
      if (inflect(lang, vw, ib, ctx).missing) ib = completeBundle(lang, vw, { ...infB0 });
      verbWords = [buildWord(lang, ctx, doW, vb, 'verb', errors), buildWord(lang, ctx, vw, ib, 'verb', errors)];
    }
    // commands and wishes take their own word for "not" when the language has one (Latin nē)
    // a condition says "not" as a statement does, even in the subjunctive ("if the boy did not come")
    const commandish = !spec.plainNot && (mood === 'command' || bundleWants(lang, vb, ['imperative', 'subjunctive']));
    const useCommand = commandish && !!syn.negation?.commandWordId;
    const negId = useCommand ? syn.negation!.commandWordId : syn.negation?.particleWordId;
    const neg = spec.negative && negId ? get(negId) : undefined;
    if (neg) {
      const nw = buildWord(lang, ctx, neg, {}, 'particle', errors);
      const pos = useCommand ? (syn.negation?.commandPosition ?? syn.negation?.position) : syn.negation?.position;
      // with a helper first ("does not run"), "not" after the helper
      verbWords = pos === 'after-verb' ? (verbWords.length === 2 && doW && verbWords[0].wordId === doW.id ? [verbWords[0], nw, verbWords[1]] : [...verbWords, nw]) : [nw, ...verbWords];
    }
  }
  for (const id of spec.preVerb ?? []) {
    const w = get(id);
    if (w) verbWords = [buildWord(lang, ctx, w, {}, 'particle', errors), ...verbWords];
  }
  for (const id of spec.postVerb ?? []) {
    const w = get(id);
    if (w) verbWords = [...verbWords, buildWord(lang, ctx, w, {}, 'particle', errors)];
  }
  const advs = (spec.adverbs ?? []).flatMap((a, k) => {
    const w = get(a.wordId);
    // "kost es mol": the joining word before the last of the adverbs
    const jw = spec.adverbJoin && k > 0 && k === (spec.adverbs ?? []).length - 1 ? get(spec.adverbJoin) : undefined;
    return w ? [...(jw ? [buildWord(lang, ctx, jw, {}, 'particle', errors)] : []), buildWord(lang, ctx, w, a.bundle ?? {}, 'adverb', errors)] : [];
  });

  // "dulae pene rin" (house good is): the predicate agrees with the subject and stands next to the verb
  let predWords: BuiltWord[] = [];
  // (with the subject left out, or an infinitive, still agreeing: "bona est" = she is good, "canere bonum est")
  const left = !subj && spec.agrees ? phrase(spec.agrees, 'subject') : null;
  const neuter = spec.infinitiveSubject ? Object.fromEntries(lang.grammar.categories.flatMap((c) => c.values.filter((v) => genderOf(c, v.id) === 'n').slice(0, 1).map((v) => [c.id, v.id]))) : {};
  const subjBundle: Bundle = subj ? { ...fixedValues(lang, get(spec.subject!.wordId)!, ctx), ...subj.bundle } : left ? { ...fixedValues(lang, get(spec.agrees!.wordId)!, ctx), ...left.bundle } : neuter;
  /** "good", "good and old", agreeing with what it's said of */
  const adjectives = (p: PhraseSpec, of: Bundle, role: BuiltWord['role']): BuiltWord[] => [p, ...(p.and ?? [])].flatMap((x, k) => {
    const w = get(x.wordId);
    if (!w) return [];
    const jid = k ? x.joinId : undefined;
    const jw = jid ? get(jid) : undefined;
    const own = buildWord(lang, ctx, w, agreeWith(lang, w, of, x.bundle), role, errors);
    if (!jw) return [own];
    const j = buildWord(lang, ctx, jw, {}, 'particle', errors);
    return jw.clitic === 'before' ? [{ ...own, spelling: own.spelling + j.spelling, ipa: own.ipa + j.ipa, gloss: own.gloss + '=' + j.gloss }] : [j, own];
  });
  if (spec.predicate) {
    const pw = get(spec.predicate.wordId);
    if (pw && wordKind(syn, pw) === 'noun') predWords = phrase(spec.predicate, 'subject')?.words ?? [];
    else if (pw) predWords = adjectives(spec.predicate, subjBundle, 'modifier');
  }
  // "than the girl": a word for "than" on the adposition side of the noun, or a case. After its noun it stands before the
  // noun's owner ("murae yer tolarup" = than the wall of the city)
  const thanWords = (p: PhraseSpec | undefined): BuiltWord[] => {
    const cmp = syn.comparison;
    if (!p || !cmp) return [];
    const kase = cmp.case && Object.keys(cmp.case).length ? cmp.case : p.bundle && matches(p.bundle, syn.roleMarking.object) ? syn.roleMarking.object! : syn.roleMarking.subject ?? {};
    const np = phrase(p, 'complement', kase);
    const tw = cmp.marking === 'word' && cmp.wordId ? get(cmp.wordId) : undefined;
    const thanW = tw ? [buildWord(lang, ctx, tw, {}, 'particle', errors)] : [];
    if (!np) return [];
    if (syn.adposition !== 'post') return [...thanW, ...np.words];
    const own = thanW.length && p.possessor && !p.and?.length && (spec.genitive ?? syn.genitive) === 'after' ? (phrase({ ...p, possessor: undefined }, 'complement', kase)?.words.length ?? np.words.length) : np.words.length;
    return [...np.words.slice(0, own), ...thanW, ...np.words.slice(own)];
  };
  predWords = [...predWords, ...thanWords(spec.comparison)];
  const order = spec.order ?? (syn.wordOrder === 'free' ? 'SOV' : syn.wordOrder);
  const vFinal = order.endsWith('V');
  // Obliques and adverbs sit next to the verb: before it in verb-final languages, after it otherwise.
  // obliques sit before the verb when it's last; otherwise after the verb and its object ("sees the girl with a stick",
  // VSO "is seen the girl by the boy"), except "there is" ("rit domeb kor": be, where, who)
  const obliqueWords = [...(loc?.words ?? []), ...(ins?.words ?? []), ...pps, ...obls];
  const verbGroup = spec.existential ? [...verbWords, ...predWords, ...advs, ...obliqueWords] : vFinal ? [...obliqueWords, ...advs, ...predWords, ...verbWords] : [...verbWords, ...predWords, ...advs];
  // the infinitive and its own subject and object, together in the object's place
  let infWords: BuiltWord[] = [];
  let subjWords = subj?.words ?? [];
  if (spec.infinitive || spec.infinitiveSubject) {
    // (one hanging on another, and the halves of "said that … and …", each with its own phrases)
    // ("says that he wants to be a king": the king is said of "he", so he takes that one's case)
    const infPhrase = (x: InfinitiveSpec, host: Word | undefined, of?: { sc: Bundle; bundle: Bundle }): BuiltWord[] => {
      const iv = get(x.verb.wordId);
      const comp = host?.complement;
      const sc = comp?.subjectCase && Object.keys(comp.subjectCase).length ? comp.subjectCase : syn.roleMarking.object ?? {};
      const is = x.subject ? phrase(x.subject, 'complement', sc) : null;
      const io = x.object ? phrase(x.object, 'complement', (iv?.caseFrame?.object && Object.keys(iv.caseFrame.object).length ? iv.caseFrame.object : syn.roleMarking.object) ?? {}) : null;
      const ii = x.indirect ? phrase(x.indirect, 'complement', (iv?.caseFrame?.indirect && Object.keys(iv.caseFrame.indirect).length ? iv.caseFrame.indirect : syn.roleMarking.indirect) ?? {}) : null;
      const ivw = iv ? [buildWord(lang, ctx, iv, x.verb.bundle ?? {}, 'complement', errors)] : [];
      // "kor is gerre le dikt" (says that he does not run): the infinitive's own "not", on its side of it
      const notW = x.negative && syn.negation?.particleWordId ? get(syn.negation.particleWordId) : undefined;
      if (notW && ivw.length) ivw.splice(syn.negation!.position === 'after-verb' ? 1 : 0, 0, buildWord(lang, ctx, notW, {}, 'particle', errors));
      // "filium bonum esse" (that the son is good): what's said of its subject agrees with it
      const own = is ? { sc, bundle: { ...fixedValues(lang, get(x.subject!.wordId)!, ctx), ...is.bundle } } : of;
      const ip = x.predicate;
      const ipw = ip ? get(ip.wordId) : undefined;
      const predW = [
        ...(ip && ipw ? (wordKind(syn, ipw) === 'noun' ? (phrase(ip, 'complement', own ? own.sc : (syn.roleMarking.subject ?? {}))?.words ?? []) : adjectives(ip, own ? own.bundle : subjBundle, 'modifier')) : []),
        ...thanWords(x.comparison),
      ];
      const more = [...ppWords(x.adpositional), ...oblWords(x.obliques), ...(x.adverbs ?? []).flatMap((a) => { const w = get(a.wordId); return w ? [buildWord(lang, ctx, w, a.bundle ?? {}, 'adverb', errors)] : []; })];
      const inner = x.infinitive ? infPhrase(x.infinitive, iv ?? undefined, own) : [];
      const half = vFinalOrder(spec, syn)
        ? [...(is?.words ?? []), ...(ii?.words ?? []), ...(io?.words ?? []), ...more, ...predW, ...inner, ...ivw]
        : [...(is?.words ?? []), ...ivw, ...predW, ...(ii?.words ?? []), ...(io?.words ?? []), ...inner, ...more];
      return [...half, ...(x.and ?? []).flatMap((a) => {
        const jw = a.wordId ? get(a.wordId) : undefined;
        const next = infPhrase(a.infinitive, host, of);
        if (!a.wordId && next.length) return [{ ...next[0], comma: true }, ...next.slice(1)];
        if (!jw || !next.length) return next;
        const j = buildWord(lang, ctx, jw, {}, 'particle', errors);
        // "-que": written onto the first word of its half
        if (jw.clitic === 'before') return [{ ...next[0], spelling: next[0].spelling + j.spelling, ipa: next[0].ipa + j.ipa, gloss: next[0].gloss + '=' + j.gloss }, ...next.slice(1)];
        return [j, ...next];
      })];
    };
    if (spec.infinitive) infWords = infPhrase(spec.infinitive, vw ?? undefined);
    if (spec.infinitiveSubject) subjWords = infPhrase(spec.infinitiveSubject, undefined);
  }
  const ocw = spec.objectComplement ? get(spec.objectComplement.wordId) : undefined;
  const objCompl = !spec.objectComplement || !ocw ? [] : obj && wordKind(syn, ocw) !== 'noun' ? adjectives(spec.objectComplement, { ...fixedValues(lang, get(spec.object!.wordId)!, ctx), ...obj.bundle }, 'modifier') : (phrase(spec.objectComplement, 'object')?.words ?? []);
  const objGroup = [...(ind?.words ?? []), ...(obj?.words ?? []), ...objCompl, ...infWords];
  const parts: Record<string, BuiltWord[]> = { S: subjWords, O: objGroup, V: verbGroup };
  let words = spec.existential ? [...parts.V, ...parts.S, ...parts.O] : order.split('').flatMap((k) => parts[k]);
  // "There is a boy …": the language's word for "there" first
  const thereW = spec.existential && syn.thereWordId ? get(syn.thereWordId) : undefined;
  if (thereW) words = [buildWord(lang, ctx, thereW, {}, 'particle', errors), ...words];
  if (!vFinal && !spec.existential) words = [...words, ...obliqueWords];

  // verb second: the verb that carries person second in its clause, the rest of the verb at the end ("Der Junge hat das
  // Buch gelesen", "Heute sieht der Junge die Frau"); after a joining word like "dass", "weil" all of it at the end
  if (syn.verbSecond && verbWords.length && mood !== 'command') {
    const verbSet = new Set(verbWords);
    const verbOnly = verbWords.filter((x) => x.role === 'verb');
    const finite = verbOnly[0];
    const rest = verbWords.filter((x) => x !== finite && x.role === 'verb');
    const others = words.filter((x) => !verbSet.has(x) || (x.role !== 'verb' && x !== finite));
    const finiteGroup = verbWords.filter((x) => x === finite || x.role !== 'verb');
    if (spec.subordinate) words = [...others.filter((x) => !finiteGroup.includes(x)), ...rest, ...finiteGroup];
    else {
      let body = others.filter((x) => !finiteGroup.includes(x));
      // "Heute sieht der Junge …": an adverb put first in the English stays first
      const fa = spec.frontAdverb ? body.find((x) => x.wordId === spec.frontAdverb && x.role === 'adverb') : undefined;
      if (fa) body = [fa, ...body.filter((x) => x !== fa)];
      // after a clause of its own ("Wenn der König kommt, laufen die Kinder") that clause is first, so the verb starts this one
      const firstLen = spec.afterSubordinate ? 0 : fa ? 1 : subj && body[0] === subj.words[0] ? subj.words.length : 1;
      words = [...body.slice(0, firstLen), ...finiteGroup, ...body.slice(firstLen), ...rest];
    }
  }
  // "Leste kor gert, leste mater kakt" (neither the boy runs nor the mother sings): the pair word first
  if (spec.clauseFirst) {
    const cw = get(spec.clauseFirst);
    if (cw) words.unshift(buildWord(lang, ctx, cw, {}, 'particle', errors));
  }
  // "Kor leste materm put leste paterm lart" (the boy neither sees the mother nor praises the father): the pair word
  // before all that's said of the subject
  if (spec.pairWord) {
    const pw = get(spec.pairWord);
    if (pw) {
      const at = subj ? words.indexOf(subj.words[subj.words.length - 1]) + 1 : 0;
      words.splice(at, 0, buildWord(lang, ctx, pw, {}, 'particle', errors));
    }
  }
  // "Does the boy see the girl?": a question turns round: the first verb word before the subject
  if (mood === 'question' && syn.question?.invert && subj && verbWords.length) {
    const first = verbWords[0];
    const si = words.indexOf(subj.words[0]);
    const fi = words.indexOf(first);
    if (si >= 0 && fi > si) {
      words.splice(fi, 1);
      words.splice(si, 0, first);
    }
  }
  if (mood === 'question' && syn.question?.particleWordId) {
    const q = get(syn.question.particleWordId);
    if (q) {
      const qw = buildWord(lang, ctx, q, {}, 'particle', errors);
      // A question clitic (-ne) goes on the first word.
      words = q.clitic === 'before' ? [...words.slice(0, 1), qw, ...words.slice(1)] : syn.question.position === 'start' ? [qw, ...words] : [...words, qw];
    }
  }

  // sound changes at the start of a word, set off by the word before ("y ferch" from merch)
  if (lang.grammar.initialChanges?.length)
    for (let k = 1; k < words.length; k++) {
      const changed = initialChangeFor(lang, words[k - 1], { ...words[k], posId: ctx.byId.get(words[k].wordId)?.posId });
      if (changed) words[k] = { ...words[k], ipa: changed, spelling: spell(changed, lang.orthography) };
    }
  // absolute phrases go first, each set off by a comma
  const absPhrases = (spec.absolutes ?? []).flatMap((a) => {
    const np = phrase(a.noun, 'complement', a.case);
    return np ? [np.words] : [];
  });
  if (spec.participial) {
    const one = (pt: ParticipialSpec): BuiltWord[] => {
      const head = phrase(pt.agrees, 'subject');
      const pw = get(pt.wordId);
      if (!head || !pw) return [];
      const ptcp = buildWord(lang, ctx, pw, agreeWith(lang, pw, { ...fixedValues(lang, get(pt.agrees.wordId)!, ctx), ...head.bundle }), 'modifier', errors);
      const with_ = [...(pt.object ? (phrase(pt.object, 'complement', syn.roleMarking.object ?? {})?.words ?? []) : []), ...ppWords(pt.adpositional), ...oblWords(pt.obliques), ...(pt.adverbs ?? []).flatMap((a) => { const w = get(a.wordId); return w ? [buildWord(lang, ctx, w, a.bundle ?? {}, 'adverb', errors)] : []; })];
      const words = vFinalOrder(spec, syn) ? [...with_, ptcp] : [ptcp, ...with_];
      const jw = pt.more && pt.joinId ? get(pt.joinId) : undefined;
      return jw ? [...words, buildWord(lang, ctx, jw, {}, 'particle', errors), ...one(pt.more!)] : words;
    };
    const ws = one(spec.participial);
    if (ws.length) absPhrases.push(ws);
  }
  const join = (k: 'spelling' | 'ipa' | 'morphs' | 'gloss', sep: string) => [...absPhrases.map((ws) => joinBuilt(lang, ws, k)), joinBuilt(lang, words, k)].filter(Boolean).join(sep);
  const text = join('spelling', ', ');
  return {
    words: [...absPhrases.flat(), ...words],
    text: text ? text[0].toUpperCase() + text.slice(1) + (mood === 'question' ? '?' : mood === 'command' ? '!' : '.') : '',
    ipa: join('ipa', ' '),
    morphs: join('morphs', ' '),
    gloss: join('gloss', ' '),
    errors,
  };
}

// ------------------------------------------------------------------- check

export interface SentenceIssue {
  /** error: wrong; warning: probably wrong; note: allowed but unusual (a soft order preference) */
  severity: 'error' | 'warning' | 'note';
  /** index into tokens, or -1 for the whole sentence */
  token: number;
  message: string;
  /** a corrected spelling for that token, when there is one */
  suggestion?: string;
  /** what sort of problem: an unknown word (like a spelling mistake), word order, grammar or meaning */
  kind?: IssueKind;
  /** a meaning flag the author can accept or confirm; the choice sticks for this word pair */
  meaning?: { key: string; verbId: ID; nounId: ID; role: MeaningRole; marked?: 'wrong' };
}

export type TokenRole = ClauseRole | 'verb' | 'modifier' | 'adposition' | 'complement' | 'joiner' | 'standard' | 'absolute' | 'auxiliary' | 'agent';
export type IssueKind = 'unknown-word' | 'order' | 'grammar' | 'meaning' | 'english';

export interface CheckedToken {
  text: string;
  wordId?: ID;
  kind?: WordKind;
  role?: TokenRole;
  morphs?: string;
  gloss?: string;
  /** the grammatical features of the chosen reading */
  bundle?: Bundle;
  /** readings the word could have; the chosen one is first */
  readings: number;
  /** which of the word's readings (in the order `glossText` gives them) is the chosen one */
  reading?: number;
  /** which of its form's English meanings is picked ("for" of "to; for"), when not the first: pick with choices[−(token+1)] = reading + 1000 × this */
  sense?: number;
  /** a clitic split off the word before or after it */
  clitic?: 'before' | 'after';
  /** a verb left out and taken from the clause beside it ("puella in silvam"): the token it repeats. Its own text is empty. */
  repeats?: number;
  /** other forms that fit the sentence just as well ("esd" = me, you or it); pick one with choices[−(token+1)] = reading */
  alternatives?: { wordId: ID; bundle: Bundle; label: string; reading: number }[];
}

/** "this word depends on that one": an adjective on its noun, a genitive on its owner, an argument on its verb. */
export interface ParseLink {
  from: number;
  to: number;
  type: ClauseRole | 'modifier' | 'adposition' | 'clause' | 'comparison' | 'complement' | 'relative' | 'and' | 'oblique' | 'absolute' | 'auxiliary' | 'agent' | 'time' | 'beside' | 'headless';
  /** an argument shared with the clause before ("wrote the paper and submitted [it]") */
  shared?: boolean;
  /** "and": the joining word, when it stands after this noun instead of between the two ("kor mater es") */
  joinTok?: number;
}

/** A clause that can be read in more than one way, with the reading in use. */
export interface Ambiguity {
  clause: number;
  options: { summary: string }[];
  chosen: number;
}

/** A clause's readings that come close, the best first: which words, in which forms, doing what. */
export interface NearReadings {
  clause: number;
  chosen: number;
  list: { shape: string; score: number; words: { tok: number; wordId: ID; bundle: Bundle; role?: TokenRole }[] }[];
}
/** how much worse than the best a reading may be to be kept (one warning), and how many are kept */
const NEAR = 1;
const NEAR_MANY = 8;

export interface CheckResult {
  ok: boolean;
  tokens: CheckedToken[];
  issues: SentenceIssue[];
  gloss: string;
  links: ParseLink[];
  ambiguities: Ambiguity[];
  /** How the sentence splits into clauses: their tokens, the joining word, relative or question clauses and the clause they hang on. */
  clauses: CheckedClause[];
  /** clauses that can nearly as well be read another way: what the paragraph says may choose (context.ts) */
  near?: NearReadings[];
  /** the sentence ends in "?" (outside any quotation) */
  question?: boolean;
  /** the sentence ends in "!" (outside any quotation) */
  exclaim?: boolean;
  /** the text ends in ".", "!" or "?": a whole sentence, not a title or a phrase */
  ended?: boolean;
}

export interface CheckedClause {
  toks: number[];
  /** a participle with what it takes, set off by commas ("Seeing the girl, the boy …"): among `toks` too */
  phrase?: number[];
  joiner?: number;
  /** the "but" of "but when the king comes, …": a joining word right before this clause's own one */
  lead?: number;
  /** "non ut pugnet": the "not" before the joining word */
  notJoin?: number;
  /** commas between phrases of one list ("through the river, through the forest and to the house"): the word before each */
  commas?: number[];
  kind?: 'relative' | 'question' | 'absolute' | 'quote';
  /** a quotation's marks as typed, and the punctuation inside them */
  marks?: { open: string; close: string; punct: string };
  /** inside a quotation, the mark that ends this sentence of it when another follows ("?") */
  end?: string;
  /** a colon after it */
  colon?: true;
  /** which quotation (clauses of one quotation share it: “The girl runs, but the boy walks”) */
  span?: number;
  /** the relative pronoun or question word */
  head?: number;
  /** index (in `clauses`) of the clause it belongs to */
  parent?: number;
}

/** A value's person and number, by its name or abbreviation (3, PL, 3SG…). */
export function numberPerson(c: Category, valueId: ID): { plural?: boolean; person?: 1 | 2 | 3 } {
  const v = c.values.find((x) => x.id === valueId);
  if (!v) return {};
  const a = v.abbr.toUpperCase();
  const n = v.name.toLowerCase();
  const out: { plural?: boolean; person?: 1 | 2 | 3 } = {};
  if (a === 'PL' || n.startsWith('plural')) out.plural = true;
  if (a === 'SG' || n.startsWith('singular')) out.plural = false;
  if (/^[123]$/.test(a) || /^(first|second|third|1st|2nd|3rd)/.test(n)) out.person = (a === '1' || /^(first|1st)/.test(n) ? 1 : a === '2' || /^(second|2nd)/.test(n) ? 2 : 3) as 1 | 2 | 3;
  if (/^[123](SG|PL)$/.test(a)) {
    out.person = Number(a[0]) as 1 | 2 | 3;
    out.plural = a.endsWith('PL');
  }
  return out;
}

type Choice = { tok: number; entry: FormEntry; word: Word; kind: WordKind; bundle: Bundle };

const vFinalOrder = (spec: ClauseSpec, syn: ResolvedSyntax) => (spec.order ?? (syn.wordOrder === 'free' ? 'SOV' : syn.wordOrder)).endsWith('V');

// ------------------------------------------------- settings with defaults from the language's own grammar

/** A value of some category by its "In English" meaning (subjunctive, present, imperfect…), or by a test on it. */
function valueBy(lang: LanguageDoc, test: (c: Category, vid: ID) => boolean): Record<ID, ID> {
  for (const c of lang.grammar.categories) {
    const v = c.values.find((x) => test(c, x.id));
    if (v) return { [c.id]: v.id };
  }
  return {};
}
const byMeaning = (lang: LanguageDoc, m: string) => valueBy(lang, (c, v) => valueMeans(c, v) === m);
const personValue = (lang: LanguageDoc, n: 1 | 2 | 3) => valueBy(lang, (c, v) => { const x = c.values.find((y) => y.id === v)!; return x.abbr === String(n) || new RegExp(`^${['first', 'second', 'third'][n - 1]}|^${n}(st|nd|rd)`, 'i').test(x.name); });
const pluralValue = (lang: LanguageDoc) => valueBy(lang, (c, v) => { const x = c.values.find((y) => y.id === v)!; return x.abbr.toUpperCase() === 'PL' || /^plural/i.test(x.name); });

/** "There is …": "to be" first, unless the language's usual order already starts with the verb. */
export function existentialMode(syn: Syntax): 'beFirst' | 'none' {
  return syn.existential ?? (/^V/.test(syn.wordOrder) ? 'none' : 'beFirst');
}

/** How a passive's doer is marked: a word for "by", else the instrumental. */
export function passiveAgent(lang: LanguageDoc, syn: Syntax): { case?: Record<ID, ID>; wordId?: ID } | undefined {
  if (syn.passiveAgent && (syn.passiveAgent.wordId || Object.keys(syn.passiveAgent.case ?? {}).length)) return syn.passiveAgent;
  const by = lang.words.find((w) => w.meanings.some((m) => /^by$/i.test(m.gloss.trim())) && (lang.grammar.partsOfSpeech.find((p) => p.id === w.posId)?.name ?? '').match(/position|particle/i));
  if (by) return { wordId: by.id };
  if (syn.roleMarking.instrument && Object.keys(syn.roleMarking.instrument).length) return { case: syn.roleMarking.instrument };
  return undefined;
}

/** "Let's …": the verb form. Unset: the present subjunctive, 1st person plural. Undefined: the language has no such form. */
/** A word with this meaning, among the small words (particles, adverbs, conjunctions). */
function smallWordFor(lang: LanguageDoc, re: RegExp): Word | undefined {
  return lang.words.find((w) => !/^(noun|verb|adjective)$/i.test(lang.grammar.partsOfSpeech.find((p) => p.id === w.posId)?.name ?? '') && w.meanings.some((m) => re.test(m.gloss.trim())));
}

/** The word for "let's" (Russian давай), when the language makes "let's" with a word. */
export function hortativeWord(lang: LanguageDoc, syn: Syntax): Word | undefined {
  const id = syn.hortative?.wordId;
  if (id === 'none') return undefined;
  return id ? lang.words.find((w) => w.id === id) : smallWordFor(lang, /^(let's|let us)$/i);
}

/** The word for "would" (Russian бы), when the language says it with a word. */
export function wouldWord(lang: LanguageDoc, syn: Syntax): Word | undefined {
  const id = syn.unreal?.wordId;
  if (id === 'none') return undefined;
  return id ? lang.words.find((w) => w.id === id) : smallWordFor(lang, /^would$/i);
}

export function hortativeForm(lang: LanguageDoc, syn: Syntax): { bundle: Record<ID, ID>; needsExclaim: boolean; wordId?: ID } | undefined {
  if (syn.hortative?.off) return undefined;
  const hw = hortativeWord(lang, syn);
  const plainForm = { ...byMeaning(lang, 'present'), ...personValue(lang, 1), ...pluralValue(lang) };
  if (syn.hortative?.verbBundle && Object.keys(syn.hortative.verbBundle).length) return { bundle: syn.hortative.verbBundle, needsExclaim: syn.hortative.needsExclaim ?? true, ...(hw ? { wordId: hw.id } : {}) };
  // with a word for "let's", the verb is the plain 1st plural ("давай играем" / "давайте играть" by setting)
  if (hw) return { bundle: plainForm, needsExclaim: syn.hortative?.needsExclaim ?? false, wordId: hw.id };
  const sbj = byMeaning(lang, 'subjunctive');
  if (!Object.keys(sbj).length) return undefined;
  return { bundle: { ...sbj, ...plainForm }, needsExclaim: syn.hortative?.needsExclaim ?? true };
}

/** "If … came, … would …": the verb form of each half. Unset: the imperfect (else past) subjunctive in both. */
export function unrealForms(lang: LanguageDoc, syn: Syntax): { ifBundle: Record<ID, ID>; mainBundle: Record<ID, ID>; wordId?: ID } | undefined {
  if (syn.unreal?.off) return undefined;
  const ww = wouldWord(lang, syn);
  if (syn.unreal?.ifBundle || syn.unreal?.mainBundle) return { ifBundle: syn.unreal.ifBundle ?? {}, mainBundle: syn.unreal.mainBundle ?? syn.unreal.ifBundle ?? {}, ...(ww ? { wordId: ww.id } : {}) };
  // with a word for "would" (бы), the verb is the past in both halves
  if (ww && !Object.keys(byMeaning(lang, 'subjunctive')).length) {
    const past = byMeaning(lang, 'past');
    if (Object.keys(past).length) return { ifBundle: past, mainBundle: past, wordId: ww.id };
  }
  const sbj = byMeaning(lang, 'subjunctive');
  if (!Object.keys(sbj).length) return undefined;
  const t = Object.keys(byMeaning(lang, 'imperfect')).length ? byMeaning(lang, 'imperfect') : byMeaning(lang, 'past');
  if (!Object.keys(t).length) return undefined;
  return { ifBundle: { ...sbj, ...t }, mainBundle: { ...sbj, ...t } };
}

/**
 * "I would sing", with no "if", in a language with no conditional: the form its unreal "if" sentences use in the main half
 * (only a form that isn't also a plain statement's), or its word for "would". Undefined when it has neither.
 */
export function bareWould(lang: LanguageDoc, syn: Syntax): { bundle?: Record<ID, ID>; wordId?: ID } | undefined {
  const f = unrealForms(lang, syn);
  if (f?.wordId) return { bundle: f.mainBundle, wordId: f.wordId };
  const ww = wouldWord(lang, syn);
  if (ww && !syn.unreal?.off) return { wordId: ww.id };
  return f && bundleWants(lang, f.mainBundle, ['subjunctive', 'conditional']) ? { bundle: f.mainBundle } : undefined;
}

/** "I would have sung": the same form as "I would sing" in the pluperfect, for a language that has one. */
export function bareWouldHave(lang: LanguageDoc, syn: Syntax): Record<ID, ID> | undefined {
  const w = bareWould(lang, syn);
  const plup = byMeaning(lang, 'pluperfect');
  const [cat] = Object.keys(plup);
  return w?.bundle && !w.wordId && cat && cat in w.bundle ? { ...w.bundle, ...plup } : undefined;
}

/**
 * Whether the "not" at this token is an infinitive's own: right after it, or right before it, by the side the language
 * puts "not" on ("is gerre le dikt" = says that he does not run; "is gerre dikt le" = does not say).
 */
export function infinitiveNot(syn: Syntax, tok: number, isInfinitive: (tok: number) => boolean): boolean {
  return isInfinitive(syn.negation?.position === 'after-verb' ? tok - 1 : tok + 1);
}

/** Whether a verb form has a value meaning one of these (imperative, subjunctive…), by the values' "In English" meanings. */
export function bundleWants(lang: LanguageDoc, b: Bundle, means: string[]): boolean {
  return Object.entries(b).some(([cid, vid]) => {
    const c = lang.grammar.categories.find((x) => x.id === cid);
    const m = c && valueMeans(c, vid);
    return !!m && means.includes(m);
  });
}

/** "to be": a verb whose meaning is "be". */
export const isCopula = (w: Word) => w.meanings.some((m) => /^(to )?be$/i.test(m.gloss.trim()));

const LINK_SUBJECT = /^(to )?(become|remain|stay|seem|appear|be called|be named|be made|be elected|be chosen|be appointed|be considered|turn out|prove|grow|get)$/i;
const LINK_OBJECT = /^(to )?(make|call|name|elect|appoint|choose|consider|declare|create|deem|crown|proclaim|render|leave|keep)$/i;
/** Whether a verb says something of its subject ("remain": Marcus remains king) or its object ("make": made Marcus consul). */
export function linkingOf(w: Word): 'subject' | 'object' | undefined {
  if (w.linking) return w.linking === 'none' ? undefined : w.linking;
  if (w.meanings.some((m) => LINK_SUBJECT.test(m.gloss.trim()))) return 'subject';
  if (w.meanings.some((m) => LINK_OBJECT.test(m.gloss.trim()))) return 'object';
  return undefined;
}

/** Come, go, run, send: a verb of motion takes a bare infinitive for a purpose ("came to fight"), with no setting needed. */
const MOTION = /^(to )?(come|go|run|send)$/i;
export const isMotion = (w: Word) => !!w.motion || w.meanings.some((m) => MOTION.test(m.gloss.trim()));
/** A verb that takes a question: by its setting, or by meaning ("ask", "wonder") when it has none. */
export const takesQuestion = (w: Word) => (w.complement ? w.complement.type === 'question' : w.meanings.some((m) => /^(to )?(ask|wonder)$/i.test(m.gloss.trim())));

/** "why", "where", "how", "when" as words of their own, not one that joins clauses */
export const asksHow = (syn: ResolvedSyntax, w: Word) => !syn.connectorWordIds.includes(w.id) && !w.special && ['adverb', 'other', 'particle'].includes(wordKind(syn, w)) && w.meanings.some((m) => /^(why|where|how|when)$/i.test(m.gloss.trim()));

/** "says what he saw", "knows who the king is": a verb with a question word right beside it */
const KNOWS_WHAT = /^(to )?(say|tell|know|see|hear|understand|learn|remember|forget|show|explain|announce|report|find out|care|guess|ask|wonder)$/i;
export const knowsWhat = (w: Word) => takesQuestion(w) || (w.complement?.type !== 'infinitive' && w.meanings.some((m) => KNOWS_WHAT.test(m.gloss.trim())));

/** Deponent: passive forms that mean active (in every tense, or only in the listed ones). */
export function deponentIn(lang: LanguageDoc, w: Word, b: Bundle): boolean {
  const d = w.deponent;
  if (!d) return false;
  if (d === true) return true;
  return !!b[d.tense] && d.values.includes(b[d.tense]);
}

/** A participle (or gerundive) and the helper word read together as one verb. */
type HelperPair = { p: Choice; h: Choice; verb: Choice; obligation: boolean; wrongHelper?: Word };

function pairHelpers(lang: LanguageDoc, ctx: LemmaContext, ch: Choice[]): HelperPair[] {
  const defs = lang.grammar.partsOfSpeech.flatMap((p) => p.helperForms ?? []);
  // "to be" pairs with a gerundive ("has to be praised") even with no helper forms set up
  const hasGerundive = ch.some((c) => c.word.participleOf && participleDef(lang, c.word)?.kind === 'gerundive');
  const helperIds = new Set(defs.map((d) => d.helperWordId));
  const out: HelperPair[] = [];
  for (const h of !defs.length && !hasGerundive ? [] : ch.filter((c) => c.kind === 'verb' && (helperIds.has(c.word.id) || (hasGerundive && isCopula(c.word))))) {
    const cands = ch
      .filter((c) => c.kind === 'adjective' && c.word.participleOf && !out.some((x) => x.p === c))
      .sort((a, b) => Math.abs(a.tok - h.tok) - Math.abs(b.tok - h.tok));
    for (const p of cands) {
      const vw = ctx.byId.get(p.word.participleOf!.verbId);
      const pdef = participleDef(lang, p.word);
      if (!vw || !pdef) continue;
      const vpos = posOf(lang, vw);
      const fixedOk = (f?: Bundle) => Object.entries(f ?? {}).every(([c, v]) => h.bundle[c] === undefined || h.bundle[c] === v);
      const d = (vpos?.helperForms ?? []).find((x) => x.helperWordId === h.word.id && x.participleId === pdef.id && fixedOk(x.helperFixed));
      if (d) {
        const vb: Bundle = {};
        for (const cat of posCategories(lang, vpos)) {
          if (d.when[cat.id]?.length) vb[cat.id] = d.when[cat.id][0];
          else if (h.bundle[cat.id] !== undefined && !(d.helperFixed && cat.id in d.helperFixed)) vb[cat.id] = h.bundle[cat.id];
          else if (h.bundle[cat.id] !== undefined) vb[cat.id] = h.bundle[cat.id];
        }
        // "ist gekommen" / "hat gekommen": the helper this verb takes for these forms
        const own = helperFormFor(lang, vw, completeBundle(lang, vw, vb));
        const wrongHelper = own && own.helperWordId !== h.word.id ? ctx.byId.get(own.helperWordId) : undefined;
        out.push({ p, h, verb: { ...p, word: vw, kind: 'verb', bundle: reduceBundle(vpos, vb) }, obligation: false, wrongHelper });
        break;
      }
      if (pdef.kind === 'gerundive') {
        // "has to be done": the gerundive stands as the verb; its tense and person come from the helper
        out.push({ p, h, verb: { ...p, kind: 'verb', bundle: { ...p.bundle, ...h.bundle } }, obligation: true });
        break;
      }
    }
  }
  // "wird … sehen" (will see): a helper form made with the verb's infinitive; "does not run", "Does the boy see?": "do"
  // with a plain verb is only a helper, its tense and person the verb's
  const infB = infinitiveBundle(lang, lang.grammar.syntax ?? ({} as Syntax));
  const isInfC = (c: Choice) => !!infB && Object.entries(infB).every(([k, x]) => c.bundle[k] === x);
  for (const h of ch.filter((c) => c.kind === 'verb' && !out.some((x) => x.h === c || x.p === c))) {
    const cands = ch.filter((c) => c !== h && c.kind === 'verb' && isInfC(c) && !out.some((x) => x.p === c || x.h === c)).sort((a, b) => Math.abs(a.tok - h.tok) - Math.abs(b.tok - h.tok));
    for (const p of cands) {
      const vpos = posOf(lang, p.word);
      const fixedOk = (f?: Bundle) => Object.entries(f ?? {}).every(([c, v]) => h.bundle[c] === undefined || h.bundle[c] === v);
      const d = (vpos?.helperForms ?? []).find((x) => x.infinitive && x.helperWordId === h.word.id && fixedOk(x.helperFixed));
      const doHelper = !d && h.word.meanings.some((m) => /^(to )?do$/i.test(m.gloss.trim())) && !isInfC(h);
      if (!d && !doHelper) continue;
      const vb: Bundle = {};
      for (const cat of posCategories(lang, vpos)) {
        if (d?.when[cat.id]?.length) vb[cat.id] = d.when[cat.id][0];
        else if (h.bundle[cat.id] !== undefined && !(d?.helperFixed && cat.id in d.helperFixed)) vb[cat.id] = h.bundle[cat.id];
      }
      out.push({ p, h, verb: { ...p, kind: 'verb', bundle: reduceBundle(vpos, vb) }, obligation: false });
      break;
    }
  }
  return out;
}
/** score: all problems; hard: without notes, so readings that differ only in style count as real alternatives */
type Parse = { ch: Choice[]; issues: SentenceIssue[]; roles: Map<number, TokenRole>; links: ParseLink[]; score: number; hard: number; meanings: Map<number, number> };
/** The joining word that introduces a clause (its token and word), for clause rules. */
type Joiner = { tok: number; word: Word; text: string };

const matches = (b: Bundle, m: Record<ID, ID> | undefined) => !!m && Object.keys(m).length > 0 && Object.entries(m).every(([c, v]) => b[c] === v);

const verbFeaturesPassive = (lang: LanguageDoc, b: Bundle) => Object.entries(b).some(([c, x]) => { const cat = lang.grammar.categories.find((y) => y.id === c); return !!cat && valueMeans(cat, x) === 'passive'; });
/** "wants the girl to run": verbs whose infinitive can have somebody else as its doer. */
/** "sure that", "true that": describing words that take a clause after "to be" */
export const SURE_THAT = /^(sure|certain|true|false|untrue|aware|unaware|clear|obvious|evident|known|unknown|likely|unlikely|possible|impossible|happy|glad|sad|sorry|angry|proud|afraid|confident|convinced|surprised|surprising|strange)$/i;
/** nouns that take an infinitive: "a way to open the door", "time to sing" */
const TO_DO = /^(way|time|chance|reason|plan|right|order|wish|desire|power|ability|attempt|promise|decision|permission|need|courage|strength|means|opportunity|will|duty)$/i;
export const takesToDo = (w: Word) => w.meanings.some((m) => TO_DO.test(m.gloss.trim()));
/** a verb with somebody and what that one is doing: "saw the boy running" */
export const SEES_DOING = /^(to )?(see|hear|watch|feel|notice|observe|find|catch)$/i;
const WANTS_THAT = /^(to )?(want|wish|desire|prefer|expect|need|order|command|ask|allow|let|force|teach|tell|urge)$/i;
/** "one of the boys", "many of the soldiers", "the best of the kings" */
const NOTHING_OF = /^(nothing|something|anything|what|whatever)$/i;
const PART_OF = /^(one|two|three|four|five|six|seven|eight|nine|ten|some|any|many|few|several|each|every|all|none|no|most|more|both|half|part|other|another|which|who|first|second|third|last)$/i;
/** "hastens to set out", "dares to speak": verbs that take an infinitive with no setting for it. */
export const TAKES_INF = /^(to )?(hasten|hurry|begin|start|dare|decide|attempt|strive|hesitate|cease|undertake)$/i;
/** Verbs English says another verb in -ing after: "stopped singing", "keeps running". */
export const GOES_ON = /^(to )?(stop|keep|keep on|go on|finish|enjoy|avoid|quit)$/i;
/** "aware of the king", "full of water" */
const TAKES_OF = /^(aware|unaware|full|worthy|unworthy|proud|fond|guilty|afraid|ignorant|capable|incapable|certain|sure|jealous|mindful|forgetful|desirous|greedy|envious|deprived|devoid|skilled)( of)?$/i;
/** "no", "many", "one": how many of them, not what they're like */
const saysHowMany = (w: Word) => w.meanings.some((m) => PART_OF.test(m.gloss.trim()));
/** Verbs that ask or order that something be done ("rogat ut veniam" = he asks that I come). */
export const ASKS_THAT = /^(to )?(ask|beg|order|command|urge|warn|persuade|demand|request|advise|wish|want|pray|seek)( for)?$/i;
export const FEARS = /^(to )?(fear|be afraid|dread|worry)( of)?$/i;
export const SAYS = /^(to )?(say|tell|think|know|believe|hope|promise|deny|answer|reply|announce|report|declare|claim|suppose|hear)$/i;
/** The participles that make a two-word verb with "to be" ("laudata est" = was praised). */
export function helperParticiples(lang: LanguageDoc): Set<ID> {
  const out = new Set<ID>();
  for (const p of lang.grammar.partsOfSpeech) for (const d of p.helperForms ?? []) { const h = lang.words.find((w) => w.id === d.helperWordId); if (!d.infinitive && h && isCopula(h)) out.add(d.participleId); }
  return out;
}
/** a word for a time: by its kinds, or, with none set, by its meaning ("day", "year") */
export const isTimeWord = (w: Word) => (w.kinds?.length ? w.kinds.includes('time') : /^(moment|hour|day|night|week|month|season|year|century|age)$/i.test(primaryGloss(w).trim()));
/** What infinitive a verb takes, if any: its setting, or a purpose after a verb of motion ("sent the soldiers to fight"). */
function infTypeOf(w: Word): VerbComplement | undefined {
  if (w.complement) return w.complement.type === 'question' ? undefined : w.complement;
  if (w.meanings.some((m) => TAKES_INF.test(m.gloss.trim())) || GOES_ON.test(primaryGloss(w).trim())) return { type: 'infinitive' };
  if (!isMotion(w)) return undefined;
  return { type: w.meanings.some((m) => /^(to )?send$/i.test(m.gloss.trim())) ? 'accInf' : 'infinitive' };
}

/** How strict an order rule is, with defaults. */
export function orderRule(syn: Syntax, which: 'clause' | 'adjective' | 'genitive'): { strength: OrderStrength; share: number } {
  const o = syn.orderStrength?.[which];
  const strength = o?.strength ?? (which === 'clause' ? (syn.wordOrder === 'free' ? 'free' : 'always') : 'usually');
  return { strength, share: o?.share ?? 0.8 };
}
const orderSeverity = (s: OrderStrength): SentenceIssue['severity'] | null => (s === 'always' ? 'warning' : s === 'usually' ? 'note' : null);

/** The marking a verb wants for each argument: its own case frame, else the language's usual one. */
export function frameOf(syn: ResolvedSyntax, verb: Word | undefined): Partial<Record<ClauseRole, Record<ID, ID>>> {
  return { ...syn.roleMarking, ...(verb?.caseFrame ?? {}) };
}

const WEIGHT = { error: 3, warning: 1, note: 0.25 } as const;

/** Read one clause for one choice of word readings: link words and list what's wrong. */
/** What a clause can borrow from the sentence around it. */
type ClauseContext = {
  /** subject and object of the clause before, when "and" joins the two */
  shared?: { subject?: Choice; object?: Choice };
  /** nouns joined by "and" (second token → first): one role for both */
  coord?: Map<number, number>;
  /** nouns whose joining word stands after them ("kor mater es pater es"): noun → that word */
  joinAfter?: Map<number, number>;
  /** read a noun and participle in the absolute case as ordinary words (the other reading of an absolute) */
  noAbsolute?: boolean;
  /** a quotation next to this clause is what its verb says: it takes the object's place */
  quoteObject?: boolean;
  /** a main clause of a sentence ending in "?": a word that can be the question word is read as one */
  question?: boolean;
  /** the sentence ends in "!" */
  exclaim?: boolean;
  /** prepositions written onto the word before them ("mecum") */
  hosted?: Set<number>;
  /** a relative clause (its relative word belongs there) */
  relative?: boolean;
  /** tokens with a reading in the personal pronoun (with a person) */
  personalAt?: Set<number>;
  /** right after a clause whose verb asks or orders: "asks that …" */
  askedFor?: boolean;
  /** "sees the others and the girl": describing words joined to a noun, standing for one */
  asNoun?: Set<number>;
  /** "Seeing the girl in the house, the boy …": the words of a participle phrase set off by commas */
  phrase?: number[];
  /** "says what he saw": a question inside a sentence */
  asksInside?: boolean;
  /** the whole sentence is this one clause */
  whole?: boolean;
  /** "Mon, dom, gert" (the king, a man, runs): the second noun → the one it says more of */
  beside?: Map<number, number>;
  /** the sentence is one clause, and some word in it can be read as a verb */
  verbPossible?: boolean;
  /** words that are an adposition or "to be" in the infinitive ("rise") */
  alsoBe?: Set<number>;
  /** words that are also "it" as a subject */
  alsoIt?: Set<number>;
  /** "said that the enemies came and the soldiers fled": the words of each infinitive's half, in order */
  halves?: number[][];
  /** the second of two nouns joined by "or", "nor" or "but" rather than "and" */
  notAnd?: Set<number>;
};

/** The infinitive's marking: the syntax setting, or a category value named "infinitive". */
export function infinitiveBundle(lang: LanguageDoc, syn: Syntax): Record<ID, ID> | undefined {
  if (syn.infinitive && Object.keys(syn.infinitive).length) return syn.infinitive;
  for (const c of lang.grammar.categories) {
    const v = c.values.find((x) => /^infinitive$/i.test(x.name) || x.abbr.toUpperCase() === 'INF');
    if (v) return { [c.id]: v.id };
  }
  return undefined;
}

const onceFor = new WeakMap<LemmaContext, Map<string, unknown>>();
/** Something about the language itself, worked out once for all the readings of its sentences. */
function once<T>(ctx: LemmaContext, key: string, f: () => T): T {
  let m = onceFor.get(ctx);
  if (!m) onceFor.set(ctx, (m = new Map()));
  if (!m.has(key)) m.set(key, f());
  return m.get(key) as T;
}

/** A joining word that links equals ("and", "but", "or"), not one that makes a dependent clause. */
export function coordinates(w: Word): boolean {
  return w.meanings.some((m) => /^(and|or|but|nor|yet|then|and then|also)$/i.test(m.gloss.trim())) && !w.meanings.some((m) => m.clauseNeeds && Object.values(m.clauseNeeds).some((v) => v?.length));
}

/** "also", "then": a word that links two clauses only when it stands between them; elsewhere it's an adverb ("Etiam rex venit"). */
export function onlyAlso(w: Word): boolean {
  return coordinates(w) && w.meanings.every((m) => /^(then|also|too|as well)$/i.test(m.gloss.trim()));
}

function evaluate(lang: LanguageDoc, syn: ResolvedSyntax, ctx: LemmaContext, ch: Choice[], joiner?: Joiner, cc: ClauseContext = {}): Parse {
  const unscored: SentenceIssue[] = [];
  const issues: SentenceIssue[] = [];
  const roles = new Map<number, TokenRole>();
  const links: ParseLink[] = [];
  const meanings = new Map<number, number>();
  const name = lang.name;
  // Two words as one verb: a participle and its helper ("amata est" = has been loved), or a gerundive and
  // the helper ("delenda est" = must be destroyed). The helper may stand a few words away.
  const pairs = pairHelpers(lang, ctx, ch);
  // a reading of the helper that doesn't pair, when another reading would: the pair is the likelier one
  const helperIds = new Set(lang.grammar.partsOfSpeech.flatMap((p) => (p.helperForms ?? []).map((d) => d.helperWordId)));
  const unpairedHelper = ch.some((c) => c.kind === 'verb' && helperIds.has(c.word.id) && !pairs.some((x) => x.h.tok === c.tok)) && ch.some((c) => c.kind === 'adjective' && c.word.participleOf && !pairs.some((x) => x.p.tok === c.tok));
  if (pairs.length) {
    ch = ch.map((c) => pairs.find((x) => x.p.tok === c.tok)?.verb ?? (pairs.some((x) => x.h.tok === c.tok) ? { ...c, kind: 'other' as WordKind } : c));
    for (const x of pairs) {
      roles.set(x.h.tok, 'auxiliary');
      links.push({ from: x.h.tok, to: x.p.tok, type: 'auxiliary' });
      if (x.wrongHelper) issues.push({ severity: 'error', token: x.h.tok, message: `“${primaryGloss(x.verb.word)}” takes “${spell(x.wrongHelper.lemma, lang.orthography)}” as its helper here.` });
    }
  }
  // A pronoun beside a noun that agrees with it in gender, number and case describes it: "erus taras" (this girl),
  // "dulaes pesaes" (his own house). Only pronouns with no person (this, that, own…); alone they stay pronouns.
  const pronIds = new Set(once(ctx, 'pron', () => pronounPos(lang)).map((p) => p.id));
  const caseCatsP = [...new Set(Object.values(syn.roleMarking).flatMap((m) => Object.keys(m ?? {})))];
  const personCats = new Set(lang.grammar.categories.filter((c) => c.values.some((v) => /^[123]/.test(v.abbr) || /^(first|second|third)/i.test(v.name))).map((c) => c.id));
  const agreeCats = ['gender', 'number', 'case'].map((n) => lang.grammar.categories.find((c) => c.id === n || c.name.toLowerCase() === n)?.id).filter((x): x is ID => !!x);
  const pronMod = (c: Choice) => {
    // ("Openo kor torat?": which boy came, not with "to be", as in "who is the boy")
    const asksWhich = c.word.special === 'question' && Object.keys(c.bundle).length > 1 && ch.some((x) => x.kind === 'noun' && x.tok > c.tok && !pronIds.has(x.word.posId)) && !ch.some((x) => x.kind === 'verb' && isCopula(x.word));
    if (c.kind !== 'noun' || !pronIds.has(c.word.posId) || (c.word.special && !asksWhich) || Object.keys(c.bundle).some((k) => personCats.has(k))) return undefined;
    // the noun next to it, or past adjectives that stand between ("ero miro kor" = this wonderful boy)
    const nearNoun = (dir: number) => {
      for (let k = c.tok + dir; ; k += dir) {
        const x = ch.find((y) => y.tok === k);
        if (!x) return undefined;
        if (x.kind === 'adjective') continue;
        // "his de causis" (for these reasons): past a preposition, to its noun
        if (x.kind === 'adposition' && dir > 0 && k === c.tok + 1) continue;
        return x.kind === 'noun' && !pronIds.has(x.word.posId) ? x : undefined;
      }
    };
    const agrees = (n: Choice) => agreeCats.every((k) => c.bundle[k] === undefined || (n.bundle[k] ?? fixedOf(n)[k]) === undefined || c.bundle[k] === (n.bundle[k] ?? fixedOf(n)[k]));
    return (asksWhich ? [nearNoun(1)] : [nearNoun(1), nearNoun(-1)]).find((n) => n && agrees(n));
  };
  const fixedOf = (n: Choice) => fixedValues(lang, n.word, ctx);
  // "Kor alzom ato tirm put" (the others and the girl): a describing word joined to a noun is one itself here
  if (cc.asNoun?.size) ch = ch.map((c) => (cc.asNoun!.has(c.tok) && c.kind === 'adjective' ? { ...c, kind: 'noun' as WordKind } : c));
  // "Erae dulae rin" (this is a house): "this" / "that" first, then a noun, then "to be", with nothing said of the noun:
  // "this" is the subject and the noun is what's said of it. Only where the verb comes last (or anywhere): with the verb
  // between them there'd be no doubt ("This house is …" there is this + house)
  const pointer = (() => {
    if (cc.relative || !/V$|^free$/.test(syn.wordOrder) || !Object.keys(syn.roleMarking.subject ?? {}).length) return undefined;
    const vs = ch.filter((c) => c.kind === 'verb');
    const inSubj = (c: Choice) => matches(c.bundle, syn.roleMarking.subject);
    if (vs.length !== 1 || !isCopula(vs[0].word)) return undefined;
    const c = ch.find((x) => x.kind === 'noun');
    const n = c && pronMod(c);
    if (!c || !n || n.tok < c.tok || vs[0].tok < n.tok || !inSubj(c) || !inSubj(n) || !c.word.meanings.some((m) => /^(this|that|these|those)$/i.test(m.gloss.trim()))) return undefined;
    // anything else that could be said of it ("this house is good", "… in the city", "… here"): leave them together
    const other = ch.some((x) => {
      if (x === c || x === n || x.kind === 'verb') return false;
      if (x.kind === 'noun') return !matches(x.bundle, syn.roleMarking.possessor) && !cc.coord?.has(x.tok);
      if (x.kind === 'adjective') return x.tok > n.tok && inSubj(x);
      return x.kind === 'adposition' || x.kind === 'adverb';
    });
    return other ? undefined : c;
  })();
  ch = ch.map((c) => (c !== pointer && pronMod(c) ? { ...c, kind: 'adjective' as WordKind } : c));
  // "ad eum" (to him): standing alone, a form that is also the personal pronoun's ("is", "eum") is that pronoun
  const lonePron = ch.filter((c) => c !== pointer && c.kind === 'noun' && pronIds.has(c.word.posId) && !c.word.special && !Object.keys(c.bundle).some((k) => personCats.has(k)) && cc.personalAt?.has(c.tok)).length;
  // a pronoun left on its own beside a noun in its case is more likely that noun's "this" / "own": a preference
  const loosePron = ch.some((c) => c !== pointer && c.kind === 'noun' && pronIds.has(c.word.posId) && !c.word.special && !Object.keys(c.bundle).some((k) => personCats.has(k)) && ch.some((n) => n.kind === 'noun' && !pronIds.has(n.word.posId) && (Math.abs(n.tok - c.tok) === 1 || (n.tok === c.tok + 2 && ch.some((x) => x.tok === c.tok + 1 && x.kind === 'adposition'))) && caseCatsP.every((k) => n.bundle[k] === c.bundle[k])));
  const allVerbs = ch.filter((c) => c.kind === 'verb');
  const allNouns = ch.filter((c) => c.kind === 'noun');
  for (const c of allNouns) if (cc.beside?.has(c.tok)) links.push({ from: c.tok, to: cc.beside.get(c.tok)!, type: 'beside' });
  const nouns = allNouns.filter((c) => !cc.beside?.has(c.tok));
  // Verb frames: "say" + accusative + infinitive, "want" + infinitive. The infinitive belongs to the main verb.
  const inf = once(ctx, 'inf', () => infinitiveBundle(lang, syn));
  const isInf = (c: Choice) => !!inf && matches(c.bundle, inf);
  const v = allVerbs.find((c) => !isInf(c)) ?? allVerbs[0];
  // "sees the girl run", "made him go": a verb of seeing, hearing, making or letting takes an object and a plain verb
  const SEE_MAKE = /^(to )?(see|hear|watch|feel|notice|make|let|observe)$/i;
  // ("negandum est regem venisse": the gerundive takes what its verb does)
  const vBase = v?.word.participleOf && pairs.some((x) => x.verb === v && x.obligation) ? ctx.byId.get(v.word.participleOf.verbId) : undefined;
  // "Kor tirm gerare suro rit" (sure that the girl ran): the word after "to be" takes what a verb of saying takes
  const isSure = (c: Choice) => c.kind === 'adjective' && !c.word.participleOf && c.word.meanings.some((m) => SURE_THAT.test(m.gloss.trim()));
  // "Korm torare bon rit" (it's good that the boy came): somebody in the object's case more than the infinitive can take,
  // and nothing said that could be good
  const aloneMany = (a: Choice) => a.kind === 'adjective' && !a.word.participleOf && !isArticle(syn, a.word) && saysHowMany(a.word) && !matches(a.bundle, syn.roleMarking.subject);
  const thatClause = !!v && isCopula(v.word) && ((): boolean => {
    const i = allVerbs.filter((c) => c !== v && isInf(c));
    const os = nouns.filter((n) => matches(n.bundle, syn.roleMarking.object) && !matches(n.bundle, syn.roleMarking.subject)).length || ch.filter((a) => aloneMany(a) && matches(a.bundle, syn.roleMarking.object)).length;
    return i.length === 1 && !nouns.some((n) => matches(n.bundle, syn.roleMarking.subject)) && (i[0].word.valency === 'intransitive' || isCopula(i[0].word) ? os > 0 : i[0].word.valency === 'transitive' && os > 1);
  })();
  const passiveValue = (b: Bundle) => Object.entries(b).some(([c, x]) => /^passive/i.test(lang.grammar.categories.find((k) => k.id === c)?.values.find((k) => k.id === x)?.name ?? ''));
  // ("korm domm stu kapre": the house goes with "to")
  const byAdp = (n: Choice) => { const d = syn.adposition === 'post' ? 1 : -1; let k = n.tok + d; while (ch.some((x) => x.kind === 'adjective' && x.tok === k)) k += d; const p = ch.find((x) => x.kind === 'adposition' && x.tok === k); return !!p && governedCases(p.word).some((g) => matches(n.bundle, g.bundle)); };
  const sureThat = !!v && isCopula(v.word) && !isInf(v) && !v.word.complement && allVerbs.length > 1 && (() => {
    const sure = ch.filter((c) => isSure(c) || (thatClause && c.kind === 'adjective' && !c.word.participleOf && !isArticle(syn, c.word)));
    const i = allVerbs.filter((c) => c !== v && isInf(c));
    if (!sure.length || !i.length || !once(ctx, 'accInf', () => lang.words.some((w) => w.complement?.type === 'accInf'))) return false;
    const o = nouns.filter((n) => matches(n.bundle, syn.roleMarking.object) && !matches(n.bundle, syn.roleMarking.subject) && !byAdp(n));
    // "Kor monm pure hapo rit" (happy to see the king): one person only, whom the infinitive can take as its object
    if (!thatClause && i.length === 1 && o.length === 1 && ['transitive', 'ditransitive'].includes(i[0].word.valency ?? '') && !isCopula(i[0].word) && !passiveValue(i[0].bundle)
      && !cc.coord?.size && !cc.halves && nouns.some((n) => n !== o[0] && matches(n.bundle, syn.roleMarking.subject)) && !['mismatch', 'wrong'].includes(fits(lang, i[0].word, 'object', o[0].word))) return false;
    return Object.keys(syn.roleMarking.object ?? {}).length > 0 && (o.length > 0 || thatClause);
  })();
  // "Kor tirm gerre rogat" (asked the girl to run), also where "ask" takes a question
  const asksTo = !!v && !isInf(v) && (!v.word.complement || v.word.complement.type === 'question') && v.word.meanings.some((m) => /^(to )?(ask|beg|request|beseech|implore)$/i.test(m.gloss.trim())) && allVerbs.some((c) => c !== v && isInf(c));
  const comp0 = (asksTo ? ({ type: nouns.some((n) => matches(n.bundle, syn.roleMarking.object)) ? 'accInf' : 'infinitive' } as VerbComplement) : undefined) ?? v?.word.complement ?? (sureThat ? ({ type: 'accInf' } as VerbComplement) : undefined) ?? vBase?.complement ?? (v && v.word.meanings.some((m) => SEE_MAKE.test(m.gloss.trim())) && allVerbs.some((c) => c !== v && isInf(c)) ? ({ type: 'accInf' } as VerbComplement) : v && !isInf(v) && allVerbs.some((c) => c !== v && isInf(c)) ? infTypeOf(v.word) : undefined);
  // "Kor domm monm pure leskat" (left the house to see the king), "Rit temp nulo kakre" (there is no time to sing): one
  // infinitive beside a verb that takes none says what it's for
  // "Kor vagm dopm aprre put" (sees a way to open the door), with "see" or "need", which take an infinitive themselves
  const wayTo = !!v && !!comp0 && !isInf(v) && !cc.halves && allVerbs.length === 2 && ((): boolean => {
    const i = allVerbs.find((c) => c !== v)!;
    const os = nouns.filter((n) => matches(n.bundle, syn.roleMarking.object)).sort((a, b) => a.tok - b.tok);
    return isInf(i) && !isCopula(i.word) && !isCopula(v.word) && Object.keys(syn.roleMarking.object ?? {}).length > 0 && !!os[0] && takesToDo(os[0].word) && os[0].tok < i.tok && (os.length > 1 || i.word.valency === 'intransitive');
  })();
  const purpose = ((): boolean => {
    if (wayTo) return true;
    if (!v || comp0 || v.word.complement || isInf(v) || v.word.impersonal || cc.halves || allVerbs.length !== 2) return false;
    const i = allVerbs.find((c) => c !== v)!;
    if (!isInf(i)) return false;
    // ("to be" with nothing said is no purpose)
    if (isCopula(i.word) && !ch.some((c) => c !== v && c !== i && ((c.kind === 'adjective' && !isArticle(syn, c.word)) || (c.kind === 'noun' && nouns.length > 1)))) return false;
    if (!isCopula(v.word)) return linkingOf(v.word) !== 'subject';
    // (with "to be", only of something there is: nothing else said of it)
    return existentialMode(syn) === 'beFirst' && v.tok < i.tok && !ch.some((c) => c.tok < v.tok && c.kind !== 'other' && c.kind !== 'adverb') && nouns.some((n) => matches(n.bundle, syn.roleMarking.subject)) && !ch.some((c) => c.kind === 'adjective' && !isArticle(syn, c.word) && !saysHowMany(c.word) && matches(c.bundle, syn.roleMarking.subject) && !pronIds.has(c.word.posId));
  })();
  // "Kor tirm gerre vest" (the boy wants the girl to run): somebody in the object's case beside "want" and a verb that
  // takes no object is the one who is to do it
  const comp = ((): typeof comp0 => {
    if (purpose) return { type: 'infinitive' };
    if (!v || comp0?.type !== 'infinitive' || !v.word.meanings.some((m) => WANTS_THAT.test(m.gloss.trim()))) return comp0;
    const infs = allVerbs.filter((c) => c !== v && isInf(c));
    const os = nouns.filter((n) => matches(n.bundle, syn.roleMarking.object) && !cc.coord?.has(n.tok) && !ch.some((a) => a.kind === 'adposition' && Math.abs(a.tok - n.tok) === 1 && a.tok - n.tok === (syn.adposition === 'post' ? 1 : -1)));
    const somebody = os[0] && (os[0].word.kinds?.length ? os[0].word.kinds.some((k) => ['person', 'animal', 'living', 'agent'].includes(k)) : pronIds.has(os[0].word.posId) || !infs.some((c) => isMotion(c.word)));
    if (!infs.length || !somebody) return comp0;
    // ("wants to be a king": with nothing said of him, the king is what somebody wants to be)
    if (infs.length === 1 && os.length === 1 && isCopula(infs[0].word) && !pronIds.has(os[0].word.posId) && !ch.some((c) => c.kind === 'adjective' || c.kind === 'adverb' || c.kind === 'adposition')) return comp0;
    // ("wants to praise the girl", but "wants the girl to sing")
    // ("wants the boy to be praised")
    const undergoes = (c: Choice) => os.length === 1 && verbFeaturesPassive(lang, c.bundle) && !c.word.deponent;
    return infs.every((c) => c.word.valency === 'intransitive' || undergoes(c) || (os.length === 1 && c.word.valency !== 'transitive' && c.word.valency !== 'ditransitive' && !c.word.objectKinds?.length && !!os[0].word.kinds?.includes('person'))) || (os.length >= 2 && infs.length === 1 && infs[0].word.valency !== 'ditransitive') ? { type: 'accInf' } : comp0;
  })();
  // The infinitives of the clause. One can hang on another ("says that the king tries to flee"), and each half of
  // "said that … and …" has its own.
  const allInfs = comp && (comp.type === 'accInf' || comp.type === 'infinitive') ? allVerbs.filter((c) => c !== v && isInf(c)).sort((a, b) => a.tok - b.tok) : [];
  const halfOf = (tok: number) => cc.halves?.findIndex((h) => h.includes(tok)) ?? 0;
  /** infinitive → the one that hangs on it */
  const governs = new Map<number, Choice>();
  for (const pass of [0, 1, 2]) {
    // first the verbs set to take one, on the usual side of them; then on the other side; then a purpose ("came to fight")
    for (const g of allInfs) {
      if (governs.has(g.tok) || (pass === 2 ? !!g.word.complement || !infTypeOf(g.word) : !g.word.complement || !infTypeOf(g.word))) continue;
      const under = (a: Choice, b: Choice): boolean => { for (let x: Choice | undefined = governs.get(a.tok); x; x = governs.get(x.tok)) if (x === b) return true; return false; };
      const dir = (/V$/.test(syn.wordOrder) ? -1 : 1) * (pass === 1 ? -1 : 1);
      const x = allInfs
        .filter((c) => c !== g && halfOf(c.tok) === halfOf(g.tok) && ![...governs.values()].includes(c) && !under(c, g) && (c.tok - g.tok) * dir > 0)
        .sort((a, b) => Math.abs(a.tok - g.tok) - Math.abs(b.tok - g.tok))[0];
      if (x) governs.set(g.tok, x);
    }
  }
  const topInfs = allInfs.filter((c) => ![...governs.values()].includes(c)).filter((c, k, list) => k === 0 || (!!cc.halves && list.findIndex((x) => halfOf(x.tok) === halfOf(c.tok)) === k));
  const infV = topInfs[0];
  const chainOf = (c: Choice): Choice[] => (governs.has(c.tok) ? [c, ...chainOf(governs.get(c.tok)!)] : [c]);
  // "Kakuse pene rin" (to sing is good), "Kor gerre promo rit" (ready to run): an infinitive beside "to be" and a
  // describing word is what's spoken of when nothing else is, else it goes with the describing word
  const looseInf = ((): { i: Choice; a: Choice; subject: boolean } | undefined => {
    if (!v || isInf(v) || comp || !(isCopula(v.word) || linkingOf(v.word) === 'subject') || cc.halves) return undefined;
    const i = allVerbs.filter((c) => c !== v && isInf(c) && !isCopula(c.word));
    const sc = syn.roleMarking.subject ?? {};
    const as = ch.filter((c) => c.kind === 'adjective' && !c.word.participleOf && !isArticle(syn, c.word) && !pronIds.has(c.word.posId) && !(existentialMode(syn) === 'beFirst' && saysHowMany(c.word) && v!.tok < c.tok) && (!Object.keys(sc).length || matches(c.bundle, sc)));
    if (i.length !== 1 || !as.length) return undefined;
    const a = as.sort((x, y) => Math.abs(x.tok - v.tok) - Math.abs(y.tok - v.tok))[0];
    // "Vag dopm aprre bono rit" (the way to open the door is good)
    const way = nouns.find((n) => takesToDo(n.word) && Object.keys(sc).length && matches(n.bundle, sc) && n.tok < i[0].tok);
    if (way) return { i: i[0], a: way, subject: false };
    const val = (c: Choice, re: RegExp) => Object.entries(c.bundle).map(([cid, vid]) => lang.grammar.categories.find((k) => k.id === cid)?.values.find((k) => k.id === vid)).find((k) => !!k && re.test(k.name));
    const neuter = !val(a, /^(masc|fem|common)/i) && !val(a, /^plural/i);
    const said = nouns.some((n) => matches(n.bundle, sc) && !cc.coord?.has(n.tok) && !(neuter && matches(n.bundle, syn.roleMarking.object) && !val(n, /^(masc|fem|common)/i)) && !ch.some((x) => x.kind === 'adposition' && x.tok === n.tok + (syn.adposition === 'post' ? 1 : -1)));
    const person = Object.entries(v.bundle).map(([cid, vid]) => { const c = lang.grammar.categories.find((k) => k.id === cid); return c && numberPerson(c, vid); }).find((x) => x?.person !== undefined)?.person;
    const third = person === undefined || person === 3;
    return { i: i[0], a, subject: neuter && !said && third && !val(v, /^plural/i) && Object.keys(sc).length > 0 };
  })();
  const attached = [...topInfs.flatMap(chainOf), ...(looseInf ? [looseInf.i] : [])];
  const verbs = allVerbs.filter((c) => !attached.includes(c));
  const frame = frameOf(syn, v?.word);
  const caseLanguage = !!(syn.roleMarking.subject && Object.keys(syn.roleMarking.subject).length) || !!(syn.roleMarking.object && Object.keys(syn.roleMarking.object).length);
  const words = (c: Choice) => primaryGloss(c.word) || spell(c.word.lemma, lang.orthography);
  let penalty = 0;
  // ("The king has come": a helper's form is nearer than a purpose)
  if (purpose) penalty += 0.2;
  // ("sequi fugere, occidi capi": hardly "I killed to be captured")
  if (purpose && verbFeaturesPassive(lang, allVerbs.find((c) => c !== v)!.bundle) && !allVerbs.find((c) => c !== v)!.word.deponent) penalty += 1.5;
  // "dicit quid viderit" (what he saw): the same form is "will have seen", which a question inside a sentence hardly says
  if (cc.asksInside && v && Object.entries(v.bundle).some(([cid, vid]) => { const c = lang.grammar.categories.find((x) => x.id === cid); return !!c && valueMeans(c, vid) === 'futurePerfect'; })) penalty += 0.6;

  // 0. Forms that don't exist in the language (a part-of-speech gap), read anyway.
  for (const c of ch) if (c.entry.gap) issues.push({ severity: 'error', token: c.tok, message: `“${spell(c.entry.ipa, lang.orthography)}”: ${c.entry.gap}` });

  // 0b. Prepositions take the nearest fitting noun on their side; that noun is theirs, not the verb's.
  const taken = new Set<number>();
  const ppSide = syn.adposition === 'post' ? -1 : 1;
  const sideNouns = (t: number, dir: number) => {
    const out: Choice[] = [];
    const ordered = [...ch].sort((a, b) => (a.tok - b.tok) * dir).filter((c) => (c.tok - t) * dir > 0);
    for (const c of ordered) {
      if (c.kind === 'verb' || c.kind === 'adposition') break;
      if (c.kind === 'noun' && !taken.has(c.tok)) out.push(c);
    }
    return out;
  };
  // A noun in a case the verb uses for an argument (a nominative subject) is left to the verb
  // rather than forced onto a preposition that doesn't take that case.
  // A second noun in that case (two nominatives) is more likely the preposition's, in the wrong case.
  const roleCase = (n: Choice) => (['subject', 'object'] as ClauseRole[]).some((r) => matches(n.bundle, frame[r]) && !nouns.some((x) => x !== n && matches(x.bundle, frame[r])));
  const sideWord = syn.adposition === 'post' ? 'after' : 'before';
  for (const a of ch.filter((c) => c.kind === 'adposition')) {
    roles.set(a.tok, 'adposition');
    const cases = governedCases(a.word);
    const fits = (n: Choice) => cases.some((m) => matches(n.bundle, m.bundle));
    const cands = sideNouns(a.tok, ppSide);
    const aText = spell(a.entry.ipa, lang.orthography);
    let n: Choice | undefined;
    if (!cases.length) n = cands.find((x) => !matches(x.bundle, syn.roleMarking.possessor)) ?? cands[0];
    else {
      // "mecum" (with me): written onto the word it goes with
      n = cc.hosted?.has(a.tok) ? nouns.find((x) => x.tok === a.tok - 1 && !taken.has(x.tok) && fits(x)) : undefined;
      n ??= cands.find(fits);
      // "Kor alzom stu gert" (runs to the others), "bonom stu" (to the good one): a describing word with no noun of its own
      if (!n && syn.adposition !== 'none') {
        const d = ch.find((x) => x.tok === a.tok + ppSide && x.kind === 'adjective' && !x.word.participleOf && !isArticle(syn, x.word) && fits(x));
        const agrees = (x: Choice) => Object.entries(d!.bundle).every(([k, y]) => { const z = x.bundle[k] ?? fixedOf(x)[k]; return z === undefined || z === y; });
        if (d && !nouns.some(agrees)) n = d;
      }
      if (!n) {
        // On the wrong side of its noun: link it anyway and say where it goes.
        const other = sideNouns(a.tok, -ppSide).find(fits);
        if (other && syn.adposition !== 'none') {
          n = other;
          issues.push({
            severity: 'warning',
            kind: 'order',
            token: a.tok,
            message: `In ${name}, ${syn.adposition === 'post' ? 'postpositions' : 'prepositions'} come ${sideWord} their noun: put “${aText}” ${sideWord} “${spell(other.entry.ipa, lang.orthography)}”.`,
          });
        } else if (cands[0] && !roleCase(cands[0])) n = cands[0];
      }
    }
    if (!n) {
      const names = [...new Set(cases.map((c) => caseName(lang, c.bundle)))];
      issues.push({ severity: 'warning', token: a.tok, message: `“${aText}” has no noun${names.length ? ` in the ${names.join(' or the ')}` : ''} ${ppSide > 0 ? 'after' : 'before'} it.` });
      continue;
    }
    // "tire ato kore ti" (with the girl and the boy): it goes with the first of the nouns joined, and so with them all
    // (not a noun in the object's case, which the verb may want: "domm ato rivm stu")
    for (let h = ppSide < 0 ? cc.coord?.get(n.tok) : undefined; h !== undefined; h = cc.coord?.get(h)) {
      const first = nouns.find((x) => x.tok === h);
      if (!first || taken.has(h) || !fits(first) || matches(first.bundle, frame.object)) break;
      n = first;
    }
    taken.add(n.tok);
    roles.set(n.tok, 'complement');
    links.push({ from: n.tok, to: a.tok, type: 'adposition' });
    if (!cases.length) continue; // no cases set for this word yet: anything goes
    const m = cases.find((c) => matches(n.bundle, c.bundle));
    if (m) {
      meanings.set(a.tok, m.i);
      continue;
    }
    const names = [...new Set(cases.map((c) => caseName(lang, c.bundle)))];
    const fixed = inflect(lang, n.word, { ...n.bundle, ...cases[0].bundle }, ctx);
    issues.push({
      severity: 'error',
      token: n.tok,
      message: `“${aText}” takes the ${names.join(' or the ')}${cases.length > 1 ? ` (${cases.map((c) => `${c.gloss}: ${caseName(lang, c.bundle)}`).join('; ')})` : ''}.`,
      suggestion: spell(fixed.ipa, lang.orthography),
    });
  }
  // The standard of comparison ("than X"): with a word, like a preposition; with a case, when something is in the comparative.
  const cmp = syn.comparison;
  const comparatives = cmp?.degree && Object.keys(cmp.degree).length ? ch.filter((c) => (c.kind === 'adjective' || c.kind === 'adverb') && (matches(c.bundle, cmp.degree) || c.word.adverbOf?.degree === 'comparative' || c.word.meanings.some((m) => /^more$/i.test(m.gloss.trim())))) : [];
  const standards: { n: Choice; than?: Choice }[] = [];
  if (cmp?.marking === 'word' && cmp.wordId) {
    for (const t of ch.filter((c) => c.word.id === cmp.wordId)) {
      roles.set(t.tok, 'joiner');
      // "murae tolarup yer", "murae yer tolarup" (than the wall of the city): not the wall's owner
      const sides = sideNouns(t.tok, ppSide);
      const n = sides.find((x) => !matches(x.bundle, syn.roleMarking.possessor)) ?? sides[0];
      if (!n) {
        issues.push({ severity: 'warning', token: t.tok, message: `“${spell(t.entry.ipa, lang.orthography)}” (than) has nothing to compare with ${ppSide > 0 ? 'after' : 'before'} it.` });
        continue;
      }
      taken.add(n.tok);
      standards.push({ n, than: t });
    }
  }
  // "Filia matre pulchrior est": with no word for "than", a noun in the instrument's case right beside the comparative
  // is what it's compared with (the Latin ablative of comparison), when the language marks "than" with a word
  if (cmp?.marking === 'word' && comparatives.length && !standards.length && syn.roleMarking.instrument) {
    // ("imperio magis utimur": not what a verb with a case of its own is done to, beside a word like "more")
    const own = v?.word.caseFrame?.object;
    const verbs = (x: Choice) => !!own && matches(x.bundle, own) && comparatives.every((c) => c.kind === 'adverb') && !nouns.some((y) => y !== x && !taken.has(y.tok) && matches(y.bundle, own));
    const n = nouns.find((x) => !taken.has(x.tok) && !verbs(x) && matches(x.bundle, syn.roleMarking.instrument!) && comparatives.some((c) => Math.abs(c.tok - x.tok) === 1));
    if (n) {
      taken.add(n.tok);
      standards.push({ n });
    }
  }
  if (cmp?.marking === 'case' && cmp.case && comparatives.length) {
    const n = nouns.find((x) => !taken.has(x.tok) && matches(x.bundle, cmp.case));
    if (n) {
      taken.add(n.tok);
      standards.push({ n });
    }
  }
  for (const { n } of standards) roles.set(n.tok, 'standard');
  // "Kor nulm alzm domm kwam puat" (nothing other than the house): "other" beside a word that stands alone
  if (!comparatives.length && standards.some((x) => x.than)) comparatives.push(...ch.filter((c) => c.kind === 'adjective' && c.word.meanings.some((m) => /^(other|different)$/i.test(m.gloss.trim()))));
  const otherOf = (a: Choice) => (comparatives.includes(a) && a.word.meanings.some((m) => /^other$/i.test(m.gloss.trim())) ? ch.find((q) => q.kind === 'adjective' && q !== a && Math.abs(q.tok - a.tok) === 1 && saysHowMany(q.word) && Object.entries(a.bundle).every(([c, x]) => q.bundle[c] === undefined || q.bundle[c] === x)) : undefined);

  // 1. Genitives (possessors) belong to another noun, found by position preference, not adjacency.
  const genRule = orderRule(syn, 'genitive');
  // A verb whose own case frame uses the possessor case (e.g. "remember" + genitive) takes the first such noun as its argument.
  const frameTaken = new Set<number>();
  for (const m of Object.values(v?.word.caseFrame ?? {})) {
    // ...unless it has a noun on its usual possessor side, which it more likely belongs to.
    const hasOwner = (x: Choice) => nouns.some((h) => h !== x && !matches(h.bundle, syn.roleMarking.possessor) && (syn.genitive === 'before' ? h.tok > x.tok : h.tok < x.tok));
    const n = nouns.find((x) => !frameTaken.has(x.tok) && matches(x.bundle, m) && matches(x.bundle, syn.roleMarking.possessor) && !hasOwner(x));
    if (n) frameTaken.add(n.tok);
  }
  // with no possessor case set (English), a pronoun in a case named genitive or possessive ("my") is one too
  const genVals = new Set(lang.grammar.categories.flatMap((c) => c.values.filter((v) => /^(genitive|possessive)/i.test(v.name) || /^(GEN|POSS)$/i.test(v.abbr)).map((v) => `${c.id}=${v.id}`)));
  const possMark = (n: Choice) => matches(n.bundle, syn.roleMarking.possessor) || (!(syn.roleMarking.possessor && Object.keys(syn.roleMarking.possessor).length) && !Object.keys(syn.roleMarking.subject ?? {}).length && !Object.keys(syn.roleMarking.object ?? {}).length && once(ctx, 'pron', () => pronounPos(lang)).some((p) => p.id === n.word.posId) && Object.entries(n.bundle).some(([c, v]) => genVals.has(`${c}=${v}`)));
  const possessors = nouns.filter((n) => !frameTaken.has(n.tok) && !taken.has(n.tok) && possMark(n));
  const heads = nouns.filter((n) => !possessors.includes(n));
  /** "Uno koresp gert" (one of the boys runs): a describing word that says how many, beside the ones it's taken from */
  const partOf = new Map<number, Choice>();
  for (const g of possessors) {
    roles.set(g.tok, 'possessor');
    const some = ch.find((a) => a.kind === 'adjective' && !a.word.participleOf && a.tok === g.tok + (syn.genitive === 'before' ? 1 : -1) && a.word.meanings.some((m) => PART_OF.test(m.gloss.trim())) && ![...partOf.values()].includes(a)
      && !heads.some((n) => posCategories(lang, posOf(lang, a.word)).every((c) => { const nb = n.bundle[c.id] ?? fixedOf(n)[c.id]; return nb === undefined || a.bundle[c.id] === undefined || nb === a.bundle[c.id]; }))
      && !posCategories(lang, posOf(lang, a.word)).every((c) => { const nb = g.bundle[c.id] ?? fixedOf(g)[c.id]; return nb === undefined || a.bundle[c.id] === undefined || nb === a.bundle[c.id]; }));
    if (some) {
      partOf.set(g.tok, some);
      links.push({ from: g.tok, to: some.tok, type: 'possessor' });
      continue;
    }
    // "Kor monp awaro rit" (is aware of the king): beside a describing word that takes "of", and "to be"
    const besideOf = (k: number) => {
      const isOwner = (t: number) => possessors.some((x) => x.tok === t);
      if (isOwner(g.tok + (syn.genitive === 'before' ? 1 : -1))) return false;
      const d = k > g.tok ? 1 : -1;
      let t = g.tok + d;
      while (t !== k && isOwner(t)) t += d;
      return t === k;
    };
    const ofIt = v && isCopula(v.word) && !g.word.special ? ch.find((a) => a.kind === 'adjective' && !a.word.participleOf && besideOf(a.tok) && TAKES_OF.test(primaryGloss(a.word).trim()) && matches(a.bundle, syn.roleMarking.subject)) : undefined;
    if (ofIt) {
      links.push({ from: g.tok, to: ofIt.tok, type: 'complement' });
      roles.set(g.tok, 'complement');
      continue;
    }
    const preferred = heads.filter((h) => (syn.genitive === 'before' ? h.tok > g.tok : h.tok < g.tok));
    const pool = preferred.length ? preferred : heads;
    // "brodi frondip monip" (the brother of the friend of the king): right beside another owner on the owners' side,
    // with no "and", it belongs to that one
    const ownerBeside = (() => {
      if (g.word.special || cc.coord?.has(g.tok)) return undefined;
      const dir = syn.genitive === 'before' ? 1 : -1;
      let k = g.tok + dir;
      while (ch.some((x) => x.tok === k && x.kind === 'adjective')) k += dir;
      const o = possessors.find((x) => x.tok === k);
      return o && !o.word.special && !pronIds.has(o.word.posId) && cc.coord?.get(o.tok) !== g.tok && preferred.length ? o : undefined;
    })();
    const head = ownerBeside ?? pool.sort((a, b) => Math.abs(a.tok - g.tok) - Math.abs(b.tok - g.tok))[0];
    if (!head) {
      issues.push({ severity: 'warning', token: g.tok, message: `“${words(g)}” is a possessor, but there's no noun here for it to belong to.` });
      continue;
    }
    links.push({ from: g.tok, to: head.tok, type: 'possessor' });
    const sev = orderSeverity(genRule.strength);
    // "whose" stands at the start of its clause, before what it owns
    if (!preferred.length && sev && g.word.special !== 'relative' && g.word.special !== 'question') issues.push({ severity: sev, kind: 'order', token: g.tok, message: `In ${name}, possessors ${genRule.strength === 'always' ? 'come' : 'usually come'} ${syn.genitive} the noun they belong to.` });
  }

  // 2. Arguments of the verb, by case (or, without case marking, by position).
  const byRole = new Map<ClauseRole, Choice[]>();
  const unplaced: Choice[] = [];
  // describing words that stand for a noun ("the other")
  const standIn = new Set<number>();
  // "Seeing the girl in the house, …": what stands in a participle phrase set off by commas is the participle's
  const phrasePtcps = !cc.phrase ? [] : ch.filter((c) => cc.phrase!.includes(c.tok) && c.kind === 'adjective' && c.word.participleOf && matches(c.bundle, syn.roleMarking.subject));
  // (each of them said of the same one)
  if (phrasePtcps.length && ch.some((c) => cc.phrase!.includes(c.tok) && c.kind === 'adjective' && c.word.participleOf && !phrasePtcps.includes(c))) penalty += 1;
  if (phrasePtcps.length) {
    for (const n of heads) {
      // (of two, "holding his sword and singing", the one it stands beside)
      const side = /V$/.test(syn.wordOrder) ? 1 : -1;
      const phrasePtcp = [...phrasePtcps].sort((a, b) => Number((b.tok - n.tok) * side > 0) - Number((a.tok - n.tok) * side > 0) || Math.abs(a.tok - n.tok) - Math.abs(b.tok - n.tok))[0];
      if (taken.has(n.tok) || !cc.phrase!.includes(n.tok)) continue;
      const r = (['object', 'indirect', 'location', 'instrument'] as ClauseRole[]).find((x) => matches(n.bundle, frameOf(syn, ctx.byId.get(phrasePtcp.word.participleOf!.verbId))[x]));
      if (matches(n.bundle, syn.roleMarking.subject)) continue;
      taken.add(n.tok);
      roles.set(n.tok, r ?? 'location');
      links.push({ from: n.tok, to: phrasePtcp.tok, type: r ?? 'oblique' });
    }
  }
  // "tirm larande" (by praising the girl): a gerund's own object is the noun next to it, when the verb has no use for it
  for (const g of heads) {
    if (!g.word.participleOf || participleDef(lang, g.word)?.kind !== 'gerund' || ctx.byId.get(g.word.participleOf.verbId)?.valency === 'intransitive') continue;
    const oc = syn.roleMarking.object;
    const n = heads.find((x) => !taken.has(x.tok) && x !== g && !x.word.participleOf && x.tok === g.tok + (/V$/.test(syn.wordOrder) ? -1 : 1) && matches(x.bundle, oc));
    if (!n || !v || !(v.word.valency === 'intransitive' || heads.filter((x) => !taken.has(x.tok) && x !== g && matches(x.bundle, oc)).length > 1)) continue;
    taken.add(n.tok);
    roles.set(n.tok, 'object');
    links.push({ from: n.tok, to: g.tok, type: 'object' });
  }
  // "Tir korm domm stu angerom put" (sees the boy running to the house), "korm skelm antenom" (holding the sword): with a verb
  // of seeing, what stands between its object and that one's participle is the participle's
  const seenDoing = ((): { a: Choice; n: Choice } | undefined => {
    if (!v || cc.phrase || !v.word.meanings.some((m) => SEES_DOING.test(m.gloss.trim())) || !Object.keys(syn.roleMarking.object ?? {}).length) return undefined;
    const a = ch.find((c) => c.kind === 'adjective' && c.word.participleOf && participleDef(lang, c.word)?.english === 'ing' && matches(c.bundle, syn.roleMarking.object));
    if (!a) return undefined;
    const last = /V$/.test(syn.wordOrder);
    if (last !== a.tok < v.tok || ch.some((c) => c.kind !== 'adverb' && c.tok > Math.min(a.tok, v.tok) && c.tok < Math.max(a.tok, v.tok) && last)) return undefined;
    const agrees = (n: Choice) => posCategories(lang, posOf(lang, a.word)).every((c) => { const x = n.bundle[c.id] ?? fixedOf(n)[c.id]; return x === undefined || a.bundle[c.id] === undefined || x === a.bundle[c.id]; });
    // (the first of them, beside a verb that comes last: "sees the boy the sword holding")
    const n = nouns.filter((x) => !taken.has(x.tok) && x.tok < a.tok && matches(x.bundle, syn.roleMarking.object) && agrees(x)).sort((x, y) => x.tok - y.tok)[0];
    if (!n || cc.coord?.size) return undefined;
    const own = ch.filter((c) => (last ? c.tok > n.tok && c.tok < a.tok : c.tok > a.tok) && c.kind !== 'other');
    if (!own.length || own.some((c) => c.kind === 'verb')) return undefined;
    const pv = ctx.byId.get(a.word.participleOf!.verbId);
    const mine = own.filter((c) => c.kind === 'noun' && !taken.has(c.tok));
    const objs = mine.filter((c) => matches(c.bundle, syn.roleMarking.object));
    const places = mine.filter((c) => !objs.includes(c) && !matches(c.bundle, syn.roleMarking.possessor));
    if (objs.length > 1 || (objs.length && pv?.valency === 'intransitive') || places.some((c) => matches(c.bundle, syn.roleMarking.subject))) return undefined;
    const adps = own.filter((c) => c.kind === 'adposition' && links.some((l) => l.type === 'adposition' && l.to === c.tok));
    if (!objs.length && !places.length && !adps.length) return undefined;
    for (const o of objs) { taken.add(o.tok); roles.set(o.tok, 'object'); links.push({ from: o.tok, to: a.tok, type: 'object' }); }
    for (const p of places) { taken.add(p.tok); const r = (['indirect', 'location', 'instrument'] as ClauseRole[]).find((x) => matches(p.bundle, syn.roleMarking[x])); roles.set(p.tok, r ?? 'location'); links.push({ from: p.tok, to: a.tok, type: r ?? 'oblique' }); }
    for (const p of adps) links.push({ from: p.tok, to: a.tok, type: 'oblique' });
    return { a, n };
  })();
  // Accusative + infinitive: the first noun in the infinitive's subject case is its subject, a second its object.
  if (infV && comp?.type === 'accInf') {
    const sc = comp.subjectCase && Object.keys(comp.subjectCase).length ? comp.subjectCase : syn.roleMarking.object;
    const inSc = heads.filter((n) => !taken.has(n.tok) && matches(n.bundle, sc) && !cc.coord?.has(n.tok)).sort((a, b) => a.tok - b.tok);
    const take = (n: Choice, to: Choice, type: 'subject' | 'object') => {
      taken.add(n.tok);
      roles.set(n.tok, type);
      links.push({ from: n.tok, to: to.tok, type });
    };
    // "E multoom torare savo" (I know that many came): one that says how many, with no noun, stands for its subject
    const manyDo = !inSc.length && !cc.halves && infV.word.valency === 'intransitive' && !v?.word.meanings.some((m) => SEE_MAKE.test(m.gloss.trim())) ? ch.find((a) => aloneMany(a) && matches(a.bundle, sc)) : undefined;
    if (manyDo) {
      standIn.add(manyDo.tok);
      take(manyDo, infV, 'subject');
    }
    // its subject, then what hangs on it, then its object ("says that the king wants to take the city")
    const place = (i: Choice, q: Choice[], hasSubject: boolean, wanted = false) => {
      const s0 = hasSubject ? q.shift() : undefined;
      if (s0) take(s0, i, 'subject');
      const g = governs.get(i.tok);
      if (g) place(g, q, infTypeOf(i.word)?.type === 'accInf', i.word.complement?.type === 'infinitive');
      // "says that he is a god", "wants to be a god": with "to be", the noun left over is what's said of the one it's about
      if (q.length && (s0 || wanted) && isCopula(i.word) && !i.word.caseFrame?.object) {
        const pn = q.shift()!;
        taken.add(pn.tok);
        roles.set(pn.tok, 'complement');
        links.push({ from: pn.tok, to: i.tok, type: 'complement' });
      } else if (q.length && i.word.valency !== 'intransitive') take(q.shift()!, i, 'object');
      return s0;
    };
    let before: Choice | undefined;
    // "Moni primas komanus shise, alus kastaes firmise yubunon" (ordered the first army to stand, the other to strengthen the
    // camp): a describing word at the start of a later half, that goes with no noun of it, stands for its subject
    const alone = (t: Choice) => {
      if (!cc.halves || halfOf(t.tok) <= 0) return undefined;
      const half = ch.filter((c) => halfOf(c.tok) === halfOf(t.tok)).sort((a, b) => a.tok - b.tok);
      const a = half.find((c) => !(c.kind === 'other' || coordinates(c.word)));
      if (!a || a.kind !== 'adjective' || a.word.participleOf || isArticle(syn, a.word) || !matches(a.bundle, sc)) return undefined;
      const next = half.find((c) => c.tok > a.tok);
      const cats = posCategories(lang, posOf(lang, a.word));
      const agrees = next?.kind === 'noun' && cats.every((c) => { const nb = next.bundle[c.id] ?? fixedOf(next)[c.id]; return nb === undefined || a.bundle[c.id] === undefined || nb === a.bundle[c.id]; });
      // "the other army … the camp": with a noun for the verb's object as well, the first one is the army
      if (next?.kind === 'noun' && !governs.get(t.tok) && t.word.valency !== 'ditransitive' && inSc.filter((n) => halfOf(n.tok) === halfOf(t.tok)).length > 1) return undefined;
      return agrees && !(syn.adjective === 'after' && a.word.meanings.some((m) => /^(the )?(other|another|second|third|latter|rest|remaining)$/i.test(m.gloss.trim()))) ? undefined : a;
    };
    for (const t of topInfs) {
      const lone = alone(t);
      if (lone) {
        standIn.add(lone.tok);
        take(lone, t, 'subject');
        const q0 = inSc.filter((n) => halfOf(n.tok) === halfOf(t.tok));
        before = lone;
        place(t, q0, false);
        continue;
      }
      const q = cc.halves ? inSc.filter((n) => halfOf(n.tok) === halfOf(t.tok)) : [...inSc];
      const wantsObject = chainOf(t).some((x) => x.word.valency === 'transitive' || x.word.valency === 'ditransitive');
      // "… came and took the city": the second half with one noun, and a verb that takes an object, shares the subject
      const shares = !!before && (!q.length || (q.length === 1 && wantsObject));
      // "sent … to open the door": the one noun can't do it, but it can be done to it
      const only = q.length === 1 && !v.word.complement && isMotion(v.word) && wantsObject && fits(lang, t.word, 'object', q[0].word) !== 'mismatch' && (fits(lang, t.word, 'subject', q[0].word) === 'mismatch' || (!!q[0].word.kinds?.length && !q[0].word.kinds.some((k) => ['person', 'animal', 'living', 'agent'].includes(k))));
      const s0 = place(t, q, !shares && !only);
      if (shares) links.push({ from: before!.tok, to: t.tok, type: 'subject', shared: true });
      else before = s0;
    }
  }
  // "Dicit se venturum" (says that he will come), "putat urbem captam": a participle with the infinitive "to be" left out
  const elided = ((): { n: Choice; p: Choice } | undefined => {
    if (!v || infV || comp?.type !== 'accInf' || !v.word.meanings.some((m) => SAYS.test(m.gloss.trim())) || !once(ctx, 'ptcpBe', () => helperParticiples(lang)).size) return undefined;
    const sc = comp.subjectCase && Object.keys(comp.subjectCase).length ? comp.subjectCase : syn.roleMarking.object;
    const p = ch.find((c) => c.kind === 'adjective' && c.word.participleOf && matches(c.bundle, sc) && (once(ctx, 'ptcpBe', () => helperParticiples(lang)).has(c.word.participleOf.participleId) || participleWording(participleDef(lang, c.word)!) === 'aboutTo') && participleDef(lang, c.word)?.kind !== 'gerundive');
    const agree = (n: Choice) => posCategories(lang, posOf(lang, p!.word)).every((c) => { const nb = n.bundle[c.id] ?? fixedOf(n)[c.id]; return nb === undefined || p!.bundle[c.id] === undefined || nb === p!.bundle[c.id]; });
    const n = p && heads.filter((x) => !taken.has(x.tok) && x.tok < p.tok && matches(x.bundle, sc) && agree(x)).sort((a, b) => b.tok - a.tok)[0];
    return p && n ? { n, p } : undefined;
  })();
  if (elided && v) {
    taken.add(elided.n.tok);
    roles.set(elided.n.tok, 'subject');
    links.push({ from: elided.n.tok, to: elided.p.tok, type: 'subject' }, { from: elided.p.tok, to: v.tok, type: 'complement' });
  }
  for (const t of topInfs) {
    roles.set(t.tok, 'complement');
    links.push({ from: t.tok, to: v.tok, type: 'complement' });
    for (const g of chainOf(t)) {
      const x = governs.get(g.tok);
      if (!x) continue;
      roles.set(x.tok, 'complement');
      links.push({ from: x.tok, to: g.tok, type: 'complement' });
    }
  }
  // Absolute phrases: a noun in the absolute case with a participle in that case hangs on the verb as a whole.
  const absCase = cc.noAbsolute ? undefined : absoluteCase(lang, syn);
  const absolutes: { n: Choice; p: Choice }[] = [];
  if (absCase) {
    const ptcps = ch.filter((c) => c.kind === 'adjective' && c.word.participleOf && matches(c.bundle, absCase));
    for (const n of heads) {
      if (taken.has(n.tok) || !matches(n.bundle, absCase)) continue;
      const p = ptcps.filter((x) => !absolutes.some((a) => a.p === x)).sort((a, b) => Math.abs(a.tok - n.tok) - Math.abs(b.tok - n.tok))[0];
      if (!p) continue;
      absolutes.push({ n, p });
      taken.add(n.tok);
      roles.set(n.tok, 'absolute');
      if (v) links.push({ from: n.tok, to: v.tok, type: 'absolute' });
    }
  }
  // the supine: purpose after a verb of motion ("came to watch"), and "to say" after an adjective ("wonderful to say")
  for (const n of heads) {
    if (taken.has(n.tok) || !n.word.participleOf) continue;
    const d = participleDef(lang, n.word);
    if (d?.kind !== 'supine') continue;
    const caseCat = lang.grammar.categories.find((c) => c.values.some((x) => d.cases?.includes(x.id)));
    const cv = caseCat ? n.bundle[caseCat.id] : undefined;
    const first = d.cases?.[0];
    const adj = ch.find((c) => c.kind === 'adjective' && !c.word.participleOf);
    if (v?.word.motion && (!first || cv === first)) {
      taken.add(n.tok);
      roles.set(n.tok, 'complement');
      links.push({ from: n.tok, to: v.tok, type: 'complement' });
    } else if (adj && cv && cv !== first) {
      taken.add(n.tok);
      roles.set(n.tok, 'complement');
      links.push({ from: n.tok, to: adj.tok, type: 'complement' });
    }
  }
  // an impersonal verb's affected person ("licet mihi" = it is allowed for me), in its own case
  if (v?.word.impersonal && syn.impersonalCase && Object.keys(syn.impersonalCase).length) {
    const af = heads.find((n) => !taken.has(n.tok) && matches(n.bundle, syn.impersonalCase!));
    if (af) {
      taken.add(af.tok);
      roles.set(af.tok, 'indirect');
      links.push({ from: af.tok, to: v.tok, type: 'indirect' });
    }
  }
  // "mihi legendum est": who has to do it, in its own case
  const obligation = pairs.find((x) => x.obligation && x.verb.tok === v?.tok);
  if (obligation && v && syn.obligationAgentCase && Object.keys(syn.obligationAgentCase).length) {
    const ag = heads.find((n) => !taken.has(n.tok) && matches(n.bundle, syn.obligationAgentCase!));
    if (ag) {
      taken.add(ag.tok);
      roles.set(ag.tok, 'agent');
      links.push({ from: ag.tok, to: v.tok, type: 'agent' });
    }
  }
  // "tres annos" (for three years), "eo die" (on that day): a word for a time in the object's or the instrument's case,
  // with no preposition, says when or how long
  if (v)
    for (const n of heads) {
      if (taken.has(n.tok) || !isTimeWord(n.word)) continue;
      const asObj = matches(n.bundle, syn.roleMarking.object ?? { '-': '-' });
      const asIns = matches(n.bundle, syn.roleMarking.instrument ?? { '-': '-' });
      const otherObj = heads.some((x) => x !== n && !taken.has(x.tok) && !isTimeWord(x.word) && matches(x.bundle, syn.roleMarking.object ?? { '-': '-' }));
      if ((asObj && (otherObj || v.word.valency === 'intransitive')) || asIns) {
        taken.add(n.tok);
        roles.set(n.tok, 'location');
        links.push({ from: n.tok, to: v.tok, type: 'time' });
      }
    }
  for (const n of heads) {
    if (taken.has(n.tok)) continue;
    const r = (['subject', 'object', 'indirect', 'location', 'instrument'] as ClauseRole[]).find((role) => matches(n.bundle, frame[role]));
    if (r) {
      byRole.set(r, [...(byRole.get(r) ?? []), n]);
    } else unplaced.push(n);
  }
  // "Kores ili punt" (the boys see each other): a word with one form for every case is never who does it
  if (caseLanguage && v)
    for (const n of (byRole.get('subject') ?? []).filter((x) => x.word.meanings.some((m) => /^(each other|one another)$/i.test(m.gloss.trim())))) {
      if ((byRole.get('subject') ?? []).length < 2 || v.word.valency === 'intransitive' || byRole.get('object')?.length) continue;
      byRole.set('subject', byRole.get('subject')!.filter((x) => x !== n));
      byRole.set('object', [n]);
    }
  // "Leik gert", "E leik puo": a particle for "no one" has no case; it does it, or it's what is seen
  if (caseLanguage && v)
    for (const n of [...unplaced]) {
      if (kindOf(syn, n.word.posId) === 'noun' || !n.word.meanings.every((m) => STANDS_FOR.test(m.gloss.trim())) || posCategories(lang, posOf(lang, n.word)).length) continue;
      const third = Object.entries(v.bundle).every(([c, x]) => { const cat = lang.grammar.categories.find((y) => y.id === c); return !cat || [undefined, 3].includes(numberPerson(cat, x).person); });
      const role: ClauseRole | undefined = !byRole.get('subject')?.length && third ? 'subject' : !byRole.get('object')?.length && v.word.valency !== 'intransitive' ? 'object' : undefined;
      if (!role) continue;
      byRole.set(role, [n]);
      unplaced.splice(unplaced.indexOf(n), 1);
    }
  if (!caseLanguage && v) {
    // No case: read subject and object from the clause order.
    const order = (syn.wordOrder === 'free' ? 'SVO' : syn.wordOrder).replace('V', '');
    // nouns joined by "and" take the role of the one they're joined to, not a place of their own
    const free = unplaced.filter((n) => !cc.coord?.has(n.tok));
    const before = free.filter((n) => n.tok < v.tok);
    const after = free.filter((n) => n.tok > v.tok);
    const vPos = (syn.wordOrder === 'free' ? 'SVO' : syn.wordOrder).indexOf('V');
    let seq = vPos === 0 ? after : vPos === 2 ? before : [...before, ...after];
    // "What do you see?": a question word put first, before another noun, is the object
    if (before.length >= 2 && before[0].word.special === 'question' && order.startsWith('SO')) seq = [before[1], before[0], ...seq.filter((n) => n !== before[0] && n !== before[1])];
    seq.slice(0, 2).forEach((n, i) => {
      const role: ClauseRole = order[i] === 'S' ? 'subject' : 'object';
      byRole.set(role, [...(byRole.get(role) ?? []), n]);
    });
    unplaced.splice(0, unplaced.length, ...unplaced.filter((n) => !seq.slice(0, 2).includes(n)));
    // a noun joined by "and" shares the role of the one it's joined to ("the king and the queen come")
    for (const n of [...unplaced]) {
      const partner = cc.coord?.get(n.tok);
      if (partner === undefined) continue;
      const role = [...byRole.entries()].find(([, ns]) => ns.some((x) => x.tok === partner))?.[0];
      if (!role) continue;
      byRole.set(role, [...(byRole.get(role) ?? []), n]);
      unplaced.splice(unplaced.indexOf(n), 1);
    }
    // "gives the child an apple": with no cases, two nouns after a verb of giving are the recipient, then the object
    const giving = v.word.valency === 'ditransitive' || v.word.meanings.some((m) => /^(to )?(give|show|tell|send|offer|bring|teach|hand|lend|pay|sell)$/i.test(m.gloss.trim()));
    const after2 = unplaced.find((n) => n.tok > v.tok);
    const o0 = (byRole.get('object') ?? [])[0];
    if (giving && after2 && o0 && o0.tok > v.tok && o0.tok < after2.tok) {
      byRole.set('indirect', [o0]);
      byRole.set('object', [after2]);
      unplaced.splice(unplaced.indexOf(after2), 1);
    }
  }
  for (const [role, ns] of byRole) for (const n of ns) roles.set(n.tok, role);
  // "want to run": the object belongs to the infinitive.
  // (with one hanging on another, "wants to try to take the city", to the innermost that can take one)
  const argVerb = (role: ClauseRole, n: Choice) => {
    if (purpose && infV && role === 'object') {
      // of two, the one beside the infinitive is its own; one alone is, unless the main verb can't do without it
      const side = /V$/.test(syn.wordOrder) ? -1 : 1;
      const os = (byRole.get('object') ?? []).filter((x) => !cc.coord?.has(x.tok));
      const its = [...os].sort((a, b) => Number((b.tok - infV.tok) * side > 0) - Number((a.tok - infV.tok) * side > 0) || Math.abs(a.tok - infV.tok) - Math.abs(b.tok - infV.tok))[0];
      const root = os.find((x) => x === n || cc.coord?.get(n.tok) === x.tok) ?? n;
      if (infV.word.valency === 'intransitive' || root !== its) return v;
      const cant = ['mismatch', 'wrong'].includes(fits(lang, infV.word, 'object', root.word)) && !['mismatch', 'wrong'].includes(fits(lang, v!.word, 'object', root.word));
      return os.length === 1 && v!.word.valency !== 'intransitive' && (cant || (v!.word.valency === 'transitive' && infV.word.valency !== 'transitive')) ? v : infV;
    }
    if (looseInf && role === 'object' && looseInf.i.word.valency !== 'intransitive') return looseInf.i;
    if (!infV || comp?.type !== 'infinitive' || role !== 'object') return v;
    const t = topInfs.find((x) => cc.halves && halfOf(x.tok) === halfOf(n.tok)) ?? infV;
    return [...chainOf(t)].reverse().find((x) => x.word.valency !== 'intransitive') ?? t;
  };
  if (v) {
    roles.set(v.tok, 'verb');
    for (const [role, ns] of byRole) for (const n of ns) links.push({ from: n.tok, to: argVerb(role, n).tok, type: role });
  }
  if (looseInf && v) {
    roles.set(looseInf.i.tok, looseInf.subject ? 'subject' : 'complement');
    links.push({ from: looseInf.i.tok, to: looseInf.subject ? v.tok : looseInf.a.tok, type: looseInf.subject ? 'subject' : 'complement' });
  }
  // Nouns joined by "and" fill one role together.
  const joined = (n: Choice) => cc.coord?.has(n.tok) && ch.some((x) => x.tok === cc.coord!.get(n.tok) && roles.get(x.tok) === roles.get(n.tok));
  // ("seeing the girl and holding the sword": what each participle takes is its own, not a pair)
  const ownOf = (k: number) => links.find((l) => l.from === k && phrasePtcps.some((p) => p.tok === l.to))?.to;
  for (const n of ch) if (cc.coord?.has(n.tok) && !(ownOf(n.tok) !== undefined && ownOf(cc.coord.get(n.tok)!) !== undefined && ownOf(n.tok) !== ownOf(cc.coord.get(n.tok)!))) links.push({ from: n.tok, to: cc.coord.get(n.tok)!, type: 'and', ...(cc.joinAfter?.has(n.tok) ? { joinTok: cc.joinAfter.get(n.tok) } : {}) });
  // the participle of a two-word verb agrees with the subject (gender, number, case)
  for (const x of pairs) {
    if (!v || x.verb.tok !== v.tok) continue;
    const s0 = (byRole.get('subject') ?? [])[0] ?? cc.shared?.subject;
    if (!s0) continue;
    const pcats = posCategories(lang, posOf(lang, x.p.word));
    const want: Bundle = {};
    for (const cat of pcats) {
      const sv = s0.bundle[cat.id] ?? fixedValues(lang, s0.word, ctx)[cat.id];
      if (sv !== undefined && x.p.bundle[cat.id] !== undefined && x.p.bundle[cat.id] !== sv) want[cat.id] = sv;
    }
    if (Object.keys(want).length) {
      const fixed = inflect(lang, x.p.word, { ...x.p.bundle, ...want }, ctx);
      issues.push({
        severity: 'error',
        token: x.p.tok,
        kind: 'grammar',
        message: `The ${x.obligation ? 'gerundive' : 'participle'} should agree with the subject in ${Object.keys(want).map((c) => lang.grammar.categories.find((k) => k.id === c)?.name.toLowerCase() ?? c).join(' and ')}.`,
        suggestion: spell(fixed.ipa, lang.orthography),
      });
    }
  }
  const subjAll = byRole.get('subject') ?? [];
  const subj = subjAll.filter((n) => !joined(n));
  // "Openo es ri?" (Who are you?): with "to be", the question word is what's said of the other noun, which the verb goes with
  if (subj.length > 1 && v && isCopula(v.word) && subj[0].word.special === 'question') subj.push(subj.shift()!);
  const obj = (byRole.get('object') ?? []).filter((n) => !joined(n));
  const coordSubject = subjAll.length > subj.length;
  if (purpose) for (let k = obj.length - 1; k >= 0; k--) if (links.some((l) => l.from === obj[k].tok && l.to === infV?.tok)) obj.splice(k, 1);
  if (looseInf) for (let k = obj.length - 1; k >= 0; k--) if (links.some((l) => l.from === obj[k].tok && l.to === looseInf.i.tok)) obj.splice(k, 1);
  // "Kor mon rire vest" (wants to be a king): with "to be" among the infinitives, a second noun in the subject's case, or
  // the only one when nothing else is said of him, is what somebody wants to be
  {
    const be = attached.find((c) => isCopula(c.word) && !governs.has(c.tok));
    const free = subj.filter((n) => !pronIds.has(n.word.posId) && !n.word.special);
    if (be && comp?.type === 'infinitive' && free.length && (subj.length === 2 || (subj.length === 1 && !ch.some((c) => c !== v && c !== be && c !== subj[0] && c.kind !== 'other' && !links.some((l) => l.from === c.tok && l.type === 'possessor' && l.to === subj[0].tok))))) {
      const pn = [...free].sort((a, b) => Math.abs(a.tok - be.tok) - Math.abs(b.tok - be.tok) || b.tok - a.tok)[0];
      subj.splice(subj.indexOf(pn), 1);
      roles.set(pn.tok, 'complement');
      const l = links.find((x) => x.from === pn.tok && x.type === 'subject');
      if (l) Object.assign(l, { type: 'complement', to: be.tok });
    } else if (be && comp?.type === 'infinitive' && subj.length === 2 && !free.length && subj.filter((n) => n.word.special === 'question').length === 1) {
      // "Openo is rire tarat?" (Who could he be?)
      const q = subj.find((n) => n.word.special === 'question')!;
      subj.splice(subj.indexOf(q), 1);
      roles.set(q.tok, 'complement');
      const l = links.find((x) => x.from === q.tok && x.type === 'subject');
      if (l) Object.assign(l, { type: 'complement', to: be.tok });
    } else if (be && v?.word.complement?.type === 'infinitive' && obj.length === 1 && !pronIds.has(obj[0].word.posId) && !obj[0].word.special && !be.word.caseFrame?.object) {
      // "Kor monm rire vest": the same with the noun in the object's case
      const l = links.find((x) => x.from === obj[0].tok && x.type === 'object' && x.to === be.tok);
      if (l) {
        roles.set(obj[0].tok, 'complement');
        l.type = 'complement';
        obj.splice(0, 1);
      }
    }
  }
  // "pater rex est" (the father is a king): with "to be", the second noun in the subject's case is what's said of the first
  // "rex eram" (I was the king): with "to be" in the 1st or 2nd person, a noun in the subject's case is what's said of it
  const pronPosIds = new Set(once(ctx, 'pron', () => pronounPos(lang)).map((p) => p.id));
  if (subj.length === 1 && v && (isCopula(v.word) || linkingOf(v.word) === 'subject') && !pronPosIds.has(subj[0].word.posId)) {
    // the verb's person, from a value like "1st" / "1" / "first"
    const vp = Object.entries(v.bundle)
      .map(([cid, vid]) => lang.grammar.categories.find((c) => c.id === cid)?.values.find((x) => x.id === vid))
      .map((x) => (x ? (/^1|^first/i.test(x.abbr) || /^(1st|first)/i.test(x.name) ? 1 : /^2|^second/i.test(x.abbr) || /^(2nd|second)/i.test(x.name) ? 2 : undefined) : undefined))
      .find(Boolean);
    if (vp === 1 || vp === 2) {
      const pn = subj.splice(0)[0];
      roles.set(pn.tok, 'complement');
      const l = links.find((x) => x.from === pn.tok && x.type === 'subject');
      if (l) l.type = 'complement';
    }
  }
  // "Lucius Brutus venit", "rex Tarquinius venit": two in the same case side by side, one of them a name
  for (const ns of [subj, obj]) {
    if (ns.length !== 2 || !v || isCopula(v.word) || linkingOf(v.word) || Math.abs(ns[0].tok - ns[1].tok) !== 1 || !ns.some((n) => /^[A-Z]/.test(primaryGloss(n.word))) || ns.some((n) => pronPosIds.has(n.word.posId) || n.word.special)) continue;
    const both = (n: Choice) => ({ ...fixedOf(n), ...n.bundle });
    const [b0, b1] = ns.map(both);
    if (syn.verbAgreesWith.some((c) => b0[c] !== undefined && b1[c] !== undefined && b0[c] !== b1[c])) continue;
    const n = ns.splice(1)[0];
    roles.delete(n.tok);
    for (let k = links.length - 1; k >= 0; k--) if (links[k].from === n.tok) links.splice(k, 1);
    links.push({ from: n.tok, to: ns[0].tok, type: 'beside' });
    // ("populus Romanus": the describing word, where it can be one)
    penalty += 0.3;
  }
  if (subj.length > 1 && v && (isCopula(v.word) || linkingOf(v.word) === 'subject')) {
    // with "remain", "become" (not "to be") another reading, such as an owner ("spes victoriae manet"), comes first
    if (!isCopula(v.word)) penalty += 0.6;
    // one thing isn't several ("liber pueri … est" = the boy's book is, not "the book is the boys"): a preference
    const manyOf = (n: Choice) => Object.entries(n.bundle).map(([cid, vid]) => { const c = lang.grammar.categories.find((x) => x.id === cid); return c && numberPerson(c, vid).plural; }).find((x) => x !== undefined);
    if (!pronPosIds.has(subj[0].word.posId) && manyOf(subj[0]) === false && subj.slice(1).some((n) => manyOf(n) === true && !pronPosIds.has(n.word.posId))) penalty += 0.3;
    for (const pn of subj.splice(1)) {
      roles.set(pn.tok, 'complement');
      const l = links.find((x) => x.from === pn.tok && x.type === 'subject');
      if (l) l.type = 'complement';
    }
  }
  if (subj.length > 1 && infV && comp?.type === 'accInf') {
    const sc = comp.subjectCase && Object.keys(comp.subjectCase).length ? comp.subjectCase : syn.roleMarking.object!;
    const fixed = inflect(lang, subj[1].word, { ...subj[1].bundle, ...sc }, ctx);
    issues.push({
      severity: 'error',
      token: subj[1].tok,
      message: `After “${words(v)}”, the subject of the infinitive is in the ${caseName(lang, sc)}.`,
      suggestion: spell(fixed.ipa, lang.orthography),
    });
  } else if (subj.length > 1 && !(!v && (syn.copulaDrop ?? 'never') !== 'never')) issues.push({ severity: 'warning', token: subj[1].tok, message: `Two subjects in one clause. Join them with a word for “and”, or put one in another case.` });
  // "Marcum consulem fecerunt" (made Marcus consul): the second is what's said of the object
  if (obj.length > 1 && v && linkingOf(v.word) === 'object') {
    for (const pn of obj.splice(1)) {
      roles.set(pn.tok, 'complement');
      const l = links.find((x) => x.from === pn.tok && x.type === 'object');
      if (l) l.type = 'complement';
    }
  }
  if (obj.length > 1) issues.push({ severity: 'warning', token: obj[1].tok, message: `Two objects in one clause.` });
  // "to be" has no object: "es pene rir" is "you are good", not "(it) is … me"
  const copulaObject = !!v && isCopula(v.word) && obj.length > 0 && !v.word.caseFrame?.object;
  if (copulaObject) issues.push({ severity: 'warning', token: obj[0].tok, message: `“${words(v!)}” (be) doesn't take an object; this reads more naturally as the subject.` });
  // A clause after "and" with no subject or object of its own shares those of the clause before.
  let sharedSubject: Choice | undefined;
  if (v && !subj.length && cc.shared?.subject) {
    const s0 = cc.shared.subject;
    const agrees = syn.verbAgreesWith.every((cat) => !(cat in v.bundle) || (s0.bundle[cat] ?? syn.nounAgreement[cat]) === undefined || v.bundle[cat] === (s0.bundle[cat] ?? syn.nounAgreement[cat]));
    if (agrees) {
      sharedSubject = s0;
      links.push({ from: s0.tok, to: v.tok, type: 'subject', shared: true });
      // "Dom bona rit ato es gert" (the house is good and it runs): after a thing, beside a verb that takes no object, a
      // word that is "you" and "it" is "it"
      if (v.word.valency === 'intransitive' && !s0.word.kinds?.includes('person') && !pronPosIds.has(s0.word.posId) && isNeuter(lang, { ...fixedOf(s0), ...s0.bundle }) && ch.some((c) => c !== v && cc.alsoIt?.has(c.tok) && links.some((l) => l.from === c.tok && l.to === v.tok && ['object', 'location', 'indirect'].includes(l.type)))) penalty += 0.2;
    }
  }
  if (v && !obj.length && !unplaced.length && !infV && cc.shared?.object && v.word.valency !== 'intransitive' && (!comp || comp.type !== 'question')) {
    const o0 = cc.shared.object;
    const f = fits(lang, v.word, 'object', o0.word);
    if (f !== 'mismatch' && f !== 'wrong') {
      links.push({ from: o0.tok, to: v.tok, type: 'object', shared: true });
      obj.push(o0);
    }
  }
  if (verbs.length > 1) issues.push({ severity: 'warning', token: verbs[1].tok, message: `Two verbs in one clause. Split the sentence or join the clauses with a connecting word.` });

  // A noun in a case with its own meaning ("in", "from") tells where or how: it hangs on the verb.
  const roleCats = new Set(Object.values(syn.roleMarking).flatMap((m) => Object.keys(m ?? {})));
  const meaningful = (n: Choice) =>
    Object.entries(n.bundle).some(([cid, vid]) => {
      if (!roleCats.has(cid)) return false;
      if (Object.values(syn.roleMarking).some((m) => m?.[cid] === vid)) return false;
      const c = lang.grammar.categories.find((x) => x.id === cid);
      return !!c && !!casePrep(c, vid);
    });
  for (const n of [...unplaced]) {
    if (!v || !meaningful(n)) continue;
    unplaced.splice(unplaced.indexOf(n), 1);
    roles.set(n.tok, 'location');
    links.push({ from: n.tok, to: v.tok, type: 'oblique' });
  }
  // "Moni drokist skelet pugnise yubunon" (ordered the soldiers to fight with the sword): between an infinitive and its
  // own subject or object, or right before it, a "with" / "in" / "by" phrase is the infinitive's
  if (v && attached.length)
    for (const l of links) {
      if (l.to !== v.tok || l.shared || !['indirect', 'location', 'instrument', 'oblique'].includes(l.type)) continue;
      const next = attached.filter((x) => x.tok > l.from).sort((a, b) => a.tok - b.tok)[0];
      const prev = attached.filter((x) => x.tok < l.from).sort((a, b) => b.tok - a.tok)[0];
      const ownUpTo = (to: number) => ch.every((x) => x.tok <= l.from || x.tok >= to || links.some((y) => y.from === x.tok && (y.to === l.from || (!y.shared && y.type === 'object' && y.to === to))) || x.kind === 'adjective' || links.some((y) => y.from === x.tok && y.type === 'possessor'));
      const argBefore = (i: Choice) => links.some((y) => y.to === i.tok && !y.shared && (y.type === 'subject' || y.type === 'object') && y.from < l.from);
      const i = next && !(v.tok > l.from && v.tok < next.tok) && (argBefore(next) || ownUpTo(next.tok)) ? next : !next && prev && v.tok < prev.tok ? prev : undefined;
      if (!i) continue;
      // someone it's given to stays with a verb that takes one ("allows the boy to run")
      if (l.type === 'indirect') {
        const takes = (w: Word) => w.valency === 'ditransitive' || !!w.caseFrame?.indirect || (!!w.caseFrame?.object && !!syn.roleMarking.indirect && matches(w.caseFrame.object, syn.roleMarking.indirect));
        if (!takes(i.word) || (takes(v.word) && !argBefore(i))) continue;
      }
      l.to = i.tok;
    }
  // Nouns in a case the verb doesn't take.
  for (const n of unplaced) {
    penalty += 0.5;
    if (!v) continue;
    const vg = words(v);
    const wantObj = v.word.caseFrame?.object;
    if (wantObj && !obj.some((o) => matches(o.bundle, wantObj) && o.tok !== n.tok) && v.word.valency !== 'intransitive') {
      const fixed = inflect(lang, n.word, { ...n.bundle, ...wantObj }, ctx);
      issues.push({
        severity: 'error',
        token: n.tok,
        message: `“${vg}” takes its object in the ${caseName(lang, wantObj)}.`,
        suggestion: spell(fixed.ipa, lang.orthography),
      });
    } else issues.push({ severity: 'warning', token: n.tok, message: `“${words(n)}” isn't linked to anything: “${vg}” doesn't take a noun in this form.` });
  }
  // An intransitive verb with its object case means going somewhere when that case has an English meaning ("to").
  const goal = (o: Choice) => Object.entries(syn.roleMarking.object ?? {}).some(([cid, vid]) => o.bundle[cid] === vid && !!casePrep(lang.grammar.categories.find((c) => c.id === cid)!, vid));
  if (v && obj.length && v.word.valency === 'intransitive' && !goal(obj[0])) issues.push({ severity: 'note', token: obj[0].tok, message: `“${words(v)}” is marked as taking no object.` });
  // a passive verb has no object of its own: "the letter was written"
  const passive = !!v && Object.entries(v.bundle).some(([cid, vid]) => {
    const c = lang.grammar.categories.find((x) => x.id === cid);
    return !!c && valueMeans(c, vid) === 'passive' && !deponentIn(lang, v.word, v.bundle);
  });
  if (v && !obj.length && !infV && !passive && !cc.quoteObject && !pairs.some((x) => x.obligation && x.verb.tok === v.tok) && !elided && v.word.valency === 'transitive' && caseLanguage && !unplaced.length) issues.push({ severity: 'note', token: v.tok, message: `“${words(v)}” usually takes an object.` });

  // 3. Clause order: a soft or hard preference.
  const clauseRule = orderRule(syn, 'clause');
  const clauseSev = orderSeverity(clauseRule.strength);
  // verb second: in a main clause exactly one phrase before the verb that carries person ("Der Junge das Buch liest" is wrong)
  if (v && syn.verbSecond && !joiner && !cc.relative) {
    const finiteTok = pairs.find((x) => x.verb.tok === v.tok)?.h.tok ?? v.tok;
    const before = ch.filter((c) => c.tok < finiteTok && (c.kind === 'noun' || c.kind === 'adverb' || c.kind === 'adposition') && !links.some((l) => l.from === c.tok && (l.type === 'modifier' || l.type === 'possessor' || l.type === 'and')) && !links.some((l) => l.to === c.tok && l.type === 'adposition' && false));
    const phrases = before.filter((c) => !(c.kind === 'noun' && links.some((l) => l.from === c.tok && l.type === 'adposition'))).length;
    if (phrases > 1) issues.push({ severity: 'warning', kind: 'order', token: v.tok, message: `In ${name}, the verb comes second: one phrase before it, the rest after.` });
  }
  // verb second: the verb is second (or last after a joining word), whatever stands first
  if (v && clauseSev && syn.wordOrder !== 'free' && caseLanguage && !syn.verbSecond) {
    // "rin dulaeb tiri" (there is a boy in the house): "to be" first, with a subject and nothing said of it, is no unusual order
    const thereIs = existentialMode(syn) === 'beFirst' && isCopula(v.word) && v.tok === Math.min(...ch.map((x) => x.tok)) && subj.length === 1 && !ch.some((c) => c.kind === 'adjective' && links.some((l) => l.from === c.tok && l.to === subj[0].tok)) && !links.some((l) => l.type === 'complement' && l.to === v.tok && !(purpose && l.from === infV?.tok));
    // a relative or question word stands at the start of its clause wherever its role would put it ("werus riri pumin")
    const fronted = (c?: Choice) => !!c && (c.word.special === 'relative' || c.word.special === 'question') && c.tok === Math.min(...ch.map((x) => x.tok));
    const ownObj = obj.find((o) => ch.includes(o) && !fronted(o));
    // a two-word verb stands where its helper stands (the participle may come first: "laudata mater est")
    const pos: Record<string, number | undefined> = { S: fronted(subj[0]) ? undefined : subj[0]?.tok, O: ownObj?.tok, V: pairs.find((x) => x.verb.tok === v.tok)?.h.tok ?? v.tok };
    const present = syn.wordOrder.split('').filter((k) => pos[k] !== undefined);
    const actual = [...present].sort((a, b) => pos[a]! - pos[b]!);
    if (present.join('') !== actual.join('') && !thereIs) {
      const names: Record<string, string> = { S: 'subject', O: 'object', V: 'verb' };
      issues.push({
        severity: clauseSev,
        kind: 'order',
        token: -1,
        message:
          clauseRule.strength === 'always'
            ? `${name} puts the ${present.map((k) => names[k]).join(', then the ')} in that order (${syn.wordOrder}); here it is ${actual.map((k) => names[k]).join(', ')}.`
            : `Unusual order (${actual.join('')}); ${name} usually has ${syn.wordOrder}. Fine if it's for emphasis or style.`,
      });
    }
  }

  // 4. Subject–verb agreement, wherever they stand.
  if (v) {
    const s = subj[0] ?? sharedSubject;
    for (const cat of syn.verbAgreesWith) {
      if (!(cat in v.bundle)) continue;
      const want = s ? s.bundle[cat] ?? syn.nounAgreement[cat] : undefined;
      // Two subjects joined by "and" take a plural verb (or one agreeing with the nearer subject).
      const c0 = lang.grammar.categories.find((x) => x.id === cat);
      const plural = coordSubject && /number/i.test(c0?.name ?? '') ? c0?.values.find((x) => /plural/i.test(x.name) || x.abbr.toUpperCase() === 'PL') : undefined;
      if (plural && v.bundle[cat] === plural.id) continue;
      // "Tiri ato tara gerin": one for the two of them is possible (it agrees with the nearer one), but worth a word
      if (plural && numberPerson(c0!, v.bundle[cat]).plural === false && !subjAll.some((n) => cc.notAnd?.has(n.tok))) {
        const fixed = inflect(lang, v.word, { ...v.bundle, [cat]: plural.id }, ctx);
        const sg = spell(v.entry.ipa, lang.orthography), pl = spell(fixed.ipa, lang.orthography);
        if (!fixed.missing && fixed.ipa && pl !== sg) unscored.push({ severity: 'note', kind: 'grammar', token: v.tok, message: `Two subjects joined by “and” usually take a plural verb.`, suggestion: pl });
      }
      // "neither the boy nor you run": it may go with the nearer one
      if (want && v.bundle[cat] !== want && coordSubject && subjAll.some((n) => n !== s && Math.abs(n.tok - v.tok) < Math.abs(s!.tok - v.tok) && syn.verbAgreesWith.every((x) => !(x in v.bundle) || (n.bundle[x] ?? syn.nounAgreement[x]) === undefined || v.bundle[x] === (n.bundle[x] ?? syn.nounAgreement[x])))) continue;
      if (want && v.bundle[cat] !== want) {
        const c = lang.grammar.categories.find((x) => x.id === cat);
        const fixed = inflect(lang, v.word, { ...v.bundle, [cat]: want }, ctx);
        issues.push({
          severity: 'error',
          token: v.tok,
          message: `The verb should agree with its subject in ${c?.name.toLowerCase() ?? cat} (${c?.values.find((x) => x.id === want)?.name ?? want}).`,
          suggestion: spell(fixed.ipa, lang.orthography),
        });
      }
    }
  }

  // 5. Meanings: does the subject / object suit the verb?
  if (v) {
    // with a passive verb the subject is what it's done to ("the letter was written")
    const passiveV = Object.entries(v.bundle).some(([cid, vid]) => { const c = lang.grammar.categories.find((x) => x.id === cid); return !!c && valueMeans(c, vid) === 'passive'; }) && !v.word.deponent;
    for (const [role, n] of (passiveV ? [['object', subj[0]]] : [['subject', subj[0]], ['object', obj[0]]]) as [MeaningRole, Choice | undefined][]) {
      if (!n || !ch.includes(n) || (role === 'object' && infV && comp?.type === 'infinitive' && !purpose)) continue;
      const f = fits(lang, v.word, role, n.word);
      if (f !== 'mismatch' && f !== 'wrong') continue;
      const vg = words(v);
      const ng = words(n);
      const req = describeRequirement(lang, requirement(v.word, role));
      const doer = role === 'subject' ? `“${vg}” is done by ${req}` : `“${vg}” is done to ${req}`;
      issues.push({
        // (with a verb that takes no object there's nothing else it could mean: only a note)
        severity: f === 'wrong' ? 'error' : role === 'subject' && v.word.valency === 'intransitive' ? 'note' : 'warning',
        kind: 'meaning',
        token: n.tok,
        message: f === 'wrong' ? `You marked “${ng}” as the ${role} of “${vg}” as a mistake.` : `${doer}; “${ng}” is ${describeNoun(lang, n.word)}.`,
        meaning: { key: markKey(v.word.id, role, n.word.id), verbId: v.word.id, nounId: n.word.id, role, marked: f === 'wrong' ? 'wrong' : undefined },
      });
    }
  }

  const numberIsPlural = (b: Bundle) => Object.entries(b).some(([c, x]) => { const cat = lang.grammar.categories.find((k) => k.id === c); return !!cat && numberPerson(cat, x).plural === true; });
  // 6. Adjectives: linked to the noun they agree with, anywhere in the clause.
  const adjRule = orderRule(syn, 'adjective');
  // "der alte Mann": the article before a noun, for the ending it asks of the adjectives
  const articleBefore = (headTok: number) => ch.find((x) => (isArticle(syn, x.word) || (once(ctx, 'pron', () => pronounPos(lang)).some((pp) => pp.id === x.word.posId) && x.kind === 'adjective')) && x.tok < headTok && !ch.some((y) => y.tok > x.tok && y.tok < headTok && y.kind !== 'adjective'));
  for (const a of ch.filter((c) => c.kind === 'adjective' && !standIn.has(c.tok) && !taken.has(c.tok))) {
    roles.set(a.tok, 'modifier');
    const cats = posCategories(lang, posOf(lang, a.word)).filter((c) => !syn.adjectiveAgreesWith || syn.adjectiveAgreesWith.includes(c.id));
    const mismatches = (n: Choice) => cats.filter((c) => n.bundle[c.id] && a.bundle[c.id] !== n.bundle[c.id]);
    const side = a.word.participleOf ? participleSide(syn) : syn.adjective;
    const sideOk = (n: Choice) => (side === 'after' ? n.tok < a.tok : n.tok > a.tok);
    const dist = (n: Choice) => Math.abs(n.tok - a.tok);
    // "Tirm gerare vir rit" (it's true that the girl ran): said of the clause
    const sureOf = sureThat && !subj.length && (isSure(a) || (thatClause && !a.word.participleOf && !isArticle(syn, a.word))) && matches(a.bundle, syn.roleMarking.subject);
    if (sureOf) continue;
    // "Kor plusom gert" (runs more): in the object's case beside a verb that takes none, it says how much
    if (v && !isInf(v) && v.word.valency === 'intransitive' && a.word.meanings.some((m) => /^(more|less|much|most)$/i.test(m.gloss.trim())) && matches(a.bundle, syn.roleMarking.object) && !matches(a.bundle, syn.roleMarking.subject) && !nouns.some((n) => matches(n.bundle, syn.roleMarking.object))) {
      roles.set(a.tok, 'object');
      links.push({ from: a.tok, to: v.tok, type: 'object' });
      continue;
    }
    // "Kor tirm plusom mort" (loves the girl more): the same beside one girl, who can't be more
    const muchOf = v && !isInf(v) && v.word.valency !== 'ditransitive' && a.kind === 'adjective' && a.word.meanings.some((m) => /^more$/i.test(m.gloss.trim())) && matches(a.bundle, syn.roleMarking.object) && !matches(a.bundle, syn.roleMarking.subject)
      ? (byRole.get('object') ?? []).filter((n) => n.kind === 'noun') : [];
    if (muchOf.length === 1 && !(numberIsPlural(muchOf[0].bundle) && numberIsPlural(a.bundle)) && !muchOf[0].word.kinds?.some((k) => k === 'substance' || k === 'idea')) {
      roles.set(a.tok, 'object');
      links.push({ from: a.tok, to: v!.tok, type: 'object' });
      continue;
    }
    // Best noun: agrees, then on the usual side, then nearest.
    // (within its own half of "ordered … to stand and … to run", when a noun there agrees)
    const near = cc.halves ? nouns.filter((n) => halfOf(n.tok) === halfOf(a.tok)) : allNouns;
    if (looseInf?.subject && looseInf.a === a) {
      links.push({ from: a.tok, to: looseInf.i.tok, type: 'modifier' });
      continue;
    }
    if ([...partOf.values()].includes(a) && v) {
      const r = (['subject', 'object', 'indirect'] as ClauseRole[]).find((x) => matches(a.bundle, frame[x]));
      if (r) {
        roles.set(a.tok, r);
        links.push({ from: a.tok, to: argVerb(r, a)!.tok, type: r });
        byRole.set(r, [...(byRole.get(r) ?? []), a]);
        if (r === 'object') for (let k = issues.length - 1; k >= 0; k--) if (issues[k].token === v.tok && /usually takes an object/.test(issues[k].message)) issues.splice(k, 1);
        if (r === 'subject') for (const cat of syn.verbAgreesWith) if (a.bundle[cat] !== undefined && v.bundle[cat] !== undefined && a.bundle[cat] !== v.bundle[cat]) issues.push({ severity: 'error', token: v.tok, message: `The verb should agree with its subject in ${lang.grammar.categories.find((x) => x.id === cat)?.name.toLowerCase() ?? cat}.` });
        continue;
      }
    }
    // … and that "more", a describing word for no noun here, is what's said
    if (v && a.kind === 'adjective' && a.word.meanings.some((m) => /^more$/i.test(m.gloss.trim())) && !near.some((n) => !mismatches(n).length) && !(byRole.get('object') ?? []).length && links.some((l) => l.to === a.tok && l.type === 'modifier')) {
      roles.set(a.tok, 'object');
      links.push({ from: a.tok, to: v.tok, type: 'object' });
      byRole.set('object', [a]);
      for (let k = issues.length - 1; k >= 0; k--) if (issues[k].token === v.tok && /usually takes an object/.test(issues[k].message)) issues.splice(k, 1);
      continue;
    }
    // "said no more", "are no different": a "no" that goes with no noun, right before "more" or what's said of the subject
    if (a.word.meanings.some((m) => /^(no|none)$/i.test(m.gloss.trim())) && !near.some((n) => !mismatches(n).length)) {
      const y = ch.find((c) => c.tok === a.tok + 1);
      const more = y?.kind === 'adverb' && comparatives.includes(y) || (y && y.kind !== 'verb' && y.word.meanings.some((m) => /^more$/i.test(m.gloss.trim())));
      if (y && (more || (y.kind === 'adjective' && !y.word.participleOf && !!v && isCopula(v.word) && (!!byRole.get('subject')?.length || Object.entries(v.bundle).some(([c, x]) => { const cat = lang.grammar.categories.find((k) => k.id === c); return !!cat && [1, 2].includes(numberPerson(cat, x).person ?? 0); }))))) {
        links.push({ from: a.tok, to: y.tok, type: 'modifier' });
        continue;
      }
    }
    if (a === elided?.p) {
      roles.set(a.tok, 'complement');
      continue;
    }
    // "Bonus esse vult", "Kor bono rire vest" (wants to be good): with nothing else said of the one who wants to be
    // something, it's what he wants to be
    const beInf = attached.find((c) => isCopula(c.word) && !governs.has(c.tok));
    if (beInf && comp?.type === 'infinitive' && !a.word.participleOf && !isArticle(syn, a.word) && !once(ctx, 'pron', () => pronounPos(lang)).some((pp) => pp.id === a.word.posId) && matches(a.bundle, syn.roleMarking.subject) && !links.some((l) => l.to === beInf.tok && l.type === 'complement')
      && subj.length < 2 && !ch.some((c) => c.kind === 'adposition' || roles.get(c.tok) === 'location' || roles.get(c.tok) === 'complement' && c.kind === 'noun') && !(subj[0] && cats.some((c) => subj[0].bundle[c.id] && a.bundle[c.id] !== subj[0].bundle[c.id]))
      && !ch.some((c) => c !== a && c.kind === 'adjective' && !c.word.participleOf && !isArticle(syn, c.word) && matches(c.bundle, syn.roleMarking.subject) && Math.abs(c.tok - beInf.tok) < Math.abs(a.tok - beInf.tok))) {
      roles.set(a.tok, 'complement');
      links.push({ from: a.tok, to: beInf.tok, type: 'complement' });
      continue;
    }
    // "Kor tirm bonam rire vesre dikt" (says that the girl wants to be good): the same of whoever the infinitive is about
    if (beInf && comp?.type === 'accInf' && a.kind === 'adjective' && Math.abs(a.tok - beInf.tok) === 1 && !a.word.participleOf && !isArticle(syn, a.word) && !pronIds.has(a.word.posId) && !links.some((l) => l.to === beInf.tok && (l.type === 'complement' || l.type === 'subject'))) {
      const over = [...governs].find(([, x]) => x === beInf)?.[0];
      const who = over === undefined ? undefined : ch.find((c) => links.some((l) => l.from === c.tok && l.to === over && l.type === 'subject'));
      if (who && cats.every((c) => { const x = who.bundle[c.id] ?? fixedOf(who)[c.id]; return x === undefined || a.bundle[c.id] === undefined || x === a.bundle[c.id]; })) {
        roles.set(a.tok, 'complement');
        links.push({ from: a.tok, to: beInf.tok, type: 'complement' });
        continue;
      }
    }
    if (phrasePtcps.includes(a) && !nouns.some((n) => !cc.phrase!.includes(n.tok) && matches(n.bundle, syn.roleMarking.subject))) continue;
    const nothingBut = otherOf(a);
    if (nothingBut) {
      links.push({ from: a.tok, to: nothingBut.tok, type: 'modifier' });
      continue;
    }
    const pool = seenDoing?.a === a ? [seenDoing.n] : phrasePtcps.includes(a) ? nouns.filter((n) => !cc.phrase!.includes(n.tok)) : comparatives.includes(a) || comparatives.some((c) => otherOf(c) === a) ? nouns.filter((n) => !standards.some((s) => s.n === n)) : near.some((n) => !mismatches(n).length) ? near : allNouns;
    // "as good as him": the adjective isn't said of the pronoun after "as"
    const likePron = (n: Choice) => n.kind !== 'noun' && links.some((l) => l.type === 'adposition' && l.from === n.tok && ch.some((c) => c.tok === l.to && c.kind === 'adposition' && wordKind(syn, c.word) !== 'adposition'));
    // ("Kor mon lik bono rit": the boy is as good as the king)
    const likeNoun = (n: Choice) => !!v && isCopula(v.word) && a.tok === v.tok - 1 && links.some((l) => l.type === 'adposition' && l.from === n.tok && ch.some((c) => c.tok === l.to && c.tok > n.tok && c.tok < a.tok && c.word.meanings.some((m) => /^(like|as)$/i.test(m.gloss.trim()))));
    const ranked = pool.filter((n) => !likePron(n) && !likeNoun(n)).sort((x, y) => mismatches(x).length - mismatches(y).length || Number(sideOk(y)) - Number(sideOk(x)) || dist(x) - dist(y));
    // an article goes with the next noun after it ("der Mann hat kein Haus"), past any adjectives
    const artHead = isArticle(syn, a.word) ? [...pool].filter((n) => n.tok > a.tok && !ch.some((x) => x.tok > a.tok && x.tok < n.tok && x.kind !== 'adjective')).sort((x, y) => x.tok - y.tok)[0] : undefined;
    // "ex eo loco", "his de causis", "magna cum laude": a word just after the preposition, or just before it, goes with
    // the preposition's own noun when it agrees
    const ppHead = (() => {
      const adpAt = (k: number) => ch.find((x) => x.tok === k && x.kind === 'adposition');
      const prev = ch.filter((x) => x.tok < a.tok).sort((x, y) => y.tok - x.tok)[0];
      const next = ch.filter((x) => x.tok > a.tok).sort((x, y) => x.tok - y.tok)[0];
      const adp = prev && adpAt(prev.tok) ? prev : next && adpAt(next.tok) ? next : undefined;
      if (!adp) return undefined;
      const objTok = links.find((l) => l.type === 'adposition' && l.to === adp.tok)?.from;
      const n = objTok !== undefined ? pool.find((x) => x.tok === objTok) : undefined;
      return n && n.tok > a.tok && !mismatches(n).length ? n : undefined;
    })();
    // "Das ist das Haus": an article with no noun after it is likelier another word ("das" = that)
    if (isArticle(syn, a.word) && !artHead) penalty += 2;
    const head = absolutes.find((x) => x.p === a)?.n ?? artHead ?? ppHead ?? ranked[0];
    if (!head) {
      // "Omnia vidi" (I saw everything), "Bonum amo": alone, in a case the verb has no noun for, it stands for a noun
      const person12 = v && Object.entries(v.bundle).some(([cid, vid]) => { const c = lang.grammar.categories.find((x) => x.id === cid); return !!c && [1, 2].includes(numberPerson(c, vid).person ?? 0); });
      const need = v && !a.word.participleOf && !isArticle(syn, a.word) && !isCopula(v.word) && (!linkingOf(v.word) || (linkingOf(v.word) === 'object' && !ch.some((c) => c !== a && c.kind === 'adjective') && a.word.meanings.some((m) => PART_OF.test(m.gloss.trim())))) ? (['object', 'subject', 'indirect'] as ClauseRole[]).find((r) => Object.keys(syn.roleMarking[r] ?? {}).length > 0 && matches(a.bundle, syn.roleMarking[r]) && !(byRole.get(r) ?? []).length && (r === 'object' ? v.word.valency !== 'intransitive' : r === 'indirect' ? v.word.valency === 'ditransitive' : !person12)) : undefined;
      if (need && v) {
        roles.set(a.tok, need);
        links.push({ from: a.tok, to: v.tok, type: need });
        byRole.set(need, [...(byRole.get(need) ?? []), a]);
        if (need === 'object') for (let k = issues.length - 1; k >= 0; k--) if (issues[k].token === v.tok && /usually takes an object/.test(issues[k].message)) issues.splice(k, 1);
        if (need === 'subject' && syn.verbAgreesWith.some((cat) => a.bundle[cat] !== undefined && v.bundle[cat] !== undefined && a.bundle[cat] !== v.bundle[cat])) penalty += 1.5;
        // ("Multa dicit": says many things, not "much says")
        if (need === 'subject' && v.word.valency !== 'intransitive' && !(byRole.get('object') ?? []).length && a.word.meanings.some((m) => PART_OF.test(m.gloss.trim()))) penalty += 0.2;
        penalty += 0.2;
        continue;
      }
      // "Omnia bona sunt" (everything is good): one that says how many is the subject, another what's said of it
      if (v && isCopula(v.word) && !subj.length && a.word.meanings.some((m) => PART_OF.test(m.gloss.trim())) && !a.word.participleOf && matches(a.bundle, syn.roleMarking.subject) && ![...links].some((l) => l.to === v.tok && l.type === 'subject') && ch.some((c) => c !== a && c.kind === 'adjective' && matches(c.bundle, syn.roleMarking.subject) && !c.word.meanings.some((m) => PART_OF.test(m.gloss.trim())))) {
        roles.set(a.tok, 'subject');
        links.push({ from: a.tok, to: v.tok, type: 'subject' });
        continue;
      }
      // with "to be" and no subject said ("Lararo ris!" = be praised!) it's what's said of the one meant
      // ("Good." is an answer)
      if (!(v && isCopula(v.word)) && !(cc.whole && ch.length === 1)) issues.push({ severity: 'warning', token: a.tok, message: `“${words(a)}” describes something, but there's no noun here for it to go with.` });
      continue;
    }
    // "Nihil boni" (nothing good), "aliquid novi": the owner's form after "nothing", "something"
    {
      const some = nouns.find((n) => n.tok === a.tok - 1 && n.word.meanings.some((m) => NOTHING_OF.test(m.gloss.trim())));
      const one = Object.entries(a.bundle).every(([cid, vid]) => { const c = lang.grammar.categories.find((x) => x.id === cid); return !c || (numberPerson(c, vid).plural !== true && (genderOf(c, vid) ?? 'n') === 'n'); });
      if (some && one && !a.word.participleOf && Object.keys(syn.roleMarking.possessor ?? {}).length && matches(a.bundle, syn.roleMarking.possessor) && !matches(some.bundle, syn.roleMarking.possessor)) {
        roles.set(a.tok, 'modifier');
        links.push({ from: a.tok, to: some.tok, type: 'modifier' });
        continue;
      }
    }
    // "quarum unam incolunt Belgae" (of which the Belgae inhabit one): an adjective in a case no noun near it has,
    // that the verb still needs, stands for a noun ("one", "the good one")
    {
      const caseIds = new Set(Object.values(syn.roleMarking).flatMap((m) => Object.keys(m ?? {})));
      const caseOff = mismatches(head).some((c) => caseIds.has(c.id));
      const need = v && !absolutes.some((x) => x.p === a) ? (['object', 'subject'] as ClauseRole[]).find((r) => matches(a.bundle, syn.roleMarking[r] ?? {}) && !(byRole.get(r) ?? []).filter((n) => n.tok !== head.tok || r !== 'subject').length && (r !== 'object' || v.word.valency !== 'intransitive')) : undefined;
      // "Domeb bono rit" (he's good in the house): right beside "to be", it's what's said of the one meant;
      // "Bono domeb rit": the good man is in the house
      if (caseOff && need === 'subject' && v && isCopula(v.word) && !isInf(v) && a.tok === v.tok - 1 && !saysHowMany(a.word) && !isArticle(syn, a.word) && ch.some((c) => c.tok < a.tok && (roles.get(c.tok) === 'location' || c.kind === 'adposition')) && !ch.some((c) => c.tok < a.tok && (c.word.special === 'question' || c.word.special === 'relative' || roles.get(c.tok) === 'possessor'))) continue;
      if (caseOff && need && v && !isArticle(syn, a.word)) {
        roles.set(a.tok, need);
        links.push({ from: a.tok, to: v.tok, type: need });
        byRole.set(need, [...(byRole.get(need) ?? []), a]);
        // a possessor in the genitive next to it is its own ("one of which")
        const pl = links.find((l) => l.type === 'possessor' && Math.abs(l.from - a.tok) < Math.abs(l.from - l.to));
        if (pl) pl.to = a.tok;
        for (let k = issues.length - 1; k >= 0; k--) if (issues[k].token === v.tok && /usually takes an object/.test(issues[k].message)) issues.splice(k, 1);
        // a last resort: a reading where it agrees with a noun ("animalia magna videmus") comes first
        penalty += 1.5;
        continue;
      }
    }
    // ("… to stand, the other army to strengthen the camp": not "the other soldiers" of the half before)
    if (cc.halves && halfOf(head.tok) !== halfOf(a.tok)) penalty += 0.5;
    links.push({ from: a.tok, to: head.tok, type: 'modifier' });
    const mm = mismatches(head);
    if (mm.length) {
      const fixed = inflect(lang, a.word, { ...a.bundle, ...Object.fromEntries(mm.map((c) => [c.id, head.bundle[c.id]])) }, ctx);
      issues.push({
        severity: 'error',
        token: a.tok,
        message: `The ${a.word.participleOf ? 'participle' : 'adjective'} should agree with its noun in ${mm.map((c) => c.name.toLowerCase()).join(' and ')}.`,
        suggestion: spell(fixed.ipa, lang.orthography),
      });
    }
    // "Der alter Mann": after "der" the adjective takes the weak ending
    if (!mm.length && !isArticle(syn, a.word) && !a.word.participleOf && !once(ctx, 'pron', () => pronounPos(lang)).some((pp) => pp.id === a.word.posId) && !(v && isCopula(v.word) && head.tok < v.tok && a.tok > v.tok)) {
      const art = articleBefore(head.tok);
      const want = (art ? art.word.adjectiveAfter : syn.adjectiveNoArticle) ?? {};
      const ownCats = posCategories(lang, posOf(lang, a.word));
      const off = ownCats.filter((c) => want[c.id] && a.bundle[c.id] !== want[c.id]);
      if (off.length) {
        const fixed = inflect(lang, a.word, { ...a.bundle, ...Object.fromEntries(off.map((c) => [c.id, want[c.id]])) }, ctx);
        const vals = off.map((c) => c.values.find((x) => x.id === want[c.id])?.name ?? '').join(', ');
        issues.push({ severity: 'error', token: a.tok, message: art ? `After “${spell(art.entry.ipa, lang.orthography)}” the adjective takes the ${vals} form.` : `With no article the adjective takes the ${vals} form.`, suggestion: spell(fixed.ipa, lang.orthography) });
      }
    }
    const sev = orderSeverity(adjRule.strength);
    // "eo oppido" (that town): a pronoun describing a noun ("this", "that") isn't held to the adjectives' side
    // "Das Haus ist groß": said of the subject after "to be", it's not where adjectives go before a noun
    // ("Quam magnus rex est!": "how great" comes first)
    const predicative = !!v && isCopula(v.word) && ((head.tok < v.tok && a.tok > v.tok) || ch.some((c) => c.tok === a.tok - 1 && c.word.meanings.some((m) => /^how$/i.test(m.gloss.trim()))));
    if (!sideOk(head) && sev && !predicative && !once(ctx, 'pron', () => pronounPos(lang)).some((p) => p.id === a.word.posId) && !isArticle(syn, a.word))
      issues.push({
        severity: sev,
        kind: 'order',
        token: a.tok,
        message: `In ${name}, ${a.word.participleOf ? 'participles' : 'adjectives'} ${adjRule.strength === 'always' ? 'come' : 'usually come'} ${a.word.participleOf ? participleSide(syn) : syn.adjective} the noun they describe.`,
      });
    // A participle's noun must make sense with its verb: "praising" needs someone who can praise,
    // "praised" something that can be praised.
    const pv = a.word.participleOf && ctx.byId.get(a.word.participleOf.verbId);
    const pd = pv && participleDef(lang, a.word);
    if (pv && pd) {
      const role: MeaningRole = pd.english === 'ing' ? 'subject' : 'object';
      const f = fits(lang, pv, role, head.word);
      if (f === 'mismatch' || f === 'wrong') {
        const req = describeRequirement(lang, requirement(pv, role));
        const ag = words(a);
        const ng = words(head);
        issues.push({
          severity: f === 'wrong' ? 'error' : 'warning',
          kind: 'meaning',
          token: a.tok,
          message:
            f === 'wrong'
              ? `You marked “${ng}” with “${ag}” as a mistake.`
              : `“${ag}” goes with something that can ${role === 'subject' ? primaryGloss(pv).replace(/^to\s+/i, '') : 'be ' + englishParticiple(primaryGloss(pv), 'ed')} (${req}); “${ng}” is ${describeNoun(lang, head.word)}.`,
          meaning: { key: markKey(pv.id, role, head.word.id), verbId: pv.id, nounId: head.word.id, role, marked: f === 'wrong' ? 'wrong' : undefined },
        });
      }
    }
  }

  // 7. Comparison: the standard links to the comparative; its case is checked.
  for (const { n, than } of standards) {
    const c = comparatives[0];
    links.push({ from: n.tok, to: (c ?? than)!.tok, type: 'comparison' });
    // by case alone (no word for "than"): nothing more to check
    if (cmp?.marking !== 'word' || !than) continue;
    if (cmp.case && Object.keys(cmp.case).length) {
      if (!matches(n.bundle, cmp.case)) {
        const fixed = inflect(lang, n.word, { ...n.bundle, ...cmp.case }, ctx);
        issues.push({ severity: 'error', token: n.tok, message: `After “${spell(than!.entry.ipa, lang.orthography)}” (than), the noun is in the ${caseName(lang, cmp.case)}.`, suggestion: spell(fixed.ipa, lang.orthography) });
      }
      continue;
    }
    // Same case as the thing compared: the noun the comparative describes.
    const head = c && links.find((l) => l.from === c.tok && l.type === 'modifier');
    const compared = head && ch.find((x) => x.tok === head.to);
    if (!compared) continue;
    const caseCats = [...new Set(Object.values(syn.roleMarking).flatMap((m) => Object.keys(m ?? {})))];
    const diff = caseCats.filter((k) => compared.bundle[k] && n.bundle[k] && compared.bundle[k] !== n.bundle[k]);
    if (diff.length) {
      const want = Object.fromEntries(diff.map((k) => [k, compared.bundle[k]]));
      const fixed = inflect(lang, n.word, { ...n.bundle, ...want }, ctx);
      issues.push({
        severity: 'error',
        token: n.tok,
        message: `After “${spell(than!.entry.ipa, lang.orthography)}” (than), the noun takes the same case as “${spell(compared.entry.ipa, lang.orthography)}”: the ${caseName(lang, want)}.`,
        suggestion: spell(fixed.ipa, lang.orthography),
      });
    }
  }

  // 8. Clause rules: the joining word that introduces this clause may need a mood (cum + subjunctive).
  if (joiner) {
    roles.set(joiner.tok, 'joiner');
    const vb = verbs[0];
    if (vb) {
      links.push({ from: vb.tok, to: joiner.tok, type: 'clause' });
      const ms = joiner.word.meanings.map((m, i) => ({ i, m }));
      const fits = (needs: Record<ID, ID[]> | undefined) => Object.entries(needs ?? {}).every(([c, vs]) => !vs?.length || vb.bundle[c] === undefined || vs.includes(vb.bundle[c]));
      const ruled = ms.filter(({ m }) => m.clauseNeeds && Object.values(m.clauseNeeds).some((vs) => vs?.length));
      const ok = ruled.find(({ m }) => fits(m.clauseNeeds)) ?? ms.find(({ m }) => !ruled.some((r) => r.m === m));
      // "Rogat ut scribam" (asks that I write): after asking or ordering, "so that" rather than "as"
      if (cc.askedFor && ok && !/\bthat\b/i.test(ok.m.gloss) && ruled.some(({ m }) => /\bthat\b/i.test(m.gloss))) penalty += 0.4;
      if (ok) {
        // "ut … moriar" (I will die, or that I die): with a form that can be both, "so that" and its mood
        if (ruled.length && !/\bthat\b/i.test(ok.m.gloss) && ruled.some(({ m }) => /\bthat\b/i.test(m.gloss)) && bundleWants(lang, vb.bundle, ['future', 'futurePerfect'])) penalty += 0.7;
        if (ruled.length) meanings.set(joiner.tok, ok.i);
      } else if (ruled.length) {
        const allowed = [...new Set(ruled.flatMap(({ m }) => Object.entries(m.clauseNeeds!).flatMap(([c, vs]) => vs.map((v) => caseName(lang, { [c]: v })))))];
        const first = Object.fromEntries(Object.entries(ruled[0].m.clauseNeeds!).filter(([, vs]) => vs?.length).map(([c, vs]) => [c, vs[0]]));
        const fixed = inflect(lang, vb.word, { ...vb.bundle, ...first }, ctx);
        issues.push({
          severity: 'error',
          token: vb.tok,
          kind: 'grammar',
          message: `“${joiner.text}” takes the ${allowed.join(' or the ')}${ruled.length > 1 ? ` (${ruled.map(({ m }) => `${m.gloss}: ${Object.entries(m.clauseNeeds!).flatMap(([c, vs]) => vs.map((v) => caseName(lang, { [c]: v }))).join(' or ')}`).join('; ')})` : ''}.`,
          suggestion: spell(fixed.ipa, lang.orthography),
        });
      }
    }
  }

  // the right word for "not": commands and wishes take their own, when the language has one
  const negSet = syn.negation;
  if (negSet?.commandWordId && negSet.particleWordId && v) {
    const cmdish = !joiner && bundleWants(lang, v.bundle, ['imperative', 'subjunctive']);
    // "I would not sing", "if I ran, I would not sing": the unreal "if" form says "not" as a statement does (in a wish of
    // its own, "ne veniret", the other word is right too)
    const would = once(ctx, 'would', () => bareWould(lang, syn))?.bundle;
    const wouldish = cmdish && !!would && Object.keys(would).length > 0 && Object.entries(would).every(([c, x]) => v.bundle[c] === x);
    // "should not run": a wish's form of "need", said as a statement
    const should = cmdish && !!v.word.complement && v.word.meanings.some((m) => /^(to )?(need|must|should|ought to|can|be able to|have to)$/i.test(m.gloss.trim())) && links.some((l) => l.to === v.tok && l.type === 'complement');
    for (const c of wouldish || should ? [] : ch) {
      const wrong = cmdish ? c.word.id === negSet.particleWordId : c.word.id === negSet.commandWordId;
      // (an infinitive's own "not" is a statement's, whatever the main verb is)
      if (!wrong || (cmdish && infinitiveNot(syn, c.tok, (k) => links.some((l) => l.from === k && l.to === v.tok && l.type === 'complement')))) continue;
      const right = ctx.byId.get(cmdish ? negSet.commandWordId : negSet.particleWordId);
      issues.push({
        severity: 'error',
        token: c.tok,
        kind: 'grammar',
        message: cmdish ? `Commands and wishes take “${right ? spell(right.lemma, lang.orthography) : '…'}” for “not”.` : `“${spell(c.word.lemma, lang.orthography)}” is the “not” of commands and wishes; a statement takes “${right ? spell(right.lemma, lang.orthography) : '…'}”.`,
        ...(right ? { suggestion: spell(right.lemma, lang.orthography) } : {}),
      });
    }
  }
  if (unpairedHelper) penalty += 0.4;
  // "nor you nor I": the two joined have one role, not "in you" and "I"
  for (const n of ch) {
    const o = cc.coord?.get(n.tok);
    if (o !== undefined && roles.get(n.tok) && roles.get(o) && (roles.get(n.tok) === 'subject') !== (roles.get(o) === 'subject')) penalty += 0.6;
  }
  // "Puer dicit quid viderit" (says what he saw): "what" is seen; it doesn't see
  for (const n of subj) if (v && (n.word.special === 'question' || n.word.special === 'relative') && v.word.valency === 'transitive' && !obj.length && !passive && fits(lang, v.word, 'subject', n.word) !== 'ok' && Object.entries(n.bundle).some(([c, x]) => /^neut/i.test(lang.grammar.categories.find((y) => y.id === c)?.values.find((y) => y.id === x)?.name ?? ''))) penalty += 0.4;
  // "Ventum timeo" (I fear the wind): a supine is a purpose or goes with an adjective, never what a verb is done to
  for (const n of heads) if (n.word.participleOf && participleDef(lang, n.word)?.kind === 'supine' && ['object', 'subject'].includes(roles.get(n.tok) ?? '')) penalty += 1.5;
  // "Vidit filium suum" (he saw his son): "his own" isn't the one who does it
  for (const n of subj) if (n.word.meanings.some((m) => /^(one's |his |her |its |their )?own$/i.test(m.gloss.trim()))) penalty += 1.2;
  // "vosist strinis rise torise" (came through the river): "to be" among infinitives with nothing said of anything is the
  // rarer reading of a word that is also a preposition
  for (const c of attached) {
    if (!isCopula(c.word) || governs.has(c.tok)) continue;
    const s0 = links.find((l) => l.to === c.tok && l.type === 'subject')?.from;
    const half = cc.halves?.find((h) => h.includes(c.tok));
    const here = ch.filter((x) => x !== c && (!half || half.includes(x.tok)));
    if (!here.some((x) => (x.kind === 'adjective' && links.some((l) => l.from === x.tok && l.type === 'modifier' && (s0 === undefined || l.to === s0))) || x.kind === 'adposition' || x.kind === 'adverb' || links.some((l) => l.from === x.tok && l.to === c.tok && l.type === 'complement'))) penalty += 0.8;
  }
  // "Kor is tirm puare suro rit" (sure that he saw the girl): what's sure is the subject, and nobody else is said to be it
  if (sureThat && v) {
    if (links.some((l) => l.to === v.tok && l.type === 'complement' && ch.some((c) => c.tok === l.from && c.kind === 'noun'))) penalty += 0.6;
    const s0 = subj.find((c) => c.kind === 'noun');
    if (s0 && !links.some((l) => l.to === s0.tok && l.type === 'modifier' && ch.some((c) => c.tok === l.from && (isSure(c) || thatClause)))) penalty += 0.6;
  }
  // ("sure that they ran", "sure that the girl is good": not "to run they", "through the good girl")
  if (!sureThat && v && isCopula(v.word) && caseLanguage && ch.some(isSure)) {
    if (looseInf && nouns.filter((n) => matches(n.bundle, syn.roleMarking.subject)).length > 1) penalty += 0.6;
    if (cc.alsoBe && ch.some((a) => a.kind === 'adposition' && cc.alsoBe!.has(a.tok) && links.some((l) => l.to === a.tok && l.type === 'adposition'))) penalty += 0.6;
  }
  // "kor is monm rire dikt" (says that he is a god): with a verb that takes a clause, a word that is also "to be" is that,
  // unless what's before it is something that can be said
  if (v && !attached.length && comp?.type === 'accInf' && obj.length && caseLanguage) for (const a of ch) {
    if (a.kind !== 'adposition' || !links.some((l) => l.to === a.tok && l.type === 'adposition') || fits(lang, v.word, 'object', obj[0].word) === 'ok') continue;
    if (cc.alsoBe?.has(a.tok)) penalty += 0.3;
  }
  // "kor is monm rire vesre dikt" (says that he wants to be a king): the same, before an infinitive that is left with
  // nothing to want
  if (comp?.type === 'accInf' && caseLanguage) for (const a of ch) {
    if (a.kind !== 'adposition' || !cc.alsoBe?.has(a.tok) || !links.some((l) => l.to === a.tok && l.type === 'adposition')) continue;
    if (attached.some((c) => infTypeOf(c.word) && !isMotion(c.word) && !governs.has(c.tok) && !links.some((l) => l.to === c.tok && l.type === 'object') && Math.abs(c.tok - a.tok) === 1)) penalty += 0.3;
  }
  // "but it could fall", not "could fall it": a verb that takes no object, said with "can" or "want"
  if (attached.length && comp?.type === 'infinitive') for (const o of [...obj, ...(byRole.get('location') ?? []).filter((n) => pronIds.has(n.word.posId) && !n.word.special)]) {
    const to = links.find((l) => l.from === o.tok && (l.type === 'object' || l.type === 'location'))?.to;
    if ((!goal(o) || (pronIds.has(o.word.posId) && !o.word.special)) && attached.some((c) => c.tok === to && c.word.valency === 'intransitive' && !isCopula(c.word))) penalty += 0.5;
  }
  // "tempus quod iustitia vacat" (which is free from justice): a verb glossed "be … from" takes no plain object when that word
  // can be the subject
  for (const c of [...(v ? [v] : []), ...attached]) if (/^(to )?be \w+ (from|of|with|for|in|to)$/i.test(primaryGloss(c.word).replace(/\./g, ' ').trim()) && !c.word.caseFrame?.object && links.some((l) => l.to === c.tok && l.type === 'object' && ch.some((x) => x.tok === l.from && x.word.special === 'relative'))) penalty += 0.8;
  // "The king and the queen come": a form that is also the infinitive, with no verb to take an infinitive, is the verb itself
  if (v && isInf(v) && allVerbs.length === 1 && !cc.relative) penalty += 3.5;
  // "does not see": "do" beside another verb is its helper; a reading where the other verb isn't its infinitive comes second
  if (allVerbs.length >= 2 && allVerbs.some((c) => c.word.meanings.some((m) => /^(to )?do$/i.test(m.gloss.trim()))) && !pairs.length) penalty += 1;
  // "tres annos regnum tenet": a time is rarely the object when another noun can be ("for three years")
  if (v && obj.some((o) => o.word.kinds?.includes('time'))) penalty += 0.5;
  // "Lege librum!": a reading with a verb beats one with none
  if (cc.exclaim && !v && ch.length > 1 && ch.some((c) => c.kind === 'noun')) penalty += 0.6;
  // "Tara tiris larin": when a word here can be the verb, a reading with no verb comes second
  if (!v && cc.verbPossible && ch.length > 1) penalty += 1.5;
  // "Veni, vidi, vici.": with no "!", a form that is also a statement is read as one
  if (v && !cc.exclaim && bundleWants(lang, v.bundle, ['imperative'])) penalty += 0.4;
  // "Milites currere" (the soldiers to run): not "be run, soldiers"
  // ("Laudare a puella": with the one who does it named, the passive is as likely as it was)
  if (v && !cc.exclaim && !v.word.deponent && bundleWants(lang, v.bundle, ['imperative']) && bundleWants(lang, v.bundle, ['passive'])) {
    const by = once(ctx, 'agent', () => passiveAgent(lang, syn))?.wordId;
    penalty += ch.some((c) => c.kind === 'adposition' && (c.word.id === by || c.word.meanings.some((m) => /^by$/i.test(m.gloss.trim())))) ? 2 : 5;
  }
  // "dass das Kind liest": a relative word outside a relative clause (not starting the sentence, as in "Qui cantat, …")
  // is the rarer reading: here it's the article
  if (!cc.relative) for (const c of ch.filter((x) => x.word.special === 'relative')) if (c.tok > 0 || ch.some((x) => x.tok === c.tok + 1 && (x.kind === 'noun' || x.kind === 'adjective'))) penalty += 2.5;
  // "Quem puella amat?": in a question, "quem" is the question word, not the relative one
  if (cc.question && ch.some((c) => c.word.special === 'relative')) penalty += 1;
  // "altior … quam collis": after a comparative, the word for "than" is read as that, not another word spelt the same ("how")
  if (cmp?.marking === 'word' && cmp.wordId && comparatives.length && !standards.some((x) => x.than)) penalty += 0.8;
  // "Puella puerum vident": a person in the bare instrumental beside an active verb ("by the girl") is the rarer reading
  {
    const instr = syn.roleMarking.instrument;
    const vPass = !!v && Object.entries(v.bundle).some(([cid, vid]) => { const c = lang.grammar.categories.find((x) => x.id === cid); return !!c && valueMeans(c, vid) === 'passive'; });
    // "Helvetiis … enuntiata" (announced to the Helvetians): when a word marks a passive's doer ("a"), a person in the
    // bare case isn't the doer either
    if (instr && Object.keys(instr).length && v && vPass && once(ctx, 'agent', () => passiveAgent(lang, syn))?.wordId)
      for (const n of nouns) if (n.word.kinds?.includes('person') && matches(n.bundle, instr) && links.some((l) => l.from === n.tok && l.to === v.tok && l.type === 'instrument') && !links.some((l) => l.to === n.tok && l.type === 'adposition')) penalty += 1.2;
    if (instr && Object.keys(instr).length && v && !vPass && !v.word.deponent)
      for (const n of nouns) {
        if (!n.word.kinds?.includes('person') || !matches(n.bundle, instr) || subj.length || cc.shared?.subject || !links.some((l) => l.from === n.tok && l.to === v.tok && l.type === 'instrument')) continue;
        // only when the same form could be the missing subject ("puella": nominative or ablative)
        const subjCase = syn.roleMarking.subject ?? {};
        if (Object.keys(subjCase).length && inflect(lang, n.word, { ...n.bundle, ...subjCase }, ctx).ipa === inflect(lang, n.word, n.bundle, ctx).ipa) penalty += 1.5;
      }
    // "Epistula a puella scripta est": a passive verb with no subject reads the bare noun beside it as the subject
    {
      const sc = syn.roleMarking.subject ?? {};
      const couldBeSubject = (n: Choice) => Object.keys(sc).length > 0 && inflect(lang, n.word, { ...n.bundle, ...sc }, ctx).ipa === inflect(lang, n.word, n.bundle, ctx).ipa;
      if (v && vPass && !subj.length && !cc.shared?.subject && links.some((l) => l.to === v.tok && l.type === 'instrument' && !links.some((x) => x.to === l.from && x.type === 'adposition') && nouns.some((n) => n.tok === l.from && couldBeSubject(n)))) penalty += 1.2;
    }
    // "Corpora militum iacent": a verb that takes no object, with no subject, reads its noun as the subject
    if (v && v.word.valency === 'intransitive' && obj.length && !subj.length && !cc.shared?.subject) penalty += 1.5;
  }
  // "Die Kinder schläft": no subject, but the first noun has the subject's form in the other number (a warning that
  // doesn't count against this reading, so a real dative "Dem Kind hilft …" or Latin "rosae" isn't read some other way)
  if (v && !subj.length && !cc.shared?.subject && !cc.relative && !joiner && Object.keys(syn.roleMarking.subject ?? {}).length) {
    const sc = syn.roleMarking.subject ?? {};
    const numCat = posCategories(lang, posOf(lang, v.word)).find((c) => c.values.some((x) => numberPerson(c, x.id).plural !== undefined) && !c.values.some((x) => numberPerson(c, x.id).person !== undefined));
    const first = nouns.filter((n) => n.tok < v.tok && !once(ctx, 'pron', () => pronounPos(lang)).some((p) => p.id === n.word.posId)).sort((a, b) => a.tok - b.tok)[0];
    const third = Object.entries(v.bundle).some(([cid, vid]) => { const c = lang.grammar.categories.find((x) => x.id === cid); return !!c && numberPerson(c, vid).person === 3; });
    // (right before the verb, past only its own describing words: not Latin "castra munire iussit")
    const nextTo = first && !ch.some((c) => c.tok > first.tok && c.tok < v.tok && c.kind !== 'adjective');
    if (numCat && first && third && nextTo && first.tok === Math.min(...ch.filter((c) => c.kind !== 'adjective').map((c) => c.tok)) && first.bundle[numCat.id] && v.bundle[numCat.id] && first.bundle[numCat.id] !== v.bundle[numCat.id]
      && inflect(lang, first.word, { ...first.bundle, ...sc }, ctx).ipa === inflect(lang, first.word, first.bundle, ctx).ipa) {
      const val = numCat.values.find((x) => x.id === first.bundle[numCat.id])?.name.toLowerCase() ?? '';
      unscored.push({ severity: 'warning', token: v.tok, message: `If “${spellWord(lang, first.word, first.entry.ipa)}” is the subject, the verb should be ${val}.`, suggestion: spellWord(lang, v.word, inflect(lang, v.word, { ...v.bundle, [numCat.id]: first.bundle[numCat.id] }, ctx).ipa) });
    }
  }
  // "nuntiat eos oppidum incolere" (announces that they inhabit the town): a noun alike as subject and object, inside the
  // infinitive's own phrase, is that one's, not the main verb's subject
  for (const n of subj) {
    const oc = syn.roleMarking.object ?? {};
    if (!Object.keys(oc).length || !links.some((l) => l.from === n.tok && l.to === v?.tok && l.type === 'subject')) continue;
    if (!links.some((l) => l.type === 'subject' && l.to !== v!.tok && attached.some((c) => c.tok === l.to) && (n.tok - l.from) * (n.tok - l.to) < 0)) continue;
    if (inflect(lang, n.word, { ...n.bundle, ...oc }, ctx).ipa === inflect(lang, n.word, n.bundle, ctx).ipa) penalty += 0.8;
  }
  // "animalia magna videmus" (we see great animals): a noun is rarely the subject of a 1st or 2nd person verb
  if (v && subj.length && !once(ctx, 'pron', () => pronounPos(lang)).some((p) => p.id === subj[0].word.posId)) {
    const vp1 = Object.entries(v.bundle)
      .map(([cid, vid]) => lang.grammar.categories.find((c) => c.id === cid)?.values.find((x) => x.id === vid))
      .some((x) => !!x && (/^[12]$/.test(x.abbr) || /^(1st|2nd|first|second)/i.test(x.name)));
    if (vp1) penalty += 1;
  }
  if (copulaObject) penalty += 2;
  // a form that fits two cases is read as the one the verb wants: "gladiis pugnant" (fight with swords) is not "to the
  // swords" when the verb takes no one to give to; "puellae librum dat" (gives the girl the book) has its recipient
  if (v) {
    const indirects = byRole.get('indirect') ?? [];
    const takesIndirect = v.word.valency === 'ditransitive' || !!v.word.caseFrame?.indirect || (!!v.word.caseFrame?.object && !!syn.roleMarking.indirect && matches(v.word.caseFrame.object, syn.roleMarking.indirect));
    if (indirects.length && !takesIndirect) penalty += 1;
    if (v.word.valency === 'ditransitive' && !indirects.length) penalty += 1;
  }
  // "is kakonan le": a pronoun that can be the subject is read as one ("he did not sing"), rather than the
  // subject being left to the verb's ending with the pronoun as its object; impersonal verbs and commands have none
  // (a preference, not a fault: the other reading stays offered)
  // "you run and you sing", with "you" written like "me": the same word again is the subject again
  if (sharedSubject && pronIds.has(sharedSubject.word.posId)) for (const o of ch) if (o.tok !== sharedSubject.tok && pronIds.has(o.word.posId) && o.entry.ipa === sharedSubject.entry.ipa && roles.get(o.tok) !== 'subject' && !links.some((l) => l.from === o.tok && l.type === 'adposition')) penalty += 0.5;
  // "sees the mountain and it is great": a pronoun beside "to be" is who is spoken of, before the subject of the clause before
  if (sharedSubject && v && isCopula(v.word)) for (const o of ch) if (pronIds.has(o.word.posId) && !o.word.special && ['object', 'indirect', 'location', 'instrument'].includes(roles.get(o.tok) ?? '') && !links.some((l) => l.from === o.tok && l.type === 'adposition')) penalty += 0.5;
  const noSubject = !!v && !subj.length && !looseInf?.subject && ![...partOf.values()].some((a) => roles.get(a.tok) === 'subject') && !sharedSubject && !v.word.impersonal && !bundleWants(lang, v.bundle, ['imperative', 'infinitive']);
  // "“…,” is dalnon": the quotation is what's said, so "is" is the one saying it (he), not an object (him)
  if (cc.quoteObject && obj.length && !v?.word.complement) penalty += 2;
  // "Tara tiris lararku gerin": with a verb that takes no object, the noun in the object case is the object of an
  // active participle beside it ("the girl praising the boy runs")
  // "mater kore larita gert" (the mother praised by the boy runs): beside a passive participle, the doer's case is its doer
  {
    const pp = ch.find((c) => c.kind === 'adjective' && c.word.participleOf && participleDef(lang, c.word)?.english === 'ed');
    const ag = once(ctx, 'agent', () => passiveAgent(lang, syn));
    const vPassive = !!v && Object.entries(v.bundle).some(([cid, vid]) => {
      const c = lang.grammar.categories.find((x) => x.id === cid);
      return !!c && valueMeans(c, vid) === 'passive';
    });
    // right beside it, or with only its own words between ("dezirot sip ēylaero" = led by the desire of power)
    const beside = (n: Choice, p: Choice) => {
      const [lo, hi] = n.tok < p.tok ? [n.tok, p.tok] : [p.tok, n.tok];
      const its = (k: number): boolean => { const l = links.find((x) => x.from === k && (x.type === 'possessor' || x.type === 'modifier')); return !!l && (l.to === n.tok || (l.to !== k && l.to > lo && l.to < hi && its(l.to))); };
      for (let k = lo + 1; k < hi; k++) if (!its(k)) return false;
      return true;
    };
    if (pp && ag?.case && !vPassive) {
      // not the participle's own noun (an absolute phrase in the same case: "tarat lararut tiri kakun"), nor one it agrees with
      const own = links.find((x) => x.from === pp.tok && x.type === 'modifier')?.to;
      const n = ch.find((c) => c.kind === 'noun' && c.tok !== own && beside(c, pp) && matches(c.bundle, ag.case!) && !links.some((x) => x.from === c.tok && x.type === 'absolute'));
      const l = n && links.find((x) => x.from === n.tok && v && x.to === v.tok && x.type !== 'absolute');
      if (n && l) {
        l.to = pp.tok;
        l.type = 'agent';
      }
    }
  }
  // the same when the verb has an object of its own and there's a second one: the one nearest the participle is its own
  // ("kor materm paterm anlaram put" = the boy sees the mother praising the father)
  {
    const ptc = ch.find((c) => c.kind === 'adjective' && c.word.participleOf && participleDef(lang, c.word)?.english === 'ing' && ctx.byId.get(c.word.participleOf.verbId)?.valency !== 'intransitive');
    const ptcHead = ptc && links.find((x) => x.from === ptc.tok && x.type === 'modifier')?.to;
    const own = v && ptc && ((v.word.valency === 'intransitive' && obj.length === 1) || obj.length >= 2) ? [...obj].filter((o) => o.tok !== ptcHead).sort((a, b) => Math.abs(a.tok - ptc.tok) - Math.abs(b.tok - ptc.tok))[0] : undefined;
    const l = own && links.find((x) => x.from === own.tok && x.to === v!.tok && x.type === 'object');
    if (ptc && own && l) {
      l.to = ptc.tok;
      for (let k = issues.length - 1; k >= 0; k--) if ((issues[k].token === own.tok && /taking no object|Two objects/.test(issues[k].message)) || /Two objects/.test(issues[k].message)) issues.splice(k, 1);
    }
  }
  // "The king and the queen come": no verb, but a participle that is also the verb's form, is the verb
  if (!v && ch.some((c) => c.word.participleOf && !links.some((l) => l.from === c.tok && l.type === 'absolute')) && !links.some((l) => l.type === 'absolute')) penalty += 1.5;
  const hard = issues.reduce((t, x) => t + (x.severity === 'note' ? 0 : WEIGHT[x.severity]), 0) + penalty;
  // where a form can be active or passive, active is the likelier reading
  // "caedis atque incendiorum" (the slaughter and the fires): a noun joined to another isn't also its owner
  for (let k = links.length - 1; k >= 0; k--) {
    const l = links[k];
    if (l.type === 'possessor' && links.some((x) => x.type === 'and' && ((x.from === l.from && x.to === l.to) || (x.from === l.to && x.to === l.from)))) {
      links.splice(k, 1);
      const pi = issues.findIndex((x) => x.token === l.from && /is a possessor/.test(x.message));
      if (pi >= 0) issues.splice(pi, 1);
    }
  }
  // "inter se differunt" (differ among themselves): with a plural verb, the reflexive's plural, where the form is both
  // (not in "se … sumpturum": the subject of an infinitive is whoever says it)
  const subjNow = ch.filter((c) => roles.get(c.tok) === 'subject');
  const reflOff = v && !ch.some((c) => c.kind === 'verb' && isInf(c))
    ? ch.filter((c) => c.word.meanings.some((m) => /^(self|oneself|himself)$/i.test(m.gloss.trim())) && Object.entries(c.bundle).some(([cid, vid]) => {
        const cat = lang.grammar.categories.find((x) => x.id === cid);
        if (!cat || v.bundle[cid] === undefined) return false;
        const mine = numberPerson(cat, vid).plural, verbs = numberPerson(cat, v.bundle[cid]).plural;
        // a plural subject that's there ("Hi … inter se"), or a singular verb ("respondit … se … sumpturum")
        return (mine === false && verbs === true && subjNow.length > 0) || (mine === true && verbs === false);
      })).length
    : 0;
  // "Nostra omnis vis" (all our force): an owner's form that is the subject's too, beside a describing word that agrees with
  // it there, is described by it rather than owning it ("all of the force", "ours of the force"): a preference between equals
  const describesOwner = links.filter((l) => l.type === 'possessor').reduce((t, l) => {
    const g = ch.find((c) => c.tok === l.from);
    const sc = syn.roleMarking.subject ?? {};
    if (!g || g.kind !== 'noun' || !Object.keys(sc).length || pronIds.has(g.word.posId) || g.word.special) return t;
    const b = { ...fixedOf(g), ...g.bundle, ...sc };
    const f = inflect(lang, g.word, { ...g.bundle, ...sc }, ctx);
    if (f.missing || f.ipa !== inflect(lang, g.word, g.bundle, ctx).ipa) return t;
    return t + ch.filter((a) => a !== g && ['subject', 'object', 'instrument'].includes(roles.get(a.tok) ?? '') && Math.abs(a.tok - g.tok) <= 2 && (a.kind === 'adjective' || a.word.meanings.some((m) => /^(my|your|his|her|its|our|their)$/i.test(m.gloss.trim())))
      && posCategories(lang, posOf(lang, a.word)).some((c) => b[c.id] !== undefined && a.bundle[c.id] !== undefined)).length * 0.3;
  }, 0);
  const score = describesOwner + hard + (lonePron + reflOff) * WEIGHT.note * 0.5 + issues.filter((x) => x.severity === 'note').length * WEIGHT.note + (passive && !pairs.length ? WEIGHT.note * (v!.word.valency === 'intransitive' && subj.length ? 3 : 1.01) : 0) + (noSubject ? WEIGHT.note * 1.5 : 0) + (loosePron ? WEIGHT.note * 1.2 : 0);
  return { ch, issues: [...issues, ...unscored], roles, links, score, hard, meanings };
}

function caseName(lang: LanguageDoc, m: Record<ID, ID>): string {
  return Object.entries(m)
    .map(([c, v]) => lang.grammar.categories.find((x) => x.id === c)?.values.find((x) => x.id === v)?.name.toLowerCase() ?? v)
    .join(' ');
}

/** The sentence with another of a word's forms ("es" = me instead of you): nothing else changes, and the old one goes to the menu. */
export function withForm(lang: LanguageDoc, r: CheckResult, i: number, reading: number, wordId: ID): CheckResult {
  const t = r.tokens[i];
  const pick = t.alternatives?.find((a) => a.reading === reading && a.wordId === wordId);
  if (!pick) return r;
  const w = sentenceContext(lang).byId.get(pick.wordId)!;
  const tok = glossText(lang, t.text).find((x) => x.text);
  const e = tok?.readings[pick.reading];
  const gl = tok && e ? glossLines(lang, tok, e, w) : undefined;
  const label = `${primaryGloss(sentenceContext(lang).byId.get(t.wordId!)!)} ${bundleLabel(lang, t.bundle ?? {})}`.trim();
  const tokens = [...r.tokens];
  tokens[i] = { ...t, wordId: pick.wordId, bundle: pick.bundle, reading: pick.reading, ...(gl ? { gloss: gl.gloss, morphs: gl.morphs } : {}), alternatives: [{ wordId: t.wordId!, bundle: t.bundle ?? {}, label, reading: t.reading ?? 0 }, ...t.alternatives!.filter((a) => a !== pick)] };
  return { ...r, tokens, gloss: tokens.filter((x) => x.text).map((x) => x.gloss ?? x.text).join(' ') };
}
export const isNeuter = (lang: LanguageDoc, b?: Bundle) => Object.entries(b ?? {}).some(([c, x]) => { const cat = lang.grammar.categories.find((y) => y.id === c); return !!cat && genderOf(cat, x) === 'n'; });
/** a neuter thing named in the singular ("the house"), that "it" can stand for */
export function isThing(lang: LanguageDoc, t: CheckedToken): boolean {
  const ctx = sentenceContext(lang);
  const w = t.wordId ? ctx.byId.get(t.wordId) : undefined;
  if (!w || t.kind !== 'noun' || w.special || w.kinds?.includes('person') || pronounPos(lang).some((p) => p.id === w.posId)) return false;
  const b = { ...fixedValues(lang, w, ctx), ...t.bundle };
  return isNeuter(lang, b) && !Object.entries(b).some(([c, x]) => { const cat = lang.grammar.categories.find((y) => y.id === c); return !!cat && numberPerson(cat, x).plural === true; });
}
/** Is somebody spoken to: a verb with a "you" ending, a command, or a name or noun that calls? */
export function addressesSomebody(lang: LanguageDoc, r: CheckResult): boolean {
  return r.tokens.some((t) => !!t.text && Object.entries(t.bundle ?? {}).some(([c, x]) => {
    const cat = lang.grammar.categories.find((y) => y.id === c);
    if (!cat) return false;
    return (t.role === 'verb' && (numberPerson(cat, x).person === 2 || valueMeans(cat, x) === 'imperative')) || (t.kind === 'noun' && !t.role && /^vocative/i.test(cat.values.find((y) => y.id === x)?.name ?? ''));
  }));
}

/** A short description of how a clause was read, to tell readings apart. */
function describeParse(lang: LanguageDoc, toks: { text: string }[], p: Parse): string {
  const names: Partial<Record<TokenRole, string>> = { subject: 'subject', object: 'object', indirect: 'recipient', location: 'place', instrument: 'instrument', possessor: 'owner' };
  const parts: string[] = [];
  for (const c of p.ch) {
    const r = p.roles.get(c.tok);
    const link = p.links.find((l) => l.from === c.tok);
    if (r === 'modifier' && link) parts.push(`${toks[c.tok].text} → ${toks[link.to].text}`);
    else if (r === 'possessor' && link) parts.push(`${toks[c.tok].text} owns ${toks[link.to].text}`);
    else if (r === 'absolute') parts.push(`${toks[c.tok].text} = absolute phrase`);
    else if (link?.type === 'oblique') {
      // a case with its own meaning: say it in English ("with …", "in …")
      const prep = Object.entries(c.bundle)
        .map(([cid, vid]) => {
          const cat = lang.grammar.categories.find((x) => x.id === cid);
          return cat ? casePrep(cat, vid) : undefined;
        })
        .find(Boolean);
      parts.push(`${toks[c.tok].text} = ${prep ? `“${prep} …”` : 'place'}`);
    }
    else if (r && names[r]) parts.push(`${toks[c.tok].text} = ${names[r]}`);
  }
  const gl = p.ch.map((c) => glossLines(lang, toks[c.tok] as never, c.entry, c.word).gloss).join(' ');
  return (parts.join(', ') || 'no links') + ` (${gl})`;
}

// (kept per reading: with many equal readings it's asked for again and again)
const sigCache = new WeakMap<Parse, string>();
const signature = (p: Parse) => {
  let s = sigCache.get(p);
  if (s === undefined) {
    s = [...p.roles].map(([t, r]) => `${t}:${r}`).sort().join(',') + '|' + p.links.map((l) => `${l.from}>${l.to}:${l.type}`).sort().join(',') + '|' + p.ch.map((c) => c.entry.key + c.word.id).join(',');
    sigCache.set(p, s);
  }
  return s;
};

/**
 * Check a sentence (or several) against the dictionary, the grammar and the syntax settings.
 * Words are linked by their forms (case, agreement), so free word order is understood.
 * `choices` picks a reading for a clause that can be read more than one way (clause index → option).
 */
export function checkSentenceOld(lang: LanguageDoc, text: string, choices: Record<number, number> = {}): CheckResult {
  // a word that can join clauses but is also something else ("sid" = "if", or the dative of "power"):
  // read the sentence both ways and keep the better one (a joiner when they're equal)
  const syn = resolveSyntax(lang);
  const toks = glossText(lang, text);
  const both = toks
    .map((t, i) => (t.readings.some((r) => syn.connectorWordIds.includes(r.wordId)) && t.readings.some((r) => !syn.connectorWordIds.includes(r.wordId)) ? i : -1))
    .filter((i) => i >= 0)
    .slice(0, 3);
  const settled = (r: CheckResult, plain: Set<number>) => {
    const out = settleReading(lang, text, initialChangeNotes(lang, joinedForms(lang, toks, r, choices)), choices, {}, plain);
    asWords.set(out, plain);
    return out;
  };
  if (!both.length) return settled(checkSentenceWith(lang, text, choices, new Set()), new Set());
  // a split that leaves a clause with no verb ("kor | materm lart") is the likelier mistake
  const verbless = (r: CheckResult) => r.clauses.filter((c) => !c.kind && !c.toks.some((i) => r.tokens[i].role === 'verb')).length;
  // "cum amico ambulo" is "I walk with the friend", not "when I walk …" with nothing for "when" to hang on
  const ctx0 = sentenceContext(lang);
  const onlySubordinate = (r: CheckResult) => {
    const top = r.clauses.filter((c) => !c.kind);
    return top.length > 0 && top.every((c) => {
      const jw = c.joiner !== undefined ? ctx0.byId.get(r.tokens[c.joiner]?.wordId ?? '') : undefined;
      return !!jw && !coordinates(jw);
    });
  };
  // "Es gerise tarur?": a word that is "you" and also "and", first in the sentence, is "you" ("and" has nothing before it)
  const leadingAnd = (r: CheckResult) => {
    const j = r.clauses[0]?.joiner;
    const jw = j !== undefined && j === r.tokens.findIndex((t) => t.text) ? ctx0.byId.get(r.tokens[j]?.wordId ?? '') : undefined;
    return !!jw && coordinates(jw) && !onlyAlso(jw);
  };
  // "Sid es gert": right after "if" or "for", it's "you" or "it", never "and"
  const ifAnd = (r: CheckResult) => r.clauses.some((c) => {
    const jw = c.joiner ? ctx0.byId.get(r.tokens[c.joiner]?.wordId ?? '') : undefined;
    const p = c.joiner ? toks[c.joiner - 1] : undefined;
    return !!jw && !!p && coordinates(jw) && !onlyAlso(jw) && !/[.,!?;:]/.test(p.trail) && p.readings.some((e) => { const w = ctx0.byId.get(e.wordId); return !!w && !coordinates(w) && w.meanings.some((m) => /^(if|for|because|when|while|although|since|unless|whether)$/i.test(m.gloss.trim())) && (syn.connectorWordIds.includes(w.id) || wordKind(syn, w) === 'other' || wordKind(syn, w) === 'particle'); });
  });
  // "sid es ger ato es kaks": right after another word for "and", it's "you" too
  const andAnd = (r: CheckResult) => both.some((i) => {
    const w = ctx0.byId.get(r.tokens[i].wordId ?? ''), p = toks[i - 1];
    return !!w && r.tokens[i].role === 'joiner' && coordinates(w) && !!p && !/[.,!?;:]/.test(p.trail) && p.readings.length > 0 && p.readings.every((e) => { const x = ctx0.byId.get(e.wordId); return !!x && x.id !== w.id && coordinates(x) && syn.connectorWordIds.includes(x.id); });
  });
  // "Rex venit, uti auxilium ferat": after a comma, a joining word that is written like an infinitive too joins
  const infB0 = infinitiveBundle(lang, syn);
  const commaInf = (r: CheckResult) => !!infB0 && both.some((i) => {
    const t = r.tokens[i], p = toks[i - 1];
    if (t.role === 'joiner' || t.kind !== 'verb' || !t.bundle || !matches(t.bundle, infB0) || !p || !/^\s*,/.test(p.trail)) return false;
    return toks[i].readings.some((e) => { const w = ctx0.byId.get(e.wordId); return !!w && syn.connectorWordIds.includes(w.id) && !coordinates(w); });
  });
  // "cum paupertate": right before a word that can only be in a case it governs, it's "with", not "when"
  const governs = (r: CheckResult) => syn.adposition !== 'post' && both.some((i) => {
    if (r.tokens[i].role !== 'joiner' || /[.,;:!?]/.test(toks[i].trail) || !toks[i + 1]?.readings.length) return false;
    const gov = toks[i].readings.flatMap((e) => { const w = ctx0.byId.get(e.wordId); return w && wordKind(syn, w) === 'adposition' ? governedCases(w).map((c) => c.bundle) : []; }).filter((b) => Object.keys(b).length);
    return gov.length > 0 && toks[i + 1].readings.every((e) => { const w = ctx0.byId.get(e.wordId); return !!w && ['noun', 'adjective'].includes(wordKind(syn, w)) && !!e.bundle && gov.some((g) => matches(e.bundle!, g)); });
  });
  const cost = (r: CheckResult) => (governs(r) ? 0.5 : 0) + (commaInf(r) ? 0.8 : 0) + r.issues.reduce((t, x) => t + WEIGHT[x.severity], 0) + 1.5 * verbless(r) + (onlySubordinate(r) ? 2 : 0) + (leadingAnd(r) ? 0.6 : 0) + (ifAnd(r) || andAnd(r) ? 1 : 0);
  let best: CheckResult | undefined;
  let bestCost = Infinity;
  let bestPlain = new Set<number>();
  for (let mask = 0; mask < 1 << both.length; mask++) {
    const plain = new Set(both.filter((_, k) => mask & (1 << k)));
    const r = checkSentenceWith(lang, text, choices, plain);
    const c = cost(r);
    if (c < bestCost - 1e-9) {
      best = r;
      bestCost = c;
      bestPlain = plain;
    }
  }
  return settled(best!, bestPlain);
}

/** which joining words a sentence was read with as ordinary words, to read it again the same way */
/**
 * Two things a clause can only tell by the one it's joined to: "Cum puer venit, rex cantabat" (a form that is present and
 * past alike, after "when" beside a past verb: past), and "melius cantat quam pugnat" (a word that is "how" and also the
 * word for "than", after a comparative: "than").
 */
function joinedForms(lang: LanguageDoc, toks: ReturnType<typeof glossText>, r: CheckResult, choices: Record<number, number>): CheckResult {
  const syn = resolveSyntax(lang), ctx = sentenceContext(lang);
  const past = ['past', 'imperfect', 'pluperfect'];
  const tokens = [...r.tokens];
  const swap = (i: number, k: number) => {
    const e = toks[i].readings[k], gl = glossLines(lang, toks[i], e, ctx.byId.get(e.wordId)!);
    tokens[i] = { ...tokens[i], wordId: e.wordId, bundle: e.bundle ?? undefined, reading: k, gloss: gl.gloss, morphs: gl.morphs };
  };
  r.clauses.forEach((c, ci) => {
    const j = c.joiner, vt = c.toks.find((k) => tokens[k].role === 'verb');
    if (j === undefined || vt === undefined || c.kind) return;
    const jw = ctx.byId.get(tokens[j].wordId ?? '');
    const than = syn.comparison?.marking === 'word' ? syn.comparison.wordId : undefined;
    if (than && jw && jw.id !== than && choices[-(j + 1)] === undefined && jw.meanings.some((m) => /^how$/i.test(m.gloss.trim()))) {
      const k = toks[j].readings.findIndex((e) => e.wordId === than);
      const deg = Object.entries(syn.comparison?.degree ?? {});
      const more = (r.clauses[ci - 1]?.toks ?? []).some((x) => { const w = ctx.byId.get(tokens[x].wordId ?? ''); return (deg.length > 0 && deg.every(([a, b]) => tokens[x].bundle?.[a] === b)) || w?.adverbOf?.degree === 'comparative' || !!w?.meanings.some((m) => /^(more|less)$/i.test(m.gloss.trim())); });
      if (k >= 0 && more) swap(j, k);
    }
    if (choices[-(vt + 1)] === undefined && jw?.meanings.some((m) => /^(when|after|as soon as|before|until)$/i.test(m.gloss.trim())) && bundleWants(lang, tokens[vt].bundle ?? {}, ['present'])) {
      const main = r.clauses.some((d) => d !== c && !d.kind && (d.joiner === undefined || coordinates(ctx.byId.get(tokens[d.joiner].wordId ?? '')!)) && d.toks.some((x) => tokens[x].role === 'verb' && bundleWants(lang, tokens[x].bundle ?? {}, past)));
      const b = tokens[vt].bundle ?? {};
      const k = main ? toks[vt].readings.findIndex((e) => e.wordId === tokens[vt].wordId && !!e.bundle && bundleWants(lang, e.bundle, past) && Object.entries(e.bundle).filter(([a, x]) => b[a] !== x).length === 1) : -1;
      if (k >= 0) swap(vt, k);
    }
  });
  return tokens.some((t, i) => t !== r.tokens[i]) ? { ...r, tokens, gloss: tokens.filter((x) => x.text).map((x) => x.gloss ?? x.text).join(' ') } : r;
}
const asWords = new WeakMap<CheckResult, Set<number>>();
/** A checked sentence, its open words and clauses chosen by what is said around it (context.ts). */
export function settleReadingOld(lang: LanguageDoc, text: string, r: CheckResult, choices: Record<number, number>, said: Said, plain = asWords.get(r) ?? new Set<number>()): CheckResult {
  return chooseReadings(lang, r, said, choices, (wanted) => initialChangeNotes(lang, checkSentenceWith(lang, text, choices, plain, wanted)));
}

/** Notes for start-of-word changes: one missing ("y merch" → "y ferch"), or one where nothing sets it off. */
function initialChangeNotes(lang: LanguageDoc, r: CheckResult): CheckResult {
  if (!lang.grammar.initialChanges?.length) return r;
  const ctx = sentenceContext(lang);
  const notes: SentenceIssue[] = [];
  const words = r.tokens.map((t, i) => ({ t, i })).filter((x) => x.t.text && x.t.wordId);
  for (let k = 0; k < words.length; k++) {
    const { t, i } = words[k];
    const w = ctx.byId.get(t.wordId!);
    if (!w) continue;
    const plain = inflect(lang, w, t.bundle ?? {}, ctx).ipa;
    const prev = words[k - 1] && words[k - 1].i === i - 1 ? { wordId: words[k - 1].t.wordId!, bundle: words[k - 1].t.bundle ?? {} } : undefined;
    const want = initialChangeFor(lang, prev, { wordId: w.id, bundle: { ...(t.bundle ?? {}), ...fixedValues(lang, w, ctx) }, ipa: plain, posId: w.posId });
    const sp = t.text.toLowerCase();
    if (want && spell(want, lang.orthography).toLowerCase() !== sp && spell(plain, lang.orthography).toLowerCase() === sp)
      notes.push({ severity: 'warning', token: i, message: `After “${r.tokens[words[k - 1].i].text}”, “${t.text}” changes to “${spell(want, lang.orthography)}”.`, suggestion: spell(want, lang.orthography) });
    else if (!want && spell(plain, lang.orthography).toLowerCase() !== sp && plain && !(w.overrides && Object.values(w.overrides).some((x) => spell(x, lang.orthography).toLowerCase() === sp)))
      notes.push({ severity: 'warning', token: i, message: `“${t.text}” is the changed form of “${spell(plain, lang.orthography)}”, but nothing before it changes it here.`, suggestion: spell(plain, lang.orthography) });
  }
  return notes.length ? { ...r, issues: [...r.issues, ...notes] } : r;
}

function checkSentenceWith(lang: LanguageDoc, text: string, choices: Record<number, number>, plain: Set<number>, wanted?: Map<number, string>): CheckResult {
  const syn = resolveSyntax(lang);
  const ctx = sentenceContext(lang);
  const toks = glossText(lang, text);
  const issues: SentenceIssue[] = [];
  const tokens: CheckedToken[] = toks.map((t) => ({ text: t.text, readings: t.readings.length, ...(t.clitic ? { clitic: t.clitic } : {}) }));

  toks.forEach((t, i) => {
    if (!t.text) return;
    if (t.readings.length === 0) {
      const near = searchDictionary(lang, { query: t.text, direction: 'conlang', includeForms: false }).slice(0, 3);
      issues.push({
        severity: 'error',
        token: i,
        kind: 'unknown-word',
        message: `“${t.text}” isn’t in the dictionary${t.unknownChars.length ? ` (unknown letters: ${t.unknownChars.join(' ')})` : ''}.${near.length ? ` Similar: ${near.map((h) => h.entry.spelling).join(', ')}.` : ''}`,
      });
    }
  });

  // Split into clauses at sentence punctuation, commas and connecting words. A joining word
  // introduces the clause after it (or, when joining words come last, the one before it).
  // A relative pronoun starts a clause inside the one it's in; a question word after a verb
  // like "ask" starts an indirect question.
  type Clause = { toks: number[]; phrase?: number[]; halves?: number[][]; joiner?: Joiner; lead?: number; notJoin?: number; commas?: number[]; kind?: 'relative' | 'question' | 'absolute' | 'quote'; head?: number; parent?: number; span?: number; cont?: Clause };
  // Quotations: the words between “ and ” (or " and "), told from the marks after each word; each quotation has its number.
  const quoted: boolean[] = [];
  const spanOf: number[] = [];
  {
    let inQ = false;
    let single = false;
    let n = -1;
    toks.forEach((t, i) => {
      quoted[i] = inQ && !!t.text;
      spanOf[i] = quoted[i] ? n : -1;
      for (const ch of t.trail) {
        const open = ch === '“' || ch === '«' || ch === '„' || ch === '‘' || (ch === '"' && !inQ) || (ch === "'" && !inQ && /(^|\s)'$/.test(t.trail));
        if (open && !(ch === '‘' && inQ)) {
          inQ = true;
          single = ch === '‘' || ch === "'";
          n++;
        } else if (ch === '”' || ch === '»' || ch === '"' || ((ch === '’' || ch === "'") && single)) inQ = false;
      }
    });
  }
  const all: Clause[] = [{ toks: [] }];
  let at = 0;
  let rel: { parent: number; verbSeen: boolean; endAt?: number; clause: Clause } | undefined;
  let lastRel: Clause | undefined;
  // relative clauses inside relative clauses: the outer ones wait here
  const relStack: NonNullable<typeof rel>[] = [];
  const endRel = (i: number) => {
    at = rel!.parent;
    lastRel = rel!.clause.kind === 'relative' ? rel!.clause : undefined;
    rel = relStack.pop();
    relEnded = i;
  };
  const negIds = new Set([syn.negation?.particleWordId, syn.negation?.commandWordId].filter(Boolean));
  let relEnded = -1;
  const coord = new Map<number, number>();
  const joinAfter = new Map<number, number>();
  const andToks = new Set<number>();
  const asNoun = new Set<number>();
  const subjNoun = new Set<number>();
  const wordsAt = (i: number) => (toks[i]?.readings ?? []).map((r) => ctx.byId.get(r.wordId)).filter((w): w is Word => !!w);
  const isVerbTok = (i: number) => wordsAt(i).some((w) => wordKind(syn, w) === 'verb');
  // "Tara, tiri gerin" (singular verb): not a list of subjects; the first is who is spoken to
  const numberOf = (b: Bundle | null | undefined) => Object.entries(b ?? {}).map(([cid, vid]) => lang.grammar.categories.find((c) => c.id === cid)?.values.find((x) => x.id === vid)).find((x) => x && (/^(singular|plural)/i.test(x.name) || /^(SG|PL)$/i.test(x.abbr)));
  // a case key that is the vocative ("Amice, puer cantat": who is called, never one of a list)
  const vocIds = new Set(lang.grammar.categories.flatMap((c) => c.values.filter((x) => /^vocative/i.test(x.name)).map((x) => x.id)));
  const vocKey = (k: string) => k.split('|').some((x) => vocIds.has(x));
  const singularVerbFor = (i: number) => {
    const subjCase = syn.roleMarking.subject ?? {};
    const inSubj = Object.keys(subjCase).length > 0 && toks[i].readings.some((e) => e.bundle && Object.entries(subjCase).every(([c, x]) => e.bundle![c] === x));
    if (!inSubj) return false;
    let k = i + 1;
    while (k < toks.length && !(isVerbTok(k) && toks[k].readings.length)) {
      if (/[.!?;]/.test(toks[k].trail)) return false;
      k++;
    }
    if (k >= toks.length) return false;
    const verbReadings = toks[k].readings.filter((e) => { const w = ctx.byId.get(e.wordId); return !!w && !w.participleOf && wordKind(syn, w) === 'verb'; });
    const ns = verbReadings.map((e) => numberOf(e.bundle)).filter(Boolean);
    return ns.length > 0 && ns.every((x) => /^(singular|SG)/i.test(x!.name) || /^SG$/i.test(x!.abbr));
  };
  const infB = infinitiveBundle(lang, syn);
  const isInfBundle = (b: Bundle) => !!infB && Object.entries(infB).every(([c, x]) => b[c] === x);
  const isInfForm = (e: FormEntry) => !!infB && !!e.bundle && Object.entries(infB).every(([c, x]) => e.bundle![c] === x);
  const infOnly = (i: number) => !!infB && toks[i]?.readings.length > 0 && toks[i].readings.every((e) => !e.bundle || Object.entries(infB).every(([c, x]) => e.bundle![c] === x));
  const hasInf = (i: number) => !!infB && toks[i].readings.some((e) => !!e.bundle && Object.entries(infB).every(([c, x]) => e.bundle![c] === x));
  const takesInf = (c: Clause) => c.toks.some((k) => wordsAt(k).some((w) => w.complement?.type === 'infinitive' || w.complement?.type === 'accInf' || (!w.complement && !!infTypeOf(w) && !isMotion(w))));
  const caseCats = [...new Set(Object.values(syn.roleMarking).flatMap((m) => Object.keys(m ?? {})))];
  const caseKey = (b: Bundle | null) => caseCats.map((c) => b?.[c] ?? '').join('|');
  const nounCases = (i: number) =>
    new Set(
      (toks[i]?.readings ?? [])
        .filter((r) => {
          const w = ctx.byId.get(r.wordId);
          return w && wordKind(syn, w) === 'noun';
        })
        .map((r) => caseKey(r.bundle)),
    );
  const near = (i: number, d: number) => {
    for (let k = i + d; k >= 0 && k < toks.length; k += d) if (toks[k].text) return k;
    return -1;
  };
  const verbFinal = /V$/.test(syn.wordOrder);
  /** a question word with its own verb after it, then a verb of asking that the words before it belong to */
  const askedInside = (i: number): boolean => {
    if (!verbFinal || !all[at].toks.length || all[at].toks.some(isVerbTok)) return false;
    let seen = 0;
    for (let k = i + 1; k < toks.length; k++) {
      if (isVerbTok(k) && !infOnly(k) && ++seen === 2) return wordsAt(k).some(knowsWhat);
      if (/[.!?;:,]/.test(toks[k].trail)) return false;
    }
    return false;
  };
  const fitsRole = (k: number, role: ClauseRole) => { const m = Object.entries(syn.roleMarking[role] ?? {}); return m.length > 0 && toks[k].readings.some((e) => !!e.bundle && m.every(([c, x]) => e.bundle![c] === x)); };
  const finiteTok = (k: number) => isVerbTok(k) && !infOnly(k);
  const adpTok = (k: number) => k >= 0 && wordsAt(k).some((w) => wordKind(syn, w) === 'adposition');
  /** "Qui venit bonus est" (who comes is good): a relative word that starts a clause, with two verbs after it and nothing between them */
  const headlessAhead = (i: number): boolean => {
    let seen = 0;
    const nx = near(i, 1);
    if (nx < 0 || (nounCases(nx).size && !isVerbTok(nx) && toks[nx].readings.some((n) => { const w = ctx.byId.get(n.wordId); const nb = w && n.bundle ? { ...fixedValues(lang, w, ctx), ...n.bundle } : undefined; return !!nb && toks[i].readings.some((e) => !!e.bundle && caseKey(e.bundle) === caseKey(nb) && Object.keys(e.bundle).every((c) => nb[c] === undefined || nb[c] === e.bundle![c])); }))) return false;
    for (let k = nx; k >= 0; k = near(k, 1)) {
      if (toks[k].readings.some((e) => syn.connectorWordIds.includes(e.wordId)) || wordsAt(k).some((w) => w.special === 'relative' || w.special === 'question')) return false;
      if (finiteTok(k) && ++seen === 2) return true;
      if (/[.,!?;:]/.test(toks[k].trail)) return false;
    }
    return false;
  };
  /** a second "he who …" after a comma, with the same word starting the sentence, and two verbs of its own to come */
  const againWho = (i: number): boolean => {
    const p = near(i, -1), first = near(-1, 1);
    if (p < 0 || first < 0 || first === i || !/,/.test(toks[p].trail) || !(isVerbTok(p) || wordsAt(p).some((w) => wordKind(syn, w) === 'adjective'))) return false;
    if (!wordsAt(first).some((w) => w.special === 'relative') || all[at].kind || !all[at].toks.some(finiteTok) || !toks[first].readings.some((e) => toks[i].readings.some((x) => x.wordId === e.wordId))) return false;
    let seen = 0;
    for (let k = i + 1; k < toks.length; k++) {
      if (finiteTok(k) && ++seen === 2) return true;
      if (/[.!?;:]/.test(toks[k].trail) || wordsAt(k).some((w) => w.special === 'relative' || coordinates(w))) return false;
    }
    return false;
  };
  let headless: number | undefined;
  const onlyAdp = new Set<number>();
  /** the verb of the clause "who …" at `i` is said: does its object come after it ("qui amat puellam | bonus est")? */
  const headlessGoesOn = (i: number): boolean => {
    const nx = near(i, 1);
    if (nx < 0 || isVerbTok(nx)) return false;
    if (adpTok(nx)) return syn.adposition !== 'post' && !verbFinal;
    const v = all[at].toks.find(finiteTok);
    if (v === undefined || fitsRole(nx, 'subject') || !fitsRole(nx, 'object') || !wordsAt(v).some((w) => w.valency === 'transitive' || w.valency === 'ditransitive')) return false;
    return !all[at].toks.some((k) => k < v && fitsRole(k, 'object') && !fitsRole(k, 'subject')) && near(nx, 1) >= 0 && !isVerbTok(near(nx, 1));
  };
  /** "domm stu ato rivm stu gert", "in urbem et ad reginam venit": two phrases with a preposition joined; gives the two prepositions */
  const ppPair = (i: number): [number, number] | undefined => {
    const l = near(i, -1), r = near(i, 1);
    if (l < 0 || r < 0 || syn.adposition === 'none') return undefined;
    const nounish = (k: number) => k >= 0 && !isVerbTok(k) && (nounCases(k).size > 0 || wordsAt(k).some((w) => wordKind(syn, w) === 'adjective'));
    let a = -1, b = -1;
    if (syn.adposition === 'post') {
      if (!((adpTok(l) && nounish(near(l, -1))) || phraseCase(l)) || !nounish(r) || adpTok(r)) return undefined;
      a = l;
      for (b = r; nounish(b) && !adpTok(b) && !/[.,!?;:]/.test(toks[b].trail); ) b = near(b, 1);
    } else {
      if (!((adpTok(r) && nounish(near(r, 1))) || phraseCase(r)) || !nounish(l)) return undefined;
      b = r;
      for (a = l; nounish(a) && !adpTok(a) && near(a, -1) >= 0 && !/[.,!?;:]/.test(toks[near(a, -1)].trail); ) a = near(a, -1);
    }
    // "domeb ato mure tes" (in the house and under the wall): one of them with a case alone
    if (adpTok(b) && !adpTok(a) && phraseCase(l)) a = l;
    if (adpTok(a) && !adpTok(b) && phraseCase(r)) b = r;
    if (!(adpTok(a) || adpTok(b)) || a < 0 || b < 0 || !(adpTok(a) || phraseCase(a)) || !(adpTok(b) || phraseCase(b)) || !all[at].toks.includes(a)) return undefined;
    // "tire ato kore ti" (with the girl and the boy): both in the case the one preposition takes, so it goes with both
    if (adpTok(a) !== adpTok(b)) {
      const adp = adpTok(a) ? a : b, noun = near(adp, syn.adposition === 'post' ? -1 : 1), lone = adp === a ? b : a;
      if (wordsAt(adp).some((w) => wordKind(syn, w) === 'adposition' && governedCases(w).some((c) => [noun, lone].every((k) => k >= 0 && toks[k].readings.some((e) => !!e.bundle && matches(e.bundle, c.bundle)))))) return undefined;
    }
    // "said that the girl was good and the boy was great", with "to be" written like the preposition
    if ([a, b].some((k) => adpTok(k) && isVerbTok(k)) && toks.some((_, k) => finiteTok(k) && wordsAt(k).some((w) => w.complement?.type === 'accInf')) && !toks.some((_, k) => k !== a && k !== b && !adpTok(k) && isVerbTok(k) && infOnly(k))) return undefined;
    // ("the girl good to-be and the boy the city to come": a subject of its own in the second half, so the first says "to be")
    if (syn.adposition === 'post' && adpTok(a) && isVerbTok(a) && adpTok(b) && toks.some((_, k) => finiteTok(k) && wordsAt(k).some((w) => w.complement?.type === 'accInf'))) {
      const objs = toks.map((_, k) => k).filter((k) => k > i && k < b && !isVerbTok(k) && nounCases(k).size > 0 && fitsRole(k, 'object'));
      if (objs.length > 1) return undefined;
    }
    // ("wants to be a king and to be good": not nouns in the preposition's case)
    if ([a, b].some((k) => adpTok(k) && isVerbTok(k) && !(() => { const n = near(k, syn.adposition === 'post' ? -1 : 1); return n >= 0 && wordsAt(k).filter((w) => wordKind(syn, w) === 'adposition').some((w) => { const g = governedCases(w); return !g.length || toks[n].readings.some((e) => !!e.bundle && g.some((c) => matches(e.bundle!, c.bundle))); }); })())) return undefined;
    // each with its own verb ("runs to the house and comes to the river"), or its own subject
    const before = all[at].toks.some(finiteTok);
    for (let k = near(i, 1); k >= 0; k = near(k, 1)) {
      if (finiteTok(k)) { if (before) return undefined; break; }
      if (k > b && nounCases(k).size && fitsRole(k, 'subject') && !fitsRole(k, 'object') && syn.adposition !== 'post') return undefined;
      if (/[.!?;:]/.test(toks[k].trail)) break;
    }
    return [a, b];
  };
  /** a noun only in cases that say where or how ("domeb" = in the house) */
  const phraseCase = (k: number) => {
    const rs = toks[k].readings.filter((e) => { const w = ctx.byId.get(e.wordId); return !!w && wordKind(syn, w) === 'noun' && !w.participleOf; });
    const says = (e: FormEntry) => Object.entries(e.bundle ?? {}).some(([c, x]) => { const cat = lang.grammar.categories.find((y) => y.id === c); return !!cat && caseCats.includes(c) && (syn.roleMarking.location?.[c] === x || syn.roleMarking.instrument?.[c] === x || !!casePrep(cat, x)); });
    return rs.length > 0 && rs.length === toks[k].readings.length && rs.every((e) => says(e) && !(['subject', 'object', 'possessor', 'indirect'] as ClauseRole[]).some((r) => e.bundle && matches(e.bundle, syn.roleMarking[r])));
  };
  /** "bono ato alto" (good and tall): two describing words joined, of the same noun */
  const adjPair = (i: number, clitic: boolean): boolean => {
    const r = clitic ? near(i, -1) : near(i, 1);
    const l = clitic ? near(r, -1) : near(i, -1);
    const adjs = (k: number) => (k < 0 || isVerbTok(k) || nounCases(k).size ? [] : toks[k].readings.filter((e) => { const w = ctx.byId.get(e.wordId); return !!w && !!e.bundle && wordKind(syn, w) === 'adjective' && !isArticle(syn, w); }));
    const la = adjs(l), ra = adjs(r);
    if (!la.length || !ra.length || !all[at].toks.includes(l) || /[,.;:!?]/.test(toks[l].trail)) return false;
    const agreeB = (x: Bundle, y: Bundle) => Object.keys(x).every((c) => y[c] === undefined || x[c] === y[c] || !agreeing.has(c));
    if (!la.some((x) => ra.some((y) => agreeB(x.bundle!, y.bundle!)))) return false;
    // "kor bono ato alta tir": the second has a noun of its own beside it, and so has the first
    const nounFor = (k: number, d: number, as: FormEntry[]) => { let n = near(k, d); while (n >= 0 && adjs(n).length && !toks[n].readings.some((e) => syn.connectorWordIds.includes(e.wordId))) n = near(n, d); return n >= 0 && !isVerbTok(n) && toks[n].readings.some((e) => { const w = ctx.byId.get(e.wordId); return !!w && wordKind(syn, w) === 'noun' && as.some((a) => agreeB({ ...fixedValues(lang, w, ctx), ...e.bundle }, a.bundle!)); }); };
    return !(nounFor(l, -1, la) && nounFor(r, 1, ra));
  };
  const agreeing = new Set(syn.adjectiveAgreesWith ?? lang.grammar.categories.filter((c) => /gender|number|case/i.test(`${c.id} ${c.name}`)).map((c) => c.id));
  const likes = new Set<number>();
  /** "kor mon qua gert", "ut rex pugnat" (fights like a king): "like" beside a noun in the case of another, with one verb for both */
  const likeAt = (i: number): boolean => {
    if (syn.adposition === 'none' || !wordsAt(i).some((w) => wordKind(syn, w) !== 'adposition' && w.meanings.some((m) => /^(like|as)$/i.test(m.gloss.trim())))) return false;
    const d = syn.adposition === 'post' ? -1 : 1;
    let n = near(i, d);
    while (n >= 0 && !nounCases(n).size && !isVerbTok(n) && wordsAt(n).some((w) => wordKind(syn, w) === 'adjective')) n = near(n, d);
    if (n < 0 || (isVerbTok(n) && !fitsRole(n, 'subject')) || !fitsRole(n, 'subject') || !nounCases(n).size) return false;
    let lo = i, hi = i;
    while (near(lo, -1) >= 0 && !/[,.;:!?]/.test(toks[near(lo, -1)].trail)) lo = near(lo, -1);
    while (near(hi, 1) >= 0 && !/[,.;:!?]/.test(toks[hi].trail)) hi = near(hi, 1);
    // ("miser, ut hoc spectes": a joining word that starts its piece starts a clause)
    if (lo === i && toks[i].readings.some((e) => syn.connectorWordIds.includes(e.wordId))) return false;
    let verbs = 0, other = false;
    for (let k = lo; k <= hi; k++) {
      if (k === i || !toks[k].text) continue;
      if (finiteTok(k) && !(nounCases(k).size && fitsRole(k, 'subject'))) verbs++;
      else if (k !== n && nounCases(k).size && fitsRole(k, 'subject') && !(k > Math.min(i, n) && k < Math.max(i, n))) other = true;
      if (toks[k].readings.some((e) => syn.connectorWordIds.includes(e.wordId))) return false;
    }
    const v0 = toks.findIndex((_, k) => k >= lo && k <= hi && finiteTok(k));
    // ("Ut rex pugnat": only that noun and the verb: "as the king fights")
    const person12 = v0 >= 0 && toks[v0].readings.every((e) => Object.entries(e.bundle ?? {}).some(([c, x]) => { const cat = lang.grammar.categories.find((y) => y.id === c); return !!cat && [1, 2].includes(numberPerson(cat, x).person ?? 0); }));
    return verbs === 1 && (other || person12);
  };
  const beside = new Map<number, number>();
  const hosted = new Set(toks.flatMap((t, k) => (t.clitic === 'before' ? [k] : [])));
  /** a noun between commas, right after the subject and before its (singular) verb: which word it is */
  const besideAt = (i: number, nx: number): number | undefined => {
    if (beside.size || all[at].toks.some((k) => isVerbTok(k)) || isVerbTok(i) || !singularVerbFor(i) || !fitsRole(i, 'subject')) return undefined;
    let n = nx;
    while (n >= 0 && !nounCases(n).size && !isVerbTok(n) && wordsAt(n).some((w) => wordKind(syn, w) === 'adjective') && !/[,.;:!?]/.test(toks[n].trail)) n = near(n, 1);
    if (n < 0 || !nounCases(n).size || isVerbTok(n) || !fitsRole(n, 'subject') || wordsAt(n).some((w) => w.special || w.participleOf || pronounPos(lang).some((p) => p.id === w.posId))) return undefined;
    let e = n;
    while (e >= 0 && !/[,.;:!?]/.test(toks[e].trail)) { const x = near(e, 1); if (x < 0 || isVerbTok(x) || (nounCases(x).size && !fitsRole(x, 'possessor'))) return undefined; e = x; }
    if (e < 0 || !/^\s*,/.test(toks[e].trail) || /[“"«„‘]/.test(toks[e].trail)) return undefined;
    const after = near(e, 1);
    // ("the girl, the boy, the king …": a list)
    if (after < 0 || !toks.slice(after).some((_, x) => finiteTok(after + x)) || toks.slice(after).some((_, x) => nounCases(after + x).size > 0 && fitsRole(after + x, 'subject') && !fitsRole(after + x, 'object')) || toks[after].readings.some((r) => syn.connectorWordIds.includes(r.wordId))) return undefined;
    return n;
  };
  /** "so" right before a describing word, in a piece of the sentence with "to be" as its one verb */
  const soGood = (i: number, cw: Word): boolean => {
    if (!all[at].toks.length || rel || !cw.meanings.some((m) => /^so$/i.test(m.gloss.trim())) || /[,.;:!?]/.test(toks[near(i, -1)]?.trail ?? ',')) return false;
    const n = near(i, 1);
    if (n < 0 || nounCases(n).size || isVerbTok(n) || !wordsAt(n).some((w) => wordKind(syn, w) === 'adjective')) return false;
    const verbs = all[at].toks.filter(finiteTok);
    for (let k = n; k >= 0; k = near(k, 1)) {
      if (toks[k].readings.some((e) => syn.connectorWordIds.includes(e.wordId))) return false;
      if (finiteTok(k)) verbs.push(k);
      if (/[,.;:!?]/.test(toks[k].trail)) break;
    }
    return verbs.length === 1 && wordsAt(verbs[0]).some(isCopula);
  };
  /** a comma between two phrases with a preposition, in a sentence with one verb for them all */
  const phraseList = (i: number, nx: number): boolean => {
    if (syn.adposition === 'none') return false;
    const inPhrase = (k: number) => !isVerbTok(k) && (nounCases(k).size > 0 || wordsAt(k).some((w) => wordKind(syn, w) === 'adjective'));
    const reach = (from: number, d: number): boolean => {
      let k = from, n = 0;
      while (k >= 0 && !adpTok(k) && inPhrase(k) && !(nounCases(k).size && fitsRole(k, 'subject') && !fitsRole(k, 'object') && !fitsRole(k, 'possessor')) && (k === from || !/[,.;:!?]/.test(toks[d > 0 ? near(k, -1) : k].trail))) { k = near(k, d); n++; }
      return n > 0 && k >= 0 && adpTok(k) && !/[,.;:!?]/.test(d > 0 ? toks[near(k, -1)].trail : toks[k].trail);
    };
    const post = syn.adposition === 'post';
    if (!(post ? adpTok(i) && near(i, -1) >= 0 && inPhrase(near(i, -1)) && reach(nx, 1) : reach(i, -1) && adpTok(nx) && nounCases(near(nx, 1)).size > 0)) return false;
    // (a word that may be a noun as well, "regi", counts only when there's no other verb)
    let verbs = all[at].toks.filter((k) => finiteTok(k) && !nounCases(k).size).length;
    let maybe = all[at].toks.filter((k) => finiteTok(k) && nounCases(k).size > 0).length;
    for (let k = nx; k >= 0 && k < toks.length; k = near(k, 1)) {
      if (finiteTok(k) && !(adpTok(k) && nounCases(near(k, post ? -1 : 1)).size)) nounCases(k).size ? maybe++ : verbs++;
      if (wordsAt(k).some((w) => w.special === 'relative' || w.special === 'question') || toks[k].readings.some((e) => syn.connectorWordIds.includes(e.wordId) && !coordinates(ctx.byId.get(e.wordId)!))) return false;
      if (/[.;:!?]/.test(toks[k].trail)) break;
    }
    return verbs === 1 || (!verbs && maybe === 1);
  };
  const openClause = () => {
    all.push({ toks: [] });
    at = all.length - 1;
  };
  /** "Dom largashi rit, kwam e tinkao" (bigger than I thought): the word for "than" with a verb of its own after it */
  const thanJoins = (i: number): boolean => {
    const c = syn.comparison;
    if (c?.marking !== 'word' || !c.wordId || !c.degree || !Object.keys(c.degree).length || !toks[i].readings.some((r) => r.wordId === c.wordId)) return false;
    let verb = false, more = false;
    for (const k of (all[at].toks.length ? all[at] : all[at - 1])?.toks ?? []) {
      verb ||= finiteTok(k);
      more ||= toks[k].readings.some((e) => !!e.bundle && matches(e.bundle, c.degree)) || wordsAt(k).some((w) => w.meanings.some((m) => /^more$/i.test(m.gloss.trim())) || w.adverbOf?.degree === 'comparative');
    }
    if (!verb || !more) return false;
    for (let k = i + 1; k < toks.length; k++) {
      if (finiteTok(k) && !nounCases(k).size) return true;
      if (/[.!?;:,]/.test(toks[k].trail) || wordsAt(k).some((w) => coordinates(w) || w.special === 'relative')) return false;
    }
    return false;
  };
  toks.forEach((t, i) => {
    if (t.text && t.readings.length) {
      const ws = wordsAt(i);
      const conn = !plain.has(i) && (t.readings.find((r) => syn.connectorWordIds.includes(r.wordId)) ?? (thanJoins(i) ? t.readings.find((r) => r.wordId === syn.comparison!.wordId) : undefined));
      const cw = conn ? ctx.byId.get(conn.wordId) : undefined;
      const relW = ws.find((w) => w.special === 'relative');
      const qW = ws.find((w) => w.special === 'question') ?? ws.find((w) => asksHow(syn, w));
      // "…, qui cantat et pugnat, bonus est", "…, wero leste korm put leste materm lart, …": a joining word after a relative
      // clause's verb goes on with it when its own verb comes before any noun that could be a subject, and the main clause's
      // verb is still to come
      const relOpen = rel?.verbSeen ? rel.clause : lastRel && relEnded === near(i, -1) ? lastRel : undefined;
      const relGoesOn = ((): boolean => {
        if (!cw || !coordinates(cw) || !relOpen || !toks[i - 1] || /[.!?;:,]/.test(toks[near(i, -1)]?.trail ?? '')) return false;
        if (all[relOpen.parent ?? 0].toks.some((k) => isVerbTok(k))) return false;
        const subjCase = Object.entries(syn.roleMarking.subject ?? {});
        let k = near(i, 1);
        while (k >= 0 && !isVerbTok(k)) {
          if (/[.!?;:,]/.test(toks[k].trail) || !subjCase.length || toks[k].readings.some((e) => e.bundle && nounCases(k).size && subjCase.every(([c, x]) => e.bundle![c] === x))) return false;
          k = near(k, 1);
        }
        return k >= 0 && toks.slice(k + 1).some((_, x) => isVerbTok(k + 1 + x));
      })();
      if (rel?.endAt === i) {
        // the "not" after a relative clause's verb is still the relative clause's
        all[at].toks.push(i);
        endRel(i);
      } else if (relGoesOn && relOpen && cw) {
        const c: Clause = { toks: [], joiner: { tok: i, word: cw, text: t.text }, kind: 'relative', head: relOpen.head, parent: relOpen.parent, cont: relOpen };
        all.push(c);
        at = all.length - 1;
        rel = { parent: relOpen.parent ?? 0, verbSeen: false, clause: c };
      } else if (cw && coordinates(cw) && lastRel && relEnded === near(i, -1) && isVerbTok(near(i, 1))) {
        // "…, wero gerin ato astorun, …": a second verb joined to a relative clause belongs to it (who runs and walks)
        const c: Clause = { toks: [], joiner: { tok: i, word: cw, text: t.text }, kind: 'relative', head: lastRel.head, parent: lastRel.parent, cont: lastRel };
        all.push(c);
        at = all.length - 1;
        rel = { parent: lastRel.parent ?? 0, verbSeen: false, clause: c };
      } else if (cw && onlyAlso(cw) && !([...nounCases(near(i, -1))].some((k) => nounCases(near(i, 1)).has(k))) && !(all[at].toks.some(finiteTok) && toks.slice(i + 1).some((_, k) => finiteTok(i + 1 + k)))) {
        // "Etiam rex venit" (the king also comes): it links nothing here
        all[at].toks.push(i);
      } else if (cw && soGood(i, cw)) {
        // "Tir soo bona rit" (the girl is so good), with a "so" that can join too
        all[at].toks.push(i);
      } else if (cw && coordinates(cw) && adjPair(i, !!t.clitic)) {
        andToks.add(i);
      } else if (likeAt(i)) {
        all[at].toks.push(i);
        likes.add(i);
      } else if (cw && coordinates(cw) && !t.clitic && ppPair(i)) {
        const [a, b] = ppPair(i)!;
        // "through the river and through the house", with "through" written like "to be"
        for (const k of [a, b]) if (adpTok(a) && adpTok(b) && isVerbTok(k)) onlyAdp.add(k);
        coord.set(b, a);
        andToks.add(i);
      } else if (cw) {
        // Nouns joined by "and" (puer et puella, puer puellaque) fill one role: no new clause.
        let r = t.clitic === 'before' ? near(i, -1) : near(i, 1);
        const isAdjTok = (k: number) => k >= 0 && ((!nounCases(k).size && wordsAt(k).some((w) => wordKind(syn, w) === 'adjective')) || (toks[k].readings.some((e) => isArticle(syn, ctx.byId.get(e.wordId))) && near(k, 1) >= 0 && wordsAt(near(k, 1)).some((w) => wordKind(syn, w) === 'noun' || wordKind(syn, w) === 'adjective')));
        let l = t.clitic === 'before' ? near(r, -1) : near(i, -1);
        // "der König und der Soldat": past an article (or adjectives) after "and" to the noun
        if (t.clitic !== 'before') while (isAdjTok(r) && near(r, 1) >= 0 && !isVerbTok(near(r, 1)) && !/[,.;:!?]/.test(toks[r].trail)) r = near(r, 1);
        // "taras penas ato dulaes" (the good girl and the house): past the adjectives to their noun
        while (isAdjTok(l) && near(l, -1) >= 0 && !isVerbTok(near(l, -1))) l = near(l, -1);
        // "dom korp ato tir" (the house of the boy and the girl): past an owner to its noun, when the noun after "and" can't be one
        const possKey = caseKey(syn.roleMarking.possessor ?? {});
        const ownerOnly = (k: number) => Object.keys(syn.roleMarking.possessor ?? {}).length > 0 && k >= 0 && nounCases(k).size > 0 && [...nounCases(k)].every((x) => x === possKey);
        const past = (k: number, d: number) => k >= 0 && !isVerbTok(k) && !/[,.;:!?]/.test(toks[Math.min(k, near(k, d) < 0 ? k : near(k, d))].trail);
        if (syn.genitive === 'after' && r >= 0 && nounCases(r).size && !nounCases(r).has(possKey)) {
          let k = l;
          while ((ownerOnly(k) || isAdjTok(k)) && past(k, -1)) k = near(k, -1);
          if (k >= 0 && ownerOnly(l) && !isVerbTok(k) && nounCases(k).size && [...nounCases(r)].some((x) => nounCases(k).has(x))) l = k;
        }
        // "Ato tiri, wero kakun, ato tara gerin" (both the boy who sings and the girl run): past the first noun's relative
        // clause, while the verb of both is still to come
        if (lastRel && relEnded === near(i, -1) && coordinates(cw) && at === (lastRel.parent ?? 0) && !all[at].toks.some(isVerbTok) && r >= 0 && nounCases(r).size && !isVerbTok(r)) {
          let k = near(lastRel.toks[0], -1);
          while ((ownerOnly(k) || isAdjTok(k)) && past(k, -1)) k = near(k, -1);
          if (k >= 0 && !isVerbTok(k) && [...nounCases(r)].some((x) => nounCases(k).has(x))) l = k;
        }
        // "Kor alzom ato tirm put" (sees the others and the girl): a describing word in the object's case, with no noun of its
        // own, beside a noun in that case
        const objKey = caseKey(syn.roleMarking.object ?? {});
        const loneAdj = (k: number, n: number) => k >= 0 && n >= 0 && caseCats.length > 0 && !!Object.keys(syn.roleMarking.object ?? {}).length && !nounCases(k).size && !isVerbTok(k) && !nounCases(k === n ? -1 : n).has(objKey)
          && toks[k].readings.some((e) => { const w = ctx.byId.get(e.wordId); return !!w && !w.participleOf && !isArticle(syn, w) && wordKind(syn, w) === 'adjective' && caseKey(e.bundle) === objKey; });
        if (coordinates(cw) && !t.clitic) {
          const l0 = near(i, -1), r0 = near(i, 1);
          if (r >= 0 && nounCases(r).has(objKey) && !nounCases(r).has(caseKey(syn.roleMarking.subject ?? {})) && loneAdj(l0, l)) { asNoun.add(l0); l = l0; }
          else if (l === l0 && l >= 0 && nounCases(l).has(objKey) && !nounCases(l).has(caseKey(syn.roleMarking.subject ?? {})) && r === r0 && loneAdj(r0, r0) && (near(r0, 1) < 0 || isVerbTok(near(r0, 1)))) asNoun.add(r0);
          else {
            // "Alzos ato tir gerant" (the others and the girl ran): the same as the subject, for words like "other" and "many"
            const sKey = caseKey(syn.roleMarking.subject ?? {});
            const many = (k: number) => k >= 0 && caseCats.length > 0 && !!Object.keys(syn.roleMarking.subject ?? {}).length && !nounCases(k).size && !isVerbTok(k)
              && toks[k].readings.some((e) => { const w = ctx.byId.get(e.wordId); return !!w && !w.participleOf && !isArticle(syn, w) && wordKind(syn, w) === 'adjective' && saysHowMany(w) && caseKey(e.bundle) === sKey; });
            const subj = (k: number) => k >= 0 && nounCases(k).has(sKey) && !nounCases(k).has(objKey) && !isVerbTok(k);
            if (l0 >= 0 && near(l0, -1) < 0 && r === r0 && subj(r0) && many(l0)) { asNoun.add(l0); subjNoun.add(l0); l = l0; }
            else if (l0 >= 0 && l === l0 && near(l0, -1) < 0 && subj(l0) && many(r0) && near(r0, 1) >= 0 && isVerbTok(near(r0, 1))) { asNoun.add(r0); subjNoun.add(r0); r = r0; }
          }
        }
        const casesAt = (k: number) => (asNoun.has(k) ? new Set([subjNoun.has(k) ? caseKey(syn.roleMarking.subject ?? {}) : objKey]) : nounCases(k));
        const lc = l >= 0 ? casesAt(l) : new Set<string>();
        const rc = r >= 0 ? casesAt(r) : new Set<string>();
        // "neque puer neque puella", "aut puer aut puella": the same word before the first of a pair starts it
        // (past the adjectives after the first, "ato kor bono ato mater", and before the second)
        let r2 = r >= 0 ? near(r, 1) : -1;
        while (r2 >= 0 && !/[,.;:!?]/.test(toks[near(r2, -1)].trail) && !isVerbTok(r2) && (isAdjTok(r2) || (syn.genitive === 'after' && ownerOnly(r2) && !ownerOnly(r)))) r2 = near(r2, 1);
        let second = r2 >= 0 ? near(r2, 1) : -1;
        while (second >= 0 && isAdjTok(second) && !isVerbTok(second) && near(second, 1) >= 0 && !/[,.;:!?]/.test(toks[second].trail)) second = near(second, 1);
        // (also after a noun in another case: "Rex et puerum et puellam videt", the king sees both the boy and the girl)
        // ("liber et pueri et puellae bonus est": forms that could be owners, after the subject of a singular verb, are)
        const ownerKey = caseKey(syn.roleMarking.possessor ?? {});
        const ownersNext = Object.keys(syn.roleMarking.possessor ?? {}).length > 0 && rc.has(ownerKey) && !lc.has(ownerKey) && l >= 0 && singularVerbFor(l);
        // "Is ato domm ato rivm stu torat" (he came to both …): "he" can be him as well, but only he can be the one who comes
        const subjKey0 = caseKey(syn.roleMarking.subject ?? {});
        const onlyDoer = l >= 0 && lc.has(subjKey0) && !rc.has(subjKey0) && all[at].toks.every((k) => k === l || !nounCases(k).has(subjKey0)) && !toks.some((_, k) => k > i && nounCases(k).has(subjKey0));
        // (past the postposition of the first: "ato tire ti ato kore ti")
        if (syn.adposition === 'post' && r2 >= 0 && adpTok(r2) && !isVerbTok(r2) && near(r2, 1) >= 0) { r2 = near(r2, 1); second = near(r2, 1); }
        const pairOpen = coordinates(cw) && (ownersNext || l < 0 || isVerbTok(l) || !lc.size || ![...rc].some((k) => lc.has(k)) || onlyDoer) && r >= 0 && r2 >= 0 && toks[r2].readings.some((e) => e.wordId === cw.id) && second >= 0 && [...nounCases(second)].some((k) => rc.has(k));
        // "kor le ser mater" (not the boy but the mother): a "not" after the first noun, before "but"
        const lNeg = l >= 0 && toks[l].readings.some((e) => negIds.has(e.wordId)) ? near(l, -1) : -1;
        // "diu atque acriter" (long and fiercely): two adverbs joined stay in their clause
        const advTok = (k: number) => k >= 0 && wordsAt(k).length > 0 && wordsAt(k).every((w) => wordKind(syn, w) === 'adverb');
        // "kor es mater es gert" (both the boy and the mother): the same word again after the second of a pair closes it
        const lPartner = l >= 0 ? coord.get(l) : undefined;
        // (not "kor ato mater ato pater", a list going on to the next noun)
        const pairClose = coordinates(cw) && lPartner !== undefined && toks.slice(lPartner + 1, l).some((x) => x.readings.some((e) => e.wordId === cw.id)) && !(r >= 0 && !isVerbTok(r) && [...nounCases(r)].some((k) => lc.has(k)));
        // "kor mater es pater es gert": the word after each but the first. The noun before the list, in the same case, with
        // nothing between them, is its first member. With two ("kor mater es gert") only for a word that goes after its noun
        const firstOfList = (from: number): number => {
          let k = near(from, -1);
          while (isAdjTok(k) && near(k, -1) >= 0) k = near(k, -1);
          if (k < 0 || coord.has(from) || andToks.has(k) || !nounCases(k).size || isVerbTok(k) || !all[at].toks.includes(k)) return -1;
          for (let x = k; x < from; x++) if (/[,.;:!?]/.test(toks[x].trail)) return -1;
          if (wordsAt(k).every((w) => pronounPos(lang).some((p) => p.id === w.posId))) return -1;
          const fc = nounCases(from);
          // (two nouns beside "to be" or "call": the second is said of the first)
          const vk = toks.findIndex((_, x) => x > i && isVerbTok(x));
          const said = vk >= 0 && wordsAt(vk).some((w) => isCopula(w) || linkingOf(w)) ? [caseKey(syn.roleMarking.subject ?? {}), caseKey(syn.roleMarking.object ?? {})] : [];
          return [...nounCases(k)].some((c) => fc.has(c) && !said.includes(c)) ? k : -1;
        };
        const enclitic = (w: Word) => w.clitic === 'before' || /clitic/i.test(lang.grammar.partsOfSpeech.find((p) => p.id === w.posId)?.name ?? '');
        // "kor leste gert leste kakt" (the boy neither runs nor sings): before a verb, with the same word before a later verb
        // (also with more than the verb: "kor leste materm put leste paterm lart", the boy neither sees the mother nor
        // praises the father: the same word again later, a verb between, and a verb after it)
        // (right after the subject, or at the start: not "a cultu atque humanitate …")
        const subjCaseKeys = [caseKey(syn.roleMarking.subject ?? {})];
        const laterSame = r >= 0 ? toks.findIndex((x, k) => k > r && x.readings.some((e) => e.wordId === cw.id)) : -1;
        const verbBetween = laterSame > r && toks.slice(r, laterSame).some((_, k) => isVerbTok(r + k));
        const verbAfter = laterSame > 0 && toks.slice(laterSame + 1).some((_, k) => isVerbTok(laterSame + 1 + k));
        const verbPairOpen = coordinates(cw) && r >= 0 && (l < 0 || !isVerbTok(l)) && !all[at].toks.some((k) => isVerbTok(k)) && (isVerbTok(r) ? toks.slice(r + 1).some((x, k) => x.readings.some((e) => e.wordId === cw.id) && isVerbTok(near(r + 1 + k, 1))) : verbBetween && verbAfter && !pairOpen && (l < 0 || subjCaseKeys.some((k) => lc.has(k))));
        if (coordinates(cw) && advTok(l) && advTok(r)) andToks.add(i);
        else if (pairClose) {
          andToks.add(i);
          let first = l;
          while (coord.has(first)) first = coord.get(first)!;
          const k = firstOfList(first);
          if (k >= 0) {
            coord.set(first, k);
            for (let m: number | undefined = l; m !== undefined && m !== k; m = coord.get(m)) {
              const word = toks.findIndex((x, y) => y > m! && x.readings.some((e) => e.wordId === cw.id));
              joinAfter.set(m, word);
            }
          }
        }
        else if (pairOpen) andToks.add(i);
        else if (coordinates(cw) && enclitic(cw) && l >= 0 && !isVerbTok(l) && lc.size > 0 && (r < 0 || isVerbTok(r) || ![...rc].some((k) => lc.has(k))) && !toks.slice(i + 1).some((x) => x.readings.some((e) => e.wordId === cw.id)) && firstOfList(l) >= 0) {
          coord.set(l, firstOfList(l));
          joinAfter.set(l, i);
          andToks.add(i);
        }
        else if (verbPairOpen) {
          andToks.add(i);
          all[at].toks.push(i);
        }
        else if (coordinates(cw) && lNeg >= 0 && r >= 0 && [...rc].some((k) => nounCases(lNeg).has(k)) && !isVerbTok(lNeg) && !isVerbTok(r)) {
          coord.set(r, lNeg);
          andToks.add(i);
        }
        else if (coordinates(cw) && l >= 0 && r >= 0 && [...rc].some((k) => lc.has(k)) && !isVerbTok(l) && !isVerbTok(r)) {
          coord.set(r, l);
          andToks.add(i);
        } else {
          rel = undefined;
          const j: Joiner = { tok: i, word: cw, text: t.text };
          if (syn.joinerPosition === 'end') {
            if (all[at].toks.length) all[at].joiner ??= j;
            openClause();
          } else {
            // "and" written onto the first word of its clause (puellaque): that word starts the new clause.
            const cur = all[at].toks;
            const host = t.clitic === 'before' && cur[cur.length - 1] === near(i, -1) ? cur.pop() : undefined;
            // "Sed cum rex venit, gaudeo": the "but" before "when" isn't lost
            const lead = !cur.length && all[at].joiner && coordinates(all[at].joiner!.word) && !coordinates(cw) ? all[at].joiner!.tok : undefined;
            all.push({ toks: host !== undefined ? [host] : [], joiner: j, ...(lead !== undefined ? { lead } : {}) });
            at = all.length - 1;
          }
        }
      } else if (relW && at === 0 && syn.adposition === 'pre' && all[0].toks.length === 1 && all[0].toks[0] === near(i, -1) && adpTok(near(i, -1)) && !all[0].joiner && toks.filter((_, k) => k > i && finiteTok(k)).length === 1) {
        // "Ex quo intellego" (from which I understand): a sentence that goes on from the one before
        all[at].toks.push(i);
      } else if (relW && !rel && at > 0 && headless === undefined && againWho(i)) {
        // "Wero gert bono rit, wero kakt mago rit" (he who runs is good, he who sings is great)
        all.push({ toks: [i] });
        at = all.length - 1;
        if (headlessAhead(i)) headless = at;
      } else if (relW && all[at].toks.length && !(toks[i].readings.some((e) => isArticle(syn, ctx.byId.get(e.wordId))) && near(i, 1) >= 0 && wordsAt(near(i, 1)).some((w) => ['noun', 'adjective'].includes(wordKind(syn, w)) && !pronounPos(lang).some((p) => p.id === w.posId))) && !(syn.comparison?.wordId && t.readings.some((e) => e.wordId === syn.comparison!.wordId) && all[at].toks.some((k) => syn.comparison?.degree && toks[k].readings.some((e) => e.bundle && Object.entries(syn.comparison!.degree!).every(([c, x]) => e.bundle![c] === x))))) {
        const c: Clause = { toks: [i], kind: 'relative', head: i, parent: at };
        all.push(c);
        // inside a relative clause still waiting for its verb: this one nests in it
        if (rel && !rel.verbSeen) relStack.push(rel);
        rel = { parent: at, verbSeen: false, clause: c };
        at = all.length - 1;
      } else if (relW && !rel && !all[at].toks.length && headless === undefined && (!all[at].joiner || coordinates(all[at].joiner!.word)) && (plain.has(i) || wordsAt(i).every((w) => w.special === 'relative' || w.special === 'question')) && headlessAhead(i)) {
        all[at].toks.push(i);
        headless = at;
      } else if (qW && !rel && askedInside(i)) {
        // "Moni ōpēno dopis apronan rogonon" (the king asked who opened the door): the question stands inside, and ends
        // after its verb
        const c: Clause = { toks: [i], kind: 'question', head: i, parent: at };
        all.push(c);
        rel = { parent: at, verbSeen: false, clause: c };
        at = all.length - 1;
      } else if (qW && !rel && ((near(i, -1) >= 0 && all[at].toks.includes(near(i, -1)) && isVerbTok(near(i, -1)) && !infOnly(near(i, -1)) && wordsAt(near(i, -1)).some(knowsWhat) && toks.slice(i + 1).some((_, x) => finiteTok(i + 1 + x))) || all[at].toks.some((k) => wordsAt(k).some((w) => takesQuestion(w) && (w.complement || toks.slice(i + 1).some((_, x) => isVerbTok(i + 1 + x))))))) {
        all.push({ toks: [i], kind: 'question', head: i, parent: at });
        at = all.length - 1;
      } else if (qW && !rel && !all[at].toks.length && at > 0 && (all[at - 1].toks.some((k) => wordsAt(k).some((w) => w.complement?.type === 'question')) || (near(i, -1) >= 0 && all[at - 1].toks.includes(near(i, -1)) && finiteTok(near(i, -1)) && wordsAt(near(i, -1)).some(knowsWhat) && toks.slice(i + 1).some((_, x) => finiteTok(i + 1 + x))))) {
        // "Tiri kerpin, ōpēnos tara pumin": after a comma, the question still hangs on "ask"
        all[at] = { toks: [i], kind: 'question', head: i, parent: at - 1 };
      } else if (rel && isVerbTok(i) && (infOnly(i) || (hasInf(i) && !rel.verbSeen && near(i, 1) >= 0 && finiteTok(near(i, 1)) && wordsAt(near(i, 1)).some((w) => w.complement?.type === 'infinitive'))) && (isVerbTok(near(i, 1)) || (rel.verbSeen && takesInf(rel.clause)))) {
        // "wero gerre tart" (who can run): an infinitive next to the verb that takes it stays in the relative clause
        all[at].toks.push(i);
      } else if (rel && !rel.verbSeen && isVerbTok(i) && nounCases(i).size && fitsRole(i, 'subject') && near(i, 1) >= 0 && finiteTok(near(i, 1)) && !nounCases(near(i, 1)).size && toks.slice(near(i, 1) + 1).some((_, x) => finiteTok(near(i, 1) + 1 + x))) {
        // "quid is vidit dicit": "is" (he, or "you go") has its verb right after it, and the outer clause has one too
        all[at].toks.push(i);
      } else if (rel && isVerbTok(i)) {
        // A relative clause ends after its verb (verb-final orders) or before the next verb.
        if (rel.verbSeen) {
          endRel(i);
          relEnded = -1;
          all[at].toks.push(i);
        } else {
          rel.verbSeen = true;
          all[at].toks.push(i);
          const nx = near(i, 1);
          if (verbFinal && nx >= 0 && toks[nx].readings.some((e) => negIds.has(e.wordId)) && syn.negation?.position === 'after-verb') rel.endAt = nx;
          else if (verbFinal) endRel(i);
        }
      } else all[at].toks.push(i);
      if (headless !== undefined && at === headless && all[at].toks.includes(i) && all[at].toks.some(finiteTok) && !headlessGoesOn(i)) {
        headless = undefined;
        openClause();
      }
      if (quoted[i]) {
        all[at].kind ??= 'quote';
        all[at].span ??= spanOf[i];
      }
    }
    // a quotation is a clause of its own, beginning and ending at its marks
    const nq = near(i, 1);
    if (t.text && nq >= 0 && quoted[i] !== quoted[nq] && !/[.!?;,:]/.test(t.trail)) {
      rel = undefined;
      openClause();
      return;
    }
    if (!t.text && nq >= 0 && quoted[nq] && all[at].toks.length) {
      openClause();
      return;
    }
    if (/[.!?;,:]/.test(t.trail)) {
      const comma = !/[.!?;:]/.test(t.trail);
      const nx = near(i, 1);
      if (comma && rel && !rel.verbSeen && nx >= 0 && wordsAt(nx).some((w) => w.special === 'relative')) {
        // "…, werus riris, wero gerin, …": a relative clause opens inside one that hasn't had its verb yet
      } else if (comma && relEnded === i) {
        // the comma after a relative clause's verb: it's already closed (an outer one, if any, goes on)
      } else if (comma && rel && (all[at].toks.length > 1 || (rel.clause.cont && rel.verbSeen))) {
        // "puella, quam vidi, cantat": the comma closes the relative clause.
        endRel(-1);
      } else if (comma && nx >= 0 && wordsAt(nx).some((w) => w.special === 'relative')) {
        // the comma before a relative clause doesn't end the clause it belongs to
      } else if (comma && nx >= 0 && besideAt(i, nx)) {
        // "Mon, kor, gert" (the king, a boy, runs): the second noun says more of the first
        beside.set(besideAt(i, nx)!, i);
      } else if (comma && beside.size && [...beside.keys()].some((k) => k <= i && [...Array(i - k + 1).keys()].every((x) => k + x === k || !nounCases(k + x).size || fitsRole(k + x, 'possessor')) && all[at].toks.includes(k)) && !all[at].toks.some((k) => isVerbTok(k))) {
        // … and the comma after it doesn't end the clause either
      } else if (comma && nx >= 0 && !isVerbTok(i) && !isVerbTok(nx) && nounCases(i).size && [...nounCases(nx)].some((k) => nounCases(i).has(k) && !vocKey(k)) && !toks[i].readings.some((e) => wordsAt(i).some((w) => w.participleOf)) && !singularVerbFor(i)) {
        // "lingua, institutis, legibus": nouns in the same case with commas between are one list
        coord.set(nx, i);
      } else if (comma && nx >= 0 && !rel && phraseList(i, nx)) {
        // "Tir rivm rire, zanm rire ato domm stu gert" (through the river, through the forest and to the house)
        (all[at].commas ??= []).push(i);
      } else {
        rel = undefined;
        openClause();
      }
    }
  });
  // "Taras pumurko, tiri dulaes pumnon" (seeing the girl, the boy saw the house), "Tiri, taras pumurko, dulaes pumnon": a
  // participle in the subject's case with what it takes, set off by commas, describes the subject of the clause beside it
  {
    const subjCase = Object.entries(syn.roleMarking.subject ?? {});
    const isSubj = (e: FormEntry) => subjCase.length > 0 && !!e.bundle && subjCase.every(([c, x]) => e.bundle![c] === x);
    const ptcp = (e: FormEntry) => !!ctx.byId.get(e.wordId)?.participleOf;
    // ("Mon pav larito, kor staat", praised by the king: a noun beside its postposition does nothing here)
    const ppNoun = (k: number) => syn.adposition !== 'none' && wordsAt(k + (syn.adposition === 'post' ? 1 : -1)).some((w) => wordKind(syn, w) === 'adposition' && (!governedCases(w).length || governedCases(w).some((g) => Object.entries(g.bundle).every(([c, x]) => (syn.roleMarking.subject ?? {})[c] === x))));
    const doer = (k: number) => nounCases(k).size > 0 && toks[k].readings.some((e) => isSubj(e) && !ptcp(e)) && !ppNoun(k);
    // "holding his sword and singing": the two halves are one phrase
    const mates = all.filter((c) => c.toks.length && !c.kind);
    for (let a = mates.length - 2; a >= 0; a--) {
      const [c, d] = [mates[a], mates[a + 1]];
      const only = (x: Clause) => x.toks.some((k) => toks[k].readings.some((e) => ptcp(e) && isSubj(e))) && !x.toks.some((k) => isVerbTok(k) || !toks[k].readings.length || (doer(k) && !toks[k].readings.some((e) => ptcp(e) && isSubj(e))));
      if (!d.joiner || c.joiner || !coordinates(d.joiner.word) || !only(c) || !only(d) || /[,.;:!?]/.test(toks[Math.max(...c.toks)].trail)) continue;
      andToks.add(d.joiner.tok);
      c.toks = [...c.toks, ...d.toks];
      d.toks = [];
    }
    const top = all.filter((c) => c.toks.length && !c.kind);
    top.forEach((c, a) => {
      const ps = c.toks.filter((k) => toks[k].readings.some((e) => ptcp(e) && isSubj(e)));
      // ("But, praised by the girl, the boy ran": the "but" is the clause's)
      const lead = c.joiner && coordinates(c.joiner.word) && !top[a + 1]?.joiner ? c.joiner : undefined;
      if ((c.joiner && !lead) || !ps.length || ps.some((k, x) => x > 0 && ![...andToks].some((t) => t > ps[x - 1] && t < k)) || (c.toks.length < 2 && !toks[ps[0]].readings.every(ptcp))
        // ("killed with the sword", with "killed" written like a verb form: a phrase beside a clause with a subject of its own)
        || c.toks.some((k) => isVerbTok(k) && !(ps.includes(k) && c.toks.length > 1 && !!top[a + 1]?.toks.some(doer))) || c.toks.some((k) => !ps.includes(k) && (doer(k) || !toks[k].readings.length))) return;
      const next = top[a + 1];
      if (!next || next.joiner || !next.toks.some(isVerbTok) || !/,\s*$/.test(toks[Math.max(...c.toks)].trail)) return;
      const before = top[a - 1];
      const own = next.toks.filter(doer);
      const from = own.length ? [] : before && !before.joiner && before.toks.length && !before.toks.some(isVerbTok) && before.toks.some(doer) ? before.toks : undefined;
      const unsaid = !own.length && !from;
      // it agrees with that subject
      const n = (own.length ? own : (from ?? []).filter(doer))[0];
      const fits = unsaid || toks[ps[0]].readings.some((e) => ptcp(e) && isSubj(e) && toks[n].readings.some((x) => isSubj(x) && !ptcp(x) && Object.entries({ ...fixedValues(lang, ctx.byId.get(x.wordId)!, ctx), ...x.bundle }).every(([k, v]) => e.bundle![k] === undefined || e.bundle![k] === v)));
      if (!fits) return;
      next.phrase = c.toks;
      next.toks = [...(from ?? []), ...c.toks, ...next.toks];
      if (from?.length) before.toks = [];
      if (lead) { next.joiner = lead; c.joiner = undefined; }
      c.toks = [];
    });
  }
  // "Tiri, tarat lararut, kakun" (the boy, the girl having been praised, sings): nouns cut off from their verb by a
  // phrase are the subject of the next clause with a verb, when that one has no noun in the subject's case
  {
    const subjCase = syn.roleMarking.subject ?? {};
    const canBeSubject = (k: number) => Object.keys(subjCase).length > 0 && toks[k].readings.some((e) => e.bundle && Object.entries(subjCase).every(([c, x]) => e.bundle![c] === x));
    const top = all.filter((c) => c.toks.length && !c.kind);
    for (let a = 0; a < top.length - 1; a++) {
      const c = top[a];
      if (c.joiner || c.toks.some(isVerbTok) || !c.toks.some(canBeSubject) || !c.toks.every((k) => nounCases(k).size || wordsAt(k).some((w) => wordKind(syn, w) === 'adjective'))) continue;
      const d = top.slice(a + 1).find((x) => x.toks.some(isVerbTok));
      // not before a command: "Kor, geri!" is who is called
      const imperative = (k: number) => toks[k].readings.some((e) => e.bundle && Object.entries(e.bundle).some(([cid, vid]) => { const cc = lang.grammar.categories.find((x) => x.id === cid); return !!cc && valueMeans(cc, vid) === 'imperative'; }));
      if (!d || d.joiner || d.toks.some(canBeSubject) || d.toks.some((k) => isVerbTok(k) && imperative(k))) continue;
      const between = top.slice(a + 1, top.indexOf(d));
      if (between.some((x) => x.toks.some(isVerbTok))) continue;
      d.toks = [...c.toks, ...d.toks];
      c.toks = [];
    }
  }
  // "Ego, nisi venissem, Roma non oppugnaretur" (if I had not come, Rome …): a pronoun before the joining word is the subject
  // of that clause when its verb goes with it, and the clause after has a subject of its own or a verb that doesn't
  {
    const top = all.filter((c) => c.toks.length && !c.kind);
    for (let a = 0; a < top.length - 2; a++) {
      const [c, d, e] = [top[a], top[a + 1], top[a + 2]];
      const ns = c.toks.filter((k) => nounCases(k).size && fitsRole(k, 'subject'));
      if (ns.length !== 1 || c.toks.some(isVerbTok) || c.toks.some((k) => k !== ns[0] && (nounCases(k).size || adpTok(k)))) continue;
      if (!d.joiner || coordinates(d.joiner.word) || d.toks.some((k) => nounCases(k).size && fitsRole(k, 'subject') && !fitsRole(k, 'object'))) continue;
      const goes = (x: Clause) => x.toks.some((k) => finiteTok(k) && toks[k].readings.some((v) => v.bundle && toks[ns[0]].readings.some((n) => n.bundle && matches(n.bundle, syn.roleMarking.subject) && syn.verbAgreesWith.every((cat) => v.bundle![cat] === undefined || (n.bundle![cat] ?? syn.nounAgreement[cat]) === undefined || v.bundle![cat] === (n.bundle![cat] ?? syn.nounAgreement[cat])))));
      if (!goes(d) || goes(e) || !e.toks.some(finiteTok)) continue;
      d.toks = [ns[0], ...d.toks];
      e.toks = [...c.toks.filter((k) => k !== ns[0]), ...e.toks];
      if (c.joiner) d.lead ??= c.joiner.tok;
      c.toks = [];
    }
  }
  // "Caesari cum id nuntiatum esset, …": a noun (not the subject) put before the joining word of the clause it
  // belongs to goes back into that clause
  {
    const subjCase = syn.roleMarking.subject ?? {};
    const notSubject = (k: number) => Object.keys(subjCase).length > 0 && !toks[k].readings.some((e) => e.bundle && Object.entries(subjCase).every(([c, x]) => e.bundle![c] === x));
    const top = all.filter((c) => c.toks.length && !c.kind);
    for (let a = 0; a < top.length - 1; a++) {
      const c = top[a];
      const d = top[a + 1];
      if (c.joiner || c.toks.some(isVerbTok) || !c.toks.every((k) => nounCases(k).size && notSubject(k))) continue;
      if (!d.joiner || coordinates(d.joiner.word) || !d.toks.some(isVerbTok) || c.toks.some((k) => /,/.test(toks[k].trail))) continue;
      d.toks = [...c.toks, ...d.toks];
      c.toks = [];
    }
  }
  // "Legoro vosist torise ato drokist fugise tikinon" (said that the enemies came and the soldiers fled): a half with only
  // an infinitive goes with the verb after it, or before it, that takes one
  {
    // ("cantare" can be an infinitive and something rarer: beside a verb that takes one, it's the infinitive)
    const canInf = (k: number) => isVerbTok(k) && toks[k].readings.some(isInfForm);
    const hasInf = (c: Clause) => c.toks.some(canInf);
    const finite = (c: Clause) => c.toks.filter((k) => isVerbTok(k) && !canInf(k));
    const governor = (c: Clause) => finite(c).some((k) => wordsAt(k).some((w) => w.complement?.type === 'accInf' || w.complement?.type === 'infinitive' || (!w.complement && !!infTypeOf(w) && !isMotion(w))));
    const subjCase0 = Object.entries(syn.roleMarking.subject ?? {});
    const objCase = Object.entries(syn.roleMarking.object ?? {});
    const objNoun = (c: Clause) => objCase.length > 0 && c.toks.some((k) => toks[k].readings.some((e) => e.bundle && nounCases(k).size && objCase.every(([x, v]) => e.bundle![x] === v)));
    const top = all.filter((c) => c.toks.length && !c.kind);
    for (let a = top.length - 2; a >= 0; a--) {
      const c = top[a];
      const d = top[a + 1];
      if (!d) continue;
      if (!hasInf(c) || !hasInf(d) || (d.joiner && !coordinates(d.joiner.word))) continue;
      // the verb after the last half, or before the first ("dicit puellam cantare et matrem pugnare")
      const last = !finite(c).length && governor(d);
      const first = !finite(d).length && governor(c) && !!d.joiner && objNoun(d);
      if (!last && !first) continue;
      // "Puer currere, puella cantare potest" (the boy can run, the girl sing): two subjects, each with its own infinitive;
      // the verb is only said once
      const fitsCase = (e: FormEntry, kase: [string, string][]) => !!e.bundle && kase.length > 0 && kase.every(([c1, v1]) => e.bundle![c1] === v1);
      const doers = (x: Clause) => x.toks.some((k) => nounCases(k).size > 0 && toks[k].readings.some((e) => fitsCase(e, subjCase0)) && !toks[k].readings.some((e) => fitsCase(e, objCase)));
      if (doers(c) && doers(d) && (last ? d : c).toks.some((k) => wordsAt(k).some((w) => w.complement?.type === 'infinitive'))) continue;
      if (/[.!?;:]/.test(toks[c.toks[c.toks.length - 1]].trail)) continue;
      const from = all.indexOf(c), to = all.indexOf(d);
      if (d.joiner) andToks.add(d.joiner.tok);
      d.joiner = c.joiner;
      d.halves = [...(c.halves ?? [c.toks]), ...(d.halves ?? [d.toks])];
      d.toks = [...c.toks, ...d.toks];
      c.toks = [];
      for (const x of all) if (x.parent === from) x.parent = to;
      top.splice(a, 1);
      // (a third half may follow)
      a++;
    }
  }
  // "non ut pugnet, sed ut maneat" (not so that it fights …): a "not" right before a joining word is about that whole clause
  for (let a = 1; a < all.length; a++) {
    const c = all[a - 1], d = all[a], k = c.toks[c.toks.length - 1];
    if (c.kind || d.kind || k === undefined || !d.joiner || coordinates(d.joiner.word) || near(k, 1) !== d.joiner.tok || /[,.;:!?]/.test(toks[k].trail) || !toks[k].readings.length || !toks[k].readings.every((e) => negIds.has(e.wordId))) continue;
    // (after its verb, where the language says "not" before the verb)
    if (c.toks.length > 1 && !(syn.negation?.position !== 'after-verb' && c.toks.some((x) => x < k && finiteTok(x)))) continue;
    d.notJoin = k;
    if (c.toks.length === 1 && c.joiner) d.lead ??= c.joiner.tok;
    c.toks = c.toks.slice(0, -1);
  }
  const clauseList = all.filter((c) => c.toks.length);
  // the marks of a quotation as typed: “ ” or " ", and the punctuation inside it
  const quoteMarks = (ts: number[]) => {
    const first = ts[0];
    const last = ts[ts.length - 1];
    let k = first - 1;
    while (k >= 0 && !/[“"«„‘]|(^|\s)'$/.test(toks[k].trail)) k--;
    const open = k >= 0 ? (toks[k].trail.match(/[“"«„‘]|'$/)?.[0] ?? '“') : '“';
    const tail = toks[last]?.trail ?? '';
    const close = tail.match(/[”"»’']/)?.[0] ?? (open === '"' || open === "'" ? open : open === '«' ? '»' : open === '‘' ? '’' : '”');
    const punct = tail.split(/[”"»’']/)[0].match(/[.,!?;:]/)?.[0] ?? '';
    return { open, close, punct };
  };
  const clauses = clauseList.map((c) => c.toks);
  const notAnd = new Set([...coord].filter(([b, a]) => Array.from({ length: Math.abs(b - a) - 1 }, (_, k) => Math.min(a, b) + 1 + k).some((k) => wordsAt(k).some((w) => coordinates(w) && !w.meanings.some((m) => /^(and|also)$/i.test(m.gloss.trim()))))).map(([b]) => b));
  /**
   * Readings worth trying: a form that doesn't exist only when the word has no real reading; the same word
   * and values only once; and the author's own pick for this word, when they made one (key: −(token+1)).
   */
  const pruneReadings = (all0: FormEntry[], i: number): FormEntry[] => {
    const picked = choices[-(i + 1)];
    if (picked !== undefined && all0[picked % 1000]) return [all0[picked % 1000]];
    const rs = onlyAdp.has(i) ? all0.filter((e) => wordKind(syn, ctx.byId.get(e.wordId)!) === 'adposition') : all0;
    const real = rs.filter((e) => !e.gap);
    const pool = real.length ? real : rs;
    const seen = new Set<string>();
    return pool.filter((e) => {
      const k = e.wordId + '|' + JSON.stringify(Object.entries(e.bundle ?? {}).sort());
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  };
  const meaningOf = new Map<number, number>();

  const chosen = new Map<number, Choice>();
  const altOf = new Map<number, FormEntry[]>();
  const links: ParseLink[] = [];
  const ambiguities: Ambiguity[] = [];
  const nearly: NearReadings[] = [];
  const results = new Map<Clause, Parse>();
  const verbOf = (p?: Parse) => p?.ch.find((c) => p.roles.get(c.tok) === 'verb');
  const subordinate = (c: Clause) => !!c.kind || (!!c.joiner && !coordinates(c.joiner.word));
  // each clause's own findings, put together at the end in the order of the sentence
  const found = clauseList.map(() => ({ issues: [] as SentenceIssue[], links: [] as ParseLink[], ambiguities: [] as Ambiguity[] }));
  /** a clause that takes its verb from the one beside it → the words it takes (as tokens of their own, after the others) */
  const borrowed = new Map<Clause, number[]>();
  const readClause = (cl: number[], ci: number, lender?: Clause): boolean => {
    const clause = clauseList[ci];
    const { issues, links, ambiguities } = found[ci];
    // "and" between two clauses: the second may share the first one's subject and object.
    const endsQ0 = /\?/.test([...toks].reverse().find((t) => t.text)?.trail ?? '');
    const alsoBe = new Set(clause.toks.filter((k) => adpTok(k) && toks[k].readings.some((e) => e.bundle && isCopula(ctx.byId.get(e.wordId)!) && bundleWants(lang, e.bundle, ['infinitive']))));
    const alsoIt = clause.joiner === undefined ? new Set<number>() : new Set(clause.toks.filter((k) => toks[k].readings.some((e) => e.bundle && pronounPos(lang).some((p) => p.id === ctx.byId.get(e.wordId)?.posId) && matches(e.bundle, syn.roleMarking.subject) && isNeuter(lang, e.bundle))));
    const cc: ClauseContext = { ...(alsoBe.size ? { alsoBe } : {}), ...(alsoIt.size ? { alsoIt } : {}), coord, joinAfter, ...(asNoun.size ? { asNoun } : {}), beside, whole: clauseList.length === 1, asksInside: clause.kind === 'question', notAnd, halves: clause.halves, phrase: clause.phrase, askedFor: !!clause.joiner && ci > 0 && !!verbOf(results.get(clauseList[ci - 1]))?.word.meanings.some((m) => ASKS_THAT.test(m.gloss.trim())), quoteObject: !clause.kind && clauseList.some((c) => c.kind === 'quote'), question: endsQ0 && !clause.kind, relative: clause.kind === 'relative', personalAt: new Set(clause.toks.filter((k) => toks[k].readings.some((e) => { const w = ctx.byId.get(e.wordId); return !!w && pronounPos(lang).some((p) => p.id === w.posId) && Object.keys(e.bundle ?? {}).some((cid) => lang.grammar.categories.find((c) => c.id === cid)?.values.some((x) => /^[123]/.test(x.abbr))); })
      // (not "ad eos mercatores", where it can describe the noun after it)
      && !(toks[k + 1]?.readings ?? []).some((n) => { const nw = ctx.byId.get(n.wordId); return !!nw && wordKind(syn, nw) === 'noun' && toks[k].readings.some((e) => caseKey(e.bundle) === caseKey(n.bundle) && Object.entries(n.bundle ?? {}).every(([c, x]) => e.bundle?.[c] === undefined || e.bundle[c] === x)); }))), verbPossible: clauseList.length === 1 && clause.toks.some((k) => toks[k].readings.some((e) => { const w = ctx.byId.get(e.wordId); return !!w && !w.participleOf && wordKind(syn, w) === 'verb'; })), hosted, exclaim: /!/.test([...toks].reverse().find((t) => t.text)?.trail ?? '') };
    if (clause.joiner && coordinates(clause.joiner.word)) {
      // (a relative clause that goes on shares with its own first part: "who sees the mother and praises her")
      const prev = clause.cont ? (results.has(clause.cont) ? clause.cont : undefined) : [...clauseList.slice(0, ci)].reverse().find((c) => !c.kind && results.has(c));
      const pp = prev && results.get(prev);
      const pv = verbOf(pp);
      if (pp && pv) {
        const arg = (type: ClauseRole) => {
          const l = pp.links.find((x) => x.to === pv.tok && x.type === type);
          return l ? chosen.get(l.from) ?? pp.ch.find((c) => c.tok === l.from) : undefined;
        };
        cc.shared = { subject: arg('subject'), object: arg('object') };
      }
    }
    const options: Choice[][] = cl.map((i) =>
      // a joining word read as an ordinary word here: its joiner reading is left out
      pruneReadings(toks[i].readings, i)
        .filter((e) => !plain.has(i) || !syn.connectorWordIds.includes(e.wordId))
        // the halves of "said that … and …" were put together by their infinitives
        .filter((e, _, list) => !clause.halves || !infB || !list.some((x) => isInfForm(x)) || isInfForm(e)
          // ("through" and "to be" alike: "through" only where its half has another infinitive)
          || (wordKind(syn, ctx.byId.get(e.wordId)!) === 'adposition' && !!clause.halves.find((h) => h.includes(i))?.some((k) => k !== i && isVerbTok(k) && toks[k].readings.some((x) => isInfForm(x)))))
        .flatMap((e) => {
          const word = ctx.byId.get(e.wordId);
          if (!word) return [];
          const bundle = e.bundle ?? baseBundle(lang, posOf(lang, word));
          return [{ tok: i, entry: e, word, kind: likes.has(i) ? 'adposition' : wordKind(syn, word), bundle }];
        }),
    );
    // Try combinations of readings (bounded); keep every best-scoring distinct reading.
    let best: Parse[] = [];
    const close: Parse[] = [];
    let tried = 0;
    const walk = (k: number, acc: Choice[]) => {
      if (tried > 4000) return;
      if (k === options.length) {
        tried++;
        const consider = (r: Parse) => {
          if (!best.length || r.hard <= best[0].hard + NEAR) close.push(r);
          if (!best.length || r.hard < best[0].hard - 1e-9) best = [r];
          else if (Math.abs(r.hard - best[0].hard) < 1e-9 && !best.some((b) => signature(b) === signature(r))) best.push(r);
        };
        const r = evaluate(lang, syn, ctx, acc, clause.joiner, cc);
        consider(r);
        // an absolute phrase can also be read as ordinary words ("with the sharpened knife"): offered, but second
        if ([...r.roles.values()].includes('absolute')) {
          const alt = evaluate(lang, syn, ctx, acc, clause.joiner, { ...cc, noAbsolute: true });
          consider({ ...alt, score: alt.score + 0.01 });
        }
        return;
      }
      if (!options[k].length) return walk(k + 1, acc);
      for (const o of options[k]) walk(k + 1, [...acc, o]);
    };
    if (lender) {
      const taken = withLentVerb(clause, lender, options, cc);
      if (!taken) return false;
      best = [taken];
      for (const list of [issues, links, ambiguities]) list.length = 0;
      for (const k of cl) altOf.delete(k);
    } else walk(0, []);
    if (!best.length) return false;
    // Readings that differ only in a word's gloss (not in structure) count as one here; the
    // scratchpad lets the author pick a word's reading separately.
    best.sort((x, y) => x.score - y.score);
    const distinct: Parse[] = [];
    for (const b of best) {
      const sig = signature(b).split('|').slice(0, 2).join('|');
      if (!distinct.some((d) => signature(d).split('|').slice(0, 2).join('|') === sig)) distinct.push(b);
    }
    // the other ways to read it that are nearly as good: what the paragraph says can settle on one of them (context.ts)
    const shape = (x: Parse) => signature(x).split('|').slice(0, 2).join('|');
    const others: Parse[] = [];
    if (!lender && close.length > 1) {
      const shapes = new Set(distinct.map(shape));
      for (const x of close.filter((x) => x.hard > best[0].hard + 1e-9 && x.hard <= best[0].hard + NEAR).sort((x, y) => x.score - y.score)) {
        if (shapes.size >= NEAR_MANY) break;
        if (!shapes.has(shape(x))) { shapes.add(shape(x)); others.push(x); }
      }
    }
    let more = 0;
    if (wanted?.has(ci)) {
      const w = others.findIndex((x) => shape(x) === wanted.get(ci));
      if (w >= 0) more = w + 1;
    } else if ((choices[ci] ?? 0) >= distinct.length) more = choices[ci] - distinct.length + 1;
    // (in the same places whether the paragraph or the menu asks for them)
    const kept = others.splice(0, more);
    distinct.push(...kept);
    best.push(...kept);
    const pick = wanted?.has(ci) ? Math.max(0, distinct.findIndex((x) => shape(x) === wanted.get(ci))) : Math.min(Math.max(0, choices[ci] ?? 0), distinct.length - 1);
    if (distinct.length + others.length > 1 && choices[ci] === undefined && !cl.some((k) => choices[-(k + 1)] !== undefined))
      nearly.push({ clause: ci, chosen: pick, list: [...distinct, ...others].slice(0, NEAR_MANY).map((x) => ({ shape: shape(x), score: x.score, words: x.ch.map((c) => ({ tok: c.tok, wordId: c.word.id, bundle: c.bundle, role: x.roles.get(c.tok) })) })) });
    const b = distinct[pick];
    // the same structure with another form of a word ("esd" = me, you or it): say so, rather than guess silently
    const sigOf = (x: Parse) => signature(x).split('|').slice(0, 2).join('|');
    for (const twin of best.filter((x) => x !== b && Math.abs(x.hard - b.hard) < 1e-9 && sigOf(x) === sigOf(b))) {
      for (const c of twin.ch) {
        const mine = b.ch.find((y) => y.tok === c.tok);
        if (!mine || (mine.entry.key === c.entry.key && mine.word.id === c.word.id)) continue;
        const list = altOf.get(c.tok) ?? [];
        if (!list.some((e) => e.key === c.entry.key && e.wordId === c.entry.wordId)) list.push(c.entry);
        altOf.set(c.tok, list);
      }
    }
    if (distinct.length > 1) ambiguities.push({ clause: ci, options: distinct.slice(0, Math.max(6, pick + 1)).map((d) => ({ summary: describeParse(lang, toks, d) })), chosen: pick });
    results.set(clause, b);
    // (a phrase set off by commas stands where it likes)
    issues.push(...b.issues.filter((x) => !clause.phrase || x.kind !== 'order'));
    // a clause with no verb, or with no subject from anywhere: say so (not for calling someone, a short exclamation or a title)
    {
      const roles = [...b.roles.values()];
      const hasVerb = roles.includes('verb') || b.ch.some((c) => c.kind === 'verb');
      const words = clauses.flat().filter((k) => toks[k].text).length;
      const lastT = [...toks].reverse().find((t) => t.text);
      const ends = /[.!?]/.test(lastT?.trail ?? '');
      const exclaim = /!/.test(lastT?.trail ?? '');
      const otherCommand = [...results.entries()].some(([c, p]) => c !== clause && p.ch.some((x) => x.kind === 'verb' && bundleWants(lang, x.bundle, ['imperative']))) || clauseList.some((c) => c !== clause && c.toks.some((k) => toks[k].readings.some((e) => e.bundle && Object.entries(e.bundle).some(([cid, vid]) => { const cc = lang.grammar.categories.find((x) => x.id === cid); return !!cc && valueMeans(cc, vid) === 'imperative'; }))));
      // who is called: a noun (or nouns joined) beside a command, or nouns in a vocative case ("Tir, tara gerin")
      const isVoc = (c: Choice) => Object.entries(c.bundle).some(([cid, vid]) => /^vocative/i.test(lang.grammar.categories.find((x) => x.id === cid)?.values.find((x) => x.id === vid)?.name ?? ''));
      const callNouns = b.ch.filter((c) => c.kind === 'noun');
      // or one noun before a clause that has its own subject and verb ("Tara, tiri gerin" = Girl, the boy runs)
      const nextC = clauseList[clauseList.indexOf(clause) + 1];
      const subjCase0 = syn.roleMarking.subject ?? {};
      // not a noun whose relative clause follows ("Tara, weru gerin": the girl who runs, with no main verb)
      const ownRelative = clauseList.some((c) => c.kind === 'relative' && c.parent !== undefined && all[c.parent] === clause);
      const nextHasSubject = !ownRelative && !!nextC && nextC.kind !== 'relative' && nextC.toks.some((k) => isVerbTok(k)) && nextC.toks.some((k) => !isVerbTok(k) && Object.keys(subjCase0).length > 0 && toks[k].readings.some((e) => e.bundle && Object.entries(subjCase0).every(([c, x]) => e.bundle![c] === x)));
      const calling = callNouns.length > 0 && ((callNouns.length === 1 && b.ch.length === 1 && nextHasSubject && clause.toks.length === 1) || callNouns.every(isVoc) || (otherCommand && b.ch.every((c) => c.kind === 'noun' || coordinates(c.word))));
      // "… quam collis" (than the hill), "et in ea tumulus" (and in it a mound: the verb is the one before), "nos, nos, …"
      const jw = clause.joiner?.word;
      const comparison = !!jw && jw.meanings.some((m) => /^(than|as)$/i.test(m.gloss.trim()));
      // "…, aliam Aquitani" (and the Aquitani another), "nihil …, nihil …, nihil … moverunt": a piece with no verb in a
      // sentence whose other clauses have one shares it
      // (a lone noun isn't: "Tiri gerin, tara." is still warned)
      const sharesVerb = (!!jw && coordinates(jw) && clauseList.indexOf(clause) > 0) || (clause.toks.length >= 2 && clauseList.length > 1 && clauseList.some((c) => c !== clause && !c.kind && c.toks.some((k) => isVerbTok(k))));
      const ci0 = clauseList.indexOf(clause);
      const repeated = clause.toks.length === 1 && !!clauseList[ci0 + 1] && toks[clauseList[ci0 + 1].toks[0]]?.text.toLowerCase() === toks[clause.toks[0]].text.toLowerCase();
      // "to be" left out: a noun with an adjective, or two nouns in the same case
      const caseIds = Object.keys(syn.roleMarking.subject ?? {});
      const nouns = b.ch.filter((c) => c.kind === 'noun');
      const dropBe = (syn.copulaDrop ?? 'never') !== 'never' && (b.ch.some((c) => c.kind === 'adjective' || c.kind === 'adverb' || c.kind === 'adposition') || (nouns.length === 2 && caseIds.every((c) => nouns[0].bundle[c] === nouns[1].bundle[c])));
      const absolute = b.ch.some((c) => c.word.participleOf) || clause.toks.some((k) => links.some((l) => l.from === k && l.type === 'absolute'));
      const fine = !clause.toks.length || clause.kind === 'absolute' || absolute || calling || comparison || sharesVerb || repeated || dropBe || !ends || (exclaim && words <= 2) || b.ch.every((c) => c.kind !== 'noun')
        // "Domm stu.", "Kor le.": a short answer, one phrase and nothing else
        || (clauseList.length === 1 && !jw && nouns.filter((n) => !links.some((l) => l.from === n.tok && ['modifier', 'possessor', 'and', 'beside'].includes(l.type))).length === 1);
      // "Tara, tiri gerin": calling someone with the subject's form when the language has a vocative ("Tar")
      if (calling && !hasVerb) {
        const vocCat = lang.grammar.categories.find((c) => c.values.some((x) => /^vocative/i.test(x.name)));
        const vocV = vocCat?.values.find((x) => /^vocative/i.test(x.name));
        for (const n of callNouns) {
          if (!vocCat || !vocV || isVoc(n) || !(vocCat.id in n.bundle)) continue;
          const vf = inflect(lang, n.word, { ...n.bundle, [vocCat.id]: vocV.id }, ctx);
          if (vf.missing || !vf.ipa || vf.ipa === n.entry.ipa) continue;
          const sp = spell(vf.ipa, lang.orthography);
          issues.push({ severity: 'note', token: n.tok, message: `“${spell(n.entry.ipa, lang.orthography)}” calls someone; ${lang.name} calls with the vocative “${sp}”.`, suggestion: sp });
        }
      }
      if (!hasVerb && !fine) issues.push({ severity: 'warning', token: clause.toks[0], message: `No verb in “${clause.toks.map((k) => toks[k].text).join(' ')}”.` });
      const v0 = b.ch.find((c) => b.roles.get(c.tok) === 'verb');
      if (v0 && !clause.kind) {
        const hasSubj = b.links.some((l) => l.to === v0.tok && l.type === 'subject');
        const personInVerb = Object.keys(v0.bundle).some((cid) => lang.grammar.categories.find((x) => x.id === cid)?.values.some((x) => /^[123]$/.test(x.abbr) || /^(first|second|third)/i.test(x.name)));
        const noNeed = personInVerb || v0.word.impersonal || bundleWants(lang, v0.bundle, ['imperative', 'infinitive']) || !!cc.shared?.subject;
        if (!hasSubj && !noNeed) issues.push({ severity: 'warning', token: v0.tok, message: `“${clause.toks.map((k) => toks[k].text).join(' ')}” has no subject, and the verb doesn't say who.` });
      }
    }
    links.push(...b.links);
    for (const c of b.ch) {
      chosen.set(c.tok, c);
      tokens[c.tok].role = b.roles.get(c.tok);
    }
    for (const [t, m] of b.meanings) meaningOf.set(t, m);
    const j = clause.joiner;
    if (j) tokens[j.tok].role = 'joiner';
    if (clause.lead !== undefined) tokens[clause.lead].role = 'joiner';
    if (clause.notJoin !== undefined) tokens[clause.notJoin].role = 'joiner';
    return true;
  };
  /**
   * "Puer in urbem venit, puella in silvam" (the boy comes into the town, the girl into the forest): the clause read with
   * the verb of the one beside it. The verb stands as a token of its own, with no text, so each clause has its own ties.
   */
  const withLentVerb = (clause: Clause, lender: Clause, options: Choice[][], cc: ClauseContext): Parse | undefined => {
    const lp = results.get(lender);
    const lv = verbOf(lp);
    // (";" and ":" end the thought: what follows doesn't lean on it)
    const span = [...clause.toks, ...lender.toks];
    if (toks.slice(Math.min(...span), Math.max(...span)).some((t) => /[;:]/.test(t.trail ?? ''))) return undefined;
    if (!lp || !lv || lv.word.impersonal || !lp.links.some((l) => l.to === lv.tok && l.type === 'subject' && !l.shared)) return undefined;
    const ownInf = clause.toks.some((k) => isVerbTok(k) && toks[k].readings.some(isInfForm));
    // the verb, with the infinitive that hangs on it unless this clause has one of its own ("the boy can run, the girl sing")
    const lent = [lv, ...(ownInf ? [] : lp.ch.filter((c) => c.kind === 'verb' && c !== lv && lp.roles.get(c.tok) === 'complement'))].sort((a, b) => a.tok - b.tok);
    if (ownInf && lent.length === lp.ch.filter((c) => c.kind === 'verb').length && !lv.word.complement && !isCopula(lv.word)) return undefined;
    // it agrees with this clause's subject, whatever its form is there
    const free = (b: Bundle) => Object.fromEntries(Object.entries(b).filter(([c]) => !syn.verbAgreesWith.includes(c)));
    const last = Math.max(...clause.toks);
    const firstNoun = clause.toks.find((k) => nounCases(k).size) ?? clause.toks[0];
    let at = verbFinal ? last : firstNoun;
    if (!verbFinal) while (at < last && !nounCases(near(at, 1)).size && wordsAt(near(at, 1)).some((w) => wordKind(syn, w) === 'adjective')) at = near(at, 1);
    const ghosts = lent.map((c, k): Choice => ({ ...c, tok: at + (k + 1) / (lent.length + 1), kind: 'verb', bundle: c === lv ? free(c.bundle) : c.bundle }));
    const gv = ghosts[lent.indexOf(lv)];
    let best: Parse | undefined;
    let tried = 0;
    const opts = ownInf ? options.map((os) => { const f = os.filter((c) => c.kind !== 'verb' || isInfBundle(c.bundle)); return f.length ? f : os; }) : options;
    const walk = (k: number, acc: Choice[]) => {
      if (tried > 2000) return;
      if (k === opts.length) {
        tried++;
        const p = evaluate(lang, syn, ctx, [...acc, ...ghosts].sort((a, b) => a.tok - b.tok), clause.joiner, { ...cc, shared: undefined, verbPossible: false });
        if (!best || p.score < best.score - 1e-9) best = p;
        return;
      }
      if (!opts[k].length) return walk(k + 1, acc);
      for (const o of opts[k]) walk(k + 1, [...acc, o]);
    };
    walk(0, []);
    if (!best || best.hard >= 1.6 || best.issues.some((x) => x.severity === 'error')) return undefined;
    // ("not" has to stand at the verb that isn't there: "non nulla legibus" is "some by laws")
    if (best.ch.some((c) => negIds.has(c.word.id) && c.tok !== (verbFinal ? last : near(at, 1)))) return undefined;
    // it has a subject, and something else that answers to a word beside the other verb
    const p = best;
    const own = p.links.filter((l) => ghosts.some((g) => g.tok === l.to) && !ghosts.some((g) => g.tok === l.from) && l.type !== 'auxiliary');
    const subject = own.find((l) => l.to === gv.tok && l.type === 'subject');
    if (!subject) return undefined;
    // ("Seeing the girl, …": a participle and what it takes, not somebody who does something)
    if (p.ch.find((c) => c.tok === subject.from)?.word.participleOf) return undefined;
    const more = own.some((l) => l !== subject && l.type !== 'and')
      // ("Tum rex, si puer venit, puella non cantat": "then" alone answers to nothing)
      || p.ch.some((c) => c.kind === 'adposition' || (c.kind === 'adverb' && !c.word.meanings.some((m) => /^(then|therefore|so|thus|now|however|also|yet|still|nevertheless|indeed)$/i.test(m.gloss.trim()))) || negIds.has(c.word.id))
      || (isCopula(gv.word) && p.links.some((l) => l.to === subject.from && l.type === 'modifier' && !p.ch.find((c) => c.tok === l.from)?.word.participleOf));
    if (!more) return undefined;
    // the words it takes become tokens
    const real = new Map<number, number>();
    ghosts.forEach((g, k) => {
      real.set(g.tok, toks.length);
      toks.push({ ...toks[lent[k].tok], text: '', trail: '', readings: [g.entry] });
      tokens.push({ text: '', readings: 0, repeats: lent[k].tok });
    });
    borrowed.set(clause, [...real.values()]);
    const m = (t: number) => real.get(t) ?? t;
    const tokOf = (t: number) => (real.has(t) ? clause.toks[0] : t);
    return {
      ...p,
      ch: p.ch.map((c) => ({ ...c, tok: m(c.tok) })),
      issues: p.issues.filter((x) => x.severity !== 'note').map((x) => ({ ...x, token: tokOf(x.token) })),
      roles: new Map([...p.roles].map(([t, r]) => [m(t), r])),
      links: p.links.map((l) => ({ ...l, from: m(l.from), to: m(l.to) })),
      meanings: new Map([...p.meanings].map(([t, x]) => [m(t), x])),
    };
  };
  clauses.forEach((cl, ci) => void readClause(cl, ci));
  /** "puella cantare" (the girl sing), beside "puer currere potest": its only verb can be an infinitive */
  const onlyInf = (c: Clause) => { const vs = c.toks.filter(isVerbTok); return vs.length > 0 && vs.every((k) => toks[k].readings.some(isInfForm)) && !verbSubject(results.get(c)); };
  const verbSubject = (p?: Parse) => { const v = verbOf(p); return !!v && !isInfBundle(v.bundle) && p!.links.some((l) => l.to === v.tok && l.type === 'subject'); };
  // a piece with no verb, in a sentence where the clause before it (or after it) has one, takes that one
  clauseList.forEach((clause, ci) => {
    const p = results.get(clause);
    if (!p || clause.kind || clause.halves || clause.toks.length < 2 || (p.ch.some((c) => c.kind === 'verb') && !onlyInf(clause)) || (clause.joiner && !coordinates(clause.joiner.word))) return;
    if ((syn.copulaDrop ?? 'never') !== 'never' || clauseList.some((c) => c.kind === 'quote')) return;
    const own = (c: Clause) => !borrowed.has(c) && !!verbOf(results.get(c));
    // ("the boy to the house, the king runs" isn't one verb for both)
    const moreThanSubject = (c: Clause) => { const q = results.get(c)!; return q.ch.some((x) => x.kind !== 'verb' && q.roles.get(x.tok) !== 'subject' && !q.links.some((l) => l.from === x.tok && ['modifier', 'possessor', 'and'].includes(l.type) && q.roles.get(l.to) === 'subject')); };
    const mate = (c: Clause) => !c.kind && (!c.joiner || coordinates(c.joiner.word));
    const before = clauseList[ci - 1];
    const lenders = [
      ...(before?.kind === 'relative' && own(before) && !clause.joiner && Math.max(...before.toks) + 1 === Math.min(...clause.toks) ? [before] : []),
      ...[...clauseList.slice(0, ci)].reverse().filter((c) => !c.kind && own(c)).slice(0, 1),
      ...clauseList.slice(ci + 1).filter((c) => mate(c) && own(c) && (moreThanSubject(c) || (onlyInf(clause) && results.get(c)!.ch.some((x) => x.kind === 'verb' && results.get(c)!.roles.get(x.tok) === 'complement')))).slice(0, 1),
    ];
    for (const l of lenders) if (readClause(clause.toks, ci, l)) break;
  });
  for (const f of found) {
    issues.push(...f.issues);
    links.push(...f.links);
    ambiguities.push(...f.ambiguities);
  }
  for (const t of andToks) tokens[t].role = 'joiner';
  // An absolute phrase set off by commas is a clause without a verb: it hangs on the nearest main clause's verb.
  clauseList.forEach((clause, ci) => {
    const p = results.get(clause);
    if (!p || verbOf(p) || clause.kind) return;
    const abs = p.ch.filter((c) => p.roles.get(c.tok) === 'absolute');
    if (!abs.length) return;
    const main = [...clauseList.slice(ci + 1), ...clauseList.slice(0, ci).reverse()].find((c) => !c.kind && verbOf(results.get(c)));
    const mv = main && verbOf(results.get(main));
    if (!main || !mv) return;
    clause.kind = 'absolute';
    clause.head = abs[0].tok;
    clause.parent = all.indexOf(main);
    for (const a of abs) links.push({ from: a.tok, to: mv.tok, type: 'absolute' });
  });

  const sp = (c: Choice) => spell(c.entry.ipa, lang.orthography);
  const fullBundle = (c: Choice) => ({ ...fixedValues(lang, c.word, ctx), ...c.bundle });
  const valueName = (cat: ID, v: ID) => lang.grammar.categories.find((x) => x.id === cat)?.values.find((x) => x.id === v)?.name.toLowerCase() ?? v;
  for (const clause of clauseList) {
    const p = results.get(clause);
    if (!p) continue;
    const head = clause.head !== undefined ? chosen.get(clause.head) : undefined;
    const parentClause = clause.parent !== undefined ? all[clause.parent] : undefined;

    // Relative clauses: the pronoun agrees with its noun (found by gender and number, not by
    // nearness) but takes its case from its own clause.
    if (clause.kind === 'relative' && head && !clause.cont) {
      const pb = fullBundle(head);
      const agreeCats = Object.keys(pb).filter((c) => !caseCats.includes(c));
      // ("Omnes qui veniunt": everyone who comes)
      const everyone = (c: Choice) => c.kind === 'adjective' && c.word.meanings.some((m) => /^(all|every|each)$/i.test(m.gloss.trim())) && ['subject', 'object', 'indirect'].includes((parentClause && results.get(parentClause)?.roles.get(c.tok)) ?? '');
      const cands = [...chosen.values()].filter((c) => (c.kind === 'noun' || everyone(c)) && c.tok < head.tok && !clause.toks.includes(c.tok) && c.word.special !== 'relative').sort((a, b) => b.tok - a.tok);
      const diff = (n: Choice) => {
        const nb = fullBundle(n);
        return agreeCats.filter((c) => nb[c] !== undefined && nb[c] !== pb[c]);
      };
      // the nearest noun it can agree with, in the form it has (a pronoun alike in every gender agrees with any)
      const canAgree = (n: Choice) => {
        const nb = fullBundle(n);
        return toks[head.tok].readings.some((e) => e.wordId === head.word.id && !!e.bundle && caseCats.every((c) => e.bundle![c] === head.bundle[c]) && agreeCats.every((c) => nb[c] === undefined || e.bundle![c] === undefined || e.bundle![c] === nb[c]));
      };
      const ante = cands.find((n) => !diff(n).length || canAgree(n)) ?? cands[0];
      // "Sunt qui cantent" (there are those who sing), "bonus est qui cantat": right after a verb with no subject of its own
      const pv = !ante && parentClause ? verbOf(results.get(parentClause)) : undefined;
      if (pv && Math.max(...parentClause!.toks) < head.tok && !results.get(parentClause!)!.links.some((l) => l.to === pv.tok && l.type === 'subject') && syn.verbAgreesWith.every((c) => pv.bundle[c] === undefined || (pb[c] ?? syn.nounAgreement[c]) === undefined || pv.bundle[c] === (pb[c] ?? syn.nounAgreement[c]))) {
        clause.kind = 'relative';
      } else if (!ante) {
        issues.push({ severity: 'warning', token: head.tok, message: `“${sp(head)}” has no noun before it to refer to.` });
      } else {
        let d = diff(ante);
        // "Kor, werusae tir habt, lart" (praises what the girl has): a neuter that agrees with no noun here is the object
        // of a verb that has none
        const pv1 = parentClause && verbOf(results.get(parentClause));
        const neuter = Object.entries(pb).some(([c, x]) => /^neut/i.test(lang.grammar.categories.find((y) => y.id === c)?.values.find((y) => y.id === x)?.name ?? ''));
        // ("Kor wereno kaknt lart": praises those who sing)
        const isMany = (b: Bundle) => Object.entries(b).map(([c, x]) => { const cat = lang.grammar.categories.find((y) => y.id === c); return cat && numberPerson(cat, x).plural; }).find((x) => x !== undefined);
        const those = isMany(pb) === true && isMany(fullBundle(ante)) === false;
        if (d.length && (neuter || those) && pv1 && (pv1.word.valency === 'transitive' || pv1.word.valency === 'ditransitive') && !results.get(parentClause!)!.links.some((l) => l.to === pv1.tok && l.type === 'object')) {
          links.push({ from: head.tok, to: pv1.tok, type: 'headless' });
          for (let k = issues.length - 1; k >= 0; k--) if (issues[k].token === pv1.tok && /usually takes an object/.test(issues[k].message)) issues.splice(k, 1);
          continue;
        }
        links.push({ from: head.tok, to: ante.tok, type: 'relative' });
        if (d.length) {
          // the same spelling may already be the agreeing form (a pronoun alike in every gender): use that reading
          const nb0 = fullBundle(ante);
          const same = toks[head.tok].readings.find((e) => e.wordId === head.word.id && e.bundle && caseCats.every((c) => e.bundle![c] === head.bundle[c]) && d.every((c) => e.bundle![c] === nb0[c]));
          if (same) {
            const nc = { ...head, entry: same, bundle: same.bundle! };
            chosen.set(head.tok, nc);
            const res = results.get(clause);
            if (res) res.ch = res.ch.map((c) => (c.tok === head.tok ? nc : c));
            d = [];
          }
        }
        if (d.length) {
          const nb = fullBundle(ante);
          const fixed = inflect(lang, head.word, { ...head.bundle, ...Object.fromEntries(d.map((c) => [c, nb[c]])) }, ctx);
          issues.push({
            severity: 'error',
            token: head.tok,
            message: `“${sp(head)}” refers to “${sp(ante)}”, so it agrees with it in ${d.map((c) => lang.grammar.categories.find((x) => x.id === c)?.name.toLowerCase() ?? c).join(' and ')}; its case comes from its own clause.`,
            suggestion: spell(fixed.ipa, lang.orthography),
          });
        }
      }
    }

    // Indirect questions: the question's verb hangs on "ask" and may need a mood.
    if (clause.kind === 'question' && parentClause) {
      const mv = verbOf(results.get(parentClause));
      const qv = verbOf(p);
      if (mv && qv) {
        links.push({ from: qv.tok, to: mv.tok, type: 'complement' });
        for (let k = issues.length - 1; k >= 0; k--) if (issues[k].token === mv.tok && /usually takes an object/.test(issues[k].message)) issues.splice(k, 1);
        const needs = Object.entries(mv.word.complement?.needs ?? {}).filter(([, vs]) => vs?.length);
        const bad = needs.filter(([c, vs]) => qv.bundle[c] !== undefined && !vs.includes(qv.bundle[c]));
        if (bad.length) {
          const fixed = inflect(lang, qv.word, { ...qv.bundle, ...Object.fromEntries(bad.map(([c, vs]) => [c, vs[0]])) }, ctx);
          issues.push({
            severity: 'error',
            token: qv.tok,
            kind: 'grammar',
            message: `A question after “${primaryGloss(mv.word)}” takes the ${bad.map(([c, vs]) => vs.map((v) => valueName(c, v)).join(' or the ')).join(', ')}.`,
            suggestion: spell(fixed.ipa, lang.orthography),
          });
        }
      }
    }

    // Tense pairs: a joining word's own pairs ("if" clauses), else the sequence of tenses.
    if (subordinate(clause)) {
      const sv = verbOf(p);
      let main: Clause | undefined = parentClause;
      if (!main) {
        const i = clauseList.indexOf(clause);
        main = [...clauseList.slice(0, i)].reverse().find((c) => !subordinate(c)) ?? clauseList.slice(i + 1).find((c) => !subordinate(c));
      }
      const mv = main && verbOf(results.get(main));
      const j = clause.joiner;
      const jm = j && (j.word.meanings[meaningOf.get(j.tok) ?? -1]?.tensePairs ? j.word.meanings[meaningOf.get(j.tok)!] : j.word.meanings.find((m) => m.tensePairs?.pairs.length));
      const own = jm?.tensePairs?.pairs.length ? jm.tensePairs : undefined;
      const seq = syn.sequence;
      const rule = own ?? (seq && sv && Object.entries(seq.when ?? {}).every(([c, vs]) => !vs?.length || vs.includes(sv.bundle[c])) ? seq : undefined);
      if (sv && mv && rule && rule.pairs.length) {
        const T = rule.tense;
        const mt = mv.bundle[T];
        const st = sv.bundle[T];
        const rows = rule.pairs.filter((r) => mt !== undefined && r.main.includes(mt));
        const allowed = [...new Set(rows.flatMap((r) => r.sub))];
        if (st !== undefined && rows.length && allowed.length && !allowed.includes(st)) {
          const fixed = inflect(lang, sv.word, { ...sv.bundle, [T]: allowed[0] }, ctx);
          // a present main verb telling a story (the historic present: "maturat … cum … esset") may take the past sequence
          const tc = lang.grammar.categories.find((c) => c.id === T);
          const historic = !!tc && valueMeans(tc, mt!) === 'present' && rule.pairs.some((r) => r.sub.includes(st)) && sv.tok < mv.tok;
          // "ut … ceperit": the same form is right after the joining word's other meaning, so it's no more than a note
          const either = !!j && toks[sv.tok].readings.some((e) => e.wordId === sv.word.id && !!e.bundle && Object.entries(e.bundle).some(([c, x]) => sv.bundle[c] !== x) && j.word.meanings.some((m) => !!m.clauseNeeds && Object.entries(m.clauseNeeds).some(([c, vs]) => !!vs?.length && !vs.includes(sv.bundle[c]) && vs.includes(e.bundle![c]))));
          issues.push({
            severity: historic || either ? 'note' : 'error',
            token: sv.tok,
            kind: 'grammar',
            message: `After a main verb in the ${valueName(T, mt!)}, ${own && j ? `a “${j.text}” clause uses` : 'this clause uses'} the ${allowed.map((v) => valueName(T, v)).join(' or the ')}.`,
            suggestion: spell(fixed.ipa, lang.orthography),
          });
        }
      }
    }
  }

  // "Petit ut scribam" (asks that I write), "Vereor ne veniat" (fears that he may come): the clause is what's asked or feared
  clauseList.forEach((c, k) => {
    const pv = k > 0 && c.joiner && !c.kind && !coordinates(c.joiner.word) ? verbOf(results.get(clauseList[k - 1])) : undefined;
    if (!pv || !pv.word.meanings.some((m) => ASKS_THAT.test(m.gloss.trim()) || FEARS.test(m.gloss.trim())) || !c.joiner!.word.meanings.some((m) => /\bthat\b|^lest$/i.test(m.gloss))) return;
    for (let x = issues.length - 1; x >= 0; x--) if (issues[x].token === pv.tok && /usually takes an object/.test(issues[x].message)) issues.splice(x, 1);
  });

  const glossParts: string[] = [];
  toks.forEach((t, i) => {
    if (!t.text) return;
    // a joiner shows its joiner reading ("if"), not whichever reading happens to be first
    const jr = !chosen.has(i) && tokens[i].role === 'joiner' ? t.readings.find((r) => syn.connectorWordIds.includes(r.wordId)) : undefined;
    const first = jr ?? t.readings[0];
    const c = chosen.get(i) ?? (first ? { entry: first, word: ctx.byId.get(first.wordId)! } : undefined);
    const m = meaningOf.get(i);
    const gl = glossLines(lang, t, c?.entry, c?.word, m !== undefined ? c?.word?.meanings[m]?.gloss : undefined);
    const bundle = c && 'bundle' in c ? (c as Choice).bundle : c?.entry.bundle;
    Object.assign(tokens[i], { wordId: c?.word?.id, kind: c?.word ? wordKind(syn, c.word) : undefined, morphs: gl.morphs, gloss: gl.gloss, bundle });
    const sense = Math.floor((choices[-(i + 1)] ?? 0) / 1000);
    if (sense > 0) tokens[i].sense = sense;
    if (c?.entry) tokens[i].reading = Math.max(0, t.readings.indexOf(c.entry));
    const alts = altOf.get(i);
    if (alts?.length)
      tokens[i].alternatives = alts.map((e) => ({ wordId: e.wordId, bundle: e.bundle ?? {}, label: `${primaryGloss(ctx.byId.get(e.wordId)!)} ${bundleLabel(lang, e.bundle ?? {})}`.trim(), reading: t.readings.indexOf(e) }));
    glossParts.push(gl.gloss);
  });
  for (const ts of borrowed.values())
    for (const i of ts) {
      const c = chosen.get(i)!;
      const gl = glossLines(lang, toks[i], c.entry, c.word);
      Object.assign(tokens[i], { wordId: c.word.id, kind: 'verb', morphs: '', gloss: gl.gloss, bundle: c.bundle });
    }
  const clausesOut: CheckedClause[] = clauseList.map((c) => ({
    toks: [...c.toks, ...(borrowed.get(c) ?? [])],
    ...(c.phrase ? { phrase: c.phrase } : {}),
    ...(c.joiner ? { joiner: c.joiner.tok } : {}),
    ...(c.lead !== undefined ? { lead: c.lead } : {}),
    ...(c.commas ? { commas: c.commas } : {}),
    ...(c.notJoin !== undefined ? { notJoin: c.notJoin } : {}),
    ...(c.toks.length && /^\s*:/.test(toks[Math.max(...c.toks)].trail) ? { colon: true as const } : {}),
    ...(c.kind ? { kind: c.kind, head: c.head } : {}),
    ...(c.parent !== undefined && clauseList.includes(all[c.parent]) ? { parent: clauseList.indexOf(all[c.parent]) } : {}),
    ...(c.kind === 'quote' && spanOf[near(Math.max(...c.toks), 1)] === c.span && /[.!?]/.test(toks[Math.max(...c.toks)].trail) ? { end: toks[Math.max(...c.toks)].trail.match(/[.!?]+/)![0] } : {}),
    ...(c.kind === 'quote' ? { marks: quoteMarks(toks.map((_, k) => k).filter((k) => spanOf[k] === c.span)), span: c.span } : {}),
  }));
  // a question: "?" at the end, after any closing quotation mark of a quotation that isn't the last thing
  const lastT = [...toks].reverse().find((t) => t.text || t.trail.trim());
  const endsQ = !!lastT && /\?\s*$/.test(lastT.trail.replace(/[”"»’\s]+$/, '')) && !/[”"»’]\s*$/.test(lastT.trail);
  const endsX = !!lastT && /!\s*$/.test(lastT.trail.replace(/[”"»’\s]+$/, '')) && !/[”"»’]\s*$/.test(lastT.trail);
  return { ok: !issues.some((x) => x.severity === 'error'), tokens, issues, gloss: glossParts.join(' '), links, ambiguities, clauses: clausesOut, ...(nearly.length ? { near: nearly } : {}), ...(endsQ ? { question: true } : {}), ...(endsX ? { exclaim: true } : {}), ...(lastT && /[.!?]/.test(lastT.trail) ? { ended: true } : {}) };
}

// --------------------------------------------------------------- summaries

/** A compact description of the language for a model's context window. */
export function grammarSummary(lang: LanguageDoc, opts: { maxWords?: number; only?: Set<ID> } = {}): string {
  // (`only`: the full rules, but of lists of words just these; no title, spelling, vocabulary or texts)
  const { only } = opts;
  const wanted = (w: Word) => !only || only.has(w.id);
  const syn = resolveSyntax(lang);
  const ctx = sentenceContext(lang);
  const g = lang.grammar;
  const lines: string[] = [];
  if (!only) lines.push(`# ${lang.name}${lang.autonym ? ` (${lang.autonym})` : ''}`);
  if (!only && lang.description) lines.push(lang.description);
  if (!only) lines.push('', '## Spelling', 'Letters → sounds (IPA): ' + lang.orthography.entries.map((e) => `${e.spelling}=${e.ipa}`).join(', '));
  lines.push('', '## Parts of speech and their categories');
  const kinds = only && new Set(lang.words.filter(wanted).map((w) => w.posId));
  for (const p of g.partsOfSpeech) {
    if (kinds && !kinds.has(p.id)) continue;
    const cats = posCategories(lang, p);
    lines.push(`- ${p.name} (${p.abbr})${cats.length ? ': ' + cats.map((c) => `${c.name} [${c.values.map((v) => `${v.name}=${v.abbr}`).join(', ')}]`).join('; ') : ': does not inflect'}`);
    for (const so of p.switchOffs ?? []) {
      const when = Object.entries(so.when).filter(([, vs]) => vs?.length);
      const off = so.off.map((id) => g.categories.find((x) => x.id === id)?.name).filter(Boolean);
      if (!when.length || !off.length) continue;
      const what = when.map(([c, vs]) => vs.map((v) => g.categories.find((x) => x.id === c)?.values.find((x) => x.id === v)?.name ?? v).join(' or ')).join(', ');
      lines.push(`  - The ${what} form has no ${off.join(' or ').toLowerCase()}: one form, glossed without them.`);
    }
    for (const d of p.participles ?? []) {
      const cls = g.classes.find((c) => c.id === d.declineAs);
      const op = d.op.type === 'infix' ? `infix “${d.op.affix}”` : `${d.op.type} “${d.op.affix ?? ''}”`;
      lines.push(
        `  - ${d.name[0].toUpperCase() + d.name.slice(1)} (${d.abbr}, English “-${d.english}”): the ${p.name.toLowerCase()} with ${op}${/\{X\}/.test(d.op.affix ?? '') ? ' ({X} = the conjugation’s vowel)' : ''}, declined like ${cls?.name ?? 'an adjective'}; it agrees with its noun like an adjective and comes ${participleSide(syn)} it.`,
      );
    }
    for (const id of fixedCategoryIds(p)) {
      const c = g.categories.find((x) => x.id === id);
      if (c) lines.push(`  - Each ${p.name.toLowerCase()} has a fixed ${c.name.toLowerCase()} [${c.values.map((v) => `${v.name}=${v.abbr}`).join(', ')}]; it does not change, and words that agree with it copy it.`);
    }
  }
  const roleName = (r: ClauseRole) => {
    const m = syn.roleMarking[r];
    if (!m) return null;
    const parts = Object.entries(m).map(([c, v]) => g.categories.find((x) => x.id === c)?.values.find((x) => x.id === v)?.name ?? v);
    return `${r}: ${parts.join(', ')}`;
  };
  lines.push('', '## Syntax');
  const how = (w: 'clause' | 'adjective' | 'genitive') => ({ always: 'always', usually: 'usually', free: 'freely, any order' })[orderRule(syn, w).strength];
  lines.push(`- Word order: ${syn.wordOrder} (${how('clause')}). Adjectives come ${syn.adjective} the noun (${how('adjective')}). Possessors come ${syn.genitive} the noun (${how('genitive')}).`);
  if (syn.roleMarking.subject || syn.roleMarking.object) lines.push('- Roles come from case and agreement, not position: words that agree may stand apart.');
  const frames = lang.words.filter((w) => wanted(w) && w.caseFrame && Object.keys(w.caseFrame).length);
  if (frames.length)
    lines.push(
      `- Verbs with their own cases: ${frames
        .slice(0, 40)
        .map((w) => `${spell(effectiveLemma(w, ctx), lang.orthography)} (${Object.entries(w.caseFrame!).map(([r, m]) => `${r} ${caseName(lang, m!)}`).join(', ')})`)
        .join('; ')}.`,
    );
  const marks = (['subject', 'object', 'indirect', 'possessor', 'location', 'instrument'] as ClauseRole[]).map(roleName).filter(Boolean);
  if (marks.length) lines.push(`- Case by role: ${marks.join('; ')}.`);
  if (syn.verbAgreesWith.length) lines.push(`- The verb agrees with its subject in: ${syn.verbAgreesWith.map((c) => g.categories.find((x) => x.id === c)?.name ?? c).join(', ')}.`);
  const sp = (w: Word) => spell(effectiveLemma(w, ctx), lang.orthography);
  const preps = lang.words.filter((w) => wanted(w) && wordKind(syn, w) === 'adposition');
  if (preps.length)
    lines.push(
      `- ${syn.adposition === 'post' ? 'Postpositions come after' : 'Prepositions come before'} their noun, which takes the case of the meaning: ${preps
        .slice(0, 60)
        .map((w) => {
          const cs = governedCases(w);
          return `${sp(w)} (${cs.length ? cs.map((c) => `${c.gloss} + ${caseName(lang, c.bundle)}`).join('; ') : primaryGloss(w)})`;
        })
        .join(', ')}.`,
    );
  const ruled = lang.words.filter((w) => wanted(w) && syn.connectorWordIds.includes(w.id) && w.meanings.some((m) => m.clauseNeeds && Object.values(m.clauseNeeds).some((vs) => vs?.length)));
  if (ruled.length)
    lines.push(
      `- Joining words ${syn.joinerPosition === 'end' ? 'end' : 'start'} the clause they introduce. Its verb must be: ${ruled
        .map((w) => `${sp(w)} (${w.meanings.map((m) => `${m.gloss}: ${Object.entries(m.clauseNeeds ?? {}).flatMap(([c, vs]) => vs.map((v) => caseName(lang, { [c]: v }))).join(' or ') || 'any'}`).join('; ')})`)
        .join(', ')}.`,
    );
  const cmp = syn.comparison;
  if (cmp?.degree && Object.keys(cmp.degree).length) {
    const thanWord = cmp.wordId ? lang.words.find((w) => w.id === cmp.wordId) : undefined;
    lines.push(
      cmp.marking === 'word' && thanWord
        ? `- Comparison: ${caseName(lang, cmp.degree)} + “${sp(thanWord)}” (than) + a noun in ${cmp.case && Object.keys(cmp.case).length ? `the ${caseName(lang, cmp.case)}` : 'the same case as the thing compared'}.`
        : `- Comparison: ${caseName(lang, cmp.degree)}, and what it is compared with is in the ${cmp.case ? caseName(lang, cmp.case) : '…'}.`,
    );
  }
  const tenses = (t: { tense: ID; pairs: { main: ID[]; sub: ID[] }[] }) =>
    t.pairs.map((p) => `after ${p.main.map((v) => caseName(lang, { [t.tense]: v })).join('/')} → ${p.sub.map((v) => caseName(lang, { [t.tense]: v })).join('/')}`).join('; ');
  for (const w of lang.words.filter((x) => wanted(x) && syn.connectorWordIds.includes(x.id)))
    for (const m of w.meanings) if (m.tensePairs?.pairs.length) lines.push(`- “${sp(w)}” (${m.gloss}) clauses: ${tenses(m.tensePairs)}.`);
  if (syn.sequence?.pairs.length) {
    const when = Object.entries(syn.sequence.when ?? {}).filter(([, vs]) => vs?.length);
    lines.push(`- Sequence of tenses for dependent clauses${when.length ? ` in the ${when.flatMap(([c, vs]) => vs.map((v) => caseName(lang, { [c]: v }))).join(' or ')}` : ''}: ${tenses(syn.sequence)}.`);
  }
  for (const p of g.partsOfSpeech)
    for (const h of p.helperForms ?? []) {
      const hw = lang.words.find((w) => w.id === h.helperWordId);
      const pd = p.participles?.find((d) => d.id === h.participleId);
      const when = Object.entries(h.when).flatMap(([c, vs]) => vs.map((v) => caseName(lang, { [c]: v }))).join(' ');
      if (hw && pd) lines.push(`- ${when} forms are two words: the ${pd.name} (agreeing with the subject in gender, number and case) and “${sp(hw)}” in the same person and number.`);
    }
  const verbal = g.partsOfSpeech.flatMap((p) => (p.participles ?? []).filter((d) => d.kind && d.kind !== 'participle'));
  if (verbal.length) lines.push(`- Verbal forms: ${verbal.map((d) => `${d.name} (${d.abbr}${d.cases?.length ? `, only ${d.cases.map((c) => lang.grammar.categories.flatMap((x) => x.values).find((v) => v.id === c)?.name ?? c).join('/')}` : ''})`).join(', ')}. A gerundive with the helper means “has to be …”.`);
  const dep = lang.words.filter((w) => wanted(w) && w.deponent);
  if (dep.length) lines.push(`- Deponent verbs (passive endings, active meaning): ${dep.slice(0, 20).map((w) => `${sp(w)} (${primaryGloss(w)})`).join(', ')}.`);
  const imp = lang.words.filter((w) => wanted(w) && w.impersonal);
  if (imp.length) lines.push(`- Impersonal verbs (3rd singular only, no subject${syn.impersonalCase ? `; the person affected in the ${caseName(lang, syn.impersonalCase)}` : ''}): ${imp.slice(0, 20).map((w) => `${sp(w)} (${primaryGloss(w)})`).join(', ')}.`);
  if (syn.obligationAgentCase) lines.push(`- Obligation: gerundive + helper; who has to do it is in the ${caseName(lang, syn.obligationAgentCase)}.`);
  const absC = absoluteCase(lang, syn);
  if (absC)
    lines.push(`- Absolute phrases: a noun and a participle agreeing with it, both in the ${caseName(lang, absC)}, set off from the clause (“the city having been taken, …”).`);
  const cl = lang.words.filter((w) => wanted(w) && w.clitic);
  if (cl.length) lines.push(`- Clitics, written joined to their neighbour: ${cl.map((w) => `-${sp(w)} (${primaryGloss(w)}, on the word ${w.clitic})`).join(', ')}.`);
  const rels = lang.words.filter((w) => w.special === 'relative');
  if (rels.length) lines.push(`- Relative pronouns (${rels.map(sp).join(', ')}) start a clause after their noun; they agree with that noun in gender and number but take their case from their role in their own clause.`);
  const clauseVerbs = lang.words.filter((w) => wanted(w) && w.complement);
  const fname = { accInf: 'a clause with its subject in the accusative and its verb in the infinitive', question: 'an indirect question', infinitive: 'an infinitive' } as const;
  if (clauseVerbs.length) lines.push(`- Verbs that take a clause: ${clauseVerbs.map((w) => `${sp(w)} (${primaryGloss(w)}): ${fname[w.complement!.type]}`).join('; ')}.`);
  if (syn.question?.particleWordId) lines.push(`- Questions use the particle “${spell(ctx.byId.get(syn.question.particleWordId)?.lemma ?? '', lang.orthography)}” at the ${syn.question.position ?? 'end'}.`);
  if (syn.negation?.particleWordId) lines.push(`- Negation uses “${spell(ctx.byId.get(syn.negation.particleWordId)?.lemma ?? '', lang.orthography)}” ${syn.negation.position === 'after-verb' ? 'after' : 'before'} the verb.`);
  if (syn.negation?.commandWordId)
    lines.push(`- Commands and wishes use “${spell(ctx.byId.get(syn.negation.commandWordId)?.lemma ?? '', lang.orthography)}” for “not”, ${(syn.negation.commandPosition ?? syn.negation.position) === 'after-verb' ? 'after' : 'before'} the verb.`);
  if (only) return lines.join('\n').trim();
  if (lang.ai?.styleNotes) lines.push('', '## Style', lang.ai.styleNotes);
  const max = opts.maxWords ?? 400;
  lines.push('', `## Vocabulary${lang.words.length > max ? ` (first ${max} of ${lang.words.length}; use the lookup tool for more)` : ''}`);
  for (const w of lang.words.slice(0, max)) {
    const p = posOf(lang, w);
    lines.push(`- ${spell(effectiveLemma(w, ctx), lang.orthography)} (${p?.abbr ?? '?'}): ${w.meanings.map((m) => m.gloss).join('; ')}`);
  }
  const ex = (lang.texts ?? []).filter((t) => t.status === 'approved').slice(0, 5);
  if (ex.length) {
    lines.push('', '## Example texts');
    for (const t of ex) lines.push(`${t.body.trim()}\n→ ${t.translation.trim()}`);
  }
  return lines.join('\n');
}

export type { SentenceType };

// ----------------------------------------------------------------- the sentence tree (sentence/) stands in here

export { pairHelpers, evaluate, initialChangeNotes, infTypeOf, describeParse };
export const clauseBuilder: { build?: typeof buildClauseOld } = {};
export function buildClause(lang: LanguageDoc, spec: ClauseSpec): BuiltClause {
  return (clauseBuilder.build ?? buildClauseOld)(lang, spec);
}
/** What stands in for the reader (sentence/index.ts sets it for one call); empty: the old one. */
export const sentenceReader: {
  read?: (lang: LanguageDoc, text: string, choices: Record<number, number>) => CheckResult | undefined;
  settle?: (lang: LanguageDoc, text: string, r: CheckResult, choices: Record<number, number>, said: Said) => CheckResult | undefined;
  busy: boolean;
} = { busy: false };
export function settleReading(lang: LanguageDoc, text: string, r: CheckResult, choices: Record<number, number>, said: Said, plain?: Set<number>): CheckResult {
  return sentenceReader.settle?.(lang, text, r, choices, said) ?? settleReadingOld(lang, text, r, choices, said, plain);
}
export function checkSentence(lang: LanguageDoc, text: string, choices: Record<number, number> = {}): CheckResult {
  if (!sentenceReader.read || sentenceReader.busy) return checkSentenceOld(lang, text, choices);
  sentenceReader.busy = true;
  try { return sentenceReader.read(lang, text, choices) ?? checkSentenceOld(lang, text, choices); } finally { sentenceReader.busy = false; }
}
