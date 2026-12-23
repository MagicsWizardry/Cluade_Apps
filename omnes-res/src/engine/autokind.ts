/**
 * Word categories filled in automatically from a word's English meaning: what kind of thing a noun is,
 * who or what can do a verb, what it can be done to, and whether it takes an object. A built-in list
 * of common English words works offline; the author's local model (see the server) can fill in the rest.
 * A field filled this way is marked in `word.auto`; once the author changes it by hand it is theirs and
 * is never filled in again.
 */
import { englishBases } from './vocab';
import type { Word } from './types';

export type AutoField = 'kinds' | 'subjectKinds' | 'objectKinds' | 'valency';
export const AUTO_FIELDS: AutoField[] = ['kinds', 'subjectKinds', 'objectKinds', 'valency'];

export interface CategoryGuess {
  kinds?: string[];
  subjectKinds?: string[];
  objectKinds?: string[];
  valency?: Word['valency'];
}

// ---------------------------------------------------------------- nouns

const NOUNS: Record<string, string> = {
  person: `man woman child boy girl baby person people mother father parent son daughter brother sister wife husband friend enemy king queen prince princess lord lady
    master servant slave soldier warrior hunter farmer fisherman sailor priest god goddess teacher student doctor healer chief leader ruler emperor guest stranger neighbor
    neighbour family uncle aunt cousin grandmother grandfather grandparent ancestor elder youth maiden bride groom widow orphan merchant trader thief robber judge witness
    worker builder smith blacksmith potter weaver baker cook shepherd herdsman guard captain general messenger poet singer dancer musician artist writer scribe author
    singer speaker citizen villager peasant noble knight hero coward fool liar traveler traveller pilgrim prophet witch wizard sorcerer magician spirit ghost giant dwarf
    elf human mankind lover husband stepmother stepfather twin infant toddler teenager adult chieftain tribe clan crowd army host nation folk kin relative ally foe
    rider driver captain pirate hermit monk nun bishop scholar sage philosopher physician nurse midwife carpenter mason miner hunter archer spearman swordsman shaman
    priestess oracle seer bard minstrel jester herald envoy ambassador governor mayor councillor senator consul tyrant slavegirl maid housemaid nanny gardener`,
  animal: `animal beast creature dog cat horse cow bull ox sheep ram lamb goat pig boar hog deer stag doe wolf fox bear lion tiger leopard elephant camel donkey mule rabbit
    hare mouse rat squirrel bat bird eagle hawk falcon owl crow raven dove pigeon sparrow swan goose duck hen chicken rooster cock fish salmon trout eel shark whale dolphin
    seal snake serpent lizard frog toad turtle tortoise crocodile insect bee wasp ant fly mosquito butterfly moth beetle spider worm snail slug crab lobster shrimp octopus
    calf foal puppy kitten cub chick colt mare stallion monkey ape gorilla bison buffalo moose elk reindeer badger otter beaver weasel hedgehog mole lark nightingale
    parrot peacock vulture stork heron crane gull owl bug louse flea tick scorpion dragon griffin unicorn horse herd flock swarm pack hound kitten pony`,
  plant: `plant tree flower grass bush shrub herb weed moss fern vine reed rush oak pine birch willow elm ash beech maple cedar palm rose lily daisy tulip violet clover thistle
    nettle ivy bamboo cactus mushroom fungus seed root leaf branch twig trunk bark bud blossom petal stem thorn forest wood grove orchard hedge garden crop wheat barley
    rye oats rice corn maize flax hemp cotton`,
  place: `place land country kingdom realm empire city town village home house hut cabin hall palace castle fort fortress tower temple church shrine market street road
    path way bridge gate door wall room kitchen bedroom field meadow pasture farm forest wood jungle desert mountain hill valley cliff cave plain island coast shore beach
    sea ocean lake pond river stream spring well marsh swamp bog harbor harbour port camp school library shop store inn tavern prison grave tomb world earth heaven hell
    sky north south east west region province district border edge corner center centre middle top bottom side inside outside yard courtyard square garden park
    building house stable barn mill workshop church cemetery battlefield shore bay gulf strait canyon ravine peak summit slope ridge glacier volcano oasis steppe
    tundra savanna prairie heath moor grove clearing ford crossroads capital homeland underworld paradise`,
  object: `thing object tool stone rock stick knife sword spear axe bow arrow shield helmet armor armour hammer nail saw needle thread rope cord net basket bag box chest
    jar pot pan bowl cup plate dish spoon fork bottle bucket barrel table chair bed bench stool door window roof floor wall lamp candle torch fire book letter paper
    scroll pen ink coin money gold silver ring necklace crown jewel gem key lock wheel cart wagon ship boat raft oar sail anchor plow plough hoe sickle spade shovel
    ladder drum flute harp horn bell whistle mirror comb brush cloth clothes clothing coat cloak shirt dress robe hat cap shoe boot belt glove blanket pillow
    carpet mat toy doll ball game picture painting statue image mask flag banner sign map gift prize weapon trap cage chain fence pole post plank board brick tile
    shelf drawer cupboard oven stove hearth chimney broom bucket sack purse wallet tent stone pebble feather shell bone horn tusk tooth`,
  substance: `water fire air earth dirt soil mud sand dust clay ash ashes smoke steam ice snow rain hail fog mist cloud wind stone metal iron copper bronze gold silver
    tin lead steel wood glass salt oil wax blood milk honey wine beer ale juice poison medicine paint dye ink paper cloth wool silk leather fur skin cotton linen
    rope straw hay grass coal charcoal gas fuel liquid powder dough ointment perfume incense soap tar resin amber marble granite chalk lime`,
  body: `body head face eye ear nose mouth lip tongue tooth teeth neck throat shoulder arm elbow wrist hand finger thumb nail chest breast heart lung stomach belly back
    hip leg knee ankle foot toe skin hair beard bone skull brain blood vein muscle flesh liver kidney rib spine tail wing feather horn hoof claw paw fin scale cheek chin
    forehead eyebrow eyelash jaw navel waist thigh heel palm fist`,
  food: `food bread meat fish rice soup stew porridge cheese butter egg milk honey fruit apple pear plum cherry grape berry orange lemon banana fig date olive nut
    vegetable bean pea onion garlic cabbage carrot potato turnip pepper salt sugar spice cake pie biscuit meal breakfast lunch dinner supper feast drink wine beer ale tea
    coffee juice broth sauce flour grain corn wheat barley oats mushroom pork beef mutton lamb chicken bacon sausage noodle pasta dumpling`,
  idea: `idea thought mind soul spirit heart will wish hope fear love hate anger joy sorrow grief pain pleasure happiness sadness shame pride honor honour glory courage
    wisdom knowledge truth lie law rule custom tradition story tale song poem word name language speech voice sound noise music silence question answer reason cause
    purpose meaning sense memory dream vision secret power strength weakness skill art craft magic fate luck chance freedom peace war justice mercy faith belief
    religion life death health sickness disease hunger thirst need desire debt price cost value work labor labour duty right wrong good evil beauty danger safety
    trouble problem plan promise oath curse blessing prayer message news advice command order permission choice decision mistake fault guilt kindness cruelty
    friendship loyalty trust doubt luck wealth poverty number color colour shape size kind type way manner method science history`,
  event: `event war battle fight attack raid journey voyage trip travel game race contest feast festival wedding funeral birth death meeting council trial storm flood
    fire earthquake accident party ceremony ritual sacrifice harvest hunt dance celebration visit arrival departure return victory defeat escape rescue murder theft
    crime punishment gift lesson walk run swim climb`,
  time: `time day night morning evening noon midnight dawn dusk sunrise sunset week month year season spring summer autumn fall winter hour minute moment age era
    century today tomorrow yesterday past future present beginning end childhood youth lifetime holiday weekend birthday`,
};

