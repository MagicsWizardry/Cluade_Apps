import { describe, expect, it } from 'vitest';
import { bigTeles, word } from './telesbig.fixture';
import { checkPassage, checkSentence, englishSenses, englishToConlang, renderEnglish } from './index';
import { bundleKey } from './morphology';
import { latinCases } from './reallangs.fixture';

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
    a('duo', 'two'), a('molt', 'much'), v('beg', 'beg', { valency: 'transitive' }), word('qal', 'qal', 'post', 'like'), n('vag', 'way'), n('arm', 'army'), n('thg', 'thing'), n('kamp', 'camp'), v('fak', 'do', { valency: 'transitive' }), word('kwo', 'kwo', pos(/^Adverb$/), 'how'), word('duv', 'duv', pos(/^Adverb$/), 'where'),
    word('soo', 'soo', pos(/^Adverb$/), 'so'), word('wai', 'wai', pos(/^Adverb$/), 'why'), word('sik', 'sik', pos(/particle/i), 'yes'), word('ili', 'ili', 'pron', 'each other'),
  );
  change(T);
  return T;
}
const L = lang();
/** the same, where a describing word has its own plural in the object's case ("plusosi") */
const P = lang((T) => T.grammar.classes.find((c) => c.id === 'adj1')!.slots[1].rules.unshift({ id: 'accpl', when: { case: ['acc'], number: ['pl'] }, op: { type: 'suffix', affix: 'si' } } as never));
/** … where a house is an "it", and "es" is me, you or it */
const H = lang((T) => { const w = T.words.find((y) => y.meanings[0].gloss === 'house')!; w.fixed = { gender: 'n' }; w.kinds = ['place', 'object']; T.words.find((y) => y.meanings[0].gloss === 'run')!.valency = 'intransitive'; });
const built = (T: typeof L, e: string) => { const r = englishToConlang(T, e); return [r.text, r.readBack, r.missing]; };
const read = (s: string, T = L) => renderEnglish(T, checkSentence(T, s));
const said = (s: string, T = L) => checkPassage(T, s, '').map((x) => x.rendered).join(' ');
const menu = (s: string, i: number) => englishSenses(L, checkSentence(L, s), i).map((x) => renderEnglish(L, checkSentence(L, s, { [-(i + 1)]: x.pick })));



