import { describe, expect, it } from 'vitest';
import { buildClauseOld, type ClauseSpec, type LanguageDoc } from '../src/engine';
import { BUILT_OLD, buildNew, buildWith, FELL_BACK, right, buildBoth } from '../src/english/choose';
import { englishFrom } from '../src/english/load-node';
import type { English } from '../src/english/model';
import { grammarOf } from '../src/grammar/rules';
import { buildClause } from '../src/grammar/from-spec';
import { madeUp } from './lang';

const english = englishFrom(new URL('../model', import.meta.url).pathname);
const T = madeUp();
const says = (s: string, l: LanguageDoc = T) => { const b = buildWith({ reader: 'new', builder: 'new' }, l, s, english); return [b.text, b.missing]; };
const withSettings = (change: (s: NonNullable<LanguageDoc['grammar']['syntax']>) => void) => madeUp((l) => change(l.grammar.syntax!));

describe('the rules, made from the settings', () => {
  it('has one for each thing a word can be to another, with its form and side', () => {
    const g = grammarOf(T);
    expect(g.rule('object')!.mark).toEqual(T.grammar.syntax!.roleMarking.object);
    expect([g.rule('describes')!.agrees, g.rule('describes')!.side]).toEqual([true, T.grammar.syntax!.adjective]);
    expect(g.placeWord('under')?.by?.word ?? g.placeWord('to')?.by?.word).toBeTruthy();
  });
  it('is made anew when the settings change', () => {
    const L = madeUp();
    expect(says('The boy sees the girl.', L)[0]).toBe('Kor tirm put.');
    L.grammar.syntax!.wordOrder = 'VSO';
    expect(says('The boy sees the girl.', L)[0]).toBe('Put kor tirm.');
  });
});

describe('buildClause: the same input and answer as the old one', () => {
  const id = (lemma: string, l = T) => l.words.find((w) => w.lemma === lemma)!.id;
  const good = T.words.find((w) => w.meanings.some((m) => m.gloss === 'good'))!.id;
  const specs: ClauseSpec[] = [
    { verb: { wordId: id('pu') }, subject: { wordId: id('kor') }, object: { wordId: id('mon'), modifiers: [{ wordId: good }] } },
    { verb: { wordId: id('pu') }, subject: { wordId: id('kor'), and: [{ wordId: id('mon') }] }, object: { wordId: id('dom'), possessor: { wordId: id('mon') } }, negative: true },
    { verb: { wordId: id('ger') }, subject: { wordId: id('mon'), beside: { wordId: id('kor') } }, adverbs: [{ wordId: id('kosto') }], mood: 'question' },
    { verb: { wordId: id('pu') }, subject: { wordId: id('mon') }, object: { wordId: id('dom') }, mood: 'command' },
  ];
  for (const order of ['SOV', 'SVO', 'VSO', 'OVS'] as const) it(order, () => {
    for (const s of specs) {
      const old = buildClauseOld(T, { ...s, order });
      // (the old one leaves a comma before the end mark: "kor,?")
      expect(buildClause(T, { ...s, order })).toEqual({ ...old, text: old.text.replace(/,([.!?])$/, '$1') });
    }
  });
});

describe('what the old builder left out', () => {
  it('a phrase beside a clause with a verb', () => expect(says('The boy ran, and a king.')[0]).toMatch(/^Kor .*mon/));
  it('who is called, wherever it is', () => expect(says('And you, boy, run!')).toEqual(['Ato es, kor, ger!', []]));
  it('whose, for a noun beside another', () => expect(says('The good king, his father, ran.')).toEqual(['Mon bono, pater isp, gerat.', []]));
  it('an absolute phrase that comes last, and who did it', () => expect(says('The boy ran after the city had been taken by the king.')).toEqual(['Tolare mone kapandae, kor gerat.', []]));
  it('what is said of a subject named before agrees with it', () => expect(says('The girl ran and is good.')[0]).toBe('Tir gerat, ato bona rit.'));
  it('a verb left out after "but"', () => expect(says('The boy runs and the girl must not.')).toEqual(['Kor gert, ato tir le.', ['must']]));
});