// ---------------------------------------------------------------- verbs

/** subject kinds | object kinds | valency (t = takes an object, i = none, d = two) */
const VERBS: [string, string, string, string][] = [
  ['person', 'food', 't', 'cook bake fry boil roast'],
  ['living', 'food', 't', 'eat devour consume chew swallow taste'],
  ['living', 'substance', 't', 'drink sip'],
  ['agent', '', 't', 'see watch hear smell touch find seek search follow chase catch hold carry push pull bring take grab lift hunt kill attack bite hit strike fight kick'],
  ['person', '', 't', 'make build create write read paint draw sing play buy sell steal pay count measure open close lock break fix repair wash clean use wear send keep throw cut dig plant sow'],
  ['person', 'person', 't', 'marry teach help meet greet visit invite thank praise blame forgive punish obey serve betray rescue save trust love hate fear kiss hug'],
  ['person', 'idea', 't', 'know learn think believe understand remember forget say tell speak explain promise ask answer decide choose want need hope plan'],
  ['person', '', 'd', 'give show offer lend'],
  ['living', '', 'i', 'live die grow breathe sleep wake rest'],
  ['agent', '', 'i', 'walk run go come move jump climb swim fly crawl dance sit stand lie fall arrive leave return wait hide flee escape travel wander'],
  ['person', '', 'i', 'speak talk laugh cry weep smile pray work sing shout whisper think dream'],
  ['animal', '', 'i', 'bark howl roar neigh moo bleat chirp buzz'],
  ['plant', '', 'i', 'bloom blossom wither sprout'],
  ['', '', 'i', 'shine burn flow rain snow blow happen begin end exist stay remain'],
];

