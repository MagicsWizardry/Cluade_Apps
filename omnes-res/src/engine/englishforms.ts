// English word forms, shared by practice sentences, reading back and the English reader: irregular verbs
// and plurals, consonant doubling by stress (submitted, but visited), -ing and -s forms.

/** Irregular verbs: base → [past, past participle]. */
const IRREGULAR = `
arise arose arisen|awake awoke awoken|be was been|bear bore borne|beat beat beaten|become became become|begin began begun|bend bent bent|bet bet bet|bid bid bid|
bind bound bound|bite bit bitten|bleed bled bled|blow blew blown|break broke broken|breed bred bred|bring brought brought|broadcast broadcast broadcast|
build built built|burn burned burned|burst burst burst|buy bought bought|cast cast cast|catch caught caught|choose chose chosen|cling clung clung|come came come|
cost cost cost|creep crept crept|cut cut cut|deal dealt dealt|dig dug dug|dive dove dived|do did done|draw drew drawn|dream dreamed dreamed|drink drank drunk|
drive drove driven|dwell dwelt dwelt|eat ate eaten|fall fell fallen|feed fed fed|feel felt felt|fight fought fought|find found found|flee fled fled|fling flung flung|
fly flew flown|forbid forbade forbidden|forecast forecast forecast|foresee foresaw foreseen|foretell foretold foretold|forget forgot forgotten|forgive forgave forgiven|
forsake forsook forsaken|freeze froze frozen|get got gotten|give gave given|go went gone|grind ground ground|grow grew grown|hang hung hung|have had had|hear heard heard|
hide hid hidden|hit hit hit|hold held held|hurt hurt hurt|keep kept kept|kneel knelt knelt|knit knit knit|know knew known|lay laid laid|lead led led|lean leaned leaned|
leap leapt leapt|learn learned learned|leave left left|lend lent lent|let let let|lie lay lain|light lit lit|lose lost lost|make made made|mean meant meant|meet met met|
mislead misled misled|mistake mistook mistaken|misunderstand misunderstood misunderstood|mow mowed mown|overcome overcame overcome|overtake overtook overtaken|
overthrow overthrew overthrown|pay paid paid|prove proved proven|put put put|quit quit quit|read read read|rid rid rid|ride rode ridden|ring rang rung|rise rose risen|
run ran run|saw sawed sawn|say said said|see saw seen|seek sought sought|sell sold sold|send sent sent|set set set|sew sewed sewn|shake shook shaken|shear sheared shorn|
shed shed shed|shine shone shone|shoot shot shot|show showed shown|shrink shrank shrunk|shut shut shut|sing sang sung|sink sank sunk|sit sat sat|slay slew slain|
sleep slept slept|slide slid slid|sling slung slung|slit slit slit|smite smote smitten|sow sowed sown|speak spoke spoken|speed sped sped|spend spent spent|spill spilled spilled|
spin spun spun|spit spat spat|split split split|spoil spoiled spoiled|spread spread spread|spring sprang sprung|stand stood stood|steal stole stolen|stick stuck stuck|
sting stung stung|stink stank stunk|stride strode stridden|strike struck struck|string strung strung|strive strove striven|swear swore sworn|sweep swept swept|
swell swelled swollen|swim swam swum|swing swung swung|take took taken|teach taught taught|tear tore torn|tell told told|think thought thought|throw threw thrown|
thrust thrust thrust|tread trod trodden|understand understood understood|undertake undertook undertaken|undo undid undone|upset upset upset|wake woke woken|
wear wore worn|weave wove woven|wed wed wed|weep wept wept|win won won|wind wound wound|withdraw withdrew withdrawn|withhold withheld withheld|withstand withstood withstood|
wring wrung wrung|write wrote written|outrun outran outrun|outgrow outgrew outgrown|rebuild rebuilt rebuilt|redo redid redone|remake remade remade|rewrite rewrote rewritten|
retell retold retold|sell sold sold|behold beheld beheld|beget begot begotten|bestride bestrode bestridden|uphold upheld upheld|underlie underlay underlain|
`;
export const IRREGULAR_VERBS: Record<string, [string, string]> = Object.fromEntries(
  IRREGULAR.split('|')
    .map((x) => x.trim().split(/\s+/))
    .filter((x) => x.length === 3)
    .map(([b, p, pp]) => [b, [p, pp]]),
);

/** Verbs ending in a stressed syllable, so the last consonant doubles: submitted, beginning, preferred. */
const FINAL_STRESS = new Set(
  `admit commit submit permit omit emit transmit remit acquit outwit befit refit begin forget beget occur recur incur concur deter defer prefer refer confer infer transfer
  regret control patrol compel expel propel repel dispel excel rebel extol distil instil enrol annul abhor allot equip unwrap embed upset forbid imbed abet
  repel outdo overrun underpin format kidnap overlap`.split(/\s+/).filter(Boolean),
);

