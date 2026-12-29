/** What the new way has to say about how the old engine words a reading in English. */
import { primaryGloss, sentenceContext, type CheckResult, type LanguageDoc } from '../engine';
import { isNumber } from '../numbers';

/** "The twenty-two houses are good", not "The houses are twenty-two and good": how many goes with the noun, where something else is said of it. */
function numbersDescribe(lang: LanguageDoc, r: CheckResult, adjective: number, noun: number): boolean {
  const { byId } = sentenceContext(lang);
  const counts = (i: number) => { const w = byId.get(r.tokens[i].wordId ?? ''); return !!w && isNumber(primaryGloss(w).trim()); };
  // ("two and good": both are said of it)
  if (r.links.some((l) => l.type === 'and' && (l.from === adjective || l.to === adjective)) || [adjective - 1, adjective + 1].some((i) => r.tokens[i]?.role === 'joiner')) return false;
  return counts(adjective) && r.links.some((l) => l.from !== adjective && l.to === noun && l.type === 'modifier' && r.tokens[l.from].kind === 'adjective' && !counts(l.from));
}

export const WORDING = { describes: numbersDescribe, counts: isNumber };
