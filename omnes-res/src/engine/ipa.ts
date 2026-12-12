/** IPA chart data and phonetic feature lookup. */

export const PLACES = [
  'bilabial',
  'labiodental',
  'dental',
  'alveolar',
  'postalveolar',
  'retroflex',
  'palatal',
  'velar',
  'uvular',
  'pharyngeal',
  'glottal',
] as const;

export const MANNERS = [
  'plosive',
  'nasal',
  'trill',
  'tap',
  'fricative',
  'lateral fricative',
  'approximant',
  'lateral approximant',
] as const;

export type Place = (typeof PLACES)[number] | 'labial-velar' | 'alveolo-palatal' | 'labial-palatal';
export type Manner = (typeof MANNERS)[number] | 'affricate' | 'implosive' | 'ejective' | 'click';

export interface ConsonantInfo {
  ipa: string;
  place: Place;
  manner: Manner;
  voiced: boolean;
}

/** [manner][place] = [voiceless, voiced]; '' = empty cell, null = impossible */
const CHART: Record<string, Record<string, [string, string] | null>> = {
  plosive: {
    bilabial: ['p', 'b'], alveolar: ['t', 'd'], retroflex: ['ʈ', 'ɖ'], palatal: ['c', 'ɟ'],
    velar: ['k', 'ɡ'], uvular: ['q', 'ɢ'], glottal: ['ʔ', ''], pharyngeal: null,
  },
  nasal: {
    bilabial: ['', 'm'], labiodental: ['', 'ɱ'], alveolar: ['', 'n'], retroflex: ['', 'ɳ'],
    palatal: ['', 'ɲ'], velar: ['', 'ŋ'], uvular: ['', 'ɴ'], pharyngeal: null, glottal: null,
  },
  trill: { bilabial: ['', 'ʙ'], alveolar: ['', 'r'], uvular: ['', 'ʀ'], velar: null, glottal: null, pharyngeal: null },
  tap: { labiodental: ['', 'ⱱ'], alveolar: ['', 'ɾ'], retroflex: ['', 'ɽ'], velar: null, glottal: null, pharyngeal: null },
  fricative: {
    bilabial: ['ɸ', 'β'], labiodental: ['f', 'v'], dental: ['θ', 'ð'], alveolar: ['s', 'z'],
    postalveolar: ['ʃ', 'ʒ'], retroflex: ['ʂ', 'ʐ'], palatal: ['ç', 'ʝ'], velar: ['x', 'ɣ'],
    uvular: ['χ', 'ʁ'], pharyngeal: ['ħ', 'ʕ'], glottal: ['h', 'ɦ'],
  },
  'lateral fricative': { alveolar: ['ɬ', 'ɮ'], bilabial: null, labiodental: null, glottal: null, pharyngeal: null },
  approximant: {
    labiodental: ['', 'ʋ'], alveolar: ['', 'ɹ'], retroflex: ['', 'ɻ'], palatal: ['', 'j'], velar: ['', 'ɰ'],
    glottal: null, pharyngeal: null,
  },
  'lateral approximant': {
    alveolar: ['', 'l'], retroflex: ['', 'ɭ'], palatal: ['', 'ʎ'], velar: ['', 'ʟ'],
    bilabial: null, labiodental: null, glottal: null, pharyngeal: null, uvular: null,
  },
};

export function chartCell(manner: string, place: string): [string, string] | null | undefined {
  return CHART[manner]?.[place];
}