const vowelGroups = (w: string) => (w.match(/[aeiou]+|y(?![aeiou])/g) ?? []).length;

/** The last consonant doubles before -ed / -ing: one-syllable CVC words, and longer ones stressed at the end. */
const PREFIXES = ['re', 'un', 'over', 'under', 'out', 'mis', 'pre', 'dis', 'co', 'inter', 'sub', 'trans'];
export function doublesFinal(v: string): boolean {
  // "qu" sounds as a consonant: quit, quiz, equip
  const k = v.replace(/qu/g, 'kw');
  if (/^[aeiou][bdgmnprt]$/.test(k)) return true; // up → upped
  if (!/[^aeiou][aeiou][bcdfgklmnprstvz]$/.test(k) || /(w|x|y)$/.test(k)) return false;
  if (vowelGroups(k) === 1) return true;
  // stressed at the end: admit, begin, and the same with a prefix (readmit, overcommit), not "vomit"
  return FINAL_STRESS.has(v) || [...FINAL_STRESS].some((x) => v.endsWith(x) && PREFIXES.includes(v.slice(0, -x.length)));
}

const ingBase = (v: string) => {
  if (v === 'be' || v === 'see' || v === 'flee' || v === 'agree' || v === 'free' || v === 'knee' || v === 'dye' || v === 'eye' || v === 'singe') return v + 'ing';
  if (v.endsWith('ie')) return v.slice(0, -2) + 'ying';
  if (/[^aeiouy]e$/.test(v) || /[^e]ue$/.test(v)) return v.slice(0, -1) + 'ing';
  if (/[^aeiou]ic$/.test(v)) return v + 'king'; // panicking, picnicking
  if (doublesFinal(v)) return v + v.slice(-1) + 'ing';
  return v + 'ing';
};

/** An irregular verb with a prefix: undergo (under + go), repay, reset, input, output, offset. */
const VERB_PREFIXES = ['under', 'over', 'out', 'with', 'fore', 'mis', 're', 'up', 'in', 'off', 'by'];
function prefixed(v: string): [string, string] | undefined {
  for (const p of VERB_PREFIXES) if (v.startsWith(p) && v.length > p.length + 1 && IRREGULAR_VERBS[v.slice(p.length)]) return [p, v.slice(p.length)];
  return undefined;
}

/** praise → praised; submit → submitted; visit → visited; panic → panicked; go → went. */
export function englishPast(v: string): string {
  if (IRREGULAR_VERBS[v]) return IRREGULAR_VERBS[v][0];
  const px = prefixed(v);
  if (px) return px[0] + IRREGULAR_VERBS[px[1]][0];
  if (/ee$/.test(v)) return v + 'd';
  if (v.endsWith('e')) return v + 'd';
  if (/[^aeiou]y$/.test(v)) return v.slice(0, -1) + 'ied';
  if (/[^aeiou]ic$/.test(v)) return v + 'ked';
  if (doublesFinal(v)) return v + v.slice(-1) + 'ed';
  return v + 'ed';
}

export function englishPastParticiple(v: string): string {
  const px = !IRREGULAR_VERBS[v] ? prefixed(v) : undefined;
  if (px) return px[0] + IRREGULAR_VERBS[px[1]][1];
  return IRREGULAR_VERBS[v]?.[1] ?? englishPast(v);
}

export function englishIng(v: string): string {
  // a prefixed verb doubles as its last part does: outrunning, upsetting, forgetting
  const px = prefixed(v);
  return px ? px[0] + ingBase(px[1]) : ingBase(v);
}

/** Verbs whose -s form adds -es after o: goes, does, echoes, vetoes (but radios, videos). */
const O_ES = new Set(['go', 'do', 'echo', 'veto', 'torpedo', 'undo', 'redo', 'outdo', 'forgo', 'overdo', 'embargo']);
export function englishThird(v: string): string {
  const px = !IRREGULAR_VERBS[v] ? prefixed(v) : undefined;
  if (px) return px[0] + englishThird(px[1]);
  if (v === 'be') return 'is';
  if (v === 'have') return 'has';
  if (v.endsWith('o')) return O_ES.has(v) ? v + 'es' : v + 's';
  if (/(s|x|z|ch|sh)$/.test(v)) return v + (/[^aeiou][aeiou]z$/.test(v.replace(/qu/g, 'kw')) && vowelGroups(v.replace(/qu/g, 'kw')) === 1 ? 'zes' : 'es');
  if (/[^aeiou]y$/.test(v)) return v.slice(0, -1) + 'ies';
  return v + 's';
}

/** Whether the past and the base form are the same (put, cut, spread): the tense must come from elsewhere. */
export const pastIsBase = (v: string) => IRREGULAR_VERBS[v]?.[0] === v;

// ------------------------------------------------------------------ nouns

