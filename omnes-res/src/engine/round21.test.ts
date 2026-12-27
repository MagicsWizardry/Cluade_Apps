import { describe, it, expect } from 'vitest';
import { bigTeles as teles, word } from './telesbig.fixture';
import { latinCases } from './reallangs.fixture';
import { checkSentence, englishToConlang, renderEnglish } from './index';
import type { LanguageDoc } from './types';
const T = teles();
const read = (s: string, L: LanguageDoc = T) => renderEnglish(L, checkSentence(L, s));
const problems = (s: string) => checkSentence(T, s).issues.filter((i) => i.severity !== 'note').map((i) => i.message);
/** Reads as given, with nothing marked. */
const reads = (s: string, english: string) => expect([read(s), problems(s)]).toEqual([english, []]);
/** Built as given, nothing missing, and read back as typed (or as given). */
const both = (english: string, text: string, back = english) => {
  const r = englishToConlang(T, english);
  expect([r.text, r.readBack, r.missing]).toEqual([text, back, []]);
};

describe('1.16.0: building', () => {
  it('1. "says that he can run"', () => {
    both('The boy says that he can run.', 'Kor is gerre tarre dikt.');
    both('The boy said that he could run.', 'Kor is gerre tarre dikat.');
    both('The boy says that he cannot run.', 'Kor is gerre tarre le dikt.');
    both('The envoy says that the king can open the door.', 'Leor monm dopm aprre tarre dikt.');
  });
  it('2. "had run", a participle spelt like the plain verb', () => {
    both('The boy said that the girl had run.', 'Kor tirm gerare dikat.');
  });
  it('3. "I would have sung"', () => {
    both('I would sing.', 'E kakabio.');
    both('I would have sung.', 'E kakavio.');
    both('I would not have sung.', 'E kakavio le.');
  });
  it('4. "would run and sing"', () => {
    both('The boy who would run and sing is good.', 'Kor, wero gerabit ato kakabit, bono rit.');
    both('The boy would run and sing.', 'Kor gerabit, ato kakabit.');
  });
  it('5. a relative clause in the first half of a pair', () => {
    both('Both the boy who sings and the girl run.', 'Ato kor, wero kakt, ato tir gernt.');
    both('Neither the boy who sings nor the girl runs.', 'Leste kor, wero kakt, leste tir gert.');
    both('The king loves the boy who sings and the girl.', 'Mon korm, wero kakt, ato tirm mort.');
  });
  it('6, 7. "both" past an owner, and "Is that my boy and my girl?"', () => {
    both('Both the house of the boy and the girl are good.', 'Ato dom korp ato tir bona rint.');
    both('Is that my boy and my girl?', 'Aroae kor ep ato tir ep rit?');
  });
  it('19. a relative clause inside a relative clause', () => {
    both('The soldier who has the sword that the king gave runs.', 'Drok, wero skelm, werus mon donat, habt, gert.', 'The soldier who has the sword which the king gave runs.');
  });
  it('20. a relative clause inside what is said', () => {
    both('The mother says that the boy who wants to run sees the king.', 'Mater korm, wero gerre vest, monm pure dikt.');
    both('The boy says that the girl who runs is good.', 'Kor tirm, werou gert, bonam rire dikt.');
  });
  it('21. phrases and halves inside what is said or ordered', () => {
    both('The envoy said that the enemies came through the river and took the city.', 'Leor vosesm rivm tru torre ato tolarm kapre dikat.');
    both('The king ordered the soldiers to fight with the sword.', 'Mon drokesm skele ti pugnre iubat.');
    both('The king sent the soldiers to open the door.', 'Mon drokesm dopm aprre misat.');
    both('The boy wants to try to run.', 'Kor gerre provre vest.');
    both('I know that the city is held by the king.', 'E tolarm mone tenreur savo.');
  });
  it('22. "than" right after its noun', () => {
    both('The mountain is taller than the wall of the city.', 'Gorun altoshi mur kwam tolarp rit.');
    both('The mountain is taller than the wall.', 'Gorun altoshi mur kwam rit.');
    both('The girl is taller than the brother of the friend of the king.', 'Tir altashi brod kwam frondp monp rit.');
  });
  it('23. an owner of an owner', () => {
    both('The brother of the friend of the king saw the walls of the great house.', 'Brod frondp monp muresm domp maga puat.');
    both('The mother of the boy and the brother of the king run.', 'Mater korp ato brod monp gernt.');
  });
  it('24. "who has"', () => {
    both('Who has the sword?', 'Openo skelm habt?');
    both('Who has the sword of the king whom the enemies killed?', 'Openo skelm monp, werus voses nekant, habt?');
    both('Who opened the door?', 'Openo dopm aprat?');
  });
  it('25. a second command', () => {
    both('Soldier, take the sword and run to the mountain!', 'Drok, skelm kaps, ato gorunm stu gers!');
    both('Do not run and sing!', 'Gers ler, ato kaks!');
  });
  it('26. a comma before "who"', () => {
    both('They fight with the enemies, who live over the river.', 'Isn vosese, wereno rivm ov vivnt, ti pugnnt.', 'They fight with the enemies who live over the river.');
  });
  it('27. "so that" said by one word', () => {
    both('The boy runs so that the girl sings.', 'Kor gert, pur tir kakt.', 'The boy runs, so that the girl sings.');
  });
  it('a question after "ask"', () => {
    both('The king asks who opened the door.', 'Mon openo dopm aprat rogt.');
    both('The king asked whom the girl loves.', 'Mon openus tir mort rogat.');
    both('The king asks the envoy who opened the door.', 'Mon leorm, wero dopm aprat, rogt.');
  });
});

