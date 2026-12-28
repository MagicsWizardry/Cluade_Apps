import { describe, expect, it } from 'vitest';
import { bigTeles, word } from './telesbig.fixture';
import { checkPassage, checkSentence, englishSenses, englishToConlang, renderEnglish } from './index';

/** the stand-in language with the words these sentences need */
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
    { ...word('afta', 'afta', 'post', 'after'), meanings: [{ gloss: 'after', governs: { case: 'acc' } }] } as never, v('sit', 'sit'), v('look', 'look'), v('help', 'help', { valency: 'transitive' }), v('tink', 'think', { complement: { type: 'accInf' }, valency: 'transitive' }), v('val', 'wait'), v('feel', 'feel'), v('thk', 'thank', { valency: 'transitive' }),
    a('tait', 'tired'), a('silen', 'silent'), a('sur', 'sure'), a('hap', 'happy'), a('fast', 'fast'), a('larg', 'big'), a('fewe', 'few'), a('amb', 'both'), a('nov', 'new'), a('vir', 'true'), a('prim', 'first'), a('rdi', 'ready'),
    a('duo', 'two'), n('vag', 'way'), n('arm', 'army'), n('thg', 'thing'), n('kamp', 'camp'), v('fak', 'do', { valency: 'transitive' }), word('kwo', 'kwo', pos(/^Adverb$/), 'how'), word('duv', 'duv', pos(/^Adverb$/), 'where'),
    word('soo', 'soo', pos(/^Adverb$/), 'so'), word('wai', 'wai', pos(/^Adverb$/), 'why'), word('sik', 'sik', pos(/particle/i), 'yes'), word('ili', 'ili', 'pron', 'each other'),
  );
  change(T);
  return T;
}
const L = lang();
/** the same with a future tense */
const F = lang((T) => {
  T.grammar.categories.find((c) => c.id === 'tense')!.values.push({ id: 'futr', name: 'Future', abbr: 'FUT' } as never);
  for (const c of T.grammar.classes.filter((x) => x.posId === 'v')) for (const sl of c.slots) for (const r of [...sl.rules]) {
    const when = (r as { when?: Record<string, string[]> }).when;
    if (!when?.tense?.includes('plup')) continue;
    const n = JSON.parse(JSON.stringify(r).replace(/av/g, 'ur'));
    n.id += 'f'; n.when.tense = ['futr'];
    if (n.when.mood?.includes('sbj')) continue;
    sl.rules.unshift(n);
  }
});
const built = (T: typeof L, e: string) => { const r = englishToConlang(T, e); return [r.text, r.readBack, r.missing]; };
const read = (s: string, T = L) => renderEnglish(T, checkSentence(T, s));
const said = (s: string) => checkPassage(L, s, '').map((x) => x.rendered).join(' ');