describe('places', () => {
  it('a relative clause is part of its noun, whatever the word order', () => {
    expect(says('The boy sees the king the girl loves and runs.')[0]).toBe('Kor monm, werus tir mort ato gert, put.');
    expect(says('He who sings is good.', withSettings((s) => { s.wordOrder = 'VSO'; }))[0]).toBe('Rit bono, wero kakt.');
  });
  it('a clause for a subject stands before the verb where that comes second', () => expect(says('He who sings is good.', withSettings((s) => { s.verbSecond = true; }))[0]).toBe('Wero kakt, rit bono.'));
  it('a small word goes with its question word', () => expect(says('To whom did the boy give the sword?', withSettings((s) => { s.wordOrder = 'SVO'; s.adposition = 'pre'; }))[0]).toMatch(/^Stu openus /));
  it('one word joins a whole list', () => expect(says('Neither the boy, the mother nor the father runs.')[0]).toBe('Leste kor leste mater leste pater gert.'));
});

describe('nothing disappears without a word', () => {
  it('what has no word is listed', () => {
    expect(says('As he ran, he sang.', madeUp((l) => { l.words = l.words.filter((w) => w.lemma !== 'dum' && w.lemma !== 'kand' && w.lemma !== 'whil'); }))[1]).toContain('as');
    // (and what is only asked isn't told as if it were so)
    expect(says('The boy knows why the girl ran.', madeUp((l) => { l.words = l.words.filter((w) => !w.meanings.some((m) => /know/.test(m.gloss))); }))).toEqual(['', ['knows']]);
  });
  it('the reading faults of the first count', () => {
    const list: [string, string, string[]][] = [
      ['The boy looked good.', 'Kor bono lookat.', []], ['Thank you two.', 'E esn thko.', ['two']], ['As soon as the boy ran, the girl sang.', 'Kand kor gerat, tir kakat.', ['as soon as']],
      ['Singing, the boy ran.', 'Ankako, kor gerat.', []], ['Never has the boy run.', 'Kor saep gert.', ['has']], ['The boy is good and sings.', 'Kor bono rit, ato kakt.', []],
      ['The girl would run to the house and sing.', 'Tir domm stu gerabit, ato kakabit.', []], ['The king, said the boy, comes.', 'Mon tort, kor dikat.', []], ['For the king is good.', 'Mon bono rit.', ['for']],
    ];
    const L = madeUp((l) => { const v = l.words.find((w) => w.lemma === 'gon')!; const look = structuredClone(v), thank = structuredClone(l.words.find((w) => w.lemma === 'fin')!); l.words.push({ ...look, id: 'look', lemma: 'look', meanings: [{ ...look.meanings[0], gloss: 'look' }] }, { ...thank, id: 'thk', lemma: 'thk', meanings: [{ ...thank.meanings[0], gloss: 'thank' }] }); });
    for (const [s, text, missing] of list) expect([s, ...says(s, L)]).toEqual([s, text, missing]);
  });
  it('the faults of the second count', () => {
    const L = madeUp((l) => {
      const like = (of: string, id: string, gloss: string, more: object = {}) => { const w = structuredClone(l.words.find((x) => x.lemma === of)!); l.words.push({ ...w, id, lemma: id, meanings: [{ ...w.meanings[0], gloss }], ...more }); };
      like('gon', 'bek', 'become'); like('gon', 'stan', 'stand'); like('gon', 'serv', 'serve'); like('gon', 'luk', 'look');
      like('kosto', 'solo', 'only'); like('zan', 'dono', 'gift'); like('zan', 'livur', 'river'); like('zan', 'nihil', 'nothing');
      like('surr', 'duo', 'two'); like('surr', 'tim', 'afraid'); like('hint', 'sin', 'without'); like('fin', 'mostr', 'show'); like('fin', 'laud', 'praise');
    });
    const list: [string, string, string[]][] = [
      ['The boy saw a house to his left.', 'Kor domm puat.', ['left']],
      ['This was but a gift.', 'Eroae solo dono riet.', []],
      ['The boy had no sword to serve as his gift.', 'Kor skelm dono isp dum servre habat le.', []],
      ['Singing for the first time, the boy fell.', 'Ankako, kor falat.', ['time', 'first']],
      ['The king praised you two.', 'Mon esn duoom larat.', []],
      ['The boy became nothing more than a good king.', 'Kor nihil multoshi mon bono kwam bekat.', []],
      ['The boy ran without the girl and the river went cold.', 'Kor tire sin gerat, ato riv kalda gonat.', []],
      ['The gift the girl had shown him was good.', 'Dono, werus tir isdat mostravt, bono riet.', []],
      ['Behind the house stood the king.', 'Mon dome hint staat.', []],
      ['Behind him stood a king.', 'Mon isins hint staat.', []],
      ['The king was both afraid and good.', 'Mon ato timo ato bono riet.', []],
      ['The boy ran as quickly as he could.', 'Kor kosto gerat, dum is gerre tarat.', []],
      ['This day the boy ran.', 'Kor dagm erus gerat.', []],
      ['The girls ran, one after another.', 'Tires gerant.', ['one', 'after', 'another']],
      ['The boy looked good.', 'Kor bono lukat.', []],
      ['The boy was good, his house cold.', 'Kor bono riet, dom isp kalda.', []],
      ['The boy sat, singing and helping the girl.', 'Ankako ato tirm anskeno, kor.', ['sat']],
      ['The boy saw a man singing when the girl ran.', 'Kor manm ankakom puat, kand tir gerat.', []],
      ['The girl, singing when the boy ran, fell.', 'Ankaka, kand kor gerat, tir falat.', []],
      ['The boy ran after singing and helping the girl.', 'Kor kakande afta ato tirm skenande afta gerat.', []],
    ];
    for (const [s, text, missing] of list) expect([s, ...says(s, L)]).toEqual([s, text, missing]);
  });
  it('the faults of the third count', () => {
    const L = madeUp((l) => { const w = structuredClone(l.words.find((x) => x.lemma === 'fin')!); for (const [id, gloss] of [['antin', 'think'], ['ves', 'want'], ['wait', 'wait']]) if (!l.words.some((x) => x.meanings.some((m) => m.gloss === gloss || m.gloss === `to ${gloss}`))) l.words.push({ ...structuredClone(w), id, lemma: id, meanings: [{ ...w.meanings[0], gloss }] }); });
    const list: [string, string, string[]][] = [
      // a place for small words, and for what an -ing word has with it
      ['The girl came first.', 'Tir prima torat.', []],
      ['The boy ran more.', 'Kor gerat.', ['more']],
      ['The girl ran, thinking that the king was cold.', 'Anantina, mon kaldo riet, tir gerat.', []],
      ['The king ran, wanting to see the girl.', 'Tirm pure anveso, mon gerat.', []],
      ['The boy saw a man wanting to see the girl.', 'Kor manm tirm pure anvesom puat.', []],
      ['The boy ran, being cold.', 'Kaldo enrio, kor gerat.', []],
      // no main verb
      ['Not in the house.', 'Domeb le.', []],
      ['Why not the king?', '', ['why']],
      // what isn't so
      ['The boy has a house, not a king.', 'Kor domm habt, monm habt le.', []],
      ['The boy, not the girl, ran.', 'Kor gerat, tir gerat le.', []],
      ['The boy was cold, not good.', 'Kor kaldo riet, bono riet le.', []],
      ['The boy ran to the house, not to the king.', 'Kor domm stu gerat, mond gerat le.', []],
      ['The girl did not run, nor did the boy.', 'Tir gerat le, leste kor gerat.', []],
      // "for … to", "able to"
      ['The boy waited for the king to run.', 'Kor monm gerre waitat.', []],
      ['It is good for the king to run.', 'Monm gerre bon rit.', []],
      ['The girl wants to be able to run.', 'Tir gerre tarre vest.', []],
      ['The girl was good and a cold king.', 'Tir bona riet, ato mon kaldo riet.', []],
      // no place: listed
      ['The boy whom the girl said she loved ran.', 'Kor, werus as morat, gerat.', ['the', 'girl', 'said']],
      ['The boy spoke as though he were the king.', 'Kor lokatur, sid is mon riabit.', ['as though']],
      ['The boy ran, not without the king.', 'Kor gerat.', ['without the king', 'not']],
      ["The boy is cold, isn't he?", 'Kor kaldo rit, is rit le?', []],
      ['The boy sang, not for the king but for the girl.', 'Kor le mond fer tird kakat.', []],
      ['The boy sang, not to the king but to the girl.', 'Kor le mond fer tird kakat.', []],
      ['The girl was not seen, not by the king.', 'Tir puatur le, mone puatur le.', []],
      ['The boy saw a man as good as the house of the king.', 'Kor manm bonom dom monp dum puat.', []],
    ];
    for (const [s, text, missing] of list) expect.soft([s, ...says(s, L)]).toEqual([s, text, missing]);
  });
});