export const IRREGULAR_PLURALS: Record<string, string> = {
  man: 'men', woman: 'women', child: 'children', person: 'people', foot: 'feet', tooth: 'teeth', goose: 'geese', mouse: 'mice', louse: 'lice', ox: 'oxen', die: 'dice',
  // unchanged
  fish: 'fish', sheep: 'sheep', deer: 'deer', series: 'series', species: 'species', aircraft: 'aircraft', spacecraft: 'spacecraft', means: 'means', moose: 'moose',
  salmon: 'salmon', trout: 'trout', swine: 'swine', bison: 'bison', offspring: 'offspring', headquarters: 'headquarters', news: 'news', crossroads: 'crossroads',
  // -f / -fe → -ves
  wolf: 'wolves', knife: 'knives', leaf: 'leaves', life: 'lives', wife: 'wives', elf: 'elves', half: 'halves', thief: 'thieves', loaf: 'loaves', shelf: 'shelves',
  self: 'selves', calf: 'calves', sheaf: 'sheaves', scarf: 'scarves', wharf: 'wharves', hoof: 'hooves', dwarf: 'dwarves',
  // -o → -oes
  hero: 'heroes', potato: 'potatoes', tomato: 'tomatoes', echo: 'echoes', veto: 'vetoes', torpedo: 'torpedoes', volcano: 'volcanoes', mosquito: 'mosquitoes', tornado: 'tornadoes',
  domino: 'dominoes', embargo: 'embargoes',
  // Latin and Greek
  cactus: 'cacti', fungus: 'fungi', nucleus: 'nuclei', radius: 'radii', stimulus: 'stimuli', alumnus: 'alumni', datum: 'data', medium: 'media', bacterium: 'bacteria',
  curriculum: 'curricula', memorandum: 'memoranda', phenomenon: 'phenomena', criterion: 'criteria', appendix: 'appendices', index: 'indices', matrix: 'matrices',
  vertex: 'vertices', larva: 'larvae', formula: 'formulae', antenna: 'antennae', genus: 'genera', corpus: 'corpora',
};

/** -ch said as "k": stomachs, monarchs. */
const CH_K = new Set(['stomach', 'monarch', 'epoch', 'patriarch', 'matriarch', 'oligarch', 'eunuch', 'loch', 'tech', 'triptych', 'conch']);
/** Already plural: clothes, trousers, scissors. */
const PLURAL_ONLY = new Set(['clothes', 'trousers', 'scissors', 'pants', 'jeans', 'shorts', 'pliers', 'tongs', 'binoculars', 'goods', 'thanks', 'riches', 'remains', 'outskirts', 'surroundings', 'belongings', 'savings', 'tweezers', 'pajamas', 'pyjamas', 'spectacles', 'congratulations']);
/** Irregular endings that also make compounds: grandchild → grandchildren, housewife → housewives. */
const COMPOUND_ENDS = ['child', 'wife', 'shelf', 'wolf', 'knife', 'life', 'leaf', 'foot', 'tooth', 'mouse', 'goose', 'louse', 'thief', 'half', 'calf', 'loaf', 'self'];

/** Words ending in -man whose plural is -mans (not -men). */
const MANS = new Set(['human', 'german', 'roman', 'talisman', 'shaman', 'caiman', 'ottoman', 'cayman', 'walkman']);

/** river → rivers; city → cities; box → boxes; crisis → crises; fisherman → fishermen; hero → heroes. */
export function englishPlural(noun: string): string {
  const words = noun.split(' ');
  const last = words.pop()!;
  const lower = last.toLowerCase();
  const keepCase = (p: string) => (last[0] === last[0]?.toUpperCase() && last[0] !== last[0]?.toLowerCase() ? p[0].toUpperCase() + p.slice(1) : p);
  let p: string;
  const compound = !IRREGULAR_PLURALS[lower] && COMPOUND_ENDS.find((e) => lower.endsWith(e) && lower.length > e.length + 2);
  if (PLURAL_ONLY.has(lower)) p = last;
  else if (IRREGULAR_PLURALS[lower]) p = keepCase(IRREGULAR_PLURALS[lower]);
  else if (compound) p = last.slice(0, -compound.length) + IRREGULAR_PLURALS[compound];
  else if (CH_K.has(lower)) p = last + 's';
  else if (/man$/.test(lower) && !MANS.has(lower)) p = last.slice(0, -3) + 'men';
  else if (/[^aeiou]is$/.test(lower) && lower.length > 4) p = last.slice(0, -2) + 'es'; // crisis → crises
  else if (/(s|x|z|ch|sh)$/.test(lower)) p = last + (/[^aeiou][aeiou]z$/.test(lower.replace(/qu/g, 'kw')) ? 'zes' : 'es');
  else if (/[^aeiou]y$/.test(lower)) p = last.slice(0, -1) + 'ies';
  else p = last + 's';
  return [...words, p].join(' ');
}
