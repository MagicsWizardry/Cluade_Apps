# The sentence tree (since 1.24.0)

Reads and builds sentences from a tree instead of guessing word by word. `syntax.ts`, `translate.ts` and `context.ts`
(called "the old way", "the old engine" here) are still used: each sentence keeps its old answer unless the new one is better.
Read `../../../CLAUDE.md` first; its rules hold here too.

- **Everything comes from the language's own settings.** Nothing is tied to one language. The dictionary has the last word on what a word is. What can't be read or built is listed in `missing`.
- Tests use the made-up language in `lang.fixture.ts` and made-up sentences. No real dictionary, language file or text by the owner: the repository is public.

## Where it's switched on

- `index.ts` holds the app's own functions (`checkPassage`, `buildPassage`, `englishToConlang` …) with the new way in them; `../index.ts` exports these in place of the old ones, so pages and server import from `engine` as before. A new function that reads or renders a sentence has to be added there, or it answers the old way. `buildClause` (the connector's `build_sentence`) and the sentence generator stay old on purpose.
- The setting is `LanguageDoc.sentenceReading` ("Sentence reading", at the top of "Sentence structure" on the AI & corpus page; nothing saved means New). It stands outside `grammar`, so changing it doesn't make approved lines "stale".
- The English parser's model is `public/assets/english-3.8.0.*` (3.4 MB). `/assets/` is cached for good, so a changed model needs a new name (`ENGLISH` in `english/model.ts`). The page fetches it when it first checks a sentence (`useEnglish` in `web/store.ts`; `useEngineLang` does it by itself). The server and the Windows app read the same files from the page's folder at the first sentence. Until it's there, or without it, the old way answers.
- The old code asks the new one at a few places: `englishWording`, `englishReader` (end of `translate.ts`), `sentenceReader`, `clauseBuilder` (end of `syntax.ts`). They're empty except during one call of `inMode` (`lab.ts`), so with nothing in them it runs as in 1.23.1. Keep it so: whatever is added there must change nothing when the setting is Old.

## How English is read

1. `english/tokenize.ts` cuts the sentence up, `model.ts` gives each word a tag and what it hangs on. This is spaCy's `en_core_web_sm` 3.8.0 (MIT, see `public/assets/english-3.8.0-license.txt`; it has to go where the model goes), its arithmetic written out in TypeScript: no Python, no network. `english/export-model.py` made the two files from the published package; it's needed again only for another model.
2. `mend.ts` puts right the slips the parser makes again and again, in the tree.
3. `read.ts` goes over the tree with the dictionary, and makes the `EnglishClauseReading[]` the old builder takes. It also collects signs that the tree is wrong: `left` (known words nothing was made of) and `odd` (a verb with an object it can't take, a word that isn't the kind it was taken for, two subjects).
4. `best.ts`: with such signs, it parses again with that ruled out, up to three times, then tries a comma where the first clause may end. The reading with the least trouble stays.
5. `choose.ts` builds the old way and the new way, reads both back, and keeps the old answer unless the new one is better. An answer that says every word counts as better than one that doesn't. Where the new reader or builder stops with an error, the old one does that sentence, and a note says so.

Whether a verb says something of its subject ("became old") is the word's own `linking` setting in Omnes Res, with defaults by meaning there. Only with a describing word, `linkOf` in `read.ts` adds the owner's choice: look, go, sound, feel and taste describe their subject ("looked good"), think, want, paint, push and hold their object ("pushed the door open"). For any other verb the describing word is listed. Don't add to these without asking.

What a participle or "-ing" word has with it ("wanting to see the queen", "thinking that she ran", "being old") is its `under`, and is said beside it. Only "when", "because" and the like, at the end of the sentence, go after the whole clause (`beside`). What has no place there is listed (`hanging`).

"A horse, not a house" is a second clause with the same verb, denied (`contrast`, found in `mend.ts`). Beside anything but the verb's own subject, object, place or description, the words are listed.

