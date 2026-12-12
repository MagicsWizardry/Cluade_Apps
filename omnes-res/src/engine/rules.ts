/**
 * Sound-change rules. One engine is used for boundary changes in inflection
 * (sandhi) and, in Phase 2, for historical sound changes between languages.
 *
 * Notation:   target > replacement / environment ! exception
 *   t > tʃ / _i          t becomes tʃ before i
 *   {p,t,k} > {b,d,g} / V_V    voicing between vowels (sets correspond by position)
 *   V > ∅ / V+_           delete a vowel after a vowel across a morpheme boundary
 *   ∅ > e / #_s           insert e at the start before s
 *
 * Plain English is also accepted:
 *   "t becomes tʃ before i", "k becomes nothing at the end",
 *   "p becomes b between vowels", "s becomes h at the start unless before k"
 */
import { Elem, Inventory, matchElems, parsePattern, PatternError, segment } from './core';
import type { HistoryStep, LanguageDoc } from './types';

export interface ParsedRule {
  source: string;
  target: Elem[];
  repl: Elem[];
  left: Elem[] | null;
  right: Elem[] | null;
  exceptions: { left: Elem[] | null; right: Elem[] | null }[];
}

export type RuleParse = { ok: true; rule: ParsedRule; notation: string } | { ok: false; error: string };

const ENGLISH_RE = /\b(becomes|become|turns into|changes to|is lost|disappears|is deleted|is dropped|is inserted|is added)\b/i;

function groupSymbolFor(phrase: string, lang: Pick<LanguageDoc, 'phonology'>): string | null {
  const p = phrase.trim().toLowerCase().replace(/^(a|an|any|the)\s+/, '');
  for (const g of lang.phonology.groups) {
    const n = g.name.toLowerCase();
    const singular = n.replace(/s$/, '');
    if (p === n || p === singular || p === n + 's' || p === g.symbol.toLowerCase() + 's') return g.symbol;
  }
  return null;
}

function phraseToPattern(phrase: string, lang: Pick<LanguageDoc, 'phonology'>): string {
  const t = phrase.trim();
  if (!t) return '';
  // "a or e" → {a,e}
  const parts = t.split(/\s*(?:,|\bor\b)\s*/).filter(Boolean);
  const conv = parts.map((p) => groupSymbolFor(p, lang) ?? p.replace(/^(a|an|the)\s+/i, ''));
  if (conv.length > 1) return conv.every((c) => /^[A-Z]$/.test(c)) ? conv.join('') : `{${conv.join(',')}}`;
  return conv[0];
}

function envPhrase(phrase: string, lang: Pick<LanguageDoc, 'phonology'>): string {
  let p = phrase.trim().replace(/[.]$/, '');
  if (!p || /^(everywhere|anywhere|always)$/i.test(p)) return '';
  const parts: string[] = [];
  let left = '';
  let right = '';
  const startRe = /\b(at the (start|beginning)( of (a|the) word)?|word[- ]initially|initially)\b/i;
  const endRe = /\b(at the end( of (a|the) word)?|word[- ]finally|finally)\b/i;
  let atStart = false;
  let atEnd = false;
  if (startRe.test(p)) {
    atStart = true;
    p = p.replace(startRe, '').trim();
  }
  if (endRe.test(p)) {
    atEnd = true;
    p = p.replace(endRe, '').trim();
  }
  const between = p.match(/^between\s+(.+?)(?:\s+and\s+(.+))?$/i);
  if (between) {
    left = phraseToPattern(between[1], lang);
    right = between[2] ? phraseToPattern(between[2], lang) : left;
  } else {
    const before = p.match(/\bbefore\s+(.+?)(?=\s+after\b|$)/i);
    const after = p.match(/\bafter\s+(.+?)(?=\s+before\b|$)/i);
    if (before) right = phraseToPattern(before[1], lang);
    if (after) left = phraseToPattern(after[1], lang);
    if (!before && !after && p) throw new PatternError(`Couldn't understand "${p}" — try "before …", "after …", "between … and …", "at the start" or "at the end"`);
  }
  parts.push((atStart ? '#' : '') + left + '_' + right + (atEnd ? '#' : ''));
  return parts.join('');
}