describe('1.23.0: English built and read back', () => {
  it.each([
    ['The man is better than the boy who saw the girl.', 'Man bonoshi kor, wero tirm puat, kwam rit.', 'The man is better than the boy who saw the girl.', []],
    ['The man is better than the boy who ran to the house.', 'Man bonoshi kor, wero domm stu gerat, kwam rit.', 'The man is better than the boy who ran to the house.', []],
    ['The girl is happy to take the boy to the house.', 'Tir korm domm stu kapre hapa rit.', 'The girl is happy to take the boy to the house.', []],
    ['The girl is happy to see the king in the house.', 'Tir monm domeb pure hapa rit.', 'The girl is happy to see the king in the house.', []],
    ['The boy is happy that the girl ran to the house.', 'Kor tirm domm stu gerare hapo rit.', 'The boy is happy that the girl ran to the house.', []],
    ['The boy begged the girl to run.', 'Kor tirm gerre begat.', 'The boy begged the girl to run.', []],
    ['The boy begged the girl not to see the king.', 'Kor tirm monm pure le begat.', 'The boy begged the girl not to see the king.', []],
    ['The boy is much like the girl.', 'Kor tir qal molto rit.', 'The boy is much like the girl.', []],
    ['The boy is as good as the girl.', 'Kor tir qal bono rit.', 'The boy is as good as the girl.', []],
    ['The girl and you two ran.', 'Tir ato es gerant.', 'The girl and you ran.', ['two']],
    ['You two ran.', 'Es gera.', 'You ran.', ['two']],
    ['We two saw the girl.', 'En tirm pua.', 'We saw the girl.', ['two']],
    ['The boy saw you two.', 'Kor es puat.', 'The boy saw you.', ['two']],
    ['The two ran.', 'Duoos gerant.', 'Two ran.', []],
    ['The boy is happy that the girl sang.', 'Kor tirm kakare hapo rit.', 'The boy is happy that the girl sang.', []],
    ['The boy is happy that the girl sings.', 'Kor tirm kakre hapo rit.', 'The boy is happy that the girl sings.', []],
    ['The boy is happy to see the girl.', 'Kor tirm pure hapo rit.', 'The boy is happy to see the girl.', []],
    ['Which boy is good?', 'Openo kor bono rit?', 'Which boy is good?', []],
    ['Who is the good boy?', 'Openo kor bono rit?', 'Who is the good boy?', []],
    ['Which boys are good?', 'Openeno kores bonos rint?', 'Which boys are good?', []],
    ['Which boy was good?', 'Openo kor bono riet?', 'Which boy was good?', []],
    ['The boy runs more.', 'Kor plusm gert.', 'The boy runs more.', []],
    ['The boy loves the girls more.', 'Kor tiresm plusm mort.', 'The boy loves the girls more.', []],
    ['The boy sees more.', 'Kor plusom put.', 'The boy sees more.', []],
  ])('%s', (en, text, back, missing) => expect(built(L, en)).toEqual([text, back, missing]));
  it.each([
    ['The boy loves the girl more.', 'Kor tirm plusm mort.', 'The boy loves the girl more.', []],
    ['The boy loves the girl more than the king.', 'Kor tirm plusm mon kwam mort.', 'The boy loves the girl more than the king.', []],
    ['The boy runs more than the girl.', 'Kor plusm tir kwam gert.', 'The boy runs more than the girl.', []],
    ['The girl loves the boys more.', 'Tir koresm plusm mort.', 'The girl loves the boys more.', []],
    ['The boy sees the good men.', 'Kor manesm bonosi put.', 'The boy sees the good men.', []],
  ])('%s (its own plural)', (en, text, back, missing) => expect(built(P, en)).toEqual([text, back, missing]));
});

describe('1.23.0: read', () => {
  it.each([
    ['Kor tirm plusosi mort.', 'The boy loves the girl more.'],
    ['Kor tirm plusosi mon kwam mort.', 'The boy loves the girl more than the king.'],
    ['Kor koresm plusosi mort.', 'The boy loves more boys.'],
    ['Openo kor rit?', 'Who is the boy?'],
    ['Openo kor bono domeb rit?', 'Who is the good boy in the house?'],
  ])('%s', (s, e) => expect(read(s, P)).toBe(e));

  it.each([
    ['Dom bon rit ato es gert.', 'The house is good and it runs.'],
    ['Kor gerat. Dom bon rit ato es gert.', 'The boy ran. The house is good and it runs.'],
    ['Kor bono rit. Dom bon rit ato es gert.', 'The boy is good. The house is good and it runs.'],
    ['Kor gerat. Kor bono rit ato es gert.', 'The boy ran. The boy is good and runs to you.'],
    ['Kor gerat. Es lart.', 'The boy ran. He praises you.'],
  ])('"es" can be a thing named in its own sentence: %s', (s, e) => expect(said(s, H)).toBe(e));

  it('the menu keeps the other reading', () => {
    expect(menu('Openo kor bono rit?', 2)).toEqual(['Which boy is good?', 'Who is the good boy?']);
    expect(menu('Kor tirm kakre hapo rit.', 3)).toEqual(['The boy is happy that the girl sings.', 'The boy is happy to sing the girl.']);
    expect(menu('Kor tirm pure hapo rit.', 3)).toEqual(['The boy is happy to see the girl.', 'The boy is happy that the girl sees.']);
  });
});

