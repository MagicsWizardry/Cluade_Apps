import { describe, it, expect } from 'vitest';
import { bigTeles, word } from './telesbig.fixture';
import { latinCases } from './reallangs.fixture';
import { checkSentence, englishSenses, englishToConlang, renderEnglish, settleWithEnglish } from './index';
import type { LanguageDoc } from './types';

/** The Teles-like language with a few more little words. */
const make = (change?: (L: LanguageDoc) => void): LanguageDoc => {
  const L = bigTeles();
  const g = L.grammar;
  const adv = g.partsOfSpeech.find((p) => p.name === 'Adverb')!.id;
  L.words.push(
    word('vost', 'vost', 'v', 'need', { classId: 'c1', complement: { type: 'infinitive' } }),
    word('hop', 'hop', 'v', 'hope', { classId: 'c1', valency: 'transitive' }),
    word('kom', 'kom', 'v', 'begin', { classId: 'c1' }),
    word('omn', 'omn', 'a', 'every', { classId: 'adj1' }),
    word('komod', 'komod', adv, 'how'),
    word('ben', 'ben', adv, 'well'),
    { ...L.words.find((w) => w.lemma === 'tru')!, id: 'tru2', lemma: 'rire' },
    word('esand', 'es', 'conj', 'and'),
  );
  g.syntax!.connectorWordIds!.push('esand');
  change?.(L);
  return L;
};
const T = make();
const read = (s: string, L: LanguageDoc = T) => renderEnglish(L, checkSentence(L, s));
const reads = (s: string, english: string, L: LanguageDoc = T) => expect(read(s, L)).toBe(english);
/** Built as given, nothing missing (or only what's given), and read back as typed (or as given). */
const both = (english: string, conlang: string, back = english, L: LanguageDoc = T, missing: string[] = []) => {
  const r = englishToConlang(L, english);
  expect([r.text, r.readBack, r.missing]).toEqual([conlang, back, missing]);
};

