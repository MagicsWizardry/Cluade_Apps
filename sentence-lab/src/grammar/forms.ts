/** Which form of a verb says what is meant: the tense, the infinitive, "would", "can". */
import {
  bareWould, bareWouldHave, bundleWants, completeBundle, effectiveLemma, englishPastValue, genderOf, inflect, numberPerson, participleDef, posBundles, posCategories, unrealForms, valueMeans, valueMeansAll, verbFeatures,
  type ID, type VerbFeatures, type Word,
} from '../engine';
import type { Grammar } from './rules';
import type { Bundle } from './tree';

export type Features = Partial<VerbFeatures>;
export const has = (b?: Bundle): b is Bundle => !!b && Object.keys(b).length > 0;

export interface Forms {
  /** the form whose English meaning comes closest */
  closest(verb: Word, want: VerbFeatures, used?: boolean): Bundle;
  /** the infinitive that hangs on a verb, its time told from that one's: "said" → ran / had run / would run */
  infinitive(verb: Word, own: Features, host: Features): Bundle | undefined;
  /** whether two forms of it are written the same */
  same(verb: Word, a: Bundle, b: Bundle): boolean;
  /** the present in place of whatever time it has */
  present(b: Bundle): Bundle;
  /** the value with this meaning, in any category */
  value(means: string): Bundle;
  gender(g: 'm' | 'f' | 'n'): Bundle;
  number(w: Word, plural: boolean): Bundle;
  hasConditional: boolean;
  hasImperfect: boolean;
  /** "I would sing", said with a wish's form or a word; `undefined`: no way to, or it would be the plain statement's form */
  would(verb: Word, voice: VerbFeatures['voice'], person: number, plural: boolean, have: boolean): { bundle?: Bundle; wordId?: ID } | undefined;
  hasFuture(verb: Word): boolean;
  /** "to be read", as a form of its own */
  passiveInfinitive(verb: Word): Bundle | undefined;
}

const made = new WeakMap<Grammar, Forms>();
export function formsOf(g: Grammar): Forms {
  let f = made.get(g);
  if (!f) made.set(g, (f = makeForms(g)));
  return f;
}

