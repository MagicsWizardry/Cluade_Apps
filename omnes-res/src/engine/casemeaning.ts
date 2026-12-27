/** What a case or verb value means in English: the author's setting, else a guess from its name. */
import type { Category, EnglishMeans, ID } from './types';

const CASE_GUESS: [RegExp, string][] = [
  [/^(LOC|INE|INESS)$|^locative|^inessive/i, 'in'],
  [/^(ALL|LAT)$|^allative|^lative/i, 'to'],
  [/^(ILL)$|^illative/i, 'into'],
  [/^(ABL)$|^ablative/i, 'from'],
  [/^(ELA)$|^elative/i, 'out of'],
  [/^(ADE)$|^adessive/i, 'at'],
  [/^(INS|INST|INSTR)$|^instrumental/i, 'with'],
  [/^(COM)$|^comitative/i, 'with'],
  [/^(DAT)$|^dative/i, 'to'],
  [/^(GEN)$|^genitive/i, 'of'],
  [/^(PERL|PROL)$|^perlative|^prolative/i, 'through'],
  [/^(BEN)$|^benefactive/i, 'for'],
  [/^(ESS)$|^essive/i, 'as'],
  [/^(ACC)$|^accusative/i, 'to'],
];

const MEANS_GUESS: [RegExp, EnglishMeans][] = [
  [/^(PLUP|PLPF|PLU)$|^pluperfect/i, 'pluperfect'],
  [/^(FUTPRF|FPRF)$|^future.perfect/i, 'futurePerfect'],
  [/^(IMPF|IPRF)$|^imperfect$/i, 'imperfect'],
  [/^(IPFV|PROG|CONT)$|^imperfective|^progressive|^continuous/i, 'progressive'],
  [/^(PFV)$|^perfective/i, 'none'],
  [/^(PRF|PERF)$|^perfect/i, 'perfect'],
  [/^(PST|PAST|PRET)$|^past|^preterite|^aorist/i, 'past'],
  [/^(PRS|PRES|NPST)$|^present|^non-?past/i, 'present'],
  [/^(FUT)$|^future/i, 'future'],
  [/^(SBJV|SUBJ|SBJ)$|^subjunctive/i, 'subjunctive'],
  [/^(COND)$|^conditional/i, 'conditional'],
  [/^(IMP|IMPV|IMPR)$|^imperative/i, 'imperative'],
  [/^(INF)$|^infinitive/i, 'infinitive'],
  [/^(PASS|PAS)$|^passive/i, 'passive'],
  [/^(ACT)$|^active/i, 'active'],
  [/^(IND)$|^indicative/i, 'indicative'],
  [/^(CMPR|COMP|CMP)$|^comparative/i, 'comparative'],
  [/^(SUP|SUPL|SPRL)$|^superlative/i, 'superlative'],
];

// what else a case usually says, for building only when the author has set nothing ("for the girl": the dative)
const CASE_ALSO: Record<string, string[]> = { DAT: ['for'], LOC: ['at'], INS: ['by'] };

/** A case value's English prepositions, the usual one first: the author's setting ("to; for"), else a guess from its name. */
export function casePreps(c: Category, valueId: ID): string[] {
  const v = c.values.find((x) => x.id === valueId);
  if (!v) return [];
  if (v.english?.prep !== undefined) return splitPreps(v.english.prep);
  const g = guessCasePrep(v.abbr, v.name);
  return g ? [g] : [];
}

export const splitPreps = (s: string) => [...new Set(s.split(/[;,/]/).map((x) => x.trim().toLowerCase()).filter(Boolean))];

/** A case value's usual English preposition. */
export const casePrep = (c: Category, valueId: ID): string | undefined => casePreps(c, valueId)[0];

/** Whether a case with no English set can say this preposition too, from its name. */
export function caseMayMean(c: Category, valueId: ID, prep: string): boolean {
  const v = c.values.find((x) => x.id === valueId);
  if (!v || v.english?.prep !== undefined) return false;
  const k = /^dat(ive)?$/i.test(v.abbr) || /^dative/i.test(v.name) ? 'DAT' : /^LOC$/i.test(v.abbr) || /^locative/i.test(v.name) ? 'LOC' : /^INS(TR?)?$/i.test(v.abbr) || /^instrumental/i.test(v.name) ? 'INS' : '';
  return !!CASE_ALSO[k]?.includes(prep);
}

// (asked for thousands of times while a sentence is read)
const meansGuessed = new Map<string, EnglishMeans | undefined>();

/** A verb value's English meaning: the author's setting, else a guess from its name. */
export function valueMeans(c: Category, valueId: ID): EnglishMeans | undefined {
  const v = c.values.find((x) => x.id === valueId);
  if (!v) return undefined;
  if (v.english?.means) return v.english.means;
  const k = `${v.abbr}\n${v.name}`;
  if (!meansGuessed.has(k)) meansGuessed.set(k, MEANS_GUESS.find(([re]) => re.test(v.abbr) || re.test(v.name))?.[1]);
  return meansGuessed.get(k);
}

/** Every English meaning of a verb value, the usual one first. */
export function valueMeansAll(c: Category, valueId: ID): EnglishMeans[] {
  const m = valueMeans(c, valueId);
  const also = c.values.find((x) => x.id === valueId)?.english?.also ?? [];
  return m ? [m, ...also.filter((x) => x !== m)] : [];
}

export const guessCasePrep = (abbr: string, name: string) => CASE_GUESS.find(([re]) => re.test(abbr) || re.test(name))?.[1];
export const guessMeans = (abbr: string, name: string) => MEANS_GUESS.find(([re]) => re.test(abbr) || re.test(name))?.[1];

/** Whether a category value is masculine, feminine or neuter, by its abbreviation or name (not "First"). */
export function genderOf(c: Category, vid: ID): 'm' | 'f' | 'n' | undefined {
  const v = c.values.find((x) => x.id === vid);
  if (!v) return undefined;
  const a = v.abbr.toUpperCase();
  if (a === 'M' || a === 'MASC' || /^masc/i.test(v.name)) return 'm';
  if (a === 'F' || a === 'FEM' || /^fem/i.test(v.name)) return 'f';
  if (a === 'N' || a === 'NEUT' || /^neut/i.test(v.name)) return 'n';
  return undefined;
}
