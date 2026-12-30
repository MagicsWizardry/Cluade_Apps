# Omnes Res: notes for the next coder

Omnes Res is a self-hosted conlang workbench: phonology, word generator, grammar (categories, classes,
inflection), dictionary, sentence checker, English → conlang builder, quiz, export. Server image plus a
Windows desktop app. Most of the remaining work is in the **grammar checker and builder**. Read this file first,
then `README.md` (features, settings) and the newest `src/engine/round*.test.ts` (recent behaviour, by version).

## How the owner works (keep to this)

- Requests come as lists. **Post a plan first** (each item, choices that are the owner's with your pick, anything
  too big). **Build only once the plan is approved.**
- Put related changes into **one version**. Bump the version in `package.json` and `package-lock.json` (two
  places), add README rows, add tests.
- Work on a `claude/...` branch. CI builds both the image and the Windows app on every push. Report the commit.
- **Merge only on the owner's words "Merge it".** Merge with a fast-forward:
  `git fetch origin main && git merge-base --is-ancestor origin/main <sha> && git push origin <sha>:main`.
  Then check that the image tags `<version>` and `latest` share one digest (ghcr.io) and that the
  `omnes-res-desktop` release's `latest.yml` names the new version.
- Everything must work **from each language's own settings**, never tied to one language. Test on a Teles-like
  conlang *and* on real languages (Latin, German, English, Russian) for every change.
- Don't run prettier over whole files (it reflows everything). No model names in commits or code.
- The repo is public: no personal names, server addresses, keys or private dictionaries in it. The owner's
  test languages carry a treebank licence ("fine for private testing, not for shipping"): never commit them.

## Commands (from `omnes-res/`)

```
./node_modules/.bin/tsc --noEmit -p .     # types
./node_modules/.bin/vitest run            # all tests (~1100, ~1 min)
npm run test:new                          # the engine's tests with the setting "Sentence reading" on New
npm run build                             # server + web into dist/
(cd desktop && node build.mjs)            # desktop app bundle
```
Quick probes: write a throwaway `src/engine/zz.test.ts` that builds a fixture, calls `checkSentence` /
`renderEnglish` / `englishToConlang` and prints; delete it before committing.

## Layout

- `src/engine/` — everything language-related, no UI. `index.ts` re-exports.
  - `types.ts` — the language document (`LanguageDoc`, `Grammar`, `Syntax`, `Word`, `HelperForm`…). Every setting
    lives here, with a doc comment.
  - `morphology.ts` — forms: `inflect`, `lemmaContext` (index of all forms), helper forms (`helperFormFor`,
    `helperCell`), participles, initial changes (mutations).
  - `gloss.ts` — `glossText`: splits text into tokens and finds every reading (word + bundle) of each.
  - `syntax.ts` — `resolveSyntax` (settings with defaults guessed from the grammar), the **checker**
    (`checkSentence`), and the **clause builder** (`buildClause`).
  - `translate.ts` — `renderEnglish` (parse → English), `readEnglish` (English → clause specs),
    `englishToConlang` (the builder; reads its own output back with `compareEnglish`).
  - `casemeaning.ts`, `meanings.ts`, `english.ts`, `englishforms.ts` — English wording of cases, noun kinds and
    verb requirements, English verb forms.
  - `sentence/` — the new way of reading and building sentences (since 1.24.0): an English parser and one tree for
    both directions. Each language has a setting, "Sentence reading: New / Old". With New, each sentence is done both
    ways and the old answer stays unless the new one is better, so **the old checker and builder below still matter**.
    `index.ts` exports its functions over the old ones of the same name; a test that imports from `./translate` or
    `./syntax`, or that loads no English part (`setEnglish`), gets the old way. **Read `sentence/CLAUDE.md` before changing
    `syntax.ts`, `translate.ts`, `context.ts` or `checktext.ts`**, and run `npm run test:new` as well.
- `src/server/` — Fastify API, SQLite, auth, backups, `/api/check/*` for other apps, MCP (`writetools.ts`).
- `src/web/` — React UI. Settings live mostly in `pages/Grammar.tsx` (parts of speech, classes),
  `pages/AiCorpus.tsx` (Syntax → "Special sentences"), `pages/WordEditor.tsx` (per-word settings),
  `pages/Phonology.tsx` (spelling, start-of-word changes).

## The checker, step by step (`syntax.ts`)

