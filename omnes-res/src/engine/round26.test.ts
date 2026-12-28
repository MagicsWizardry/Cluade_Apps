import { describe, expect, it } from 'vitest';
import { bigTeles, word } from './telesbig.fixture';
import { alternativeEnglish, checkPassage, checkSentence, englishSenses, englishToConlang, renderEnglish } from './index';

/** the stand-in language, with "rire" (through) written like "to be", and the words these sentences need */
function lang(change: (T: ReturnType<typeof bigTeles>) => void = () => {}) {
  const T = bigTeles();
  const g = T.grammar;
  const pos = (re: RegExp) => g.partsOfSpeech.find((p) => re.test(p.name))!.id;
  const post = T.words.find((w) => w.lemma === 'tru')!;
  T.words.unshift({ ...post, id: 'tru2', lemma: 'rire' });
  T.words.find((w) => w.lemma === 'ri')!.valency = 'intransitive';
  T.words.find((w) => w.lemma === 'kak')!.valency = 'transitive';
  const v = (l: string, gloss: string, more: object = {}) => word(l, l, 'v', gloss, { classId: 'c1', ...more } as never);
  const a = (l: string, gloss: string) => word(l, l, 'a', gloss, { classId: 'adj1' } as never);
  const n = (l: string, gloss: string) => word(l, l, 'n', gloss, { classId: 'n1', fixed: { gender: 'm' } } as never);
  const inf = { complement: { type: 'infinitive' } };
  T.words.push(
    v('stop', 'stop'), v('kep', 'keep'), v('sal', 'save'), v('kover', 'cover'), v('kom', 'begin'), v('vost', 'to need', { ...inf, valency: 'transitive' }),
    a('omni', 'all'), a('multo', 'many'), a('awar', 'aware'), a('old', 'old'), a('tal', 'such'), a('unu', 'one'), a('dif', 'different'), a('mios', 'mine'), a('nul', 'no'), a('alz', 'other'), a('plus', 'more'),
    n('fol', 'leaf'), n('zan', 'forest'), n('dag', 'day'), n('temp', 'time'),
    word('soo', 'soo', pos(/^Adverb$/), 'so'), word('wai', 'wai', pos(/^Adverb$/), 'why'), word('sik', 'sik', pos(/particle/i), 'yes'), word('ili', 'ili', 'pron', 'each other'),
  );
  change(T);
  return T;
}
const L = lang();
const built = (T: typeof L, e: string) => { const r = englishToConlang(T, e); return [r.text, r.readBack, r.missing]; };
const read = (s: string, T = L) => renderEnglish(T, checkSentence(T, s));
const said = (s: string) => checkPassage(L, s, '').map((x) => x.rendered).join(' ');