describe('1.16.0: reading', () => {
  it('10. an owner of an owner', () => {
    reads('Brod frondp monp gert.', 'The brother of the friend of the king runs.');
    reads('Muresm domp monp puo.', 'I see the walls of the house of the king.');
    reads('Brod frondp ato monp gert.', 'The brother of the friend and the king runs.');
  });
  it('11. both halves of what is said', () => {
    reads('Leor vosesm torre ato drokesm fugre dikat.', 'The envoy said that the enemies came and the soldiers fled.');
    reads('Leor vosesm torre, drokesm fugre dikat.', 'The envoy said that the enemies came and the soldiers fled.');
    reads('Mon drokesm stare ato leoresm gerre iubat.', 'The king ordered the soldiers to stand and the envoys to run.');
  });
  it('12. a phrase before an infinitive or participle belongs to it', () => {
    reads('Tolarm mone tenreur savo.', 'I know that the city is held by the king.');
    reads('Mon fube ledito tolarm leskat.', 'The king, having been led by the fear, left the city.');
  });
  it('13. "has to be" keeps its phrases', () => {
    reads('Tolar nokm fad firmanda rit.', 'The city has to be strengthened before the night.');
    reads('Bron drokesd tolare tes tenando rit.', 'The soldiers have to hold the bridge under the city.');
  });
  it('14. an infinitive that hangs on an infinitive', () => {
    reads('Leor monm fugre provre dikt.', 'The envoy says that the king tries to flee.');
    reads('Leor monm tolarm kapre vesre dikt.', 'The envoy says that the king wants to take the city.');
  });
  it('15. a dropped subject is the one of the clause before', () => {
    reads('Tir korm, werus mort, put.', 'The girl sees the boy whom she loves.');
    reads('Kand mater torat, dopm aprat.', 'When the mother came, she opened the door.');
  });
  it('16. a question before "ask"', () => {
    reads('Mon openo dopm aprat rogat.', 'The king asked who opened the door.');
    reads('Mon rogt, openo dopm aprat.', 'The king asks who opened the door.');
  });
  it('17. "came to fight"', () => {
    reads('Drokes pugnre torant.', 'The soldiers came to fight.');
    reads('Drokes pugnre torant, tolarm leskre le, fer tenre.', 'The soldiers came to fight, not to leave the city but to hold it.');
  });
  it('8. a singular verb after "and": only a note', () => {
    const note = /plural/;
    const kinds = (s: string) => checkSentence(T, s).issues.filter((i) => note.test(i.message)).map((i) => i.severity);
    expect(kinds('Kor ato tir gert.')).toEqual(['note']);
    expect(kinds('Kor ato tir gernt.')).toEqual([]);
    expect(kinds('Leste kor leste tir gert.')).toEqual([]);
  });
  it('22. "than" on either side of the owner', () => {
    reads('Gorun altoshi mur tolarp kwam rit.', 'The mountain is taller than the wall of the city.');
    reads('Gorun altoshi mur kwam tolarp rit.', 'The mountain is taller than the wall of the city.');
  });
  it('Latin: both halves of what is said', () => {
    expect(read('Puer dicit puellam cantare et matrem pugnare.', latinCases())).toBe('The boy says that the girl sings and the mother fights.');
  });
});