1. `checkSentence` — a word that can be a clause-joiner *and* something else ("sid" = if / dative of "power")
   makes variants: each is checked and the cheapest by `cost` wins (issue weights + verbless clauses + a joiner
   that leaves only subordinate clauses + a leading "and"). Ties go to the joiner reading.
2. `checkSentenceWith` — splits into clauses (joiners, relative words, punctuation, quotes, "and"
   between nouns vs between clauses, pair openers like "neque … neque"), then for each clause **walks every
   combination of readings** (capped at 4000) and keeps the cheapest by `hard`, with `score` breaking ties.
3. `evaluate(ch)` — one combination: helpers paired with participles/infinitives (`pairHelpers`), pronouns used
   as determiners (`pronMod`), roles by case (subject/object/indirect/possessor/instrument…, or by position
   when the language has no cases), adjectives to nouns (agreement, side, article, preposition), verb frames
   (accusative + infinitive, case frames), agreement, order rules, meaning checks. It returns issues, roles,
   links, and `penalty`.
   - `issues` count by severity (`WEIGHT`). `penalty` is for preferences that aren't the writer's mistakes
     ("a reading with a verb is likelier"). Notes count only in `score`, not in `hard`.
   - `unscored` issues are reported but don't steer the choice (e.g. "If “Kinder” is the subject …").
4. `renderEnglish` (translate.ts) turns the chosen parse into English, clause by clause (`clause()`, `np()`).

## The builder, step by step (`translate.ts` → `syntax.ts`)

1. `readEnglish` — a hand-written English reader: tokens → clauses (`EnglishClause`: verb + features, nouns with
   `rel`, predicate, adverbs, joiner, pairs, owners…). Words are looked up through the language's own meanings
   (the lexicon puts words tagged "Don't use when translating" last).
2. `englishToConlang` — for each clause: pick the verb form by English features (scored against "In English"
   meanings of the values), build `PhraseSpec`s for the nouns (`phrase`, `ownerOf`, articles, "of …" owners),
   fill a `ClauseSpec`, strip "don't use" words (gaps, listed as missing), drop subject pronouns if the setting
   says so, then `buildClause`.
3. `buildClause` (syntax.ts) — inflects every word (agreement, case marking, article-driven adjective endings,
   capitals via `spellWord`), places them by word order, helpers, negation, questions, verb second, pair words,
   initial changes.
4. The result is read back with the checker (`compareEnglish`); missing English words are listed.

## Why some rules look odd (and what broke before)