describe('1.21.0: English built and read back', () => {
  it.each([
    ['The boy stopped singing.', 'Kor kakre stopat.', 'The boy stopped singing.', []],
    ['The boy keeps running.', 'Kor gerre kept.', 'The boy keeps running.', []],
    ['The boy ran, holding his sword and singing.', 'Skelm isp anteno ato ankako, kor gerat.', 'Holding his sword and singing, the boy ran.', []],
    ['Singing and running, the boy came.', 'Ankako ato angero, kor torat.', 'Singing and running, the boy came.', []],
    ['By running, the boy saved the girl.', 'Kor tirm gerande salat.', 'The boy saved the girl by running.', []],
    ['The boy left the house to see the king.', 'Kor domm monm pure leskat.', 'The boy left the house to see the king.', []],
    ['The boy left the house to be a king.', 'Kor domm mon rire leskat.', 'The boy left the house to be a king.', []],
    ['There is no time to sing.', 'Rit temp nulo kakre.', 'There is no time to sing.', []],
    ['The boy was good, old and great.', 'Kor bono ato oldo ato mago riet.', 'The boy was good and old and great.', []],
    ['The boy was aware of the king.', 'Kor monp awaro riet.', 'The boy was aware of the king.', []],
    ['The boy is aware of the house of the king.', 'Kor domp monp awaro rit.', 'The boy is aware of the house of the king.', []],
    ['The boy sees something good.', 'Kor eipusae bonm put.', 'The boy sees something good.', []],
    ['The boy stood in the forest, covered with leaves.', 'Folese ti koverito, kor zaneb staat.', 'Having been covered with the leaves, the boy stood in the forest.', []],
    ['That is the sword I give.', 'Aroae skel, werus e dono, rit.', 'That is a sword which I give.', []],
    ['The boys all ran.', 'Kores omnios gerant.', 'All the boys ran.', []],
    ['This one is good.', 'Ero bono rit.', 'This is good.', []],
    ['The one who runs is good.', 'Wero gert, bono rit.', 'He who runs is good.', []],
    ['Many ran.', 'Multoos gerant.', 'Many ran.', []],
    ['The others ran.', 'Alzos gerant.', 'The others ran.', []],
    ['The boy said no more.', 'Kor nul plus dikat.', 'The boy said no more.', []],
    ['You are no different.', 'Es nul difo ri.', 'You are no different.', []],
    ['They are no better than the girl.', 'Isn nul bonosshi tir kwam rint.', 'They are no better than the girl.', []],
    ['The boys see each other.', 'Kores ili punt.', 'The boys see each other.', []],
    ['The sword is mine.', 'Skel mioso rit.', 'The sword is mine.', []],
    ['Such a good boy ran.', 'Kor talo bono gerat.', 'Such a good boy ran.', []],
    ['The girl is so old.', 'Tir soo olda rit.', 'The girl is so old.', []],
    ['Yes, the boy came.', 'Sik, kor torat.', 'Yes, the boy came.', []],
    ['No, the boy came.', 'Kor torat.', 'The boy came.', ['no']],
    ['One day the boy came.', 'Kor dage unuoe torat.', 'The boy came one day.', []],
    ['For many days the boy ran.', 'Kor dagesm multoom gerat.', 'The boy ran for many days.', []],
    ['The boy says that he wants to be a king.', 'Kor is monm rire vesre dikt.', 'The boy says that he wants to be a king.', []],
    ['The boy says that the girl wants to be good.', 'Kor tirm bonam rire vesre dikt.', 'The boy says that the girl wants to be good.', []],
    ['He runs in the house and in the forest the boy sings.', 'Is domeb gert, ato kor zaneb kakt.', 'He runs in the house and the boy sings in the forest.', []],
    ['He runs in the city and in the house the boy loves.', 'Is tolareb ato domeb, werusu kor mort, gert.', 'He runs in the city and the house which the boy loves.', []],
    ['If the boy came then the girl would sing.', 'Sid kor torabit, tir kakabit.', 'If the boy came, the girl would sing.', []],
    ['She who sings is good.', 'Werou kakt, bona rit.', 'She who sings is good.', []],
    ['Those who sing are good.', 'Wereno kaknt, bonos rint.', 'Those who sing are good.', []],
    ['I see him who runs.', 'E is, wero gert, puo.', 'I see him who runs.', []],
    ['I see her who runs.', 'E as, werou gert, puo.', 'I see her who runs.', []],
    ['I see those who run.', 'E isn, wereno gernt, puo.', 'I see those who run.', []],
    ['He runs to her who sings.', 'Is asdat, werou kakt, gert.', 'He runs to her who sings.', []],
    ['He who has the sword is king.', 'Wero skelm habt, mon rit.', 'He who has the sword is a king.', []],
    ['In the forest which the boy saw the girl sings.', 'Tir zaneb, werus kor puat, kakt.', 'The girl sings in the forest which the boy saw.', []],
    ['Neither you nor the boy runs.', 'Leste es leste kor gert.', 'Neither you nor the boy runs.', []],
    ['Neither I nor the girls run.', 'Leste e leste tires gernt.', 'Neither I nor the girls run.', []],
    ['The girl runs through the river, through the forest and to the house.', 'Tir rivm rire, zanm rire ato domm stu gert.', 'The girl runs through the river, through the forest and to the house.', []],
    ['The boy had to be good.', 'Kor bono riet.', 'The boy was good.', ['had to']],
    ['But why would they?', 'Fer isn wai?', 'They why?', ['would']],
  ] as [string, string, string, string[]][])('%s', (e, text, back, missing) => expect(built(L, e)).toEqual([text, back, missing]));
  it.each([
    ['The boy began to sing.', 'Kor kakre komat.', 'The boy began to sing.', []],
    ['The boy sees the good one.', 'Kor bonom put.', 'The boy sees the good man.', []],
    ['In the city and in the house the boy sings.', 'Kor tolareb ato domeb kakt.', 'The boy sings in the city and the house.', []],
    ['The boy came and then the girl sang.', 'Kor torat, ato tir kakat.', 'The boy came and the girl sang.', ['then']],
    ['Neither the boy nor you run.', 'Leste kor leste es ger.', 'Neither the boy nor you run.', []],
    ['Neither the boy nor the girl runs.', 'Leste kor leste tir gert.', 'Neither the boy nor the girl runs.', []],
    ['The boy wants to be a king.', 'Kor mon rire vest.', 'The boy wants to be a king.', []],
    ['The boy says that he is a king.', 'Kor is monm rire dikt.', 'The boy says that he is a king.', []],
    ['The boy must run.', 'Kor gerre vostt.', 'The boy must run.', []],
    ['The boy who runs has a sword.', 'Kor, wero gert, skelm habt.', 'The boy who runs has the sword.', []],
    ['No boy came.', 'Kor nulo torat.', 'No boy came.', []],
    ['The boy ran all night.', 'Kor nokm omniam gerat.', 'The boy ran all night.', []],
    ['The boy did not come.', 'Kor torat le.', 'The boy did not come.', []],
    ['The boy asked who ran.', 'Kor openo gerat rogat.', 'The boy asked who ran.', []],
    ['The girl wants the boy to run.', 'Tir korm gerre vest.', 'The girl wants the boy to run.', []],
  ] as [string, string, string, string[]][])('as before: %s', (e, text, back, missing) => expect(built(L, e)).toEqual([text, back, missing]));

  it('an answer first, with the language\'s own word for "no"', () => {
    const T = lang((x) => x.words.push({ ...x.words.find((w) => w.id === 'sik')!, id: 'nen', lemma: 'nen', meanings: [{ gloss: 'no' }] }));
    expect(built(T, 'No, the boy came.')).toEqual(['Nen, kor torat.', 'No, the boy came.', []]);
    expect(built(T, 'No boy came.')[1]).toBe('No boy came.');
  });
  it('without a word for "each other", "no" or "aware", the nearest thing, or it is listed', () => {
    const T = lang((x) => { x.words = x.words.filter((w) => !['ili', 'nul', 'awar'].includes(w.id)); });
    expect(built(T, 'The boys see each other.')[2]).toContain('each other');
    expect(built(T, 'You are no different.').slice(0, 2)).toEqual(['Es difo ri le.', 'You are not different.']);
    expect(built(T, 'The boy is aware of the king.')[2]).toContain('aware');
  });
  it('lists the little words nothing says', () => {
    for (const [e, w] of [['The boy ought to run.', 'ought'], ['They could.', 'could'], ['No, he came.', 'no'], ['The boy had to be good.', 'had to']]) expect(built(L, e)[2]).toContain(w);
  });
});

