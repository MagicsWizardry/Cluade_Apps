/**
 * Phase 2: daughter languages. An ordered set of sound changes is applied to
 * every word of a parent language. Each daughter word records which parent
 * word it came from and every step it went through. A daughter can be synced
 * again later: words nobody edited follow the parent and the rules; words the
 * author changed by hand are kept and reported.
 */
import { inventory, segment, uid } from './core';
import { effectiveLemma, lemmaContext } from './morphology';
import { applyRules } from './rules';
import type { HistoryStep, LanguageDoc, SoundChangeRule, SoundChangeSet, Word } from './types';

export interface DescentResult {
  ipa: string;
  steps: HistoryStep[];
  errors: string[];
}

function activeRules(set: Pick<SoundChangeSet, 'rules'>): string[] {
  return set.rules.filter((r) => r.enabled && r.rule.trim()).map((r) => r.rule);
}

export function evolve(ipa: string, set: Pick<SoundChangeSet, 'rules'>, lang: LanguageDoc): DescentResult {
  const inv = inventory(lang);
  const r = applyRules(activeRules(set), segment(ipa, inv), lang, inv);
  return { ipa: r.segs.join(''), steps: r.steps, errors: r.errors.map((e) => `${e.rule}: ${e.error}`) };
}

// ------------------------------------------------------------------ preview

export interface PreviewRow {
  word: Word;
  before: string;
  after: string;
  steps: HistoryStep[];
  changed: boolean;
}

export interface SetPreview {
  rows: PreviewRow[];
  changed: number;
  /** rule text → number of words it changed */
  ruleHits: Map<string, number>;
  errors: string[];
  /** sounds the daughter would have that the parent doesn't */
  newSounds: string[];
  /** sounds the parent's words use that no daughter word does */
  lostSounds: string[];
}

/** What a sound-change set does to the whole lexicon. */
export function previewSet(lang: LanguageDoc, set: Pick<SoundChangeSet, 'rules'>): SetPreview {
  const ctx = lemmaContext(lang);
  const ruleHits = new Map<string, number>();
  const errors = new Set<string>();
  const rows: PreviewRow[] = [];
  const known = new Set(lang.phonology.phonemes.map((p) => p.ipa));
  const used = new Set<string>();
  const usedBefore = new Set<string>();
  const inv = inventory(lang);
  for (const w of lang.words) {
    const before = effectiveLemma(w, ctx);
    const r = evolve(before, set, lang);
    r.errors.forEach((e) => errors.add(e));
    for (const st of r.steps) ruleHits.set(st.rule, (ruleHits.get(st.rule) ?? 0) + 1);
    for (const s of segment(r.ipa, inv)) used.add(s);
    for (const s of segment(before, inv)) usedBefore.add(s);
    rows.push({ word: w, before, after: r.ipa, steps: r.steps, changed: r.ipa !== before });
  }
  return {
    rows,
    changed: rows.filter((r) => r.changed).length,
    ruleHits,
    errors: [...errors],
    newSounds: [...used].filter((s) => !known.has(s)),
    lostSounds: [...usedBefore].filter((s) => !used.has(s)),
  };
}

// ------------------------------------------------------------------- derive

function evolveWord(w: Word, lemma: string, parent: LanguageDoc, set: Pick<SoundChangeSet, 'rules'>, parentId: string): Word {
  const res = evolve(lemma, set, parent);
  const now = Date.now();
  return {
    ...structuredClone(w),
    id: uid('w_'),
    lemma: res.ipa,
    lemmaAuto: false,
    overrides: Object.fromEntries(Object.entries(w.overrides).map(([k, v]) => [k, v === '' ? '' : evolve(v, set, parent).ipa])),
    stems: Object.fromEntries(Object.entries(w.stems ?? {}).map(([k, v]) => [k, evolve(v, set, parent).ipa])),
    origin: { type: 'inherited', parentLanguageId: parentId, parentWordId: w.id, history: res.steps, evolved: res.ipa },
    audio: [],
    created: now,
    updated: now,
  };
}

function addNewSounds(child: LanguageDoc) {
  const known = new Set(child.phonology.phonemes.map((p) => p.ipa));
  const inv = inventory(child);
  const added: string[] = [];
  for (const w of child.words)
    for (const s of segment(w.lemma, inv))
      if (!known.has(s) && s.trim()) {
        known.add(s);
        added.push(s);
        child.phonology.phonemes.push({ ipa: s, weight: 1 });
      }
  return added;
}

export function deriveDaughter(parent: LanguageDoc, set: SoundChangeSet, name: string): LanguageDoc {
  const ctx = lemmaContext(parent);
  const child: LanguageDoc = structuredClone(parent);
  child.id = uid('lang_');
  child.name = name;
  child.autonym = undefined;
  child.parentId = parent.id;
  child.branch = { fromLanguageId: parent.id, soundChangeSetId: set.id, createdAt: Date.now(), rules: structuredClone(set.rules), syncedAt: Date.now() };
  // The daughter's own sound-change sets are for its own daughters; texts and AI settings belong to the parent.
  child.soundChanges = [];
  child.texts = [];
  child.generatorLocked = [];
  delete child.ai;
  child.words = parent.words.map((w) => evolveWord(w, effectiveLemma(w, ctx), parent, set, parent.id));
  addNewSounds(child);
  return child;
}

// --------------------------------------------------------------------- sync

export interface SyncChange {
  kind: 'update' | 'add' | 'kept' | 'orphan';
  parentWord?: Word;
  childWord?: Word;
  before?: string;
  after?: string;
}

