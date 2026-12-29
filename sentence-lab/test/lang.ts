/** A made-up language for the tests: the old engine's fixture, with the everyday words the sentences here need. */
import { bigTeles, word } from '../../omnes-res/src/engine/telesbig.fixture';
import type { LanguageDoc } from '../src/engine';

export function madeUp(change: (l: LanguageDoc) => void = () => {}): LanguageDoc {
  const T = bigTeles();
  const pos = (re: RegExp) => T.grammar.partsOfSpeech.find((p) => re.test(p.name))!.id;
  const v = (l: string, gloss: string, more: object = {}) => word(l, l, 'v', gloss, { classId: 'c1', valency: 'intransitive', ...more } as never);
  const a = (l: string, gloss: string) => word(l, l, 'a', gloss, { classId: 'adj1' } as never);
  const n = (l: string, gloss: string) => word(l, l, 'n', gloss, { classId: 'n1', fixed: { gender: 'm' } } as never);
  const adv = (l: string, gloss: string) => word(l, l, pos(/^Adverb$/), gloss);
  const post = (l: string, gloss: string) => ({ ...T.words.find((w) => w.lemma === 'tes')!, id: l, lemma: l, meanings: [{ ...T.words.find((w) => w.lemma === 'tes')!.meanings[0], gloss }] });
  const conj = (l: string, gloss: string) => { const id = T.words.find((w) => w.lemma === 'kand')!.posId; T.grammar.syntax!.connectorWordIds!.push(l); return word(l, l, id, gloss); };
  T.words.find((w) => w.lemma === 'kak')!.valency = 'transitive';
  T.words.push(
    a('surr', 'sure'), a('kald', 'cold'), a('povr', 'poor'), a('mult', 'many'), a('omni', 'all'), a('prim', 'first'), a('hapi', 'happy'),
    v('gon', 'go'), v('fal', 'fall'), v('fin', 'find', { valency: 'transitive' }), v('sken', 'help', { valency: 'transitive', complement: { type: 'infinitive' } }),
    n('dag', 'day'), n('zan', 'forest'),
    adv('dar', 'there'), adv('ini', 'in'), adv('kosto', 'quickly'), adv('mol', 'well'),
    post('hint', 'behind'), post('afta', 'after'),
    conj('dum', 'as'), conj('whil', 'while'),
  );
  change(T);
  return T;
}