/** Convert a plain-English rule to notation, or return the input unchanged. */
export function toNotation(src: string, lang: Pick<LanguageDoc, 'phonology'>): string {
  const s = src.trim();
  if (!ENGLISH_RE.test(s)) return s;
  const m = s.match(/^(.*?)\s+(becomes|become|turns into|changes to|is lost|disappears|is deleted|is dropped|is inserted|is added)\s*(.*)$/i);
  if (!m) return s;
  let [, target, verb, rest] = m;
  let repl = '';
  if (/^(become|becomes|turns into|changes to)$/i.test(verb)) {
    const rm = rest.match(/^(.+?)(?=\s+(?:before|after|between|at the|word[- ]|initially|finally|unless|except|everywhere|anywhere)\b|$)/i);
    repl = rm ? rm[1] : rest;
    rest = rest.slice(repl.length);
    repl = /^(nothing|silent|zero|∅)$/i.test(repl.trim()) ? '∅' : phraseToPattern(repl, lang);
  } else if (/inserted|added/i.test(verb)) {
    repl = phraseToPattern(target, lang);
    target = '∅';
  } else {
    repl = '∅';
  }
  const tgt = target === '∅' ? '∅' : phraseToPattern(target, lang);
  let envText = rest.trim();
  let exc = '';
  const ex = envText.match(/\b(?:unless|except(?: when)?)\s+(.+)$/i);
  if (ex) {
    exc = envPhrase(ex[1], lang);
    envText = envText.slice(0, ex.index).trim();
  }
  const env = envPhrase(envText, lang);
  return `${tgt} > ${repl}${env ? ' / ' + env : ''}${exc ? ' ! ' + exc : ''}`;
}

function parseEnv(env: string, inv: Inventory): { left: Elem[] | null; right: Elem[] | null } {
  const e = env.trim();
  if (!e) return { left: null, right: null };
  const u = e.indexOf('_');
  if (u < 0) throw new PatternError('Environment needs "_" to mark where the sound is, e.g. "_i" or "V_V"');
  if (e.indexOf('_', u + 1) >= 0) throw new PatternError('Use only one "_" per environment');
  const l = e.slice(0, u);
  const r = e.slice(u + 1);
  return {
    left: l.trim() ? parsePattern(l, inv) : null,
    right: r.trim() ? parsePattern(r, inv) : null,
  };
}