function makeForms(g: Grammar): Forms {
  const { lang, syn, ctx } = g;
  const cats = lang.grammar.categories;
  const posOf = (w: Word) => lang.grammar.partsOfSpeech.find((p) => p.id === w.posId);
  const verbPos = lang.grammar.partsOfSpeech.find((p) => p.id === syn.posMap.verb);
  const all = posBundles(lang, verbPos);
  const category = (id: ID) => cats.find((c) => c.id === id)!;
  const pastPick = englishPastValue(lang, syn);
  const several = cats.some((c) => c.values.some((v) => v.english?.also?.length));
  const named = (b: Bundle, name: RegExp, abbr: RegExp) => Object.entries(b).some(([c, x]) => { const v = category(c)?.values.find((y) => y.id === x); return !!v && (name.test(v.name) || abbr.test(v.abbr)); });
  const says = (b: Bundle, w: Word, sense = 0): VerbFeatures => verbFeatures(lang, b, w, sense);

  // (what a form says is asked again and again: once for each kind of verb)
  const senses = all.flatMap((b) => (several ? [0, 1, 2, 3] : [0]).filter((s) => !s || Object.entries(b).some(([c, x]) => valueMeansAll(category(c), x).length > s)).map((sense) => ({ b, sense })));
  const plainPast = (b: Bundle) => !!pastPick && Object.entries(pastPick).every(([c, x]) => b[c] === x);
  const chosen = new Map<string, Bundle>();

  function closest(verb: Word, want: VerbFeatures, used = false): Bundle {
    const key = `${verb.id} ${JSON.stringify(want)} ${used}`;
    const known = chosen.get(key);
    if (known) return known;
    let best: Bundle = {};
    let most = -Infinity;
    const perfect = want.aspect === 'perfect';
    for (const { b, sense } of senses) {
      const f = says(b, verb, sense);
      let n = (f.tense === want.tense ? 4 : 0) + (f.aspect === want.aspect ? 3 : 0) + (f.mood === want.mood ? 3 : 0) + (f.voice === want.voice ? 2 : 0) + (f.person === undefined || f.person === want.person ? 1 : 0) + (f.plural === undefined || f.plural === want.plural ? 1 : 0);
      if (sense) n -= 0.5;
      if (used && f.used) n += 2;
      // a deponent verb uses its passive forms
      if (verb.deponent && f.voice === 'active' && verbFeatures(lang, b).voice === 'passive') n += 1;
      // "made": the form the language names for the plain past
      if (want.tense === 'past' && want.aspect === 'simple' && plainPast(b)) n += 8;
      // "has seen": with no perfect of its own the past stands in, never the present, nor "had seen"; a value named
      // "perfect" that says the past in English is still the one
      if (perfect && f.tense === 'present' && f.aspect === 'simple') n -= 6;
      if (perfect && want.tense === 'present') { if (f.tense === 'past' && f.aspect === 'perfect') n -= 5; if (named(b, /^perfect$/i, /^(PRF|PERF)$/i)) n += 2; }
      if (want.tense !== 'future' && f.tense === 'future') n -= 5;
      if (n > most) { most = n; best = b; }
    }
    chosen.set(key, best);
    return best;
  }

  const ownCats = (w: Word) => posCategories(lang, posOf(w));
  const withMeaning = (w: Word, m: string): Bundle => Object.fromEntries(ownCats(w).flatMap((c) => c.values.filter((v) => valueMeans(c, v.id) === m).slice(0, 1).map((v) => [c.id, v.id])));
  const same = (w: Word, a: Bundle, b: Bundle) => inflect(lang, w, completeBundle(lang, w, a), ctx).ipa === inflect(lang, w, completeBundle(lang, w, b), ctx).ipa;

  function infinitive(w: Word, own: Features, host: Features): Bundle | undefined {
    const b: Bundle = withMeaning(w, 'infinitive');
    if (!has(b)) return undefined;
    // "that the city is held": the passive one, when it has a form of its own
    if (own.voice === 'passive' && !w.deponent) {
      const p = { ...b, ...withMeaning(w, 'passive') };
      if (!same(w, p, b)) Object.assign(b, p);
    }
    // a time this infinitive has no form for: the dictionary form would stand in for it, or the present one
    const present = (x: Bundle) => ({ ...x, ...withMeaning(w, 'present') });
    const real = (x: Bundle) => { const r = inflect(lang, w, completeBundle(lang, w, x), ctx); return !r.missing && (r.overridden || r.ipa !== effectiveLemma(w, ctx)) && (bundleWants(lang, x, ['present']) || !same(w, x, present(x))); };
    const past = host.tense === 'past';
    const before = past ? own.aspect === 'perfect' : own.tense === 'past' || own.aspect === 'perfect';
    const after = past ? own.mood === 'conditional' : own.tense === 'future';
    const times = after ? ['future'] : before ? ['perfect', 'past', 'pluperfect'] : ['present'];
    for (const c of ownCats(w)) {
      if (b[c.id]) continue;
      const wanted = times.flatMap((m) => c.values.filter((v) => valueMeans(c, v.id) === m).slice(0, 1));
      const v = wanted.find((x) => real({ ...b, [c.id]: x.id })) ?? c.values.find((x) => valueMeans(c, x.id) === 'present') ?? wanted[0];
      if (v && wanted.length) b[c.id] = v.id;
    }
    return b;
  }

  const value = (m: string): Bundle => { for (const c of cats) { const v = c.values.find((x) => valueMeans(c, x.id) === m); if (v) return { [c.id]: v.id }; } return {}; };
  const passives = new Map<ID, Bundle | undefined>();
  return {
    closest, infinitive, same, value,
    present: (b) => ({ ...b, ...Object.fromEntries(cats.filter((c) => b[c.id]).flatMap((c) => c.values.filter((v) => valueMeans(c, v.id) === 'present').slice(0, 1).map((v) => [c.id, v.id]))) }),
    gender: (want) => { for (const c of cats) { const v = c.values.find((x) => genderOf(c, x.id) === want); if (v) return { [c.id]: v.id }; } return {}; },
    number: (w, plural) => { for (const c of ownCats(w)) { const v = c.values.find((x) => numberPerson(c, x.id).plural === plural); if (v) return { [c.id]: v.id }; } return {}; },
    hasConditional: all.some((b) => bundleWants(lang, b, ['conditional'])),
    hasImperfect: cats.some((c) => c.values.some((v) => valueMeans(c, v.id) === 'imperfect')),
    hasFuture: (w) => all.some((b) => says(b, w).tense === 'future'),
    would(w, voice, person, plural, have) {
      const pluperfect = have ? bareWouldHave(lang, syn) : undefined;
      if (have && !pluperfect) return undefined;
      const f = pluperfect ? { bundle: pluperfect } : bareWould(lang, syn);
      if (!f?.bundle || 'wordId' in f && f.wordId) return f;
      // (nor when it would be written as the plain statement is)
      const plain: Bundle = { ...f.bundle, ...Object.fromEntries(Object.entries(f.bundle).filter(([c, x]) => valueMeans(category(c), x) === 'subjunctive').flatMap(([c]) => category(c).values.filter((v) => valueMeans(category(c), v.id) === 'indicative').slice(0, 1).map((v) => [c, v.id]))) };
      const b = all.find((x) => { if (!Object.entries(f.bundle!).every(([c, v]) => x[c] === v)) return false; const s = says(x, w); return s.voice === voice && (s.person ?? person) === person && (s.plural ?? plural) === plural; });
      return b && inflect(lang, w, b, ctx).ipa === inflect(lang, w, { ...b, ...plain }, ctx).ipa ? undefined : f;
    },
    passiveInfinitive: (w) => { if (!passives.has(w.id)) { const b = infinitive(w, { tense: 'present', aspect: 'simple', voice: 'passive' }, { tense: 'present' }); passives.set(w.id, b && verbFeatures(lang, b).voice === 'passive' ? b : undefined); } return passives.get(w.id); },
  };
}
export { bareWouldHave, participleDef, unrealForms };