A word the dictionary has only as a preposition or a describing word isn't used as an adverb ("ran on", "ran deeper"), unless the language makes adverbs from its adjectives: it is listed. That too is the owner's choice.

A wrong reading: first see whether the tree is wrong (→ `mend.ts`, only for something that holds for any language) or what was made of it (→ `read.ts`).

## How the language is built

1. `grammar/rules.ts` makes one list of rules from the language's settings: what a word can be to another, the form it then has, the small word that goes with it, the side it stands on. Nothing about building is decided anywhere else from the settings, except which verb form says what (`forms.ts`). Reading uses the same list, looked up by the form found.
2. `from-english.ts` turns a reading (from either reader) into a tree (`tree.ts`). A node holds what is meant (`want`: plural, past) and what it is to its head (`rel`); the values it gets from its place are the rule's. Every part of the reading becomes a node or goes to `lose(…)`. Keep it so: no `return` that does neither. As a net under that, a noun that had a node made for it and isn't in the finished tree is listed too (`made`, `placed`).
3. `say.ts` says the tree: forms, agreement, order. A relative clause is part of its noun's words (`aside`), so it can't end up beside another noun.
4. `account.ts` goes over the English once more and lists words that nothing used: those the reader passed over.
5. `build.ts` puts it together; it stands in for `englishToConlangPlain` (one sentence, without quotation marks). Quotation marks, colons and reading back are still the old engine's.

`from-spec.ts` is `buildClause` with the same input and answer as the old one. With the new builder, all 868 of the old
engine's tests give the same text as before.

## How the language is read

1. `reading/words.ts` lists what each word may be: which entry, which form, and whether it is a thing, a describing word, a verb, a small word and so on. An unlikely one costs a little.
2. `chart.ts` puts neighbouring words together, small pieces into larger ones, by the rules of `rules.ts`. Every slip costs something (about 3 for a wrong form, 1 for an odd one, .25 for an unusual order) but stops nothing, so a wrong sentence is read and can be warned about. All costs hold for any language: they look at settings, forms and kinds of word, never at a word of one language.
3. `settle.ts` takes the best ways to cover the whole sentence, makes trees of them, gives a verb left out to the clause beside it, and says each tree again with `say.ts`. What comes out in another order or form costs more. The rest are the runners-up.
4. `answer.ts` writes the best tree as a `CheckResult`, with the names for roles and ties the old checker uses: `renderEnglish` goes by them.
5. `read.ts`: `readNew` is the new reading alone. `readBoth` keeps the old one unless the new one is better (`better()`), and also when the English would lose a word by the new one. A long sentence gathers small costs, so the limit grows with its length. A pronoun that can be several people ("me", "you", "it" in one form) is kept apart in the chart as `doer`, the one an infinitive is about. `settle` chooses again by the sentences around it.

**Warnings** are worded by the old checker (`evaluate`, given the forms chosen here; what it says of a word counts where both tie it to the same one). `warned()` in `read.ts` sees to it that a tree that fits badly never goes without one: it takes over what the old checker had against the sentence, or names the word that fits worst (`off`, from the chart). It never takes a warning away: tried and dropped, because the tree doesn't know the rules about tenses and moods.

**Picks.** A saved pick is a number, so its meaning must not move. In `both` the menu has the old options first, in their old order, and the new reading after them. A pick of an old option gives the old answer. Picks of a word (`choices[-(token + 1)]`) mean the same in both.

A wrong reading: `readingsOf` gives the trees with their costs. If the right one is among them, a cost in `chart.ts` is off; if not, a way to put two pieces together is missing there. Then run `npm run test:new` and count some prose again (`sentence-lab/`): most changes of a cost help one sentence and hurt two.

## How it's said in English