describe('1.19.0', () => {
  it('"through … and through" with a word that is also "to be"', () => {
    reads('Kor rivm rire ato domm rire gert.', 'The boy runs through the river and through the house.');
    reads('Kor rivm rire ato domm rire gerre vest.', 'The boy wants to run through the river and through the house.');
    const R = make((L) => { L.words.find((w) => w.lemma === 'ger')!.complement = { type: 'infinitive' }; });
    reads('Kor rivm rire ato domm rire gert.', 'The boy runs through the river and through the house.', R);
    reads('Kor mon rire vest.', 'The boy wants to be a king.');
  });

  it('"must not" and "does not have to"', () => {
    both('The boy must not run.', 'Kor gerre le vostt.');
    both('The boy does not have to run.', 'Kor gerre vostt le.');
    both('The boy did not have to run.', 'Kor gerre vostat le.');
    both('The boy should not run.', 'Kor gerre vostabit le.');
    both('The boy cannot run.', 'Kor gerre tart le.');
    both('The king says that the boy must not run.', 'Mon korm gerre le vostre dikt.');
    both('The boy will not have to run.', 'Kor gerre vostt le.', 'The boy does not have to run.', T, ['will']);
  });

  it('"would have to" and "should": one form, and which was meant is kept', () => {
    both('The boy would have to run.', 'Kor gerre vostabit.');
    both('The boy should run.', 'Kor gerre vostabit.');
    reads('Kor gerre vostabit.', 'The boy should run.');
    const r = checkSentence(T, 'Kor gerre vostabit.');
    expect(englishSenses(T, r, 2).map((x) => x.text)).toContain('would have to');
    expect(renderEnglish(T, checkSentence(T, 'Kor gerre vostabit.', settleWithEnglish(T, 'Kor gerre vostabit.', 'The boy needs to run.')))).toMatch(/need/);
  });

  it('one "can" for two verbs', () => {
    both('The boy can run and sing.', 'Kor gerre ato kakre tart.');
    both('The boy must run and sing.', 'Kor gerre ato kakre vostt.');
    both('The boy wants to run and sing.', 'Kor gerre ato kakre vest.', 'The boy wants to run and to sing.');
    both('The boy can run and the girl can sing.', 'Kor gerre tart, ato tir kakre tart.');
    both('The boy can run and sings.', 'Kor gerre tart, ato kakt.');
    both('The boy who can run and sing is good.', 'Kor, wero gerre tart ato kakre tart, bono rit.', 'The boy who can run and can sing is good.');
  });

  it('"could have run", "should have run", "must have run"', () => {
    both('The boy could have run.', 'Kor gerre taravit.');
    both('The boy could not have run.', 'Kor gerre taravit le.');
    both('The boy should have run.', 'Kor gerre vostavit.');
    both('The girl should have been praised.', 'Tir larreur vostavit.');
    both('The boy must have run.', 'Kor gerare vostt.');
    both('The boy might have run.', 'Kor gerit.', 'The boy may run.', T, ['have']);
  });

  it('a tense the language has no form for is listed', () => {
    both('The boy will run.', 'Kor gert.', 'The boy runs.', T, ['will']);
    both('The boy has run.', 'Kor gert.', 'The boy runs.', T, ['has']);
    both('The boy had been running.', 'Kor geravt.', 'The boy had run.');
    expect(englishToConlang(T, 'The girl hoped that she would come.').missing).toEqual(['would']);
  });

  it('"hoped that she would come": the future, when there is one', () => {
    const F = make((L) => {
      L.grammar.categories.find((c) => c.id === 'tense')!.values.push({ id: 'futr', name: 'Future', abbr: 'FUT' } as never);
      for (const c of L.grammar.classes.filter((c) => c.posId === 'v')) for (const sl of c.slots) for (const r of [...sl.rules]) {
        const when = (r as { when?: Record<string, string[]> }).when;
        if (!when?.tense?.includes('plup')) continue;
        const n = JSON.parse(JSON.stringify(r)) as typeof r & { when: Record<string, string[]>; op: { affix?: string } };
        n.id += 'f'; n.when.tense = ['futr'];
        if (n.op.affix) n.op.affix = n.op.affix.replace('v', 'l');
        sl.rules.unshift(n);
      }
    });
    const r = englishToConlang(F, 'The girl hoped that she would come.');
    expect([r.missing, englishToConlang(F, 'She will come.').text.split(' ').pop()]).toEqual([[], r.text.split(' ').pop()]);
  });

  it('"as if" and "no matter how": the language\'s own word, or listed', () => {
    both('The boy runs as if he were a king.', 'Kor gert, sid is mon riabit.', 'The boy runs, if he were a king.', T, ['as if']);
    expect(englishToConlang(T, 'No matter how the boy runs, the girl sings.').missing).toEqual(['no matter how']);
    const O = make((L) => { L.words.push(word('asif', 'asif', 'conj', 'as if'), word('howev', 'howev', 'conj', 'however')); L.grammar.syntax!.connectorWordIds!.push('asif', 'howev'); });
    both('The boy runs as if he were a king.', 'Kor gert, asif is mon riabit.', 'The boy runs, as if he were a king.', O);
    both('No matter how the boy runs, the girl sings.', 'Howev kor gert, tir kakt.', 'However the boy runs, the girl sings.', O);
  });

  it('word orders and short forms of English', () => {
    both('Never had the boy sung.', 'Kor saep kakavt.', 'The boy had never sung.');
    both('Never did the boy sing.', 'Kor saep kakat.', 'The boy never sang.');
    both('Then I, if you had not come, would have run.', 'Sid es toravi le, e geravio.', 'If you had not come, I would have run.');
    both('The boy came, which was good.', 'Kor torat, ato aroae bon riet.', 'The boy came and that was good.');
    both('He who runs is good.', 'Wero gert, bono rit.');
    both("He'd sing.", 'Is kakabit.', 'He would sing.');
    both("He'd sung.", 'Is kakavt.', 'He had sung.');
    both("The boy'd run.", 'Kor gerabit.', 'The boy would run.');
    both("The boy's good.", 'Kor bono rit.', 'The boy is good.');
    both("The boy's house is good.", 'Dom korp bona rit.', 'The house of the boy is good.');
  });

  it('"all night" and "every night"', () => {
    const N = make((L) => { L.words.push(word('nok', 'nok', 'n', 'night', { classId: 'n1', fixed: { gender: 'f' }, kinds: ['time'] })); });
    both('The boy ran all night.', 'Kor nokm omnam gerat.', 'The boy ran all night.', N);
    both('The boy ran the whole night.', 'Kor nokm omnam gerat.', 'The boy ran all night.', N);
    both('The boy ran every night.', 'Kor noke omnae gerat.', 'The boy ran every night.', N);
    both('Every night the boy ran.', 'Kor noke omnae gerat.', 'The boy ran every night.', N);
  });

  it('"How great the king is!"', () => {
    both('How great the king is!', 'Mon komod mago rit!');
    reads('Tir komod ben kakt!', 'How well the girl sings!');
  });

  it('a colon before a list or speech', () => {
    both('The boy sees: the house and the river.', 'Kor put: domm ato rivm.');
    both('The boy said: the house is good.', 'Kor dikat: dom bona rit.');
    reads('Kor put: domm ato rivm.', 'The boy sees: the house and the river.');
  });

  it('"you" written like "and"', () => {
    reads('Sid es ger ato es kak.', 'If you run and you sing.');
    reads('Es ger ato kak.', 'You run and sing.');
    reads('Is gert ato es put.', 'He runs and sees you.');
  });

  it('"began to be praised"', () => both('The girl began to be praised.', 'Tir larreur komat.'));

  it('Latin: "mecum", "Ex quo", "et … et … et", "ei"', () => {
    const La = latinCases();
    La.words.push({ ...La.words.find((w) => w.id === 'cum')!, id: 'cum2', clitic: 'before' });
    expect(checkSentence(La, 'Puella amicocum cantat.').issues).toEqual([]);
    reads('Puella amicocum cantat.', 'The girl sings with the friend.', La);
    reads('Ex quo venit.', 'From which it comes.', La);
    reads('Puer et venit et cantat et pugnat.', 'The boy comes and sings and fights.', La);
    reads('Rex librum dat ei.', 'The king gives the book to him.', La);
  });
});