- **Many penalties are narrowed on purpose.** Each broke a real-language sentence when broader: e.g. the
  "reading with a verb first" penalty applies only to one-clause sentences (it split Latin "Is ita cum Caesare
  egit"); the reflexive-number preference skips clauses with an infinitive ("se … sumpturum").
- **Pairs and lists** ("both … and", "neither … nor", three or more): a joining word after the second member
  closes a pair *only if no noun follows* (otherwise "A ato B ato C" lost C). "Both" is said only for two.
- **Latin "is/ea/id" vs the personal pronoun**: the same forms are in both; standing alone the personal reading
  ("him") is preferred, but not when the next noun agrees ("ad eos mercatores").
- **"Erae dulae rin"** (`pointer` in `evaluate`): "this" is the subject only in verb-last or free order, first in its
  clause, and with nothing else said of the noun. Loosening any of these breaks "this house is good / in the city".
- **"es" after a noun** (`firstOfList`): a list of three or more shows itself by the repeated word; with two, only a clitic
  counts, or "kor mater ato gert" (a mistake) would pass. `ParseLink.joinTok` tells the renderer where the word stands.
- **"I would sing"** (`bareWould`): only a main clause with no "if", and only a form that isn't also the plain statement's.
  A relative clause reads "would" too, unless the verb outside it is past: there Latin "qui curreret" is a plain past.
- **"Not" beside an infinitive** (`infinitiveNot`): the word right next to it, on the side the language puts "not", is the
  infinitive's ("is gerre le dikt" = says that he does not run). Not with can / must, where it is the whole verb's.
- **Infinitives in a chain** (`governs` in `evaluate`): each infinitive goes to the nearest verb set to take one, first on the
  side the word order puts it, then on the other; a verb with no such setting takes one only for a purpose (`isMotion`).
  Nouns and phrases are then shared out along the chain. Several halves of "said that … and …" are `Clause.halves`; merging
  keeps only the infinitive readings, or Latin verbs pass the limit on readings.
- **Building the same** (`InfinitiveSpec`): `englishToConlangPlain` works out the innermost clause first and hangs it on its
  host (`embeddedIn`, `infSpecs`). Relative texts are put in after a clause is built, so nested ones need the inner first.
- **"Asks who …"** (`takesQuestion`): by the verb's setting, or the meaning ask / wonder when nothing is set. Only a question
  word right after the verb; "asks the envoy who …" stays a relative clause.
- **Helpers** (`modalWords`, `helperOf`, `oneCan`): "gerre le vostt" (`infNot`) = must not, "gerre vostt le" = does not have to. "Could / should have run" = that
  verb in the pluperfect of the "would" form plus the infinitive (the owner's choice); "must have run" = the infinitive's perfect or "have" listed, never "had to". A pluperfect alike in both moods reads "should have" (`hadToAlike`; "had to" is a pick). `carried` marks a verb whose helper and "not"
  are said once, before the first ("cannot run and sing"). "Would have to" shares a form with "should": it's a pick (`wouldHaveTo`).
- **English put in order first** (`readEnglish`, the loops before "The boy ran, seeing the girl"): "never had he", "I, if ..., would", ", which was good", "he who", "no matter how", "all night", "how great ...!". `aroundColon` builds each side of a colon apart.
- **"I would have sung"** (`bareWouldHave`): the unreal form in the pluperfect, only when the language has one.
- **"Das ist …"**: German "das" is article, relative and demonstrative. An article with no noun after it is
  penalised; a relative word outside a relative clause with "to be" reads "that".
- **Ties are common** (twin readings of the same structure). Changing an unrelated penalty can flip which twin
  wins; check the real-language runs after any scoring change.
- **A verb left out** (`withLentVerb`): a clause with no verb is read again with the verb of the one before it, else the one
  after it. That verb is a token of its own at the end of `r.tokens` (`repeats` = the real one, `text` empty), so filter
  on `text` when listing words. It needs a subject, something more, and no error; "not" counts only where the verb would
  stand. The renderer says a verb once (`again`), in the first half. From English: `leftOutFrom` / `fillLeftOut`; the
  builder leaves the verb out, and says it again (`BuildOptions.full`) when the short form doesn't read back.
- **The sentence before** (`renderEnglish(lang, r, before)`, `englishToConlang(lang, english, before)`): a dropped "he" / "she"
  with the same person and number, and "it" for a noun whose kinds don't include a person (`saidPronoun`, `thingGender`). `SubjectSaid` is
  carried from sentence to sentence, so a run of them keeps its subject. A pronoun subject goes on as itself before any thing
  of its gender is tried ("he sees the earth and he runs"), and an adjective of another gender points away from it (`saidGenders`).
- **Apostrophes**: English goes through `plainEnglish` first. In the language, `tokenize` takes ‘ … ’ as quotation marks only
  around a sentence, and never when a sound is spelled with an apostrophe (`apostropheLetter`).
- **"Gallia est omnis divisa"** (`ptcpPredicate`): "to be" and a participle apart are "is divided", never "has been".
- **"Hastens to …"** (`TAKES_INF`): hasten, begin, dare and the like take an infinitive with no setting.
- **Several meanings of one value** (`CategoryValue.english`: `prep` "to; for", `also`): `casePreps` / `valueMeansAll` list them, `englishSenses` says
  what a token can mean here, and `settleWithEnglish` / `settleSenses` pick by the English beside it. A pick is `choices[−(token + 1)] = reading + 1000 × meaning`
  (`CheckedToken.sense`). The same number also picks "needs to" for `needsAsMust`, and "the girl in the house" (`placeOf`), which come after the author's own meanings.
- **Choosing by context** (context.ts): `checkSentenceWith` keeps each clause's close readings in `CheckResult.near` (up to 8 shapes, at most one warning worse than the best).
  `checkPassage` reads each sentence alone, collects what it `tells` (who says "I", who is spoken to, things and people named; inside and outside quotation marks apart), and `chooseReadings` settles it by
  the whole paragraph before and two sentences after. A new line starts fresh. Points stay under one warning, so worse grammar never wins; with nothing to go by the grammar's own choice stays. A pick, then the
  English beside the text, come first. Another shape of a clause is read again with `wanted`; another form of a word is only swapped (`withForm`).
- **"es" = me / you / it** (`personFits`): "you" once somebody was spoken to; else "it" when a neuter thing was just named; else "me" when somebody says "I"; else "you". Never the one the verb already
  says does it: a command alone is about "me". "Kor torat. Es lart." is "He praises you": "it" needs something it can be. Gender never decides between "me" and "you".
- **"rise" = through / to be** (`alsoBe`): after a verb that takes a clause it is "to be", unless what's said is something that can be said. Two equal readings go to the word that comes first
  in the dictionary, so test such words in both orders.
- **A purpose** (`purpose` in `evaluate`): one infinitive left beside a verb that takes none ("left the house to see the king"). It costs a little, so a helper's form ("has come") wins, and more when passive. "To be" with nothing said is none.
- **"And it runs"** (`alsoIt`): after a thing "es" can stand for, beside a verb that takes no object. After a person it is as before.
- **Who says a quotation** (`Tells.by`): a sentence that is all quotation counts only what the one who spoke last said.
- **Phrases with commas** (`phraseList`): "through the river, through the forest and to the house", only with one verb for them all; `Clause.commas` keeps the commas for the English.
- **"Not so that he fights"** (`notJoin`): a "not" before a joining word is said before it.
- **Alone** (`Tok.alone`, `Tok.of`): "this one", "many ran" and "him who runs" are marked before reading: the first two stand alone in the right gender, the last is "who" with the pronoun's gender and number.
- **An infinitive that is a verb of motion takes no infinitive of its own** ("says that the girl runs through the house", with "through" written like "to be"): not "runs to be a house".
- **"By" or "with" beside a passive participle** (`ptcpSaid`): a person or animal in the instrument's case is who did it, a thing is as the case says.
- **A clause after a verb of its own kind** : `isSure` / `sureThat` ("is sure that", "it is true that": as after "say"), `knowsWhat` and `asksHow` (a question word inside: `EnglishClauseReading.askAdv`, `howTok`),
  `takesToDo` / `wayTo` ("a way to open the door"), `asksTo` ("asked the girl to run", also where "ask" is set to take a question).
- **"After helping the girl"** (`isIng`, `ABS_JOIN`): the -ing noun with the language's own word for "after"; a full clause ("after he helped") only where that word just joins clauses.
- **What is said of him** (`saidOfBe`, `besideNoun`, `placed`): with a place in the clause, the word right before "to be" is said of the subject ("domeb bono rit"); the other order is "the good man". `besideNoun` offers the other reading as a pick.
- **"Mon bono, tir maga."** (`twoHalves`): "the king is good, the girl great" only when the whole sentence is exactly two such halves with no verb. One half or three stay as they were; the other reading is a pick.
- **"Both", "most", "few" and numbers alone** (`bothAt`, `mostWord`, `counts`): own word first; "both" else "two" (and listed); "most" else the superlative of "many", else listed.
- **"Than"** (`thanJoins`, `thanClause`, `thanLater`, `thanWords`): the word for "than" also starts a clause with a full verb ("bigger than I thought"); a language that compares by case alone lists the clause. "Nothing other than the house" (`otherOf`) hangs "other" on the word that stands alone.
- **"He who runs is good, he who sings is great"** (`againWho`): the second relative word starts a new sentence half only after a comma, when the same word starts the sentence and two verbs of its own follow.
- **"Happy to see the king"** (`sureThat`, `eitherSure`): with one person only in the object's case and an infinitive that takes an object, that's the object; "happy that the king sees" is a pick on the describing word. With a person and a verb that isn't done to people (`NOT_TO_PEOPLE`: sing, eat, read …), "that the girl sang" comes first, unless "What is it done to?" says people. A noun that belongs to an adposition isn't counted (`byAdp`).
- **"Which boy", "what house"** (`asksWhich` in `pronMod`, `askedObject`): the question word agrees with the noun after it, if it has genders or cases; else "which" is listed. Beside "to be", see `whichIs`.
- **"The house where …"**: built as "in which". After "see", "know" and the like, the word for "where" starts a question as before.
- **"Loves the girl more"** (`howMuch`, `muchOf`): "more" beside one person or thing says how much, in the object's case: built in the neuter singular (`amount`), also in "runs more"; read in any gender or number that can't be the noun's own plural.
- **"Which boy is good?"** (`whichIs`): the question word right before its noun, a describing word after it, "to be" and nothing else; "who is the good boy?" is a pick on the describing word. The parse stays the same, only the English differs.
- **Forms that are two things at once**: a joining word whose "that" meaning needs a mood takes it over a future written the same (step 8; the tense rule is then only a note). A preposition that also joins ("cum") is one right before a word that can only be in its case (`governs`). `joinedForms` looks at both clauses: present or past after "when" follows a past main verb, and "how" that is also the comparison word is "than" after a comparative. An infinitive written like a passive command is the infinitive, unless there's "!" or a "by" phrase.
- **Rendering uses words up** (`used`, `saidVerbs`): never call `adjPlain`, `np` … only to look at a word; test its gloss.
- **"In the night", "at night"** (`inCase`): the case for "in the house", where no word says "in"; "on that day", "every night" stay in the instrument's case.
- **"The others and the girl"** (`asNoun`, `subjNoun`): a word like "other" or "many" in the subject's or object's case is half of a pair.
- **"In" with a describing word alone beside "to be"** (`pp`): "Puer in tuto est" reads "is safe".
- **Nothing vanishes** (end of `englishToConlangPlain`): "who", "not", "no", "must", "had to", "would" are little words English needs, so they have checks of their own; add one for any new word that can get lost.
- **Speech** (`joinSpeech` in checktext.ts): sentences inside marks are joined to their narration when it is attached (a comma before the last mark, or a small letter after it).
  In the checker each sentence of the quotation is a clause with `end`.
- **No noun** (`headless`, `standsAlone`, `looseInf`): "who comes is good", "omnia bona sunt", "to sing is good". An adjective takes the role its case gives it only when nothing else has it.
- **Noun beside noun** (`beside` links): "the man, a king", "Lucius Brutus". `nouns` leaves the second one out; `allNouns` is what adjectives look through.
- **"Like"** (`likeAt`): a joining word for like / as beside a noun in the subject's case is read as a preposition, but never when it starts its piece ("ut hoc spectes").
- **Two places** (`ppPair`): not when "to be" is written like the postposition and a verb there takes an infinitive ("said that the girl was good and the boy was great").
  When both are prepositions, `onlyAdp` keeps a word that is also "to be" as the preposition.
- **"And" right after "if" / "for"** (`ifAnd` in `checkSentence`): costs a reading 1, so "sid es ger" is "if you run".
- **"No one" as a particle** (`STANDS_FOR`): `wordKind` calls it a noun; with no case it takes the subject's place, then the object's.
- **English turned round before reading**: "ran, seeing the girl" is read as "seeing the girl, … ran"; "said the king" after a quotation (`tells`) has the king as subject; "but" before "when" is `lead`.
- **Lent verbs**: "then", "therefore" and the like beside a noun don't make it a clause with its verb left out.
- **Adverbs of adjectives** (`LemmaContext.adverbs`, id "word~adv"): never stored; look words up with `sentenceContext(lang).byId`, not `lang.words`, or they aren't found.
- **Left-out words** (`leftOutWords`) compares the words of the English with the meanings of each token, not with what the renderer marked as used.
- Forms are kept per word (`keptWords`): a change to one word redoes only that word. The key is the grammar without its syntax settings and English meanings; add to it anything new that changes a form.
- Speed: `sentenceContext` keeps the index of forms for as long as the language is the same object, and `once` what the
  readings of a sentence share. The app reads sentences through `useEngineLang()`, which stays the same object while a text
  is typed, and `checkPassage` / `buildPassage` (checktext.ts), which keep each sentence. Never give the checker `useLang()` on
  the Translation page: every letter would index the whole dictionary again. `signature()` is cached; ambiguous little words ("es" = you / and) multiply readings fast.

## Settings each language can have (where to find them)

Grammar → parts of speech: categories, fixed categories, switch-offs, form gaps, class by syllables, adverbs made from adjectives,
"Always written with a capital", participles, helper forms (participle or infinitive + helper word).
Syntax: word order (+ strength), adjective/genitive/adposition side, role marking (cases), verb agreement, noun
agreement, negation, questions (invert / particle), comparison, passive agent, absolutes, relative clauses,
clause rules (mood after joiners), sequence of tenses, connectors, part-of-speech map (verb, noun, article…).
Sentence reading: New / Old (`sentenceReading`, outside `grammar`). Special sentences: there-is, let's, unreal if, English past, "to be" left out, verb second, do-support, words for
there / let's / would, leave out subject pronouns, adjectives with no article. Word editor: meanings and "In
English", kinds, valency, case frame, linking verbs, complements, clitics, capital, article → adjective endings,
helper per verb, tags (incl. "Don't use when translating"). Phonology: start-of-word changes. See README.

## Testing

- `src/engine/*.test.ts`: `round12`…`round28` are per version; fixtures: `telesbig.fixture.ts` (the next one with more words), `teleslive.fixture.ts` (a Teles-like
  conlang: kor boy, mater mother, pater father, dom house, ato and, case endings -m / -p), `latin.fixture.ts`,
  `reallangs.fixture.ts` (`latin`, `latinCases`, `russian`, `welsh`, `english`, `englishDo`, `german`).
- On every change: run the whole suite, and probe the same sentence in the Teles-like fixture **and** a real
  language. Keep everything that read right before reading right.
- The owner's tester runs a larger private set (four test languages with drills, plus Caesar and Cicero
  sentences) on each build and reports counts; those files are not in the repo.
- Browser check before a release: start `node dist/server/index.js` with a temp `DATA_DIR`, create a language
  through the API, drive the new settings with Playwright, and confirm they save and no console errors appear.

## Known still wrong (by pattern)

- Context isn't used when building from English, nor to choose between two nouns or two dictionary words.
- "The girl is so good that she sings" leaves out "good" (listed). "The boy sees nothing good" does too. "Had to be good", "Who could he be?", "But why would they?" are listed as missing, not built.
- A list of phrases whose last one is in a bare case ("through the river, through the forest and to the king", with "to the king" a dative) puts that one first, with no "and".
- "Inprudens dissentiam" (a describing word for the "I" in the verb) is marked as having no noun.
- "Puer cum puella et cum rege venit", with "cum" also "when", reads the second as "when".
- "Milites currere" (an infinitive telling a past event) reads "the soldiers to run": as a past it would hide a forgotten verb ("the boy ... to run").
- "Can run and sing" inside "who ..." or "says that ..." is built with "can" twice (`oneCan`); with one "can" the checker reads it with the nearest verb only.
- "Dixit illi" is "said to him" only as the one said or given to; "illum videt" stays "sees that".
- "The best boy" is built "the good boy" with nothing listed when the language has no superlative.
- "Paratus est pugnare" pairs as a passive verb; "The boy did not" reads "does not", with no tense to go by; "openus" in the fixture is both "each other" and "whom".
- "Arae dulae pene rin" (this/that first, noun, adjective, "to be") reads "That house is good", though the builder makes the
  same order for "That is a good house". The owner chose to leave it. "Dulae erae rin" stays "This house is".
- "Would" after "that" / "because" is listed as missing when the language has no conditional, and so is "would" / "will" in
  a clause that becomes an infinitive with no future of its own.
- "The boy who has to run sings" leaves out "has to" (listed as missing) when the language says it with a gerundive.
- "I say that A came, and B fled" (with the comma) builds the second half as a clause after the main one.
- A verb left out is not found across ";" or ":", nor when a half has only a subject ("kor gert, mon").
- "The boy who would run sang" is built, but reads back "who was running" (see `bareWould` above).
- German: "Die Kinder schläft" is only a warning (a dative reading competes); an article's or pronoun's
  adjective ending must be set by hand on each word.
- "Saw the boy running" reads "saw the running boy", and "stood silent" / "left tired" read "the silent boy stood": the same words, so nothing tells them apart. "Knows how to run" reads "knows to run how".
- "Might he have been" lists "have". "But" for "only" is listed when the language has no word for "only".
- "Twenty-two ran" (a number above ten standing alone) loses the number; "twenty-two houses are good" reads back "the houses are twenty-two and good"; "loves the girl and the king more" reads "the girl and more king". The owner left these for later.
- "Which boy is good in the house?" reads "who is the good boy in the house?" (`whichIs` wants nothing else said). "You two" / "we two" is built "you" / "we", with "two" listed. "The house where A sings and B runs is good" loses "is good" (listed). "Waited for the girl to come" isn't built; "Do what the king said!" reads back only "Do!".
- "The boy is like the good king" beside an adjective reads "as good as" (`likeNoun`): the same words.
- Long Latin (Caesar, Cicero): about 1 in 4 sentences fully right. Main patterns: hyperbaton (adjective far
  from its noun), connecting relatives ("Cuius legationis…"), ellipsis, "quo"/"quae" forms, gerundive + "ad"
  links.