`renderEnglish` in the old engine still writes the sentence. It works from the ties between words, and guesses where those say too little. `reading/wording.ts` answers in its place there, from the tree (`treeOf`): what is said of somebody and what goes with the noun, "looked good", "built by the king", "knew who would come", "could never", "not for the king but for the girl", "That is what …". `fits` helps `settleWithEnglish`: a person the typed English has said already isn't meant again ("I know that you …"). What can be asked is listed in `asks.ts`; the places are where `translate.ts` says `englishWording.…?.(`.

To add one: find the line that guesses, ask there, add it to `asks.ts`, answer it in `wording.ts`. Don't change words in the finished text except in `finish`: the old engine finds its words again by their text. With no tree for an answer, everything is as before.

**The typed English chooses** between the old reading and the new one, whichever `both` took by itself: `eitherWay` in `wording.ts` reads the sentence the other way too (`otherPick`), and picks it when every word of it is as typed and the one taken isn't, or has them in another order. In `both` the new reading can be picked by its number even where the old one was taken. A clause picked by hand stays.

**One form for "than" and "how"** (Latin "quam"): "than" after a word that compares (`words.ts`), as in 1.23.1.

**"Twenty-three"** with no word of its own is one unknown word: listed in one piece, never said by half of it (`read.ts`, `inOnePiece`).

**One word for "like" and "as".** With both among its meanings it says "like", or "as" when the typed English does (`likeOrAs`). Picks on it: 0 "like", 2 "as"; 1 always meant "goes with the noun before it" and still does. The English check doesn't take the two for different when the word means both, the language has one word for them, or it's "as good as" (`alike`).

**"As good as".** Beside "is", with a phrase of "like" or "as", a describing word after its noun is what's said of it: "the boy is as good as the girl" (`likeSomebody` in `chart.ts`). The pick 1000 on that word, or the typed English, puts it with the noun: "the good boy is like the girl" (`asGood`, `goodOne`).

**"Let me help you".** With one form for several persons, the words alone don't say who does what. Where the persons come out otherwise than typed, `who` tries the other forms, those in the typed order first, and takes the reading most like the typed English. A form picked by hand is never tried.

**A pick the old reader can't follow** ("es" as "you" where it takes it for "and") makes `both` take the new answer (`heeds` in `read.ts`).

**Where the words go.** "Down", "up", "away", "back" and "out" stand by their verb, other adverbs stay last (`nearVerb`; the owner's choice). A place that belongs to a participle is said with it, not with the verb too (`ofParticiple`).

**"Like the god runs".** Built with the joining word for "like", or the one for "as". With neither it's "like the god", and the verb is listed (`read.ts`, `aside`; the owner's choice). `unlisted` in `choose.ts` sees that "runs" is gone though "ran" is said: the comparison by words takes the two for one.

A joining word that means "like" or "as" says the one that was typed (`joins`, `joinsAs`; pick 2 on a word with only one of the two is the other).

**"As well as".** Beside a verb, "well" and a phrase of "as" (or of a word that is both) are "sings as well as the girl" (`nearVerb`). `mend.ts` takes "as well as" right after its verb so, not as "and".

**"The good".** Alone and in the plural it's people, in every role ("the houses of the good"); neuter, it's "good things".

**"Is good, unlike the girl".** With a comma before such a phrase, the describing word after its noun is what's said of it (`likeSomebody`).

