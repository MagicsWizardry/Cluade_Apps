import { it } from 'vitest';
import { liveLike } from './teleslive.fixture';
import { checkSentence } from './index';
it('x', () => {
  const L = liveLike();
  L.grammar.categories.find((c) => c.id === 'case')!.values.push({ id: 'voc', name: 'Vocative', abbr: 'VOC' } as never);
  L.grammar.classes.find((c) => c.id === 'n1')!.slots[0].rules.push({ id: 'voc', when: { case: ['voc'] }, op: { type: 'suffix', affix: 'ul' } } as never);
  for (const s of ['mater, kor gert.', 'materul, kor gert.', 'kor gert.']) console.log('I', s, JSON.stringify(checkSentence(L, s).issues.map((i) => [i.severity, i.message, i.suggestion])));
});