export const OTHER_CONSONANTS: ConsonantInfo[] = [
  { ipa: 'ts', place: 'alveolar', manner: 'affricate', voiced: false },
  { ipa: 'dz', place: 'alveolar', manner: 'affricate', voiced: true },
  { ipa: 'tʃ', place: 'postalveolar', manner: 'affricate', voiced: false },
  { ipa: 'dʒ', place: 'postalveolar', manner: 'affricate', voiced: true },
  { ipa: 'tɕ', place: 'alveolo-palatal', manner: 'affricate', voiced: false },
  { ipa: 'dʑ', place: 'alveolo-palatal', manner: 'affricate', voiced: true },
  { ipa: 'ʈʂ', place: 'retroflex', manner: 'affricate', voiced: false },
  { ipa: 'pf', place: 'labiodental', manner: 'affricate', voiced: false },
  { ipa: 'tɬ', place: 'alveolar', manner: 'affricate', voiced: false },
  { ipa: 'kx', place: 'velar', manner: 'affricate', voiced: false },
  { ipa: 'ɕ', place: 'alveolo-palatal', manner: 'fricative', voiced: false },
  { ipa: 'ʑ', place: 'alveolo-palatal', manner: 'fricative', voiced: true },
  { ipa: 'w', place: 'labial-velar', manner: 'approximant', voiced: true },
  { ipa: 'ʍ', place: 'labial-velar', manner: 'fricative', voiced: false },
  { ipa: 'ɥ', place: 'labial-palatal', manner: 'approximant', voiced: true },
  { ipa: 'ɺ', place: 'alveolar', manner: 'tap', voiced: true },
  { ipa: 'ɓ', place: 'bilabial', manner: 'implosive', voiced: true },
  { ipa: 'ɗ', place: 'alveolar', manner: 'implosive', voiced: true },
  { ipa: 'ʄ', place: 'palatal', manner: 'implosive', voiced: true },
  { ipa: 'ɠ', place: 'velar', manner: 'implosive', voiced: true },
  { ipa: 'pʼ', place: 'bilabial', manner: 'ejective', voiced: false },
  { ipa: 'tʼ', place: 'alveolar', manner: 'ejective', voiced: false },
  { ipa: 'kʼ', place: 'velar', manner: 'ejective', voiced: false },
  { ipa: 'ʘ', place: 'bilabial', manner: 'click', voiced: false },
  { ipa: 'ǀ', place: 'dental', manner: 'click', voiced: false },
  { ipa: 'ǃ', place: 'postalveolar', manner: 'click', voiced: false },
  { ipa: 'ǂ', place: 'palatal', manner: 'click', voiced: false },
  { ipa: 'ǁ', place: 'alveolar', manner: 'click', voiced: false },
];

export const HEIGHTS = ['close', 'near-close', 'close-mid', 'mid', 'open-mid', 'near-open', 'open'] as const;
export const BACKNESS = ['front', 'central', 'back'] as const;

export interface VowelInfo {
  ipa: string;
  height: (typeof HEIGHTS)[number];
  backness: (typeof BACKNESS)[number];
  rounded: boolean;
}

export const VOWELS: VowelInfo[] = [
  { ipa: 'i', height: 'close', backness: 'front', rounded: false },
  { ipa: 'y', height: 'close', backness: 'front', rounded: true },
  { ipa: 'ɨ', height: 'close', backness: 'central', rounded: false },
  { ipa: 'ʉ', height: 'close', backness: 'central', rounded: true },
  { ipa: 'ɯ', height: 'close', backness: 'back', rounded: false },
  { ipa: 'u', height: 'close', backness: 'back', rounded: true },
  { ipa: 'ɪ', height: 'near-close', backness: 'front', rounded: false },
  { ipa: 'ʏ', height: 'near-close', backness: 'front', rounded: true },
  { ipa: 'ʊ', height: 'near-close', backness: 'back', rounded: true },
  { ipa: 'e', height: 'close-mid', backness: 'front', rounded: false },
  { ipa: 'ø', height: 'close-mid', backness: 'front', rounded: true },
  { ipa: 'ɘ', height: 'close-mid', backness: 'central', rounded: false },
  { ipa: 'ɵ', height: 'close-mid', backness: 'central', rounded: true },
  { ipa: 'ɤ', height: 'close-mid', backness: 'back', rounded: false },
  { ipa: 'o', height: 'close-mid', backness: 'back', rounded: true },
  { ipa: 'ə', height: 'mid', backness: 'central', rounded: false },
  { ipa: 'ɛ', height: 'open-mid', backness: 'front', rounded: false },
  { ipa: 'œ', height: 'open-mid', backness: 'front', rounded: true },
  { ipa: 'ɜ', height: 'open-mid', backness: 'central', rounded: false },
  { ipa: 'ɞ', height: 'open-mid', backness: 'central', rounded: true },
  { ipa: 'ʌ', height: 'open-mid', backness: 'back', rounded: false },
  { ipa: 'ɔ', height: 'open-mid', backness: 'back', rounded: true },
  { ipa: 'æ', height: 'near-open', backness: 'front', rounded: false },
  { ipa: 'ɐ', height: 'near-open', backness: 'central', rounded: false },
  { ipa: 'a', height: 'open', backness: 'front', rounded: false },
  { ipa: 'ɶ', height: 'open', backness: 'front', rounded: true },
  { ipa: 'ɑ', height: 'open', backness: 'back', rounded: false },
  { ipa: 'ɒ', height: 'open', backness: 'back', rounded: true },
];