describe('1.22.0: English built and read back', () => {
  it.each([
    ['The girl was the first to open the door.', 'Tir dopm aprre prima riet.', 'The girl was the first to open the door.', []],
    ['The girl was the one to open the door.', 'Tir dopm aprre unua riet.', 'The girl was the one to open the door.', []],
    ['The boy, praised by the girl, ran.', 'Tire larito, kor gerat.', 'Having been praised by the girl, the boy ran.', []],
    ['The boy, seeing the girl, ran.', 'Tirm anpuo, kor gerat.', 'Seeing the girl, the boy ran.', []],
    ['But the boy, praised by the girl, ran.', 'Fer tire larito, kor gerat.', 'But having been praised by the girl, the boy ran.', []],
    ['Thank the girl!', 'Tirm thks!', 'Thank the girl!', []],
    ['I am but a boy.', 'E kor rio.', 'I am a boy.', ['but']],
    ['The boy was tired, old men ran.', 'Kor taito riet, manes oldos gerant.', 'The boy was tired, the old men ran.', []],
    ['He ordered the first army to stand, the other to strengthen the camp.', 'Is armm primom stare, alzom kastm firmre iubat.', 'He ordered the first army to stand and the other to strengthen the camp.', []],
    ['He ordered the boy to stand, the girl to run and the king to see the house.', 'Is korm stare, tirm gerre ato monm domm pure iubat.', 'He ordered the boy to stand and the girl to run and the king to see the house.', []],
    ['The boy has more swords.', 'Kor skelesm multoomshi habt.', 'The boy has more swords.', []],
    ['More boys ran.', 'Kores multoosshi gerant.', 'More boys ran.', []],
    ['If she could run, she would.', 'Sid as gerre tarat, as gerabit.', 'If she could run, she would run.', []],
    ['If the boy came, the girl would have.', 'Sid kor torabit, tir toravit.', 'If the boy came, the girl would have come.', []],
    ['Who could he be?', 'Openo is rire tarat?', 'Who could he be?', []],
    ['“I would run,” the boy said.', '“E gerabio,” kor dikat.', '“I would run,” the boy said.', []],
    ['The boy might have been tired.', 'Kor rire taito taravit.', 'The boy could have been tired.', []],
    ['The boy had to be good.', 'Kor rire bono vostat.', 'The boy had to be good.', []],
    ['The boy had to be a king.', 'Kor rire mon vostat.', 'The boy had to be a king.', []],
    ['The boy can.', 'Kor tart.', 'The boy can.', []],
    ['She could not.', 'As tarat le.', 'She could not.', []],
    ['The boy did not.', 'Kor fakat le.', 'The boy did not do.', []],
    ['The boy runs but the girl does not.', 'Kor gert, fer tir le.', 'The boy runs but the girl does not.', []],
    ['The boy sang because he could.', 'Kor kakat, yosir is kakre tarat.', 'The boy sang, he could sing.', []],
    ['I do not think that the boy can run.', 'E korm gerre tarre tinko le.', 'I do not think that the boy can run.', []],
    ['The boy stood holding the sword.', 'Skelm anteno, kor staat.', 'Holding the sword, the boy stood.', []],
    ['The boy came running.', 'Angero, kor torat.', 'Running, the boy came.', []],
    ['The girl saw the boy running to the house.', 'Tir korm domm stu angerom puat.', 'The girl saw the boy running to the house.', []],
    ['The girl saw the boy holding the sword.', 'Tir korm skelm antenom puat.', 'The girl saw the boy holding the sword.', []],
    ['The girl saw the boy running.', 'Tir korm angerom puat.', 'The girl saw the running boy.', []],
    ['The girl saw the boy run.', 'Tir korm gerre puat.', 'The girl saw the boy run.', []],
    ['Holding the sword the boy ran.', 'Skelm anteno, kor gerat.', 'Holding the sword, the boy ran.', []],
    ['Seeing the girl in the house the boy ran.', 'Tirm domeb anpuo, kor gerat.', 'Seeing the girl in the house, the boy ran.', []],
    ['After helping the girl the boy ran.', 'Kor tirm helpandm afta gerat.', 'The boy ran after helping the girl.', []],
    ['The boy ran after helping the girl.', 'Kor tirm helpandm afta gerat.', 'The boy ran after helping the girl.', []],
    ['Praising the boy is good.', 'Korm larre bon rit.', 'To praise the boy is good.', []],
    ['After he helped the girl, the boy ran.', 'Is tirm helpat, kor gerat.', 'He helped the girl, the boy ran.', ['after']],
    ['Two of the boys ran.', 'Duoos koresp gerant.', 'Two of the boys ran.', []],
    ['Few of the boys ran.', 'Feweos koresp gerant.', 'Few of the boys ran.', []],
    ['Both of the boys ran.', 'Ambos koresp gerant.', 'Both of the boys ran.', []],
    ['Both ran.', 'Ambos gerant.', 'Both ran.', []],
    ['They both ran.', 'Ambos gerant.', 'Both ran.', []],
    ['The boys both ran.', 'Kores ambos gerant.', 'Both the boys ran.', []],
    ['Both boys ran.', 'Kores ambos gerant.', 'Both the boys ran.', []],
    ['The boy saw both.', 'Kor ambom puat.', 'The boy saw both.', []],
    ['The boy saw two of the houses.', 'Kor duoam domesp puat.', 'The boy saw two of the houses.', []],
    ['The girls are both good.', 'Tires ambas bonas rint.', 'Both the girls are good.', []],
    ['Both the boy and the girl ran.', 'Ato kor ato tir gerant.', 'Both the boy and the girl ran.', []],
    ['There is a way to open the door.', 'Rit vag dopm aprre.', 'There is a way to open the door.', []],
    ['The boy sees a way to open the door.', 'Kor vagm dopm aprre put.', 'The boy sees the way to open the door.', []],
    ['The way to open the door is good.', 'Vag dopm aprre bono rit.', 'The way to open the door is good.', []],
    ['The boy needs a way to open the door.', 'Kor vagm dopm aprre vostt.', 'The boy needs the way to open the door.', []],
    ['A sword to give is good.', 'Skel donre bono rit.', 'The sword is good to give.', []],
    ['The boy was sure that the girl ran.', 'Kor tirm gerre suro riet.', 'The boy was sure that the girl ran.', []],
    ['The boy is sure that he saw the girl.', 'Kor is tirm puare suro rit.', 'The boy is sure that he saw the girl.', []],
    ['The girls are sure that they ran.', 'Tires isn gerare suras rint.', 'The girls are sure that they ran.', []],
    ['It is true that the boy came.', 'Korm torare vir rit.', 'It is true that the boy came.', []],
    ['That the boy came is true.', 'Korm torare vir rit.', 'It is true that the boy came.', []],
    ['It is not true that the girl saw the house.', 'Tirm domm puare vir rit le.', 'It is not true that the girl saw the house.', []],
    ['It is good that the boy came.', 'Korm torare bon rit.', 'It is good that the boy came.', []],
    ['It is good to see the girl.', 'Tirm pure bon rit.', 'To see the girl is good.', []],
    ['I know that many came.', 'E multoom torare savo.', 'I know that many came.', []],
    ['The boy knows that both ran.', 'Kor ambom gerare savt.', 'The boy knows that both ran.', []],
    ['The boy stood silent.', 'Kor sileno staat.', 'The silent boy stood.', []],
    ['The boy felt tired.', 'Kor taito feelat.', 'The boy felt tired.', []],
    ['The boy left tired.', 'Kor taito leskat.', 'The tired boy left.', []],
    ['He is good in the house.', 'Is domeb bono rit.', 'He is good in the house.', []],
    ['The good boy is in the house.', 'Kor bono domeb rit.', 'The good boy is in the house.', []],
    ['The house is good to the boy.', 'Dom kord bona rit.', 'The house is good to the boy.', []],
    ['The boy did what he could do.', 'Kor, werusae is fakre tarat, fakat.', 'The boy did what he could do.', []],
    ['The boy can do what the girl does.', 'Kor fakre, werusae tir fakt, tart.', 'The boy can do what the girl does.', []],
    ['The boy did what the girl did.', 'Kor, werusae tir fakat, fakat.', 'The boy did what the girl did.', []],
    ['The boy saw what he could see.', 'Kor openusae is pure tarat puat.', 'The boy saw what he could see.', []],
    ['The boy asked why the girl came.', 'Kor wai tir torat rogat.', 'The boy asked why the girl came.', []],
    ['The boy knows where the girl is.', 'Kor duv tir rit savt.', 'The boy knows where the girl is.', []],
    ['He does not know how old the girl is.', 'Is kwo tir olda rit savt le.', 'He does not know how old the girl is.', []],
    ['How would that help the boy?', 'Aroae korm kwo helpabit?', 'How would that help the boy?', []],
    ['Where is the girl?', 'Tir duv rit?', 'Where is the girl?', []],
    ['Why did the girl come?', 'Tir wai torat?', 'Why did the girl come?', []],
    ['The boy asked the girl why the king came.', 'Kor tirm wai mon torat rogat.', 'The boy asked the girl why the king came.', []],
    ['How old is the girl?', 'Tir kwo olda rit?', 'How old is the girl?', []],
    ['The boy asked how many girls came.', 'Kor kwo tires multoas torant rogat.', 'The boy asked how many girls came.', []],
    ['The boy knows what the girl sees.', 'Kor openusae tir put savt.', 'The boy knows what the girl sees.', []],
    ['The boy saw nothing other than the house.', 'Kor nulm alzm domm kwam puat.', 'The boy saw nothing other than the house.', []],
    ['The girl is other than the boy.', 'Tir alza kor kwam rit.', 'The girl is other than the boy.', []],
    ['The boy sees more than the girl.', 'Kor plusom tir kwam put.', 'The boy sees more than the girl.', []],
    ['The boy runs more than the girl.', 'Kor plusom tir kwam gert.', 'The boy runs more than the girl.', []],
    ['The boy has more swords than the king.', 'Kor skelesm multoomshi mon kwam habt.', 'The boy has more swords than the king.', []],
    ['The boy has more swords than the king has.', 'Kor skelesm multoomshi mon kwam habt.', 'The boy has more swords than the king.', []],
    ['The house is bigger than I thought.', 'Dom largashi rit, kwam e tinkao.', 'The house is bigger than I thought.', []],
    ['The boy is better than the king said.', 'Kor bonoshi rit, kwam mon dikat.', 'The boy is better than the king said.', []],
    ['The boy was more than happy to come.', 'Kor torre hapo riet.', 'The boy was happy to come.', ['more than']],
    ['The boy has more than two swords.', 'Kor skelesm duoom habt.', 'The boy has the two swords.', ['more than']],
    ['Most of the boys ran.', 'Kores gerant.', 'The boys ran.', ['most']],
    ['Most boys ran.', 'Kores gerant.', 'The boys ran.', ['most']],
    ['He who runs is good, he who sings is great.', 'Wero gert, bono rit, wero kakt, mago rit.', 'He who runs is good, he who sings is great.', []],
    ['The girl asked her to help.', 'Tir as helpre rogat.', 'The girl asked her to help.', []],
    ['The boy asked the girl to run.', 'Kor tirm gerre rogat.', 'The boy asked the girl to run.', []],
    ['The boy asked to help.', 'Kor helpre rogat.', 'The boy asked to help.', []],
    ['The boy asked who ran.', 'Kor openo gerat rogat.', 'The boy asked who ran.', []],
  ] as [string, string, string, string[]][])('%s', (e, text, back, missing) => {
    expect(built(L, e)).toEqual([text, back, missing]);
  });
});

