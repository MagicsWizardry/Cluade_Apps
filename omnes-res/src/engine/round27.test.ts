import { describe, expect, it } from 'vitest';
import { bigTeles, word } from './telesbig.fixture';
import { alternativeEnglish, checkPassage, checkSentence, englishSenses, englishToConlang, renderEnglish } from './index';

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
    v('look', 'look'), v('help', 'help', { valency: 'transitive' }), v('tink', 'think', { complement: { type: 'accInf' }, valency: 'transitive' }), v('val', 'wait'), v('feel', 'feel'), v('thk', 'thank', { valency: 'transitive' }),
    a('tait', 'tired'), a('silen', 'silent'), a('sur', 'sure'), a('hap', 'happy'), a('fast', 'fast'), a('larg', 'big'), a('few2', 'few'), a('amb', 'both'), a('nov', 'new'), a('vir', 'true'), a('prim', 'first'), a('rdi', 'ready'),
    n('way', 'way'), n('arm', 'army'), n('thg', 'thing'), n('kamp', 'camp'), word('kwo', 'kwo', pos(/^Adverb$/), 'how'), word('wer2', 'wer', pos(/^Adverb$/), 'where'),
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
    ['The boy did not.', 'Kor le.', 'The boy does not.', ['did']],
    ['The boy runs but the girl does not.', 'Kor gert, fer tir le.', 'The boy runs but the girl does not.', []],
    ['The boy sang because he could.', 'Kor kakat, yosir is kakre tarat.', 'The boy sang, he could sing.', []],
    ['I do not think that the boy can run.', 'E korm gerre tarre tinko le.', 'I do not think that the boy can run.', []],
//B
  ] as [string, string, string, string[]][])('%s', (e, text, back, missing) => {
    expect(built(L, e)).toEqual([text, back, missing]);
  });
});

describe('1.22.0: with a future tense', () => {
  it.each([
    ['The boy asked if the girl would come.', 'Kor rogat, sid tir torurt.', 'The boy asked if the girl would come.', []],
    ['The boy asks if the girl will come.', 'Kor rogt, sid tir torurt.', 'The boy asks if the girl will come.', []],
//F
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
//R
  ])('%s', (s, english) => {
    expect(read(s)).toBe(english);
  });
});