/** Modifiers usable to build custom sounds. */
export const MODIFIERS: { mark: string; name: string; combining?: boolean }[] = [
  { mark: 'ː', name: 'long' },
  { mark: 'ʰ', name: 'aspirated' },
  { mark: 'ʷ', name: 'labialized' },
  { mark: 'ʲ', name: 'palatalized' },
  { mark: 'ˠ', name: 'velarized' },
  { mark: 'ˤ', name: 'pharyngealized' },
  { mark: 'ʼ', name: 'ejective' },
  { mark: '̃', name: 'nasalized', combining: true },
  { mark: '̥', name: 'voiceless', combining: true },
  { mark: '̬', name: 'voiced', combining: true },
  { mark: '̩', name: 'syllabic', combining: true },
  { mark: '̯', name: 'non-syllabic', combining: true },
  { mark: '͡', name: 'tie bar', combining: true },
  { mark: '́', name: 'high tone', combining: true },
  { mark: '̀', name: 'low tone', combining: true },
];

const MODIFIER_LETTERS = new Set(['ː', 'ˑ', 'ʰ', 'ʷ', 'ʲ', 'ˠ', 'ˤ', 'ʼ', 'ⁿ', 'ˡ', '˞']);

export function isCombining(ch: string): boolean {
  return /\p{M}/u.test(ch) || MODIFIER_LETTERS.has(ch);
}

const consonantMap = new Map<string, ConsonantInfo>();
for (const [manner, row] of Object.entries(CHART)) {
  for (const [place, cell] of Object.entries(row)) {
    if (!cell) continue;
    cell.forEach((ipa, i) => {
      if (ipa) consonantMap.set(ipa, { ipa, place: place as Place, manner: manner as Manner, voiced: i === 1 });
    });
  }
}
for (const c of OTHER_CONSONANTS) consonantMap.set(c.ipa, c);
consonantMap.set('g', { ipa: 'g', place: 'velar', manner: 'plosive', voiced: true });
const vowelMap = new Map(VOWELS.map((v) => [v.ipa, v]));

export interface Features {
  type: 'consonant' | 'vowel' | 'unknown';
  consonant?: ConsonantInfo;
  vowel?: VowelInfo;
  mods: string[];
  base: string;
}

/** Strip modifiers and look up the base sound. */
export function features(seg: string): Features {
  const chars = [...seg.normalize('NFD')];
  const mods: string[] = [];
  const baseChars: string[] = [];
  for (const ch of chars) {
    if (isCombining(ch) && ch !== '͡') mods.push(ch);
    else if (ch !== '͡') baseChars.push(ch);
  }
  const base = baseChars.join('').normalize('NFC');
  if (consonantMap.has(base)) return { type: 'consonant', consonant: consonantMap.get(base), mods, base };
  if (vowelMap.has(base)) return { type: 'vowel', vowel: vowelMap.get(base), mods, base };
  // Diphthongs / clusters: classify by first base char.
  const first = baseChars[0];
  if (first && vowelMap.has(first)) return { type: 'vowel', vowel: vowelMap.get(first), mods, base };
  if (first && consonantMap.has(first)) return { type: 'consonant', consonant: consonantMap.get(first), mods, base };
  return { type: 'unknown', mods, base };
}

export function isVowel(seg: string): boolean {
  const f = features(seg);
  return f.type === 'vowel' || f.mods.includes('̩');
}

const MOD_NAMES = new Map(MODIFIERS.map((m) => [m.mark, m.name]));

export function describe(seg: string): string {
  const f = features(seg);
  const mods = f.mods.map((m) => MOD_NAMES.get(m)).filter(Boolean) as string[];
  if (f.type === 'consonant' && f.consonant) {
    const c = f.consonant;
    const base = f.base === c.ipa ? '' : ' (cluster)';
    return [...mods, c.voiced ? 'voiced' : 'voiceless', c.place, c.manner].join(' ') + base;
  }
  if (f.type === 'vowel' && f.vowel) {
    const v = f.vowel;
    const diph = [...f.base].length > 1 ? ' (diphthong)' : '';
    return [...mods, v.height, v.backness, v.rounded ? 'rounded' : 'unrounded', 'vowel'].join(' ') + diph;
  }
  return 'custom sound';
}