describe('1.22.0: with a future tense', () => {
  it.each([
    ['The boy asked if the girl would come.', 'Kor rogat, sid tir torurt.', 'The boy asked if the girl would come.', []],
    ['The boy asks if the girl will come.', 'Kor rogt, sid tir torurt.', 'The boy asks if the girl will come.', []],
  ] as [string, string, string, string[]][])('%s', (e, text, back, missing) => {
    expect(built(F, e)).toEqual([text, back, missing]);
  });
});

describe('1.22.0: reading', () => {
  it.each([
    ['Kor alzom ato tirm put.', 'The boy sees the other and the girl.'],
    ['Kor tirm ato bonom put.', 'The boy sees the girl and the good man.'],
    ['“E gerabio.”', '“I would run.”'],
    ['“E gerabo.”', '“I was running.”'],
    ['Domeb bono rit.', 'He is good in the house.'],
    ['Bono domeb rit.', 'The good man is in the house.'],
    ['Bono rit.', 'It is good.'],
    ['Kor savt wai tir torat.', 'The boy knows why the girl came.'],
    ['Mon bono, tir maga.', 'The king is good, the girl great.'],
    ['Kores bonos, tires magas.', 'The boys are good, the girls great.'],
    ['Mon bono.', 'The good king.'],
    ['Mon bono, tir maga, kor oldo.', 'The good king, the great girl, the old boy.'],
    ['Mon bono, tir maga rit.', 'The good king, the girl is great.'],
    ['Kor lart wereno kaknt.', 'The boy praises those who sing.'],
    ['Kor wereno kaknt lart.', 'The boy praises those who sing.'],
    ['Kores wereno kaknt larnt.', 'The boys who sing praise.'],
    ['Kor wero kakt lart.', 'The boy who sings praises.'],
    ['Wero gert bono rit, wero kakt mago rit.', 'He who runs is good, he who sings is great.'],
  ])('%s', (s, english) => {
    expect(read(s)).toBe(english);
  });
});

