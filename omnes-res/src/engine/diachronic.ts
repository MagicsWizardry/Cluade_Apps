/**
 * Phase 2 (engine only for now): derive a daughter language by applying an
 * ordered set of sound changes to every word of a parent language. Each new
 * word records which parent word it came from and every step it went through.
 */
import { inventory, segment, uid } from './core';
import { effectiveLemma, lemmaContext } from './morphology';
import { applyRules } from './rules';
import type { HistoryStep, LanguageDoc, SoundChangeSet } from './types';

export interface DescentResult {
  ipa: string;
  steps: HistoryStep[];
  errors: string[];
}

export function evolve(ipa: string, set: SoundChangeSet, lang: LanguageDoc): DescentResult {
  const inv = inventory(lang);
  const rules = set.rules.filter((r) => r.enabled).map((r) => r.rule);
  const r = applyRules(rules, segment(ipa, inv), lang, inv);
  return { ipa: r.segs.join(''), steps: r.steps, errors: r.errors.map((e) => `${e.rule}: ${e.error}`) };
}

export function deriveDaughter(parent: LanguageDoc, set: SoundChangeSet, name: string): LanguageDoc {
  const ctx = lemmaContext(parent);
  const child: LanguageDoc = structuredClone(parent);
  child.id = uid('lang_');
  child.name = name;
  child.parentId = parent.id;
  child.branch = { fromLanguageId: parent.id, soundChangeSetId: set.id, createdAt: Date.now() };
  child.words = parent.words.map((w) => {
    const res = evolve(effectiveLemma(w, ctx), set, parent);
    return {
      ...structuredClone(w),
      id: uid('w_'),
      lemma: res.ipa,
      lemmaAuto: false,
      overrides: Object.fromEntries(Object.entries(w.overrides).map(([k, v]) => [k, evolve(v, set, parent).ipa])),
      origin: { type: 'inherited', parentLanguageId: parent.id, parentWordId: w.id, history: res.steps },
      created: Date.now(),
      updated: Date.now(),
    };
  });
  // Sounds that appeared through the changes are added to the inventory.
  const known = new Set(child.phonology.phonemes.map((p) => p.ipa));
  const inv = inventory(child);
  for (const w of child.words)
    for (const s of segment(w.lemma, inv))
      if (!known.has(s)) {
        known.add(s);
        child.phonology.phonemes.push({ ipa: s, weight: 1 });
      }
  return child;
}
