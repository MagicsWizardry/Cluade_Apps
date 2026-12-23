import { it } from 'vitest';
import { fixture } from './teles.fixture';
import { checkSentence, inflect, spell, lemmaContext, renderEnglish, englishToConlang, resolveSyntax } from './index';
it('x', () => {
  const L = fixture();
  const ctx = lemmaContext(L);
  const f = (id: string, b: Record<string, string>) => spell(inflect(L, ctx.byId.get(id)!, b, ctx).ipa, L.orthography);
  console.log('nouns:', resolveSyntax(L).posMap.noun);
  console.log('pron', ['1', '2', '3'].map((p) => f('ppro_es', { person: p, case: 'nom', number: 'sg', gender: 'm' }) + '/' + f('ppro_es', { person: p, case: 'acc', number: 'sg', gender: 'm' })));
  console.log('sid:', f('si', { case: 'dat', number: 'sg' }), 'cmp:', f('bon', { case: 'nom', number: 'sg', gender: 'm', deg: 'cmp' }), 'pu 3sg', f('pu', { mood: 'ind', voice: 'act', tense: 'prs', person: '3', number: 'sg' }), f('pu', { mood: 'ind', voice: 'act', tense: 'prs', person: '1', number: 'sg' }));
  for (const s of ['e esd puo.', 'e es puo.', 'kor esd put.', 'kor sid materm lart.', 'sid kor lart, mater lart.', 'kor bonoshi mater kwam est.']) {
    const r = checkSentence(L, s);
    console.log(s, '|', r.gloss, '|', r.issues.map((i) => i.message), '|', JSON.stringify(r.ambiguities.map((a) => a.options.length)), '=>', renderEnglish(L, r));
  }
  for (const e of ['The boy sees me.', 'I see the boy.', 'The boy sees her.', 'The boy sees us.', 'The boy is better than the mother.']) console.log(e, '->', JSON.stringify(englishToConlang(L, e)));
});