/** forms that are two things at once: "venit" (comes, came), "donam" (will praise, that I praise), "donare" (to praise, be praised!) */
const C = (() => {
  const T = latinCases();
  T.grammar.categories.find((c) => c.id === 'tense')!.values.push({ id: 'fut', name: 'Future', abbr: 'FUT' });
  T.grammar.categories.find((c) => c.id === 'tense')!.values.find((v) => v.id === 'perf')!.english = { means: 'past' };
  T.grammar.categories.find((c) => c.id === 'mood')!.values.push({ id: 'imp', name: 'Imperative', abbr: 'IMP' });
  const f = (mood: string, tense: string, voice: string, person?: string, number = 'sg') => bundleKey({ mood, tense, voice, ...(person ? { person, number } : {}) });
  const like = (id: string) => T.words.find((w) => w.id === id)!;
  like('venio').overrides![f('ind', 'perf', 'act', '3')] = 'venit';
  T.words.push(
    { ...like('video'), id: 'dono', lemma: 'donat', meanings: [{ gloss: 'praise' }], overrides: { [f('ind', 'prs', 'act', '3')]: 'donat', [f('ind', 'impf', 'act', '3')]: 'donabat', [f('ind', 'fut', 'act', '1')]: 'donam', [f('sbj', 'prs', 'act', '1')]: 'donam', [f('inf', 'prs', 'act')]: 'donare', [f('imp', 'prs', 'pas', '2')]: 'donare' } },
    { ...like('cum_c'), id: 'uta', lemma: 'uta', meanings: [{ gloss: 'as', clauseNeeds: { mood: ['ind'] } }, { gloss: 'so that', clauseNeeds: { mood: ['sbj'] } }] },
    { ...like('quam'), id: 'quam_h', meanings: [{ gloss: 'how' }] },
  );
  T.grammar.syntax!.connectorWordIds!.push('uta', 'quam_h');
  return T;
})();

describe('1.23.0: forms that are two things at once', () => {
  it.each([
    ['Puer venit uta puellam donam.', 'The boy comes, so that I praise the girl.'],
    ['Cum rege puer venit et cantat.', 'The boy comes with the king and sings.'],
    ['Cum puer venit, rex puellam donabat.', 'When the boy came, the king was praising the girl.'],
    ['Rex puellam donabat cum puer venit.', 'The king was praising the girl, when the boy came.'],
    ['Cum puer venit, puella cantat.', 'When the boy comes, the girl sings.'],
    ['Puer altior est quam rex cantat.', 'The boy is higher than the king sings.'],
    ['Puer altior est quam puella.', 'The boy is higher than the girl.'],
    ['Rex dicit quam puella cantat.', 'The king says, how the girl sings.'],
    ['Puellam donare.', 'To praise the girl.'],
    ['Milites puellam donare.', 'The soldiers to praise the girl.'],
    ['Donare a puella.', 'Be praised by the girl.'],
    ['Donare!', 'Be praised!'],
  ])('%s', (s, e) => expect(read(s, C)).toBe(e));
  it('a word picked in the menu stays', () => {
    const s = 'Cum puer venit, rex puellam donabat.';
    const now = checkSentence(C, s).tokens[2].reading;
    const other = now ? 0 : 1;
    expect(renderEnglish(C, checkSentence(C, s, { [-3]: other }))).toBe('When the boy comes, the king was praising the girl.');
  });
});

describe('1.23.1: words with a hyphen', () => {
  const N = lang((T) => T.words.push(word('vento', 'vento', 'a', 'twenty-two', { classId: 'adj1' } as never)));
  it.each([
    ['The boy saw twenty-two houses.', []],
    ['Twenty-two girls run.', []],
    ['The boy saw twenty-three houses.', ['twenty-three']],
    ['The boy saw the well-known girl.', ['well-known']],
    ['Twenty-two girls saw three houses.', ['three']],
    ['The boy saw twenty-three girls and three houses.', ['twenty-three', 'three', 'houses']],
  ])('%s', (en, missing) => expect(built(N, en)[2]).toEqual(missing));
});
