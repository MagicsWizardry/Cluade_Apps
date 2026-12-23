import { fixture as base } from './latin.fixture';
import type { LanguageDoc, Word } from './types';

/**
 * Shaped like the author's Teles where it trips the checker: a part of speech called "Personal Pronoun"
 * (ppro) with one pronoun inflected for person, gender, case and number, whose object form is the same
 * for every person (esd = me / you / it); "sid", both the joiner "if" and the dative of si "power";
 * a comparative degree with a word for "than" (yer); and two words for "not" (statements and commands).
 */
export function fixture(): LanguageDoc {
  const L = base();
  const g = L.grammar;
  for (const x of ['y', 'h']) if (!L.orthography.entries.some((e) => e.ipa === x)) L.orthography.entries.push({ ipa: x, spelling: x });
  // the subjunctive: -i- before the person ending (larit = may he praise)
  for (const c of g.classes.filter((c) => c.posId === 'v')) c.slots.splice(1, 0, { id: 'md', name: 'mood', rules: [{ id: 'sbj', when: { mood: ['sbj'] }, op: { type: 'suffix', affix: 'i' } }] });
  // a degree for adjectives: -shi = comparative
  g.categories.push({ id: 'deg', name: 'Degree', values: [{ id: 'pos', name: 'Positive', abbr: 'POS' }, { id: 'cmp', name: 'Comparative', abbr: 'CMPR' }] });
  const adjPos = g.partsOfSpeech.find((p) => p.id === 'a')!;
  adjPos.categoryIds = [...adjPos.categoryIds, 'deg'];
  g.classes.find((c) => c.id === 'adj1')!.slots.push({ id: 'dg', name: 'degree', rules: [{ id: 'cmp', when: { deg: ['cmp'] }, op: { type: 'suffix', affix: 'ʃi' } }] });
  L.orthography.entries.push({ ipa: 'ʃ', spelling: 'sh' });
  L.phonology.phonemes.push({ ipa: 'ʃ', weight: 1 });
  // the personal pronoun: e (I), tu (you), es (he/she/it); object form esd for every person
  g.partsOfSpeech.push({ id: 'ppro', name: 'Personal Pronoun', abbr: 'ppro', categoryIds: ['person', 'gender', 'case', 'number'] });
  g.classes.push({
    id: 'pp1',
    name: 'Personal pronoun',
    posId: 'ppro',
    stems: [],
    boundaryRules: [],
    slots: [],
  });
  const word = (id: string, lemma: string, posId: string, gloss: string, extra: Partial<Word> = {}): Word => ({
    id, lemma, posId, meanings: [{ gloss }], tags: [], overrides: {}, stems: {}, origin: { type: 'root' }, created: 0, updated: 0, ...extra,
  });
  const part = g.partsOfSpeech.find((p) => p.name === 'Particle')!.id;
  g.partsOfSpeech.push({ id: 'conj', name: 'Conjunction', abbr: 'conj', categoryIds: [] });
  L.words.push(
    word('ppro_es', 'es', 'ppro', 'personal pronouns', { classId: 'pp1', overrides: pronounForms() }),
    word('si', 'si', 'n', 'power', { classId: 'n1', fixed: { gender: 'm' }, kinds: ['idea'] }),
    word('sid', 'sid', 'conj', 'if'),
    word('yer', 'kwam', part, 'than'),
    word('le', 'le', part, 'not'),
    word('ler', 'ler', part, 'not'),
    word('kor', 'kor', 'n', 'boy', { classId: 'n1', fixed: { gender: 'm' }, kinds: ['person'] }),
    word('pu', 'pu', 'v', 'see', { classId: 'c1', valency: 'transitive' }),
  );
  // a neuter, a genitive (-p after a vowel… here simply -p) and an imperative (-s): kors = the boy's, pus = see!
  g.categories.find((c) => c.id === 'gender')!.values.push({ id: 'n', name: 'Neuter', abbr: 'N' });
  g.categories.find((c) => c.id === 'case')!.values.push({ id: 'gen', name: 'Genitive', abbr: 'GEN', english: { prep: 'of' } });
  g.categories.find((c) => c.id === 'mood')!.values.push({ id: 'imp', name: 'Imperative', abbr: 'IMP' });
  g.classes.find((c) => c.id === 'n1')!.slots[0].rules.push({ id: 'gen', when: { case: ['gen'] }, op: { type: 'suffix', affix: 'p' } });
  for (const c of g.classes.filter((c) => c.posId === 'v')) c.slots.splice(1, 0, { id: 'imp', name: 'imperative', rules: [{ id: 'imp', when: { mood: ['imp'] }, op: { type: 'suffix', affix: 's' } }] });
  // "to be" is ri- here (rit = is), so that "es" is only ever the pronoun, as in Teles
  L.words.find((w) => w.id === 'es')!.lemma = 'ri';
  // the dative of si is "sid" (si + d)
  g.classes.find((c) => c.id === 'n1')!.slots[0].rules.find((r) => r.id === 'dat')!.op = { type: 'suffix', affix: 'd' };
  g.syntax = {
    ...g.syntax!,
    connectorWordIds: [...(g.syntax!.connectorWordIds ?? []), 'sid'],
    adposition: 'post',
    comparison: { degree: { deg: 'cmp' }, marking: 'word', wordId: 'yer' },
    command: { verbBundle: { mood: 'imp' } },
    roleMarking: { ...g.syntax!.roleMarking, possessor: { case: 'gen' } },
    genitive: 'after',
  };
  return L;
}

/**
 * Like Teles: nominative e (I), es (you), is/as/es (he/she/it); accusative es, es, is/as/es; genitive +p
 * (ep = my, isp = his); plural +n.
 */
function pronounForms(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const person of ['1', '2', '3'])
    for (const kase of ['nom', 'acc', 'gen', 'dat', 'ins'])
      for (const number of ['sg', 'pl'])
        for (const gender of ['m', 'f', 'n']) {
          const key = `case=${kase}|gender=${gender}|number=${number}|person=${person}`;
          const third = gender === 'm' ? 'is' : gender === 'f' ? 'as' : 'es';
          const nom = person === '1' ? 'e' : person === '2' ? 'es' : third;
          const acc = person === '3' ? third : 'es';
          const stem = kase === 'nom' ? nom : kase === 'acc' ? acc : kase === 'gen' ? nom + 'p' : nom + kase;
          out[key] = stem + (number === 'pl' ? 'n' : '');
        }
  return out;
}