**"Never saw".** A form that is "saw" and "has seen" reads "has never seen" beside never / already / just, as before, but the typed English decides when there is some (`plainPast`; the owner's choice). The plain past is picked by a number past the last meaning (2000 with two), since 0 also means "nothing picked".

**"You are no one".** A word like "no one" with no cases fits any role. Beside "to be" it's what somebody is, before a place or a receiver (`isBody` in `chart.ts`).

**"Let me see".** Where one form is "me" and "you", "let" is said to somebody else, so "let me" comes first and "let you" is in the menu (the owner's choice). The two pronouns of one infinitive are different people unless there's nothing else (`doer`, `whom`), and `twoForms` in `read.ts` keeps what is said around the sentence from changing only one of them.

**"Many times", "three days".** With "many" or a number, "time" is a word for when (`isWhen` in `chart.ts`, `where` in `from-english.ts`): in the object's case beside another object, as "for three days" always was. A language with no form for the object builds it as before. "Many times" is said without "for" (`howOften`); that "for" is there or not is no difference between typed and read English (`howLong`).

**"Sure that she could sing", "a way to run".** With "sure" and words like it, somebody in the object's form is the one who does it (`sureOf`; "happy to see the king" is as before). What a word like "way" is followed by goes with it, also when it's the object.

**"A king in this city", "put down her sword".** After an infinitive "to be", the place comes last (`placeLast`); "down" and "away" stand with the infinitive they belong to (`adverbOf`).

**Number words** are known by their English (`numbers.ts`), any of them. Standing alone they are plural ("twenty-two ran"), and beside another description they go with the noun ("the twenty-two houses are good"): `wording.ts` tells the old engine so.

**Speed.** What costs time is reading back: each answer is read by the old reader and the new one, and the English is parsed. Kept from one step to the next: the parser's last sentences (`recent` in `model.ts`), the typed English as read (`typedOnce` in `lab.ts`, for one answer only) and the readings of one sentence (`once`). Who does what (`roles`) is only worked out when it decides.

**Two counts.** `whole`: `compareEnglish` finds no difference. `right`: whole, and who does what is the same (`roles.ts`). `right` parses both English sentences with this same parser, so it can't see a mistake the parser makes in both. The old engine's tests are the check that doesn't depend on it.

**Copies.** The old engine keeps what it worked out by language object. Each mode gets its own copy (`copyFor` in `lab.ts`), or one would be handed the other's answers.

## False warnings

A warning on a right sentence is worse than none: `itIs` in `answer.ts` ("it is said that he is old": "it" can't be meant wrongly), `thanHeHas`, `apart` and `alone` in `read.ts` ("more than the king", "gave her what she wanted", "the good") each take one kind away.

## What the helper knows by itself

`advice.ts` is behind "Ask a model" on the Translation page. `wordTypes` names each English word from the tree (`tree` of a `TreeReading`, after `mend.ts`), and lets the dictionary overrule the parser. `constructionsFor` goes through `SPECS`: each has the English it fits (`fits`), the setting it needs (`missing`), and sentences to build an example from (`say`). An example is shown only if it reads back as its English with no warning and really has the construction (`has`). To add one, add a line to `SPECS`; nothing in it may name a word or an ending of one language. `englishWordTypes` works with the setting on Old too; examples are built the way the language is read.

What the model is told is put together in `src/server/helper.ts` (`helperPrompt`: what goes first when it doesn't fit), and `src/server/model.ts` talks to it: Ollama through `/api/chat`, because `/v1` can't set the room and cuts a longer conversation without a word.

## Tests

    npm test             everything, the old engine's tests with the old way
    npm run test:new     the old engine's tests with the new way in them
                         READING=both (default: as with the setting on New), new, reader or builder

The modes (`lab.ts`): `old` as in 1.23.1; `reader` only the new English reader, `builder` only the new builder; `new` all of it, whether or not it did better; `both` is the old answer unless the one of `new` is better: the setting on New. `both` and `builder` pass every test. `new` passes about nine in ten: the others are sentences only the new reading gets wrong, warnings the old reader words, and a few that check how the old one ties words. Look there for what to do next in reading.

`switch.test.ts` is about the setting. `short.test.ts`, `wording.test.ts` and `faults.test.ts` hold the everyday sentences the owner's text showed to be wrong. A language there has one form for "me", "you" and "it": most slips are about that.

Decided against for now: Link Grammar as a second parser. Most sentences still wrong are read without a sign of trouble, and get lost in building or in reading back.