export interface SyncResult {
  doc: LanguageDoc;
  changes: SyncChange[];
  counts: Record<SyncChange['kind'], number>;
  newSounds: string[];
}

/**
 * Re-apply the parent's sound changes to a daughter. Untouched inherited words
 * follow the new result; hand-edited ones are kept; parent words the daughter
 * doesn't have yet are added; daughter words whose parent word is gone stay
 * and are reported. Words the daughter created itself are never touched.
 */
export function syncDaughter(parent: LanguageDoc, child: LanguageDoc, set: Pick<SoundChangeSet, 'rules' | 'id'>): SyncResult {
  const ctx = lemmaContext(parent);
  const doc: LanguageDoc = structuredClone(child);
  const changes: SyncChange[] = [];
  const byParent = new Map<string, Word>();
  for (const w of doc.words) if (w.origin.type === 'inherited' && w.origin.parentLanguageId === parent.id) byParent.set(w.origin.parentWordId, w);
  const parentIds = new Set(parent.words.map((w) => w.id));

  for (const pw of parent.words) {
    const lemma = effectiveLemma(pw, ctx);
    const cw = byParent.get(pw.id);
    if (!cw) {
      const nw = evolveWord(pw, lemma, parent, set, parent.id);
      doc.words.push(nw);
      changes.push({ kind: 'add', parentWord: pw, childWord: nw, after: nw.lemma });
      continue;
    }
    if (cw.origin.type !== 'inherited') continue;
    const res = evolve(lemma, set, parent);
    const untouched = cw.origin.evolved === undefined || cw.lemma === cw.origin.evolved;
    if (!untouched) {
      if (res.ipa !== cw.origin.evolved) changes.push({ kind: 'kept', parentWord: pw, childWord: cw, before: cw.lemma, after: res.ipa });
      cw.origin = { ...cw.origin, history: res.steps, evolved: res.ipa };
      continue;
    }
    if (res.ipa !== cw.lemma) {
      changes.push({ kind: 'update', parentWord: pw, childWord: cw, before: cw.lemma, after: res.ipa });
      cw.lemma = res.ipa;
      cw.updated = Date.now();
    }
    cw.origin = { ...cw.origin, history: res.steps, evolved: res.ipa };
  }
  for (const [pid, cw] of byParent) if (!parentIds.has(pid)) changes.push({ kind: 'orphan', childWord: cw, before: cw.lemma });

  doc.branch = {
    ...(doc.branch ?? { fromLanguageId: parent.id, createdAt: Date.now() }),
    soundChangeSetId: set.id,
    rules: structuredClone((set as SoundChangeSet).rules) as SoundChangeRule[],
    syncedAt: Date.now(),
  };
  const newSounds = addNewSounds(doc);
  const counts = { update: 0, add: 0, kept: 0, orphan: 0 };
  for (const c of changes) counts[c.kind]++;
  return { doc, changes, counts, newSounds };
}

// ------------------------------------------------------------------ lineage

export interface Generation {
  lang: LanguageDoc;
  word: Word;
  /** steps that led from the previous generation to this one */
  steps: HistoryStep[];
}

/**
 * Follow a word up through its ancestors. `docs` holds every language that
 * might be involved. Returns oldest first, ending with the word itself.
 */
export function ancestry(docs: Map<string, LanguageDoc>, lang: LanguageDoc, word: Word): Generation[] {
  const out: Generation[] = [];
  let curLang: LanguageDoc | undefined = lang;
  let cur: Word | undefined = word;
  const seen = new Set<string>();
  while (curLang && cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    const o: Word['origin'] = cur.origin;
    out.unshift({ lang: curLang, word: cur, steps: o.type === 'inherited' ? o.history : [] });
    if (o.type !== 'inherited') break;
    curLang = docs.get(o.parentLanguageId);
    cur = curLang?.words.find((w) => w.id === o.parentWordId);
  }
  return out;
}

export interface Reflex {
  lang: LanguageDoc;
  word: Word;
  depth: number;
}

/** Every descendant of a word, in daughter languages and theirs. */
export function reflexes(docs: Map<string, LanguageDoc>, lang: LanguageDoc, word: Word): Reflex[] {
  const out: Reflex[] = [];
  const walk = (langId: string, wordId: string, depth: number) => {
    for (const d of docs.values()) {
      if (d.parentId !== langId) continue;
      for (const w of d.words)
        if (w.origin.type === 'inherited' && w.origin.parentLanguageId === langId && w.origin.parentWordId === wordId) {
          out.push({ lang: d, word: w, depth });
          if (depth < 20) walk(d.id, w.id, depth + 1);
        }
    }
  };
  walk(lang.id, word.id, 1);
  return out;
}

export interface TreeNode {
  id: string;
  name: string;
  wordCount: number;
  children: TreeNode[];
}

/** Build family trees from language summaries (or docs). Roots are languages without a parent in the list. */
export function familyTree(langs: { id: string; name: string; parentId?: string; wordCount?: number }[]): TreeNode[] {
  const nodes = new Map(langs.map((l) => [l.id, { id: l.id, name: l.name, wordCount: l.wordCount ?? 0, children: [] as TreeNode[] }]));
  const roots: TreeNode[] = [];
  for (const l of langs) {
    const n = nodes.get(l.id)!;
    const p = l.parentId ? nodes.get(l.parentId) : undefined;
    if (p && p !== n) p.children.push(n);
    else roots.push(n);
  }
  return roots;
}