it('"after helping the girl", where "after" only joins clauses', () => {
  const T = lang((X) => { X.words = X.words.filter((w) => w.id !== 'afta'); X.words.push(word('postm', 'postm', 'conj', 'after')); X.grammar.syntax!.connectorWordIds!.push('postm'); });
  expect(built(T, 'After helping the girl, the boy ran.')).toEqual(['Postm is tirm helpat, kor gerat.', 'After he helped the girl, the boy ran.', []]);
});

it('the menu says a describing word of the noun or of "to be"', () => {
  const menu = (s: string, i: number) => englishSenses(L, checkSentence(L, s), i).map((x) => [x.text, renderEnglish(L, checkSentence(L, s, { [-(i + 1)]: x.pick }))]);
  expect(menu('Kor bono domeb rit.', 1)).toEqual([['the good boy', 'The good boy is in the house.'], ['is good', 'The boy is good in the house.']]);
  expect(menu('Kor domeb bono rit.', 2)).toEqual([['is good', 'The boy is good in the house.'], ['the good boy', 'The good boy is in the house.']]);
  expect(menu('Mon bono, tir maga.', 3)).toEqual([['is great', 'The king is good, the girl great.'], ['the great girl', 'The good king, the great girl.']]);
});
it('"most": the language\'s own word, or "many" in its superlative', () => {
  const own = lang((X) => { X.words.push(word('mest', 'mest', 'a', 'most', { classId: 'adj1' } as never)); });
  expect(built(own, 'Most of the boys ran.')).toEqual(['Mestos koresp gerant.', 'Most of the boys ran.', []]);
  const sup = lang((X) => {
    const c = X.grammar.categories.find((x) => x.values.some((v) => v.id === 'cmp'))!;
    c.values.push({ id: 'sup', name: 'Superlative', abbr: 'SUP' } as never);
    for (const k of X.grammar.classes) for (const sl of k.slots) for (const r of [...sl.rules]) {
      const n = JSON.parse(JSON.stringify(r).replace(/ʃi/g, 'ti').replace(/"cmp"/g, '"sup"'));
      if (JSON.stringify(r).includes('"cmp"')) { n.id += 's'; sl.rules.push(n); }
    }
  });
  expect(built(sup, 'Most of the boys ran.')).toEqual(['Multoosti koresp gerant.', 'Most of the boys ran.', []]);
  expect(built(sup, 'Most boys ran.')).toEqual(['Kores multoosti gerant.', 'Most boys ran.', []]);
});
it('"than" by a case alone: a clause after it is listed', () => {
  const T = lang((X) => { X.grammar.syntax!.comparison = { ...X.grammar.syntax!.comparison!, marking: 'case', wordId: undefined, case: { case: 'gen' } } as never; });
  expect(built(T, 'The house is bigger than I thought.').slice(1)).toEqual(['The house is bigger.', ['than', 'i', 'thought']]);
});
it('"as good as her"', () => {
  const T = lang((X) => { X.words.push(word('qal', 'qal', 'post', 'like')); });
  expect(built(T, 'The boy is as good as her.')).toEqual(['Kor as qal bono rit.', 'The boy is as good as her.', []]);
  expect(built(T, 'The boy runs like her.')).toEqual(['Kor as qal gert.', 'The boy runs like her.', []]);
  expect(read('Kor bono as qal rit.', T)).toBe('The boy is as good as her.');
});
it('"in" with a describing word alone, beside "to be"', () => {
  const T = lang((X) => { X.words.push({ ...word('inu', 'inu', 'post', 'in'), meanings: [{ gloss: 'in', governs: { case: 'loc' } }] } as never); });
  expect(read('Kor bonoeb inu rit.', T)).toBe('The boy is good.');
  expect(read('Kor domeb inu rit.', T)).toBe('The boy is in the house.');
});
it('times with "in", and words standing alone in a pair', () => {
  expect(built(L, 'The boy ran in the night.')).toEqual(['Kor nokeb gerat.', 'The boy ran in the night.', []]);
  expect(built(L, 'The boy runs at night.')).toEqual(['Kor nokeb gert.', 'The boy runs in the night.', []]);
  expect(built(L, 'The boy ran on that day.')[0]).toBe('Kor dage arot gerat.');
  expect(built(L, 'The boy runs every night.')[0]).toBe('Kor noke omniae gert.');
  expect(built(L, 'The others and the girl ran.')).toEqual(['Alzos ato tir gerant.', 'The others and the girl ran.', []]);
  expect(built(L, 'The girl and the others ran.')).toEqual(['Tir ato alzos gerant.', 'The girl and the others ran.', []]);
});
describe('1.22.0, after testing', () => {
  it.each([
    ['The boy is happy to see the king.', 'Kor monm pure hapo rit.', 'The boy is happy to see the king.'],
    ['The boy is sure to see the king.', 'Kor monm pure suro rit.', 'The boy is sure to see the king.'],
    ['The boy is happy that the king saw the house.', 'Kor monm domm puare hapo rit.', 'The boy is happy that the king saw the house.'],
    ['The boy is happy that the girl came.', 'Kor tirm torare hapo rit.', 'The boy is happy that the girl came.'],
    ['The boy is happy that the girl was praised.', 'Kor tirm larareur hapo rit.', 'The boy is happy that the girl was praised.'],
    ['The boy is ready to see the king.', 'Kor monm pure rdio rit.', 'The boy is ready to see the king.'],
    ['The boy and the girl both ran.', 'Kor ato tir ato gerant.', 'Both the boy and the girl ran.'],
    ['The boy and the girl both saw the king.', 'Kor ato tir ato monm puant.', 'Both the boy and the girl saw the king.'],
    ['They both ran.', 'Ambos gerant.', 'Both ran.'],
    ['The boy loves the girl more.', 'Kor tirm plusom mort.', 'The boy loves the girl more.'],
    ['The boy sees the girl more than the king.', 'Kor tirm plusom mon kwam put.', 'The boy sees the girl more than the king.'],
    ['The boy loves her more.', 'Kor as plusom mort.', 'The boy loves her more.'],
    ['The boy gives the girl more.', 'Kor tird plusom dont.', 'The boy gives more to the girl.'],
    ['Which boy came?', 'Openo kor torat?', 'Which boy came?'],
    ['Which house does the boy see?', 'Openusu domm kor put?', 'Which house does the boy see?'],
    ['Which old house does he see?', 'Openusu domm oldam is put?', 'Which old house does he see?'],
    ['In which house does the boy sing?', 'Openebu domeb kor kakt?', 'In which house does the boy sing?'],
    ['The boy knows which girl came.', 'Kor openou tir torat savt.', 'The boy knows which girl came.'],
    ['Who is the boy?', 'Openo kor rit?', 'Who is the boy?'],
    ['The house where the boy sings is good.', 'Dom, werebu kor kakt, bona rit.', 'The house in which the boy sings is good.'],
    ['The boy ran to the house where the girl sings.', 'Kor domm, werebu tir kakt, stu gerat.', 'The boy ran to the house in which the girl sings.'],
    ['The girl saw the house where the boy sang.', 'Tir domm duv kor kakat puat.', 'The girl saw the house where the boy sang.'],
  ])('%s', (en, text, back) => expect(built(L, en)).toEqual([text, back, []]));
  it('the menu: "happy to see" or "happy that … sees"', () => {
    const r = checkSentence(L, 'Kor monm pure hapo rit.');
    expect(englishSenses(L, r, 3).map((x) => [x.text, renderEnglish(L, checkSentence(L, 'Kor monm pure hapo rit.', { [-4]: x.pick }))])).toEqual([['happy to see', 'The boy is happy to see the king.'], ['happy that … sees', 'The boy is happy that the king sees.']]);
  });
  it('"which" is listed where no word can say it, and the rest is kept', () => {
    const T = lang((X) => { X.words = X.words.filter((w) => w.special !== 'question'); });
    expect(built(T, 'Which house does the boy see?')).toEqual(['Kor domm put?', 'Does the boy see the house?', ['which']]);
  });
});
