import { describe, it, expect } from 'vitest';
import { bigTeles, word } from './telesbig.fixture';
import { latinCases } from './reallangs.fixture';
import {
  buildPassage, checkPassage, checkSentence, englishSenses, englishToConlang, glossText, leftOutWords, readingLabel, renderEnglish, sentenceContext, sentenceSpans, settleWithEnglish,
} from './index';
import type { LanguageDoc } from './types';

/** The Teles-like language with a few more little words. */
const make = (change?: (L: LanguageDoc) => void): LanguageDoc => {
  const L = bigTeles();
  const g = L.grammar;
  const adv = g.partsOfSpeech.find((p) => p.name === 'Adverb')!.id;
  const part = g.partsOfSpeech.find((p) => p.name === 'Particle')!.id;
  for (const [l, x] of [['tum', 'then'], ['etim', 'also'], ['sempr', 'always'], ['jam', 'already']]) L.words.push(word(l, l, adv, x));
  for (const [l, x] of [['omn', 'every'], ['nul', 'no'], ['som', 'some'], ['prom', 'ready'], ['un', 'one']]) L.words.push(word(l, l, 'a', x, { classId: 'adj1' }));
  L.words.push(
    word('fakt', 'fak', 'v', 'do', { classId: 'c1', valency: 'transitive' }),
    word('fit', 'fij', 'v', 'become', { classId: 'c1', valency: 'intransitive' }),
    word('mak', 'mak', 'v', 'make', { classId: 'c1', valency: 'transitive' }),
    word('vost', 'vost', 'v', 'need', { classId: 'c1', complement: { type: 'infinitive' } }),
    word('duk', 'duk', 'n', 'gift', { classId: 'n1', fixed: { gender: 'm' }, kinds: ['thing'] }),
    word('sik', 'sik', part, 'yes'),
    word('qua', 'qua', 'conj', 'like'),
  );
  change?.(L);
  return L;
};
const T = make();
const La = latinCases();
const read = (s: string, L: LanguageDoc = T) => renderEnglish(L, checkSentence(L, s));
const problems = (s: string, L: LanguageDoc = T) => checkSentence(L, s).issues.filter((i) => i.severity !== 'note').map((i) => i.message);
/** Reads as given, with nothing marked. */
const reads = (s: string, english: string, L: LanguageDoc = T) => expect([read(s, L), problems(s, L)]).toEqual([english, []]);
/** Sentences one after another. */
const text = (s: string) => checkPassage(T, s, '').map((p) => p.rendered).join(' ');
/** Built as given, nothing missing, and read back as typed (or as given). */
const both = (english: string, conlang: string, back = english, L: LanguageDoc = T) => {
  const r = englishToConlang(L, english);
  expect([r.text, r.readBack, r.missing]).toEqual([conlang, back, []]);
};
const value = (L: LanguageDoc, abbr: string) => L.grammar.categories.flatMap((c) => c.values).find((v) => v.abbr === abbr)!;
/** each meaning a word can be picked to have, and the sentence read with it */
const menu = (s: string, i: number, L: LanguageDoc = T) => englishSenses(L, checkSentence(L, s), i).map((x) => renderEnglish(L, checkSentence(L, s, { [-(i + 1)]: x.pick })));