interface Entry {
  noun?: string;
  verb?: { subject: string[]; object: string[]; valency: Word['valency'] };
}

let table: Map<string, Entry> | null = null;
function lookup(): Map<string, Entry> {
  if (table) return table;
  const t = new Map<string, Entry>();
  // a word listed under more than one kind keeps the first: person before animal before place …
  for (const [kind, words] of Object.entries(NOUNS))
    for (const w of words.split(/\s+/).filter(Boolean)) {
      const e = t.get(w) ?? {};
      e.noun ??= kind;
      t.set(w, e);
    }
  for (const [subj, obj, val, words] of VERBS)
    for (const w of words.split(/\s+/).filter(Boolean)) {
      const e = t.get(w) ?? {};
      e.verb ??= { subject: subj ? [subj] : [], object: obj ? [obj] : [], valency: val === 't' ? 'transitive' : val === 'd' ? 'ditransitive' : 'intransitive' };
      t.set(w, e);
    }
  table = t;
  return t;
}

/** The English head word of a meaning: "to walk" → walk, "big houses" → house, "house (building)" → house. */
function heads(gloss: string, verb: boolean): string[] {
  const g = gloss
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .split(/[;,/]/)[0]
    .replace(/^(to|a|an|the)\s+/, '')
    .trim();
  const words = g.split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const w = verb ? words[0] : words[words.length - 1];
  return englishBases(w);
}

/** What the built-in list says about a word, from its first meaning. */
export function guessFromList(word: Pick<Word, 'meanings'>, kind: 'noun' | 'verb' | string): CategoryGuess | undefined {
  const gloss = word.meanings[0]?.gloss ?? '';
  if (!gloss.trim() || (kind !== 'noun' && kind !== 'verb')) return undefined;
  const t = lookup();
  for (const h of heads(gloss, kind === 'verb')) {
    const e = t.get(h);
    if (kind === 'noun' && e?.noun) return { kinds: [e.noun] };
    if (kind === 'verb' && e?.verb) {
      const g: CategoryGuess = { valency: e.verb.valency };
      if (e.verb.subject.length) g.subjectKinds = e.verb.subject;
      if (e.verb.object.length && e.verb.valency !== 'intransitive') g.objectKinds = e.verb.object;
      return g;
    }
  }
  return undefined;
}

const isEmpty = (w: Word, f: AutoField) => (f === 'valency' ? !w.valency || w.valency === 'either' : !w[f]?.length);

/** Whether a field may be filled in automatically: it's empty, or it was filled in automatically before. */
export const autoFillable = (w: Word, f: AutoField) => isEmpty(w, f) || !!w.auto?.includes(f);

/**
 * Put a guess into a word, only into fields that are empty or were filled automatically before.
 * Returns the fields that changed.
 */
export function applyGuess(w: Word, g: CategoryGuess): AutoField[] {
  const changed: AutoField[] = [];
  for (const f of AUTO_FIELDS) {
    const v = g[f];
    if (v === undefined || (Array.isArray(v) && !v.length) || !autoFillable(w, f)) continue;
    if (JSON.stringify(w[f]) !== JSON.stringify(v)) {
      (w as unknown as Record<string, unknown>)[f] = Array.isArray(v) ? [...v] : v;
      changed.push(f);
    }
    w.auto = [...new Set([...(w.auto ?? []), f])];
  }
  return changed;
}

/** The author changed a field by hand: it is theirs from now on. */
export function markHandSet(w: Word, f: AutoField): void {
  if (!w.auto) return;
  w.auto = w.auto.filter((x) => x !== f);
  if (!w.auto.length) delete w.auto;
}

/** A model's answer (see the server's suggest-kinds) as field values. */
export function suggestionToGuess(s: { kinds?: string[]; subject?: string[]; object?: string[]; takesObject?: boolean }, kind: 'noun' | 'verb'): CategoryGuess {
  if (kind === 'noun') return s.kinds?.length ? { kinds: s.kinds } : {};
  const g: CategoryGuess = {};
  if (s.subject?.length) g.subjectKinds = s.subject;
  if (s.object?.length) g.objectKinds = s.object;
  if (s.takesObject !== undefined) g.valency = s.takesObject ? 'transitive' : 'intransitive';
  return g;
}