/** Natural classes for automatic sound groups. */
export const NATURAL_CLASSES: { key: string; name: string; symbol: string; test: (s: string) => boolean }[] = [
  { key: 'consonant', name: 'Consonants', symbol: 'C', test: (s) => !isVowel(s) },
  { key: 'vowel', name: 'Vowels', symbol: 'V', test: (s) => isVowel(s) },
  { key: 'stop', name: 'Stops', symbol: 'P', test: (s) => features(s).consonant?.manner === 'plosive' },
  { key: 'nasal', name: 'Nasals', symbol: 'N', test: (s) => features(s).consonant?.manner === 'nasal' },
  { key: 'fricative', name: 'Fricatives', symbol: 'F', test: (s) => /fricative/.test(features(s).consonant?.manner ?? '') },
  { key: 'affricate', name: 'Affricates', symbol: 'A', test: (s) => features(s).consonant?.manner === 'affricate' },
  {
    key: 'liquid', name: 'Liquids', symbol: 'L',
    test: (s) => {
      const c = features(s).consonant;
      return !!c && (c.manner === 'lateral approximant' || c.manner === 'trill' || c.manner === 'tap' || s === 'ɹ' || s === 'ɻ');
    },
  },
  { key: 'glide', name: 'Glides', symbol: 'G', test: (s) => ['j', 'w', 'ɥ', 'ɰ'].includes(features(s).base) },
  { key: 'sibilant', name: 'Sibilants', symbol: 'S', test: (s) => /[szʃʒɕʑʂʐ]/.test(features(s).base) && !isVowel(s) },
  { key: 'voiced', name: 'Voiced consonants', symbol: 'D', test: (s) => !isVowel(s) && !!features(s).consonant?.voiced },
  { key: 'voiceless', name: 'Voiceless consonants', symbol: 'T', test: (s) => !isVowel(s) && features(s).consonant?.voiced === false },
  { key: 'labial', name: 'Labials', symbol: 'B', test: (s) => /bilabial|labiodental|labial/.test(features(s).consonant?.place ?? '') },
  { key: 'velar', name: 'Velars', symbol: 'K', test: (s) => /velar/.test(features(s).consonant?.place ?? '') && features(s).consonant?.place !== 'labial-velar' },
  { key: 'front', name: 'Front vowels', symbol: 'E', test: (s) => features(s).vowel?.backness === 'front' },
  { key: 'back', name: 'Back vowels', symbol: 'O', test: (s) => features(s).vowel?.backness === 'back' },
  { key: 'high', name: 'High vowels', symbol: 'I', test: (s) => /close/.test(features(s).vowel?.height ?? '') && !/mid/.test(features(s).vowel?.height ?? '') },
  { key: 'low', name: 'Low vowels', symbol: 'U', test: (s) => /open/.test(features(s).vowel?.height ?? '') && !/mid/.test(features(s).vowel?.height ?? '') },
  { key: 'long', name: 'Long sounds', symbol: 'Y', test: (s) => s.includes('ː') },
];

/** Common diacritics and letters for the copy/paste character page. */
export const CHARACTER_SETS: { name: string; chars: string[] }[] = [
  { name: 'Macrons', chars: [...'āēīōūȳĀĒĪŌŪȲǣ'] },
  { name: 'Acute', chars: [...'áéíóúýśźńćĺŕÁÉÍÓÚÝŚŹŃĆ'] },
  { name: 'Grave', chars: [...'àèìòùǹÀÈÌÒÙ'] },
  { name: 'Circumflex', chars: [...'âêîôûŷĉĝĥĵŝẑÂÊÎÔÛĈĜĤĴŜ'] },
  { name: 'Diaeresis', chars: [...'äëïöüÿẅÄËÏÖÜŸ'] },
  { name: 'Caron', chars: [...'ǎěǐǒǔčďěǧȟǩľňřšťžČĎŇŘŠŤŽ'] },
  { name: 'Tilde', chars: [...'ãẽĩõũỹñÃẼĨÕŨÑ'] },
  { name: 'Breve', chars: [...'ăĕĭŏŭĂĔĬŎŬ'] },
  { name: 'Dot', chars: [...'ȧėġżạẹịọụḍḥḷṃṇṛṣṭẓ'] },
  { name: 'Ring, ogonek, cedilla', chars: [...'åůąęįǫųçşţÅŮĄĘÇŞ'] },
  { name: 'Other letters', chars: [...'æœøþðßŋħłđƀɨʉəɛɔʔʕ'] },
  { name: 'Combining marks (type after a letter)', chars: ['́', '̀', '̂', '̄', '̆', '̈', '̌', '̃', '̇', '̣', '̱', '̨'] },
  { name: 'Punctuation', chars: [...'’ʻʼ‘“”«»‹›·•—–…¡¿'] },
];