describe('1.18.0', () => {
  it('1. a case or tense with several meanings: the first unless something shows another', () => {
    const L = make((l) => {
      value(l, 'DAT').english = { prep: 'to; for' };
      value(l, 'PRS').english = { means: 'present', also: ['progressive'] };
      value(l, 'IMPF').english = { means: 'imperfect', also: ['habitual'] };
    });
    // every meaning builds the same form
    for (const e of ['The boy sings to the girl.', 'The boy sings for the girl.']) expect(englishToConlang(L, e).text).toBe('Kor tird kakt.');
    for (const e of ['The boy runs.', 'The boy is running.']) expect(englishToConlang(L, e).text).toBe('Kor gert.');
    for (const e of ['The boy was running.', 'The boy used to run.']) expect(englishToConlang(L, e).text).toBe('Kor gerabt.');
    // read back as typed, the first one on its own, the others to pick
    both('The boy sings for the girl.', 'Kor tird kakt.', undefined, L);
    both('The boy used to run.', 'Kor gerabt.', undefined, L);
    reads('Kor tird kakt.', 'The boy sings to the girl.', L);
    expect(menu('Kor tird kakt.', 1, L)).toEqual(['The boy sings to the girl.', 'The boy sings for the girl.']);
    expect(menu('Kor gerabt.', 1, L)).toEqual(['The boy was running.', 'The boy used to run.']);
    // the English beside the sentence settles it
    expect(checkPassage(L, 'Kor tird kakt.', 'The boy sings for the girl.')[0].rendered).toBe('The boy sings for the girl.');
  });

  it('2. speech with more than one sentence inside the marks', { timeout: 60000 }, () => {
    for (const [e, c, alone] of [
      ['“Do you see me? The girl comes,” the boy said.', '“Es es pu? Tir tort,” kor dikat.'],
      ['“Do you see it? The girl comes,” the boy said.', '“Es es pu? Tir tort,” kor dikat.', 'me'],
      ["'Do you see me? The girl comes,' the boy said.", "'Es es pu? Tir tort,' kor dikat."],
      ['‘I run,’ the boy says, ‘and the girl sings.’', '‘E gero,’ kor dikt, ‘ato tir kakt.’'],
      ['The boy said, “I run. The girl sings.”', 'Kor dikat, “E gero. Tir kakt.”'],
      ['“Yes,” the boy said.', '“Sik,” kor dikat.'],
    ]) {
      both(e, c);
      expect(sentenceSpans(c)).toHaveLength(1);
      expect(text(c)).toBe(alone ? e.replace(' it?', ` ${alone}?`) : e);
    }
    expect(buildPassage(T, '“Do you see me? The girl comes,” the boy said. The king runs.').map((x) => x.built.text)).toEqual(['“Es es pu? Tir tort,” kor dikat.', 'Mon gert.']);
    // a quotation with nobody telling it keeps a sentence for each of its own
    expect(sentenceSpans('“E gero. Tir kakt.” Mon gert.')).toHaveLength(3);
    // no word for it: said to be missing
    expect(englishToConlang(T, '“Of course,” the boy said.').missing).toEqual(['of course']);
  });

  it('3. the reading that uses every word, and "es"', () => {
    reads('E es puo.', 'I see you.');
    reads('Kor tirm gerre vest.', 'The boy wants the girl to run.');
    reads('Kor bono rire vest.', 'The boy wants to be good.');
    // a neuter thing just before: "it"; somebody spoken to: "you", whatever came before
    expect(text('Mon domm lart. E es puo.')).toBe('The king praises the house. I see you.');
    expect(text('Mon domm lart. Ger! E es puo.')).toContain('I see you.');
  });

  it('4. no noun, or no full verb', () => {
    reads('Bona kakt.', 'The good woman sings.');
    reads('Omno bono rit.', 'Everyone is good.');
    both('Everything is good.', 'Omns bons rint.');
    both('No one sings.', 'Nulo kakt.');
    both('Who comes is good.', 'Wero tort, bono rit.', 'He who comes is good.');
    both('To sing is good.', 'Kakre bon rit.');
    both('To praise the girl is good.', 'Tirm larre bon rit.');
    both('A good house.', 'Dom bona.', 'The good house.');
    expect(englishToConlang(T, 'An old house.')).toMatchObject({ text: 'Dom.', missing: ['old'] });
    both('The boy did not.', 'Kor fakat le.', 'The boy did not do.');
    both('To the house.', 'Domm stu.');
    // a noun with no word isn't "the good man", and "that" with a verb is the relative word
    expect(englishToConlang(T, 'The good zorp sees the boy.').readBack).not.toContain('good man');
    both('The boy that runs sees the girl.', 'Kor, wero gert, tirm put.', 'The boy who runs sees the girl.');
    // a short answer is no mistake; two nouns with no verb still are
    for (const s of ['Kor le.', 'Domm stu.', 'Dom bona.', 'Sik.']) expect(problems(s)).toEqual([]);
    expect(problems('Kor tirm.').join()).toContain('No verb');
  });

  it("5. the dictionary's own then, also, every, no, some, like, must", () => {
    both('The boy then ran.', 'Kor tum gerat.');
    both('The boy also sees the girl.', 'Kor tirm etim put.');
    both('Every girl sings.', 'Tir omna kakt.');
    both('No girl sings.', 'Tir nula kakt.');
    both('Some girls sing.', 'Tires somas kaknt.');
    both('The boy did it.', 'Kor es fakat.');
    both('The boy runs like a king.', 'Kor mon qua gert.', 'The boy runs like the king.');
    both('The boy runs towards the house.', 'Kor domm stu gert.', 'The boy runs to the house.');
    both('The boy asks whether the girl sings.', 'Kor rogt, sid tir kakt.', 'The boy asks if the girl sings.');
    // "need" with an infinitive is "must" where the language has no word for it, and "should" in the form for "would"
    both('The boy must run.', 'Kor gerre vostt.');
    both('The boy should run.', 'Kor gerre vostabit.');
    expect(menu('Kor gerre vostt.', 2)).toEqual(['The boy must run.', 'The boy needs to run.']);
    expect(read('Kor gerre vostt.', make((l) => void l.words.push(word('deb', 'deb', 'v', 'must', { classId: 'c1', complement: { type: 'infinitive' } }))))).toBe('The boy needs to run.');
  });

  it('6. more on a noun or an adjective', () => {
    both('The boy is good and tall.', 'Kor bono ato alto rit.');
    both('The good and tall boy runs.', 'Kor bono ato alto gert.');
    both('The boy became good.', 'Kor bono fiyat.');
    both('The king makes the boy good.', 'Mon korm bonom makt.');
    both('The man, a king, runs.', 'Man, mon, gert.');
    both('The house wall is good.', 'Mur domp bon rit.', 'The wall of the house is good.');
    both('One of the boys runs.', 'Uno koresp gert.');
    both('The house the boy saw is good.', 'Dom, werusu kor puat, bona rit.', 'The house which the boy saw is good.');
    both('The boy has a gift to see.', 'Kor dukm puandom habt.');
    both('The boy is ready to run.', 'Kor gerre promo rit.');
    both('The boy stands under her.', 'Kor asins tes stat.');
    reads('Rex bonus venit.', 'The good king comes.', La);
    // the same words for both: "sings in the house" unless it's picked, or the English beside it says so
    both('The girl in the house sings.', 'Tir domeb kakt.');
    reads('Tir domeb kakt.', 'The girl sings in the house.');
    expect(menu('Tir domeb kakt.', 1)).toEqual(['The girl sings in the house.', 'The girl in the house sings.']);
    const c = settleWithEnglish(T, 'Tir domeb kakt.', 'The girl in the house sings.');
    expect(renderEnglish(T, checkSentence(T, 'Tir domeb kakt.', c))).toBe('The girl in the house sings.');
  });

  it('7. question words inside a sentence, and comparing', () => {
    both('The boy says what he saw.', 'Kor openusae is puat dikt.');
    both('What the girl has is good.', 'Werusae tir habt, bon rit.');
    both('The boy knows who the king is.', 'Kor openo mon rit savt.');
    both('The girl is better than him.', 'Tir bonashi is kwam rit.');
    both('The girl is as good as him.', 'Tir is qua bona rit.', 'The girl is as good as him.');
  });

  it('7. adverbs made from adjectives by an ending', () => {
    const L = make((l) => void (l.grammar.partsOfSpeech.find((p) => p.id === 'a')!.adverbs = { op: { type: 'suffix', affix: 'em' } }));
    both('The boy sings well.', 'Kor bonem kakt.', undefined, L);
    both('The boy sings better than the girl.', 'Kor bonemshi tir kwam kakt.', undefined, L);
    both('The boy is better than the girl.', 'Kor bonoshi tir kwam rit.', undefined, L);
    expect(glossText(L, 'bonem')[0].readings.map((r) => readingLabel(L, r))).toEqual(['ADV']);
    // without the setting there are none
    expect(sentenceContext(T).adverbs).toEqual([]);
    expect(englishToConlang(T, 'The boy sings well.').missing).toEqual(['well']);
  });

  it('8. words the English says nothing of are listed', () => {
    const left = (s: string) => checkPassage(T, s, '')[0].leftOut;
    for (const s of ['Kor tirm put.', 'Tir omna kakt.', 'Kor gerre vostt.', 'Kor le.', 'Omno kakt.', 'Kor openusae is puat dikt.', 'Uno koresp gert.']) expect([s, left(s)]).toEqual([s, []]);
    const r = checkSentence(T, 'Kor tirm put.');
    expect(leftOutWords(T, r, 'The boy sees.').map((i) => r.tokens[i].text)).toEqual(['tirm']);
    expect(checkSentence(T, 'Kor tirm put.').issues).toEqual([]);
  });

  it('10. a verb left out is not borrowed from an "if" clause', () => {
    expect(read('Tum mon, sid kor tort, tir kakt le.')).not.toContain('sings');
    expect(read('Tum mon, sid kor tort, tir kakt le.')).toContain('the girl does not sing');
  });

  it('11, 12. sentence by sentence, places joined by "and", and "but when"', () => {
    expect(text('Mon domm put. Kor gert.')).toBe('The king sees the house. The boy runs.');
    both('The boy runs to the house and to the river.', 'Kor domm stu ato rivm stu gert.');
    both('The boy stands in the house and under the wall.', 'Kor domeb ato mure tes stat.');
    reads('Fer kand mon tort, e gero.', 'But when the king comes, I run.');
  });

  it('from the first test: passive after a helper, "es" twice, the narration of a question, small words', { timeout: 60000 }, () => {
    const L = make((L) => {
      const g = L.grammar;
      const part = g.partsOfSpeech.find((p) => p.name === 'Particle')!.id;
      const conj = L.words.find((w) => w.lemma === 'sid')!.posId;
      const thru = L.words.find((w) => w.lemma === 'tru')!;
      const extra = [word('leik', 'leik', part, 'no one'), word('jo', 'jo', part, '(question)'), word('esand', 'es', conj, 'and'), word('dot', 'dot', conj, 'for')];
      L.words.push(...extra, { ...thru, id: 'thru2', lemma: 'rire', meanings: [{ ...thru.meanings[0], gloss: 'through' }] });
      g.syntax!.connectorWordIds?.push('esand', 'dot');
      g.syntax!.question = { particleWordId: 'jo', position: 'end' };
      value(L, 'LOC').english = { prep: 'in; at' };
    });
    const b = (e: string, c: string, back = e) => both(e, c, back, L);
    b('The girl must be praised.', 'Tir larreur vostt.');
    b('The girl should be praised.', 'Tir larreur vostabit.');
    b('The girl can be seen.', 'Tir pureur tart.');
    b('The girl wants to be praised.', 'Tir larreur vest.');
    b('The king wants the boy to be praised.', 'Mon korm larreur vest.');
    b('The king ordered the boy to be praised.', 'Mon korm larreur iubat.');
    b('The boy has to run.', 'Kor gerre vostt.', 'The boy must run.');
    b('The boy had to run.', 'Kor gerre vostat.');
    b('The book has to be read.', 'Lib legendo rit.');
    b('The boy should not run.', 'Kor gerre vostabit le.');
    b('You see me.', 'Es es pu.');
    b('You see it.', 'Es es pu.');
    reads('Es es pu.', 'You see me.', L);
    reads('“Es ger jo?” kor dikat.', '“Do you run?” the boy said.', L);
    reads('Es ger jo?', 'Do you run?', L);
    reads('Sid es ger, tir kakt.', 'If you run, the girl sings.', L);
    reads('As domm mort, dot es bon rit.', 'She loves the house, for it is good.', L);
    reads('Kor rivm rire ato domm rire gert.', 'The boy runs through the river and through the house.', L);
    b('“I see the girl,” said the king.', '“E tirm puo,” mon dikat.', '“I see the girl,” the king said.');
    b('The boy ran, seeing the girl.', 'Tirm anpuo, kor gerat.', 'Seeing the girl, the boy ran.');
    b('The girl stands at the house.', 'Tir domeb stat.');
    expect(renderEnglish(L, checkSentence(L, 'Tir domeb stat.', settleWithEnglish(L, 'Tir domeb stat.', 'The girl stands at the house.')))).toBe('The girl stands at the house.');
    b('No one runs.', 'Leik gert.');
    b('I see no one.', 'E leik puo.');
    b('The boy knows what the girl has.', 'Kor openusae tir habt savt.');
    b('The boy knows what he has.', 'Kor openusae is habt savt.');
    b('But when the girl came, the boy ran.', 'Fer kand tir torat, kor gerat.');
    b('And when the girl came, the boy ran.', 'Ato kand tir torat, kor gerat.');
  });
});
