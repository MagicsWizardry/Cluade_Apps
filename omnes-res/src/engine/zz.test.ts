import { it } from 'vitest';
import { liveLike } from './teleslive.fixture';
import { englishToConlang } from './index';
it('x', () => {
  const T = liveLike();
  const tense = T.grammar.categories.find((c) => c.id === 'tense')!;
  tense.values = tense.values.filter((v) => v.id !== 'pst');
  (tense.values.find((v) => v.id === 'prf') as any).english = { means: 'past' };
  for (const c of T.grammar.classes.filter((c) => c.posId === 'v')) c.slots[0].rules.push({ id: 'tp', when: { tense: ['prf'] }, op: { type: 'suffix', affix: 'non' } } as never);
  for (const e of ['The boy saw the mother.', 'The boy has seen the mother.', 'The boy had seen the mother.', 'The boy will have seen the mother.', 'The boy sees the mother.']) { const t = englishToConlang(T, e); console.log('E', e, '->', t.text, '|', t.readBack); }
});