describe('a describing word after other verbs', () => {
  const verbs = (linking?: 'none') => madeUp((l) => {
    const go = l.words.find((w) => w.lemma === 'gon')!, praise = l.words.find((w) => w.lemma === 'fin')!;
    for (const [of, id, gloss] of [[go, 'luk', 'look'], [praise, 'pus', 'push'], [praise, 'pint', 'paint'], [go, 'son', 'sound']] as const) l.words.push({ ...structuredClone(of), id, lemma: id, meanings: [{ ...of.meanings[0], gloss }], ...(linking ? { linking } : {}) });
  });
  it('is said of the subject or the object', () => {
    const list: [string, string, string[]][] = [
      ['The boy looked good.', 'Kor bono lukat.', []], ['The girl who looked good sang.', 'Tir, werou bona lukat, kakat.', []],
      ['The boy pushed the house cold.', 'Kor domm kaldam pusat.', []], ['The house was painted cold.', 'Dom kalda pintatur.', []], ['The house sounded cold.', 'Dom kalda sonat.', []],
      // any other verb
      ['The boy praised the king good.', 'Kor monm larat.', ['good']],
    ];
    for (const [s, text, missing] of list) expect.soft([s, ...says(s, verbs())]).toEqual([s, text, missing]);
  });
  it("the word's own setting wins", () => {
    expect(says('The boy looked good.', verbs('none'))).toEqual(['Kor lukat.', ['good']]);
    expect(says('The boy pushed the house cold.', verbs('none'))).toEqual(['Kor domm pusat.', ['cold']]);
  });
});

describe('when something stops', () => {
  it('the old reader takes over, and a note says so', () => {
    const b = buildNew(madeUp(), 'The boy sees the girl.', undefined as unknown as English);
    expect([b.text, b.notes]).toEqual(['Kor tirm put.', [FELL_BACK]]);
  });
  it('and so does the old builder', () => {
    const L = madeUp();
    // (settings only the new one asks for a second time)
    let n = 0;
    const real = L.grammar.syntax!;
    Object.defineProperty(L.grammar, 'syntax', { get: () => { if (new Error().stack!.includes('grammarOf') && ++n) throw new Error('stopped'); return real; }, enumerable: true });
    const b = buildWith({ reader: 'old', builder: 'new' }, L, 'The boy sees the girl.', english);
    expect([b.text, b.notes]).toEqual(['Kor tirm put.', [BUILT_OLD]]);
  });
  it('a right old answer stays', () => { const b = buildBoth(T, madeUp(), 'The girl ran and is good.', english, undefined, true); expect([right(b.old), b.pick]).toEqual([true, 'old']); });
});
