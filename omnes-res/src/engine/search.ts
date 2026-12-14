/** Dictionary search in both directions. */
import { formIndex } from './gloss';
import { effectiveLemma, lemmaContext, PTCP } from './morphology';
import { collationKey, compareKeys, fold, read, spell } from './orthography';
import type { LanguageDoc, Word } from './types';
import { englishBases } from './vocab';

export interface DictEntry {
  word: Word;
  lemma: string;
  spelling: string;
  key: number[];
  foldSpelling: string;
  glosses: string;
}

const cache = new WeakMap<LanguageDoc, DictEntry[]>();

export function dictionaryEntries(lang: LanguageDoc): DictEntry[] {
  const hit = cache.get(lang);
  if (hit) return hit;
  const ctx = lemmaContext(lang);
  const list = lang.words.map((w) => {
    const lemma = effectiveLemma(w, ctx);
    const spelling = spell(lemma, lang.orthography);
    return {
      word: w,
      lemma,
      spelling,
      key: collationKey(spelling, lang.orthography),
      foldSpelling: fold(spelling),
      glosses: w.meanings.map((m) => `${m.gloss} ${m.definition ?? ''}`).join(' ; ').toLowerCase(),
    };
  });
  list.sort((a, b) => compareKeys(a.key, b.key));
  cache.set(lang, list);
  return list;
}

export interface SearchOptions {
  query: string;
  direction: 'both' | 'conlang' | 'english';
  posId?: string;
  tagIds?: string[];
  issuesOnly?: boolean;
  includeForms?: boolean;
  hasIssue?: (w: Word) => boolean;
}

export interface SearchHit {
  entry: DictEntry;
  score: number;
  via?: string; // matched inflected form
}

export function searchDictionary(lang: LanguageDoc, o: SearchOptions): SearchHit[] {
  const entries = dictionaryEntries(lang);
  const q = o.query.trim();
  const fq = fold(q);
  const ql = q.toLowerCase();
  const filtered = entries.filter(
    (e) =>
      (!o.posId || e.word.posId === o.posId) &&
      (!o.tagIds?.length || o.tagIds.every((t) => e.word.tags.includes(t))) &&
      (!o.issuesOnly || o.hasIssue?.(e.word)),
  );
  if (!q) return filtered.map((entry) => ({ entry, score: 0 }));
  const qIpa = read(q, lang.orthography).ipa;
  const hits: SearchHit[] = [];
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const bases: [string, RegExp][] = !q.includes(' ') ? englishBases(ql).filter((b) => b !== ql).map((b) => [b, new RegExp(`(^|[^\\p{L}])${esc(b)}($|[^\\p{L}])`, 'u')]) : [];
  const wordRe = new RegExp(`(^|[^\\p{L}])${ql.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}])`, 'u');
  for (const entry of filtered) {
    let score = 0;
    if (o.direction !== 'english') {
      if (entry.spelling.toLowerCase() === ql || entry.lemma === q || entry.lemma === qIpa) score = Math.max(score, 100);
      else if (entry.foldSpelling === fq) score = Math.max(score, 90);
      else if (entry.foldSpelling.startsWith(fq)) score = Math.max(score, 70);
      else if (entry.foldSpelling.includes(fq) || entry.lemma.includes(q)) score = Math.max(score, 40);
    }
    if (o.direction !== 'conlang') {
      const first = entry.word.meanings[0]?.gloss.toLowerCase() ?? '';
      if (first === ql) score = Math.max(score, 95);
      else if (entry.word.meanings.some((m) => m.gloss.toLowerCase() === ql)) score = Math.max(score, 85);
      else if (wordRe.test(entry.glosses)) score = Math.max(score, 60);
      else if (entry.glosses.includes(ql)) score = Math.max(score, 30);
      // Inflected English finds its base word: people → person, grounds → ground, ran → run.
      for (const [b, re] of bases) {
        const glosses = entry.word.meanings.map((m) => m.gloss.toLowerCase().replace(/^to\s+/, ''));
        if (glosses[0] === b) score = Math.max(score, 88);
        else if (glosses.includes(b)) score = Math.max(score, 78);
        else if (re.test(entry.glosses)) score = Math.max(score, 50);
      }
    }
    if (score > 0) hits.push({ entry, score });
  }
  if (o.includeForms && o.direction !== 'english') {
    const ix = formIndex(lang);
    const found = ix.byIpa.get(qIpa);
    const allowed = new Set(filtered.map((e) => e.word.id));
    for (const f of found ?? []) {
      if (f.gap) continue;
      // a participle's form is found under its verb
      const [wid, ptcp] = f.wordId.split(PTCP);
      if (!allowed.has(wid) || hits.some((h) => h.entry.word.id === wid)) continue;
      const entry = entries.find((e) => e.word.id === wid);
      if (entry) hits.push({ entry, score: 80, via: ptcp ? `${PTCP}${ptcp}:${f.key}` : f.key });
    }
  }
  hits.sort((a, b) => b.score - a.score || compareKeys(a.entry.key, b.entry.key));
  return hits;
}