export function parseRule(src: string, lang: Pick<LanguageDoc, 'phonology'>, inv: Inventory): RuleParse {
  try {
    const notation = toNotation(src, lang);
    const m = notation.match(/^(.*?)\s*(?:>|→|->)\s*(.*)$/);
    if (!m) return { ok: false, error: 'A rule needs ">" (or "becomes"), e.g. "t > tʃ / _i"' };
    const lhs = m[1];
    let rest = m[2];
    let excText: string[] = [];
    const excIdx = rest.search(/\s*(!|\/\/)/);
    if (excIdx >= 0) {
      excText = rest.slice(excIdx).replace(/^\s*(!|\/\/)/, '').split(/\s*(?:!|\/\/)\s*/);
      rest = rest.slice(0, excIdx);
    }
    const [replText, envText = ''] = rest.split('/');
    const target = lhs.trim() === '∅' || lhs.trim() === '' ? [] : parsePattern(lhs, inv);
    const repl = replText.trim() === '∅' || replText.trim() === '' ? [] : parsePattern(replText, inv);
    if (repl.some((e) => e.k === 'opt' || e.k === 'bound')) return { ok: false, error: 'The replacement can only contain sounds and sets' };
    const env = parseEnv(envText, inv);
    if (target.length === 0 && !env.left && !env.right) return { ok: false, error: 'An insertion needs an environment, e.g. "∅ > e / #_s"' };
    const exceptions = excText.filter((t) => t.trim()).map((t) => parseEnv(t, inv));
    return { ok: true, rule: { source: src, target, repl, ...env, exceptions }, notation };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

function envMatches(left: Elem[] | null, right: Elem[] | null, segs: string[], start: number, end: number): boolean {
  if (left && matchElems(left, segs, start - 1, -1, true).length === 0) return false;
  if (right && matchElems(right, segs, end, 1, true).length === 0) return false;
  return true;
}

function buildReplacement(repl: Elem[], caps: number[]): string[] {
  const out: string[] = [];
  let setIdx = 0;
  for (const el of repl) {
    if (el.k === 'seg') out.push(el.v);
    else if (el.k === 'morph') out.push('+');
    else if (el.k === 'set') {
      const c = caps[setIdx++] ?? 0;
      const item = el.items[c % Math.max(el.items.length, 1)] ?? [];
      out.push(...item);
    }
  }
  return out;
}

/** Apply one rule left to right. Morpheme boundaries "+" may be present in segs. */
export function applyParsed(rule: ParsedRule, segs: string[]): string[] {
  let cur = [...segs];
  let i = 0;
  let guard = 0;
  while (i <= cur.length && guard++ < 10000) {
    if (rule.target.length > 0 && (i >= cur.length || cur[i] === '+') && rule.target[0].k !== 'morph') {
      i++;
      continue;
    }
    const matches = rule.target.length ? matchElems(rule.target, cur, i, 1, false) : [{ pos: i, caps: [] }];
    let applied = false;
    for (const mt of matches) {
      if (rule.target.length && mt.pos === i) continue; // empty match of an all-optional target
      if (!envMatches(rule.left, rule.right, cur, i, mt.pos)) continue;
      if (rule.exceptions.some((ex) => (ex.left || ex.right) && envMatches(ex.left, ex.right, cur, i, mt.pos))) continue;
      const rep = buildReplacement(rule.repl, mt.caps);
      cur = [...cur.slice(0, i), ...rep, ...cur.slice(mt.pos)];
      i += rep.length + (rule.target.length === 0 ? 1 : 0);
      if (rule.target.length && rep.length === 0) i = Math.max(i, 0);
      applied = true;
      break;
    }
    if (!applied) i++;
  }
  return cur;
}

export interface RuleSetResult {
  segs: string[];
  steps: HistoryStep[];
  errors: { rule: string; error: string }[];
}

const ruleCache = new Map<string, { inv: Inventory; res: RuleParse }>();

export function cachedRule(src: string, lang: Pick<LanguageDoc, 'phonology'>, inv: Inventory): RuleParse {
  const c = ruleCache.get(src);
  if (c && c.inv === inv) return c.res;
  const res = parseRule(src, lang, inv);
  if (ruleCache.size > 5000) ruleCache.clear();
  ruleCache.set(src, { inv, res });
  return res;
}

/** Split multi-line rule text into individual rules, ignoring comments (lines starting with ;). */
export function splitRules(text: string | string[]): string[] {
  const lines = Array.isArray(text) ? text : text.split('\n');
  return lines.flatMap((l) => l.split('\n')).map((l) => l.trim()).filter((l) => l && !l.startsWith(';'));
}

export function applyRules(
  rules: string[],
  segs: string[],
  lang: Pick<LanguageDoc, 'phonology'>,
  inv: Inventory,
): RuleSetResult {
  let cur = segs;
  const steps: HistoryStep[] = [];
  const errors: { rule: string; error: string }[] = [];
  for (const r of splitRules(rules)) {
    const p = cachedRule(r, lang, inv);
    if (!p.ok) {
      errors.push({ rule: r, error: p.error });
      continue;
    }
    const next = applyParsed(p.rule, cur);
    if (next.join('\u0000') !== cur.join('\u0000')) {
      steps.push({ rule: r, before: cur.join(''), after: next.join('') });
    }
    cur = next;
  }
  return { segs: cur, steps, errors };
}

/** Convenience: apply rules to an IPA string. */
export function applyRulesToString(rules: string[], ipa: string, lang: Pick<LanguageDoc, 'phonology'>, inv: Inventory): RuleSetResult {
  return applyRules(rules, segment(ipa, inv), lang, inv);
}
