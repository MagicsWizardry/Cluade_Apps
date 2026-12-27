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

/** A case value's English preposition: the author's setting, else a guess from its name. */
export function casePrep(c: Category, valueId: ID): string | undefined {
  const v = c.values.find((x) => x.id === valueId);
  if (!v) return undefined;
  if (v.english?.prep !== undefined) return v.english.prep || undefined;
  return CASE_GUESS.find(([re]) => re.test(v.abbr) || re.test(v.name))?.[1];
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

export const guessCasePrep = (abbr: string, name: string) => CASE_GUESS.find(([re]) => re.test(abbr) || re.test(name))?.[1];
export const guessMeans = (abbr: string, name: string) => MEANS_GUESS.find(([re]) => re.test(abbr) || re.test(name))?.[1];