describe('1.21.0: reading', () => {
  it.each([
    ['Kor torat, le pur is pugnt, fer pur is tent.', 'The boy came, not so that he fights but so that he holds.'],
    ['Tir soo bona rit.', 'The girl is so good.'],
    ['Tir rivm rire, zanm rire ato domm stu gert.', 'The girl runs through the river, through the forest and to the house.'],
    ['Tir rivm rire ato zanm rire gert.', 'The girl runs through the river and through the forest.'],
    ['Tir rivm rire, korm put.', 'The girl, it sees the boy.'],
    ['Kor zanm rire gerre vest.', 'The boy wants to run through the forest.'],
    ['Rire larat.', 'It praised.'],
    ['Kor bono rit ato es gert.', 'The boy is good and runs to you.'],
    ['Dom bona rit ato es gert.', 'The house is good and runs to you.'],
    ['Kor tirm pure vesre dikt.', 'The boy says that the girl wants to see.'],
    ['Kor torre put.', 'The boy sees to come.'],
    ['Kor gerre vostt.', 'The boy must run.'],
    ['Kor tirm bonam rire vesre dikt.', 'The boy says that the girl wants to be good.'],
    ['Tir rivm rire, zanm rire gert.', 'The girl runs through the river, through the forest.'],
  ])('%s', (s, e) => expect(read(s)).toBe(e));

  it('"and it runs", after a thing "es" can stand for', () => {
    const T = lang((x) => { const w = x.words.find((y) => y.meanings[0].gloss === 'house')!; w.fixed = { gender: 'n' }; w.kinds = ['place', 'object']; });
    expect(read('Dom bon rit ato es gert.', T)).toBe('The house is good and it runs.');
    expect(read('Dom bon rit ato es put.', T)).toBe('The house is good and sees it.');
    expect(read('Kor bono rit ato es gert.', T)).toBe('The boy is good and runs to you.');
  });
  it('"so" that also joins', () => {
    const T = lang((x) => { x.words = x.words.filter((w) => w.id !== 'soo'); x.words.push(word('soo', 'soo', 'conj', 'so')); x.grammar.syntax?.connectorWordIds?.push('soo'); });
    expect(read('Tir soo bona rit.', T)).toBe('The girl is so good.');
    expect(read('Kor torat, soo tir gert.', T)).toBe('The boy came, so the girl runs.');
  });
  it('a quotation goes on with the one who spoke last', () => {
    expect(said('“E gero,” kor dikat. “Kor es lart,” tir dikat. “Tir es mort.”')).toBe('“I run,” the boy said. “The boy praises you,” the girl said. “The girl loves you.”');
    expect(said('“E gero,” kor dikat. “Tir es mort.”')).toBe('“I run,” the boy said. “The girl loves me.”');
  });
  it('"to say many things", with a verb that can also be "to name"', () => {
    const T = lang((x) => { x.words.find((w) => w.meanings[0].gloss === 'say')!.meanings.push({ gloss: 'name' }); });
    expect(read('Multom dikat.', T)).toMatch(/said (many|much)/);
  });
  it('the gray note and the menu of a word like "to need" or "to can"', () => {
    expect(checkPassage(L, 'Kor gerre vostt.', '')[0].leftOut).toEqual([]);
    const T = lang((x) => { const w = x.words.find((y) => y.meanings[0].gloss === 'can')!; w.meanings[0].gloss = 'to can'; });
    const r = checkSentence(T, 'Kores gerre tarnt.');
    expect(renderEnglish(T, r)).toBe('The boys can run.');
    expect([...alternativeEnglish(T, r, 2), ...englishSenses(T, r, 2)].map((x) => x.text).filter((x) => /can(s|n)/.test(x))).toEqual([]);
  });
});

