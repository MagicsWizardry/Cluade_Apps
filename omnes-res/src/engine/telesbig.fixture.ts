import { liveLike } from './teleslive.fixture';
import type { LanguageDoc, Word } from './types';

export const word = (id: string, lemma: string, posId: string, gloss: string, extra: Partial<Word> = {}) =>
  ({ id, lemma, posId, meanings: [{ gloss }], tags: [], overrides: {}, stems: {}, origin: { type: 'root' }, created: 0, updated: 0, ...extra }) as Word;

/** A Teles-like language with more words, plural endings, verbs that take infinitives and a pluperfect (-av-). */
export function bigTeles() {
  const L = liveLike();
  const part = L.grammar.partsOfSpeech.find((p) => p.name === 'Particle')!.id;
  L.words.push(word('leste', 'leste', part, 'nor'));
  const g = L.grammar;
  g.classes.find((c) => c.id === 'n1')!.slots.unshift({ id: 'num', name: 'number', rules: [{ id: 'pl', when: { number: ['pl'] }, op: { type: 'suffix', affix: 'es' } }] } as never);
  for (const c of g.classes.filter((c) => c.posId === 'v')) c.slots.find((s) => s.name === 'person')!.rules.unshift({ id: 'p3', when: { person: ['3'], number: ['pl'] }, op: { type: 'suffix', affix: 'nt' } } as never);
  const N = (id: string, gloss: string, gen: string, kinds: string[]) => L.words.push(word(id, id, 'n', gloss, { classId: 'n1', fixed: { gender: gen }, kinds } as never));
  N('mon', 'king', 'm', ['person']);
  N('brod', 'brother', 'm', ['person']);
  N('frond', 'friend', 'm', ['person']);
  N('leor', 'envoy', 'm', ['person']);
  N('drok', 'soldier', 'm', ['person']);
  N('vos', 'enemy', 'm', ['person']);
  N('tolar', 'city', 'f',['place']); L.words = L.words.filter((w) => w.id !== 'urb');
  N('girl', 'girl', 'f',['person']); L.words.find((w) => w.id === 'girl')!.lemma = 'tir';
  N('riv', 'river', 'f',['place']);
  N('mur', 'wall', 'n',['thing']);
  N('gorun', 'mountain', 'm', ['place']);
  N('skel', 'sword', 'm', ['thing']);
  N('nok', 'night', 'f',['time']);
  N('dop', 'door', 'f',['thing']);
  N('fub', 'fear', 'm',[]);
  N('kast', 'camp', 'n',['place']);
  N('dez', 'desire', 'm',[]);
  N('man', 'man', 'm', ['person']);
  N('bron', 'bridge', 'm', ['place']);
  const V = (id: string, gloss: string, extra: object = {}) => L.words.push(word(id, id, 'v', gloss, { classId: 'c1', valency: 'transitive', ...extra } as never));
  V('dik', 'say',{complement:{type:'accInf'}});
  V('iub', 'order',{complement:{type:'accInf'}});
  V('sav', 'know',{complement:{type:'accInf'}});
  V('ves', 'want',{complement:{type:'infinitive'}});
  V('prov', 'try',{complement:{type:'infinitive'}});
  V('tor', 'come',{valency:'intransitive'});
  V('fug', 'flee',{valency:'intransitive'});
  V('pugn', 'fight',{valency:'intransitive'});
  V('kap', 'take');
  V('ten', 'hold');
  V('lesk', 'leave');
  V('apr', 'open');
  V('rog', 'ask',{complement:{type:'question'}});
  V('sta', 'stand',{valency:'intransitive'});
  V('mor', 'love');
  V('nek', 'kill');
  V('don', 'give',{valency:'ditransitive'});
  V('hab', 'have');
  V('led', 'lead');
  V('firm', 'strengthen');
  V('mis', 'send');
  V('viv', 'live',{valency:'intransitive'});
  L.words = L.words.filter((w) => !(w.id === 'ven' || w.id === 'kerp'));
  const post = (id: string, gloss: string, c: string) => L.words.push({ ...word(id, id, 'post', gloss), meanings: [{ gloss, governs: { case: c } }] } as never);
  post('fad', 'before', 'acc');
  post('tes', 'under', 'ins');
  post('tru', 'through', 'acc');
  post('ov', 'over', 'acc');
  post('stu', 'to', 'acc');
  L.words.push(word('kand', 'kand', 'conj', 'when'), word('yosir', 'yosir', 'conj', 'because'), word('fer', 'fer', 'conj', 'but'), word('pur', 'pur', 'conj', 'so that'), { ...word('ada', 'alt', 'a', 'tall'), classId: 'adj1' } as never, { ...word('mag', 'mag', 'a', 'great'), classId: 'adj1' } as never);
  g.syntax!.connectorWordIds!.push('leste', 'kand', 'yosir', 'fer', 'pur');
  const tn = g.categories.find((c) => c.id === 'tense')!; tn.values.push({ id: 'plup', name: 'Pluperfect', abbr: 'PLUP' } as never);
  for (const c of g.classes.filter((c) => c.posId === 'v')) for (const sl of c.slots) for (const r of [...sl.rules]) if ((r as any).when?.tense?.includes('impf')) { const n = JSON.parse(JSON.stringify(r)); n.id += 'pl'; n.when.tense = ['plup']; if (n.op.affix) n.op.affix = n.op.affix.replace('b', 'v'); sl.rules.unshift(n); }
  return L;
}
