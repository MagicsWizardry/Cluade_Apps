/**
 * Infixes → suffixes: the same endings, put at the end of the word instead of inside it. The affix text
 * is kept as it is ({X} and {V} vowel placeholders included); only where it goes changes. Forms the
 * author typed by hand on single words are left alone and listed, so they can be checked.
 */
import { diffSnapshots, snapshotForms, type FormChange } from './morphology';
import type { Grammar, ID, InfixPosition, LanguageDoc, Operation } from './types';

export const INFIX_POSITION_LABEL: Record<InfixPosition, string> = {
  afterFirstC: 'after the first consonant',
  beforeFirstV: 'before the first vowel',
  afterFirstV: 'after the first vowel',
  beforeLastV: 'before the last vowel',
};

export interface ConvertOptions {
  /** only this part of speech (its classes and participles); all when missing */
  posId?: ID;
  /** which infix positions become suffixes; all when missing */
  positions?: InfixPosition[];
}

export interface ConvertedRule {
  /** where the rule is, e.g. "Verbs: 1st conjugation › person › 3SG" */
  where: string;
  affix: string;
  position: InfixPosition;
}

export interface Conversion {
  grammar: Grammar;
  rules: ConvertedRule[];
  /** infix positions the grammar uses, with how many rules each */
  positionsUsed: Partial<Record<InfixPosition, number>>;
  /** words with forms typed by hand, which this doesn't change */
  handForms: { wordId: ID; count: number }[];
}

const isInfix = (op: Operation | undefined): op is Operation => op?.type === 'infix';

/** The infix positions a grammar uses, with how many rules each (within a part of speech when given). */
export function infixPositionsUsed(lang: LanguageDoc, posId?: ID): Partial<Record<InfixPosition, number>> {
  const out: Partial<Record<InfixPosition, number>> = {};
  const count = (op?: Operation) => {
    if (!isInfix(op)) return;
    const p = op.position ?? 'afterFirstC';
    out[p] = (out[p] ?? 0) + 1;
  };
  for (const c of lang.grammar.classes) if (!posId || c.posId === posId) for (const s of c.slots) for (const r of s.rules) count(r.op);
  for (const p of lang.grammar.partsOfSpeech)
    if (!posId || p.id === posId)
      for (const d of p.participles ?? []) {
        count(d.op);
        for (const b of Object.values(d.byClass ?? {})) count(b.op);
      }
  return out;
}

/** The grammar with the chosen infixes made into suffixes. The language itself is not changed. */
export function convertInfixes(lang: LanguageDoc, o: ConvertOptions = {}): Conversion {
  const grammar: Grammar = structuredClone(lang.grammar);
  const rules: ConvertedRule[] = [];
  const want = (op?: Operation): op is Operation => isInfix(op) && (!o.positions?.length || o.positions.includes(op.position ?? 'afterFirstC'));
  const convert = (op: Operation, where: string) => {
    rules.push({ where, affix: op.affix ?? '', position: op.position ?? 'afterFirstC' });
    op.type = 'suffix';
    delete op.position;
  };
  const posName = (id: ID) => grammar.partsOfSpeech.find((p) => p.id === id)?.name ?? id;
  for (const c of grammar.classes) {
    if (o.posId && c.posId !== o.posId) continue;
    for (const s of c.slots)
      for (const r of s.rules) if (want(r.op)) convert(r.op, `${posName(c.posId)}: ${c.name} › ${s.name}${r.gloss ? ` › ${r.gloss}` : ''}`);
  }
  for (const p of grammar.partsOfSpeech) {
    if (o.posId && p.id !== o.posId) continue;
    for (const d of p.participles ?? []) {
      if (want(d.op)) convert(d.op, `${p.name}: ${d.name}`);
      for (const [cid, b] of Object.entries(d.byClass ?? {})) if (want(b.op)) convert(b.op, `${p.name}: ${d.name} (${grammar.classes.find((x) => x.id === cid)?.name ?? cid})`);
    }
  }
  const handForms = lang.words
    .filter((w) => !o.posId || w.posId === o.posId)
    .map((w) => ({ wordId: w.id, count: Object.keys(w.overrides ?? {}).length }))
    .filter((x) => x.count > 0);
  return { grammar, rules, positionsUsed: infixPositionsUsed(lang, o.posId), handForms };
}

export interface ConversionPreview {
  /** every form that changes */
  changes: FormChange[];
  /** a few words per part of speech, with their forms before and after */
  samples: { wordId: ID; forms: { key: string; before: string; after: string }[] }[];
}

/** What the conversion does to the words: all changed forms, and a few sample words to look at. */
export function previewConversion(lang: LanguageDoc, c: Conversion, opts: { perPos?: number; formsPerWord?: number; posId?: ID } = {}): ConversionPreview {
  const words = lang.words.filter((w) => !opts.posId || w.posId === opts.posId);
  const ids = new Set(words.map((w) => w.id));
  const before = snapshotForms(lang, ids);
  const after = snapshotForms({ ...lang, grammar: c.grammar }, ids);
  const changes = diffSnapshots(before, after);
  const changedWords = new Set(changes.map((x) => x.wordId));
  const samples: ConversionPreview['samples'] = [];
  const perPos = opts.perPos ?? 3;
  const byPos = new Map<ID, number>();
  for (const w of words) {
    if (!changedWords.has(w.id) || (byPos.get(w.posId) ?? 0) >= perPos) continue;
    byPos.set(w.posId, (byPos.get(w.posId) ?? 0) + 1);
    const b = before.get(w.id)!;
    const a = after.get(w.id)!;
    const keys = [...new Set([...b.forms.keys(), ...a.forms.keys()])].slice(0, opts.formsPerWord ?? 8);
    samples.push({ wordId: w.id, forms: keys.map((k) => ({ key: k, before: b.forms.get(k) ?? '—', after: a.forms.get(k) ?? '—' })) });
  }
  return { changes, samples };
}