describe('1.21.0: found in testing', () => {
  const go = (x: ReturnType<typeof bigTeles>) => { x.words.find((w) => w.meanings[0].gloss === 'run')!.complement = { type: 'infinitive' }; };
  it.each([
    ['Kor tirm domm rire gerre dikt.', 'The boy says that the girl runs through the house.'],
    ['Kor is domm rire gerre dikt.', 'The boy says that he runs through the house.'],
    ['Kor tirm domm rire gerre vest.', 'The boy wants the girl to run through the house.'],
    ['Kor tirm zanm rire torre ato domm rire gerre dikt.', 'The boy says that the girl comes through the forest and runs through the house.'],
    ['Kor is monm rire vesre dikt.', 'The boy says that he wants to be a king.'],
  ])('%s, also when "run" can take an infinitive', (s, e) => {
    expect(read(s)).toBe(e);
    expect(read(s, lang(go))).toBe(e);
  });
  it.each([
    ['The boy has more.', 'Kor plusom habt.', 'The boy has more.', []],
    ['More came.', 'Plusos torant.', 'More came.', []],
    // (the stand-in's adjectives have one form for "other" and "others" here)
    ['The boy sees the others.', 'Kor alzom put.', 'The boy sees the other.', []],
    ['The others saw the girl.', 'Alzos tirm puant.', 'The others saw the girl.', []],
    ['The boy sees the other.', 'Kor alzom put.', 'The boy sees the other.', []],
  ])('%s', (e, ...r) => expect(built(L, e)).toEqual(r));
  it('"more" with no word for it', () => {
    const T = lang((x) => { x.words = x.words.filter((w) => !/^(more|much|many|great|big)$/.test(w.meanings[0]?.gloss ?? '')); });
    expect(built(T, 'The boy said no more.')).toEqual(['Kor dikat.', 'The boy said.', ['no', 'more']]);
    expect(built(T, 'The boy has more.')[2]).toEqual(['more']);
    expect(built(T, 'More came.')[2]).toEqual(['more']);
  });
  it.each([
    ['Tirm anpuo ato skelm anteno, kor gerat.', 'Seeing the girl and holding the sword, the boy ran.'],
    ['Tirm ato skelm anpuo, kor gerat.', 'Seeing the girl and the sword, the boy ran.'],
    ['Kor bonom stu gert.', 'The boy runs to the good man.'],
  ])('%s', (s, e) => expect(read(s)).toBe(e));
  it('who did it, beside a passive participle', () => {
    const T = lang((x) => { for (const c of x.grammar.categories) for (const v of c.values) if (v.abbr === 'INS') v.english = { prep: 'with' }; x.words.push(word('pav', 'pav', 'post', 'by')); });
    expect(read('Mone larito, kor gerat.', T)).toBe('Having been praised by the king, the boy ran.');
    expect(read('Mon pav larito, kor gerat.', T)).toBe('Having been praised by the king, the boy ran.');
  });
});
