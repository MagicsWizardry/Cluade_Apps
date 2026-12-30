# Omnes Res

A conlang construction workbench for fiction writers, self-hosted in Docker. It works on desktop and phone.

Every part is connected. The grammar is structured data, not notes. It generates every inflected form, drives the word generator, checks new words, and glosses your sentences. Change a rule and every word that uses it updates, after a preview of what will change.

## What it does

| Area | What you get |
|---|---|
| **Sounds & spelling** | A clickable IPA chart (consonants, vowels, affricates, clicks…), a builder for custom sounds (long, aspirated, nasalized, diphthongs), weights for how common each sound is, and named sound groups. A group can be hand-picked or automatic (e.g. "all nasals"), and automatic groups update as your sounds change. Your romanization is a sound ↔ letters table whose order is your alphabetical order. |
| **Word generator** | A visual syllable-pattern builder like `(C)V(N)`, with weights per pattern and position. Word-length weights and forbidden sequences (`ji`, `CCC`, `#ŋ`). Each part of speech can have its own word shape (e.g. verbs end in a consonant). Samples update live as you change settings. Lock the words you like, regenerate the rest, then add them to the dictionary. **Learn from my dictionary** makes words that sound like your own: which sound follows which, word lengths and endings, per part of speech, still within your syllable patterns and forbidden sequences. Pick a length, or words to sound most like; words already in the dictionary are marked. |
| **Alphabet order** | On Sounds & spelling, the alphabet order has its own editor: letters as tiles you move earlier or later (or drag), add ("au" counts as one letter) or remove. It starts from the spelling list, with letters that carry a mark (ā) boxed with their plain letter: those sort together, and a tie puts a before ā. "Give it its own place" moves a letter out of the box. Letters you haven't placed sort after the rest. The dictionary, search, word pickers and the printed dictionary all follow it. |
| **Quick add** | On the Dictionary, the + button (or the N key) opens "Add words" with the cursor in Word: type it, Tab to Meaning, Tab to Part of speech (arrow keys choose), Enter adds it. The box stays open and starts over for the next word, keeping the part of speech; the words just added are listed with Open and Undo. |
| **Automatic word categories** | "What kind of thing is it?" for nouns, and "Who or what can do it?", "What is it done to?" and "Takes an object?" for verbs, fill themselves in from the word's English meaning when a word is added or its meaning changes: from a built-in list of about 1,100 common English words, and from your local AI when it's switched on. Fields filled this way show "auto"; change one and it's yours, never overwritten. Dictionary → **Fill in categories** does the whole lexicon at once, with a review list (source shown, values editable) before anything is saved. |
| **Local AI (Ollama)** | AI & corpus → **Local AI (Ollama)**: the address (`http://localhost:11434/v1` for Ollama on the same PC), the model (**Find models** lists what's downloaded), **Use it to fill in word categories**, and **Test connection**, which says plainly what's wrong (Ollama not running, model not downloaded). **Room for the model** (8,000, 16,000 or 32,000 tokens) is how much it can hold at once; with Ollama the app sets it itself, other servers are taken to have room for 8,000. The engine makes the call, so in the Windows app `localhost` works; the server version needs the PC's address with Ollama listening on the network. The same model answers on the Translation page. |
| **Ask a model** | On the Translation page. Two buttons need no model: **What are these words?** lists what each English word is and does ("strong: adjective used as a noun, owns 'souls'"), and **What could I use here?** lists the constructions of your grammar that fit (participle, gerund, supine, relative clause, absolute phrase, adjective as a noun …), each with an example the app built with your words and read back; if your grammar has no way for one yet, it names the setting. With a model connected you can ask on in your own words: it gets both text boxes, the warnings, these lists, an outline of the grammar and the conversation so far, and looks up the rest. Every sentence it writes in your language is checked and shown with its warnings. If it doesn't all fit in the model's room, the oldest questions go first, then the grammar details, and a line says what was left out. The conversation is kept for each text while the app is open (**Start over** clears it). The text and parts of your grammar and dictionary go to the model address you set, nowhere else. |
| **Changes through a connector** | A connected model (Claude, LM Studio…) can change the grammar and words when you ask: `get_grammar`, `update_grammar` (changes by path, answering with how many forms change and examples), `add_word`, `edit_word`, `delete_word` and `convert_infixes`, each with a dry run. Only keys and apps with **Allow changes** turned on (AI & corpus → Access tokens) can use them; others stay read-only. A connector added by sign-in (your server's address + /mcp, e.g. Claude) can be given it on the "Allow access?" page with **Allow changes too**, or later on that server's Access tokens list. Each install keeps its own list: apps connected to your server are on the server's page (the Windows app links to it), not the Windows app's. Every change first saves the language as it was in **Export & history**, labelled "(via connector, key …)", so it can be restored. An open page picks up the change by itself when nothing there is unsaved. |
| **Infixes → suffixes** | Grammar → **Convert infixes…** puts the same endings at the end of the word instead of inside it, for the whole grammar or one part of speech and for the infix positions you choose. The result goes into a copy of the language (the original stays as it is) or into this grammar's draft to review and apply. A preview shows how many forms change and sample words side by side; hand-typed forms aren't touched and are listed for checking. |
| **Grammar** | Categories (with Leipzig gloss abbreviations), parts of speech and inflection classes. Each class is built from ordered **affix slots**: in each slot, the first rule that matches wins. Rules can depend on the stem ("ends in a vowel"). Operations: suffix, prefix, circumfix, infix, reduplication, or a sound change on the stem (ablaut). Classes can have extra stems. Boundary sound changes can apply to one class or to the whole language. Grammar edits stay a draft until you **Review & apply**, which lists every form that changes. |
| **Gender and vowel slots** | A category can be **fixed** for a part of speech: each noun *has* a gender rather than inflecting for it. It is set from the noun's **base vowel**, the last vowel of the dictionary form, by a key you give (e.g. masculine *i, o, ā*; feminine *a, u, ē*), and any word can override it. Tables then show only the forms a noun really has (case × number), and adjectives and verbs agree with the noun's gender in the builder and the checker. Affixes can contain two placeholders: `{X}`, the class's **gendered vowel** (one per gender, e.g. 1st declension *i / a / e*), and `{V}`, the word's base vowel. Both come from the dictionary form before any affix is added. With *insert before the last vowel* and *replace the last vowel*, an inserter declension is one class: *Brun* → acc. *Br-as-un*, voc. pl. *Br-uk-un*, nom. *Bran*. A part of speech can also **pick its class by syllable count** (one syllable → 1st declension, two → 2nd, three or more → 3rd), with a per-word override. |
| **Forms that don't exist** | Under Grammar → Parts of speech, mark combinations that have no form: *no form when* mood is subjunctive and tense is future, or *imperative only exists in* the present, second person. They show as "—" in tables, the quiz and the sentence generator skip them, the sentence builder refuses them, and the checker flags them when someone writes one. A single word can still be given such a form by hand. |
| **Values that switch off categories** | Under Grammar → Parts of speech, say that a value removes other categories: *when Mood is Infinitive, it has no Person or Number*. That form is then a single form (one table cell, not one per person), labelled without them (INF, not INF.3SG). Rules for those categories don't apply to it, and the checker doesn't expect it to agree. An irregular form you typed before under one of the old cells is kept. |
| **Prepositions with case** | In a preposition's dictionary entry, each meaning can take its own case: "through" + accusative, "by means of" + instrumental. The checker links the preposition to its noun (the one after it, or before it for postpositions; set under Grammar → Syntax), glosses the meaning the case picks, and flags a noun in a case the preposition doesn't take, with the fix. Particles can take a case too. |
| **Clause rules** | Under Grammar → Syntax → Clause rules, each meaning of a joining word can say what its clause's verb needs, e.g. "cum" + subjunctive, or "ut" = "so that" + subjunctive but "ut" = "as" + indicative. The checker flags a verb that fits none of the meanings, the gloss shows the meaning that fits, and generated sentences follow the rules. A meaning with nothing picked allows any form. Joining words can start their clause ("cum …") or end it ("… kara"). |
| **Comparison ("than")** | Also under Clause rules: pick the comparative value (e.g. Degree: comparative) and how "than" is marked: a case on the noun, or a word ("quam") followed by a fixed case or the same case as the thing compared. The checker links the two and flags a wrong case. |
| **Forms layout** | Under Grammar → Parts of speech → Forms layout, choose for each category whether it goes down the side, across the top, as stacked blocks or as separate tables. Automatically, verbs look like a grammar sheet: one table per mood and voice ("Indicative · Active"), each tense a block stacked inside it, person down the side and singular/plural across. Nouns and adjectives get case down the side, number across, one table per gender. Forms without person or number (an infinitive) are one line each. The class can be added to table titles. **Hide blank cells** in a word's Forms hides rows, columns and tables of forms that don't exist. |
| **Participles** | Under Grammar → Parts of speech → Verb → Participles, list the participles every verb has (e.g. present active, past passive). Each has a marker (prefix, suffix, infix, circumfix or vowel change) that can use {X}, the conjugation's own vowel (set on each verb class), so one rule covers every conjugation; a conjugation can also have its own marker, and a participle can start from a named stem. It's declined like the adjective class you pick, shows in each verb's Forms (tap a cell to make it irregular), and is recognised by search, the gloss and the checker, where it agrees with its noun like an adjective and must make sense with it ("praising" goes with someone who can praise). Generated sentences use them too, with English "-ing" / "-ed" (irregulars like *sung* included), and Grammar → Syntax says whether they go before or after their noun. |
| **Clitics** | A word can be marked "Written joined to" the word before it (like Latin -que "and" or -ne for yes/no questions) or after it. A written word that isn't in the dictionary is split: *puellaque* reads puella=que, glossed girl=and. The checker treats the clitic like the separate word: "and" between two nouns makes one subject of two, "and" on the first word of a clause joins the clauses, and the question marker marks a question. Generated sentences write them joined. |
| **Verbs that take a clause** | In a verb's "Cases it takes", "Takes a clause" can be accusative + infinitive ("say", "think": the subject of the infinitive is in the accusative or a case you pick), an indirect question ("ask", with the mood its verb needs), or an infinitive ("want to run"). The checker reads these as one clause hanging on the verb instead of a stray object and a second verb, and says when the infinitive's subject is in the wrong case. Set which form is the infinitive under Grammar → Syntax → Clause rules. Verbs with an unusual case ("trust" + dative) use the same box. |
| **Relative clauses** | Mark a pronoun as a "Special word: relative pronoun". It starts a clause after its noun, finds that noun by gender and number first (so it can be several words away), and takes its case from its own role in its clause. The checker flags a pronoun that agrees with no noun and suggests the right form; the diagram links it to its noun. A comma or the clause's verb ends the relative clause. |
| **Tense pairs** | Under Grammar → Syntax → Clause rules, the **sequence of tenses** says which tense a dependent clause may use after each tense of its main verb (optionally only for, say, the subjunctive). A joining word's meaning can have its own tense pairs instead, for "if" clauses. The checker names the tense to use, and generated sentences follow the rules. |
| **Absolute phrases** | A noun and a participle in one case, standing apart from the clause, like Latin's ablative absolute. Under Grammar → Syntax → Clause rules, pick their case (the instrumental is guessed) or switch them off. The checker links the phrase to the main verb, with or without commas, checks that the participle agrees with its noun and suggests the right form, and the diagram labels it "abs". The translation reads it by the participle's tense ("after the city had been taken", "while the father was speaking") or, as a setting, with "with …"; the English check and the conlang suggestion read it back the same way. Where a noun and participle in that case are ordinary words instead ("with the sharpened knife"), the sentence's reading picker offers that reading, and the choice is kept with the sentence. |
| **Helper-verb forms** | Grammar → Parts of speech → Verb → **Helper-verb forms**: forms made of two words, a participle and a helper such as "to be" (Latin perfect passive *amata est*). Pick the forms it makes, the participle, the helper word and the helper's fixed values (e.g. present tense). The Forms tables show the two words, with the participle's other genders; the checker reads them as one verb even with words between them and flags a participle that doesn't agree with the subject; translation reads *amata est* as "has been loved" and builds it from English. |
| **Gerund, gerundive, supine** | Under Participles, each entry has a **Kind**: participle, gerund (a verbal noun: "by praising"), gerundive ("to be praised") or supine ("came to watch"), declined like the class you pick and, for gerund and supine, only in the cases you tick. A gerundive with the helper word means obligation: "Carthago delenda est" → "Carthage has to be destroyed", and with the person who has to in its own case (Clause rules), "mihi legendum est" → "I have to read". |
| **Deponent, impersonal and motion verbs** | In the word editor: **Deponent** (passive endings, active meaning; or only in some tenses), **Impersonal** (only the 3rd person singular, no subject: "it rains"; the person affected in a case set under Clause rules) and **Verb of motion** (a supine after it means purpose). The checker, translation and English check follow them. |
| **Tags kept out of translation** | In a word's tags, **Tag settings → Don't use when translating** (e.g. for Archaic). Words with such a tag stay in the dictionary and are still read and glossed, offered after the other reading when two words share a form, but are never picked for English → conlang suggestions, generated practice sentences or a model's sentence building, unless no other word has that meaning (then the suggestion says so). |
| **Pronouns** | A part of speech named or abbreviated as a pronoun ("Personal Pronoun", "ppro", "pron") is checked like a noun: roles, case and agreement. Translation reads its forms as I/me, you, he/him, she/her, it, we/us, they/them from person, number, gender and case, and English → conlang builds them ("The boy sees me" uses your pronoun's object form; she, her and it take your gender values). "My", "his" and the rest use a word of their own when the dictionary has one (a word meaning "my"), else the pronoun in your possessor case, else they're listed as missing; and read back as "my house", not "the house of me". Commands from English ("Sing!") use your command form, spoken to "you". |
| **Sentence reading: New / Old** | AI & corpus → Sentence structure, at the top; saved with each language, so the server and the Windows app follow it. **New** (the default) also reads every sentence as a whole tree, English with a parser of its own and your language by its settings, and uses that answer where it is better than the old one. **Old** answers as before version 1.24. Your picks, approved lines and "Mark as intended" stay as they are either way. It works offline: the English part (3.4 MB, spaCy's small model under the MIT licence) comes with the app and loads when a page first checks a sentence; until then the old way answers. Building from chosen words (`build_sentence`) and practice sentences are not affected. |
| **More right sentences (1.24)** | "The houses of the good", "ran like the god runs", "sings as well as the girl", "is good, unlike the girl", "let me help you", "wanting to see the queen", "ran down from the house" and many longer sentences are built and read back. With one word for "like" and "as", the typed English decides which is said. |
| **More right sentences (1.25)** | "Saw the king many times", "put down her sword", "sure that she could sing", "a way to run" and "to be a king in this city" are read and built right. "Let me …" comes first when there is no English beside it ("let you …" is in the menu), and the typed English also decides "your" or "its". Where the typed English shows that the other way of reading a sentence fits word for word, that one is used. |
| **Could also be** | When a word fits a sentence in more than one form (an object pronoun that could be me, you or it; a noun that could be singular or plural), the sentence diagram says so: "esd is read as me but could also be: you, it". Tap one and that reading stays with the sentence. The menus under the gloss are the same pick: both show the reading the checker used, and the latest one you choose wins. This covers two different words spelled alike too ("bal" = stone or queen). Where a sentence has its own English (a free translation, a sentence pair, or a model's check with `english`), the English settles the choice when only one reading fits it, so only the ones it can't settle are left for you. A model checking sentences gets the same list. Words that can join clauses but are also something else ("sid" = if, or the dative of "power") are read both ways, keeping the one that fits. |
| **Two words for "not"** | Syntax: a negation word for statements and, optionally, one for commands and wishes (like Latin nōn and nē), each with its place. Translation picks by the kind of clause, the checker flags the wrong one with the right word offered, and both read as "not". |
| **Direct speech** | A quotation in “ ” or " " is checked as a sentence of its own and counts as what the verb beside it says: “Gerise meli,” is dalnon reads “I like to run,” he said, with no note about a missing object. Its marks are kept as typed, both ways, and the words after it keep English's own capitals. |
| **Infinitives after say and want** | A verb set to take an infinitive or accusative + infinitive reads the infinitive's own tense, told from the main verb: says that she runs / ran / will run; said that she ran / had run / would run. From English, "says (that) the girl runs" and "wants to run" are built that way, with the infinitive's tense; what can't be built is listed as missing. "Not" next to the infinitive belongs to it ("says that she does not run"), next to the main verb to that ("does not say that she runs"). |
| **Practice sentences** | Pronouns are said as I, me, she… with the verb agreeing; "to be" always has an adjective or a noun after it; each tense's English follows its own "In English" meaning (future perfect: "will have walked"); participles of verbs like "rain" or "be" aren't used as adjectives. The spreadsheet (TSV) download opens in Excel with ē and curly quotes intact. |
| **Edits from two places** | When a language is changed in two places (the app and a connector, two windows, or the Windows app and the server), the edits are merged word by word, and texts, tags and settings item by item, so both are kept. Only a word changed in both places is taken from one side (yours in the app; the newer edit in the Windows sync), and the other version is kept in History; a notice names those words. An open page with nothing unsaved reloads by itself when the language changes elsewhere. |
| **Already in the dictionary** | While typing a new word (word editor and Quick add), a line shows when it's already a word ("Already in the dictionary: ar — that") or a form of another word ("Also a form of ar — that, plural nominative"). Saving is still allowed. |
| **Pronouns with no person** | A Pronoun part of speech with gender, case and number (this, that, who, which, someone, self, own…): beside a noun that agrees with it, it describes the noun ("this girl", "his own house"); alone it's a pronoun ("these run", "herself"). Relative words read by their case (whose, to whom, with whom, in which; which for things), relative clauses attach after pronouns and can nest, keep a following "not" and a joined verb ("who runs and walks"). Questions read as questions ("Does the girl run?", "Whom does the boy see?"). English → conlang builds all of these, and lists any English word it doesn't use. |
| **English word forms** | One table of irregular verbs and plurals, doubling by stress (submitted, beginning, but visited), an "-ing" field in a word's English forms, and verbs like put / cut read by their subject (he put = past; I put gets a note). |
| **More English, both ways** | "By" with a passive (the instrumental stays "with" elsewhere); modal verbs (must, can / could, has to, be able to, should, with "not"); unreal conditions ("If the boy came, I would sing" from the imperfect subjunctive); "There is a boy in the house" when "to be" comes first; "Let's run!" (present subjunctive, 1st plural, with "!"); "Be praised!"; "Boy, run!"; superlatives ("the best", with a degree value meaning superlative); adverbs of frequency before the verb ("never runs"); "Whose house…?", "the house that…", and who / what, someone / something by what the verb needs. |
| **Special sentences (settings)** | Syntax → "Special sentences": how this language says "there is" ("to be" first, or not marked), who does it in a passive (a case or a word for "by"), "let's" (the verb form, with or without "!") and unreal "if" (the form of each half). Left alone, each follows the language's own word order and "In English" meanings: a verb-first language never reads "to be" first as "there is"; the doer is a word meaning "by", else the instrumental; "let's" is the present subjunctive 1st plural; unreal "if" the imperfect (or past) subjunctive. Tested on small pieces of Latin, Russian, Welsh and article-less English as well as Teles. |
| **Articles** | A part of speech named "Article" (or "Determiner") holds the language's articles. They agree with their noun like adjectives, go with the next noun, and give the English its "the" / "a" / "no"; English "the" / "a" builds them. A language without one is unchanged. |
| **Helpers, verb second, words for small things** | Syntax → Special sentences: "Verb second" (the verb that carries person second, the rest at the end, all of it last after "that" / "because"); the helper for "not" and questions (a verb meaning "do", when questions turn round: "does not run", "Did the boy see …?"); words for "there", "let's" (давай) and "would" (бы). A helper form can take the infinitive instead of a participle ("wird sehen"). "To be" is left out by itself when most of its present forms don't exist. |
| **Changes at the start of a word** | Sounds & spelling → "Changes at the start of a word": after a given word (or a word with given values), on a word with given values, "m > f, p > b". Built into sentences; a changed word is read as its own; a missing or stray change is marked ("After “y”, “merch” changes to “ferch”"). |
| **Both … and, neither … nor** | A joining word before the first of a pair as well as between ("ato kor ato mater", "kor es mater es") reads "both … and"; the nor-word the same way, "neither … nor". Verbs too: "The boy neither runs nor sings". Built that way from English. Two adverbs joined: "quickly and well". |
| **Leaving out subject pronouns** | Syntax → Special sentences: "Leave out subject pronouns when building": never (the default), when the verb shows who, always. A pronoun joined to another ("he and I") stays. |
| **Articles and adjective endings** | An article's word editor: "Adjectives after it take" (der → weak, ein → mixed); Special sentences: "Adjectives with no article take". Used when building, checked when reading ("After “der” the adjective takes the weak form"). |
| **The helper each verb takes** | Where two helper forms make the same forms (perfect with "haben", perfect with "sein"), a verb's editor offers "Helper for the perfect". Built with it; the other is marked ("“come” takes “sein” as its helper here"). |
| **Capitals** | Grammar → a part of speech: "Always written with a capital" (German nouns); a word's own "Written with a capital" for names. Building writes them; reading doesn't mind either way. |
| **Words left out** | A verb said once for two halves counts for both, before or after: "the boy sees the city, the king the mountain", also with "to be", places, "can" and "but the girl does not". The English says it once, in the first half, and building from English leaves it out the same way. A dropped "he" or "she" is the one of the sentence before in the same paragraph, and a noun whose kinds don't include a person is "it", whatever its gender. In English, apostrophes may be typed straight or curly ("don’t", "the boy’s house"), and in a language that spells a sound with an apostrophe, any of them counts as that letter. |
| **Several meanings for one form** | A case or a tense can mean more than one thing in English. Under Grammar → Categories → **In English…**, a case takes several prepositions with a semicolon between them (Dative "to; for", Locative "in; at", Instrumental "with; by"), and a tense takes more meanings under "or also" (present: walks, is walking; imperfect: was walking, used to walk). The first is the usual one, and every one of them builds the same form. Another is read when the sentence shows it: the English beside it, "by" for who does it in a passive or for a gerund, "has run" with already, just or never. Otherwise pick it under the gloss. A postposition for "for" or a word for "at" is used beside the case, not in its place. |
| **Speech of several sentences** | "“Do you see it? The girl comes,” the boy said." is one sentence with its narration, in the text and in the English, with “ ”, ‘ ’, « » or straight marks, and with the speech going on after "the boy says". A quotation nobody tells keeps a sentence for each of its own. |
| **You, me or it** | When one word is me, you and it alike ("es"): once somebody is being spoken to in the paragraph it stays "you"; if nobody is and a neuter thing was just mentioned it is "it"; otherwise "you". When "you" already does it ("you see …"), it is "me". "The house is good and es runs" is "and it runs" when the verb takes no object and "es" can stand for the thing before it. The others are in the menu. |
| **No noun, or no full verb** | A describing word alone stands for a noun ("the good man", "everyone", "everything"); "who comes is good" and "what the girl has" need no noun; an infinitive can be the subject ("to sing is good"); short answers and fragments ("The boy did not.", "To the house.") are read and built, and are no longer marked as a mistake. |
| **More on nouns and adjectives** | "Good and tall", "became good", "makes the boy good", "ready to run", "the man, a king", "the house wall", "one of the boys", "the house the boy saw", "a gift to see" (a gerundive where the language has one). "The girl in the house sings" and "The girl sings in the house" are the same words in many languages: the second is read, and the first is in the menu, or read when the English beside it says so. |
| **Adverbs from adjectives** | Grammar → Parts of speech → Adjective → **Adverbs made from adjectives**: one ending makes an adverb of every adjective ("quick" → "quickly", "good" → "well"), with "better" and "best" if the language compares adjectives. An adverb in the dictionary is used first. |
| **Must and should** | In a language with no word for "must", its verb for "to need" with an infinitive says it: "must run", and "should run" in the form that says "would". "Has to run" is built the same way, and "has to be read" with a gerundive where there is one. "Needs to run" and "would have to run" are in the menu. "Not" on the infinitive is "must not run"; "not" on the verb is "does not have to run". |
| **Could have run** | "Could have" and "should have run" are the "can" and "need" verbs in the pluperfect of the form that says "would"; "must have run" is "must" with the infinitive's own perfect, if there is one. "Can run and sing" says "can" once, and a "not" before two verbs ("cannot run and sing", "did not run and sing") is for both. A "will", "has" or "have" the language has no form for is listed as missing. |
| **English in other orders** | "Never had the boy sung", "I, if you had come, would have run", "came, which was good", "How great the king is!", "ran all night" (how long) and "every night" (when), "he'd", "the boy's good", "the boy's seen the girl", "all who come", and a colon before a list or speech. "As if" and "however" (for "no matter how") are your own joining words, if you add them, and are listed until then. |
| **Little words** | "Stopped singing" is built with the infinitive, and so is a purpose ("left the house to see the king"). "This one", "the good one" and "many ran" have no word for "one": "this" or "good" stands alone. "No more" and "no different" use your word for "no", or "not" when you have none; "each other" uses your word for it, or "themselves" with "each other" listed. "No, the boy came" starts with your word for "no". "If … then …" leaves "then" out. "He / she / those who", "sees him who runs", "aware of the king", "something good", "one day" and lists such as "through the river, through the forest and to the house" work both ways. An English word that isn't built is always listed as missing. |
| **Read by the paragraph** | A word or sentence that can be read in more than one way is settled by the sentences around it: who says "I", who is spoken to, and what was just named. "I am a king. Praise es" is "Praise me", also when "I am a king" comes after it. It looks back through the paragraph and two sentences ahead, so a translation above can change while you type. A new line starts fresh. Your picks in the menu, and English written beside the text, always win. |
| **Comparing with a whole clause** | "Bigger than I thought", "more swords than the king", "sees more than the girl", "as good as her" and "nothing other than the house" are built and read back. "Most of the boys" uses the language's word for "most", or "many" in its superlative; what it can't say is listed. |
| **Questions and clauses inside** | "Knows how old the girl is", "asked why she came", "is sure that he runs", "asked the girl to run", "which boy came?", "which boy is good?", "the house where the boy sings", "a way to open the door" and "after helping the girl" are built from the language's own words for them. |
| **Two halves with no verb** | "The king good, the queen great": a sentence of exactly two such halves reads "the king is good, the queen great", with "the good king, the great queen" one click away. |
| **Words the English leaves out** | Under the translation, a gray line lists the words of a sentence that its English reading says nothing of, like the builder's list of words it has no word for. It isn't a warning. |
| **Don't use when translating** | A word tagged so is never built: the meaning is left as a gap and listed, with a note saying which word was left out. |
| **This is a house** | "This" / "that" first, a noun alike in gender and "to be" last ("erae dulae rin") reads "This is a house", not "This house is". With something said of the noun, "This house is good". |
| **Who runs and sings** | A relative clause with more than one verb ("who runs and sings", "who neither runs nor sings") stays whole, both ways; so does one on the noun after "to be" ("That is the boy who runs"). |
| **Lists and pairs, further** | "Sees both the house and the girl and runs", "neither A, B nor C", "the house of both the boy and the girl" (both are owners), pairs with adjectives, and an "and" said after each noun but the first ("tiri tara es riri es"). With two nouns ("tiri tara es"), only an "and" that is a clitic, or in a part of speech named so. |
| **I would sing** | With no "if", "would" is built with the form your unreal "if" sentences use, or your word for "would", and reads back so. That goes for "would be able to" and "the boy who would run" too. A language with a conditional uses that; one with none of these lists "would" as missing. "I would have sung" is the same form in the pluperfect, where there is one; "would run and sing" keeps "would" for both verbs. |
| **Said that they came and took it** | What is said, ordered or wanted can have several halves ("said that the enemies came through the river and took the city"), its own phrases and relative clauses, and an infinitive inside it ("says that he can run", "wants to try to flee"), both ways. After a verb set to take a question, or one that means "ask", "asks who opened the door" is a question, before or after it. "Come", "go", "run" and "send" take an infinitive for a purpose ("came to fight") with no setting. |
| **Times, "than", two forms** | A word of the kind "time" with no preposition says how long (object's case: "for three years") or when (instrument's case: "on that day"), both ways. After a comparative, the word for "than" is read as that. A form cell can hold two right forms ("consilii / consili", or "Add another right form"): both are recognised, the first is built. |
| **English past and perfect** | Syntax → Special sentences → "English plain past builds": which tense English "made" builds. Unset: the value meaning past, else the perfect when there's a perfect and an imperfect. "has / had / will have seen" never builds the present; with no perfect of its own the language's past stands in. |
| **Translation check** | After English is turned into the conlang, the result is read back into English and compared. Anything lost or changed is shown under the suggestion ("Reads back as … · lost: “when”"); differences of wording only (a / the, contractions, who / which / that, "to" before a recipient) aren't. Every English word that wasn't used is listed, with or without a dictionary entry, and the list still shows when nothing could be built. |
| **Sentence check** | A clause with no verb is flagged ("No verb in “tiri taras”"), but not a call ("Tir!"), a title, a short exclamation or an absolute phrase. A clause with no subject is flagged only when nothing gives one (a verb with a person ending, a command, a shared subject). English whose verb doesn't agree with its subject, or that starts with a verb but isn't a command, gets a note and is still built. Syntax → Special sentences → "“To be” left out" (never / in the present / always) for languages that leave it out. |
| **Joining nouns** | "or", "neither … nor", "not … but" between nouns are read by the joining word's own meaning, both ways ("Neque puer neque puella cantat" = Neither the boy nor the girl sings); the verb agrees with the nearest noun. Nouns in the same case with commas and no joining word are one list ("the language, the customs and the laws"). |
| **Second nouns** | A verb that says something of its subject ("remain", "become", "seem") or object ("make", "call", "elect") takes a second noun in the same case without a warning ("Romani Marcum consulem fecerunt" = the Romans made Marcus consul). Found from the English meaning; the word editor can set it by hand. "Rex eram" = I was the king. |
| **Cases with two readings** | A form that fits two cases is read as the one the verb wants: a dative only with a verb that takes one, a recipient for "give"; a bare instrumental of a thing is "with". |
| **Participle wording** | Each participle has a wording under "In English": plain (praising / praised), "having …" (having praised, having been praised) or "about to …". Perfect participles default to "having", future ones to "about to". The wording is used both ways, in absolute phrases too, and a participle keeps its own object ("the girl praising the boy"). A gerundive with "to be" needs no helper form. |
| **Word building** | {V} and {X} in a derivation's affix fill in as in inflections (rer + {V}z → rerez). Quick add's suggestions are learned from your dictionary's words of that part of speech (from 30 words; fewer, the syllable patterns). |
| **Translation from the checker** | On the Translation page, the checker's own reading of each sentence appears faded in the English field: as the placeholder when it's empty, or under each sentence of your English where it differs. Tap it to use it. It comes from each word's meaning, each case's English preposition and each verb form's tense, aspect, mood and voice (*piples vekbon astobt* → "The people were walking in the building"). Type English with the conlang empty and a faded conlang sentence is suggested the same way, with the English words you have no word for listed.  English with "is / was" as its main verb works too: "The house is good", "The man is a king", "The man was in the house" use your word for "be", with the adjective or noun said of the subject. |
| **In English** | Under Grammar → Categories, **In English…** under each category sets what each value means in English: a preposition for a case (Locative → "in", Accusative → "to" after a verb with no object), a meaning for a verb value (Imperfect → "was/were -ing", Perfect → "has -ed"). Each starts guessed from its name. Irregular English is built in (sing → sang, has sung), and a word can set its own English past, past participle or plural in the word editor. |
| **English check** | Checks that your English means what the sentence says. Only differences in meaning are flagged: a different word, a different place relation ("Your English says 'to the building', but vekbon is locative ('in')"), tense, voice, mood, person or number. Past forms are told apart: "walked", "was walking" and "has walked" / "had walked" are compared with what each tense means under In English, so a Perfect/Imperfect mix-up is flagged. "walked" vs "was walking" is only flagged when the language has its own imperfect or ongoing form. Wording, articles and word order are ignored, and English it can't read is skipped. **Mark as intended** keeps a difference quiet until either side changes; the text list can show only texts with such marks. |
| **Training data from your texts** | On the AI & corpus page, every sentence with English that checks clean becomes a train.jsonl line in both directions, with the natural English, a literal English reading, the gloss and each word's meaning, part of speech and form. About one sentence in ten goes to test.jsonl instead, chosen by a seed kept with the language (**Reshuffle** picks a new tenth). Sentences left out are listed with the reason. |
| **Word-building** | Derivation rules (e.g. verb → agent noun, with a meaning template like "one who {}s") and compound patterns (linking sound, head). Built words stay linked to their source words and rules, so they update when either changes. |
| **Dictionary** | Fast search in both directions, including inflected forms (search *mirachin* and you find *mirat*). Filters by part of speech and tag, custom colored tags, and warnings for words that break your phonology. Each word has a full inflection table (tap a cell to make it irregular), a pronunciation with syllables and stress, a synthetic IPA voice, and your own recordings. |
| **Translation scratchpad** | Type in your language and get an interlinear gloss: word, morphemes and gloss (`mirach-i-n` / `river-PL-ACC`). Unknown words are highlighted; tap one to add it. Ambiguous words let you pick a reading. An English lookup inserts words and understands inflected English (*people* finds person, *grounds* finds ground). Tap a word in the gloss, or the table button on a lookup result, to see its forms without leaving the page. The gloss can also show your script, and Copy gives you aligned plain text for your manuscript. |
| **Scripts** | Alphabets, syllabaries and abugidas (vowel signs as combining marks), left-to-right or right-to-left. Draw glyphs with a mouse, finger or stylus, or import SVGs. Glyph slots can be filled in automatically (one per sound, every consonant + vowel, …). Any word or sentence can be shown in the script. **Font export (.otf):** typing your romanization with the font selected shows your script (multi-letter sounds and syllables become ligatures), and every glyph also has a Private Use Area code point. |
| **Quiz** | Vocabulary in both directions and grammar-form drills ("genitive plural of *talo*?"), by typing or multiple choice, filtered by part of speech or tag. Uses spaced repetition (Leitner boxes) saved on the server. |
| **Projects & export** | Multiple projects, each with multiple languages saved separately. Automatic saving with undo/redo and a version history (a snapshot every 10 minutes, restorable). JSON export and import (with or without recordings) and a printable glossary (alphabet order, IPA, grammar summary, English index, optional script column → print to PDF). |
| **Sentence structure** | The grammar check reads sentences the way a case language works: roles come from case and agreement, not position. Adjectives are linked to the noun they agree with even when split from it, genitives to the noun they belong to, and arguments to their verb. A verb can take its own cases ("help" + dative), and wrong cases are corrected. A preposition or postposition links only to a noun in a case it takes, with a warning when it's on the wrong side of it. When "and" joins two clauses, the second shares the first one's subject or object if it has none of its own (shown as a dashed arc). Glosses name each tag once (`praise<IND.PER><ACT>\SG.1`). Each order rule (clause order, adjective side, possessor side) can be *fixed*, *usual* (other orders get a gentle note, and generated sentences use the usual order a set share of the time) or *free*. The Translation page draws arcs showing what links to what, and can underline either the subject, object and verb, or the values of one category such as case, each in its own line style and colour. When a sentence can be read two ways, you pick the reading and it stays picked. |
| **Vocabulary gaps** | Paste or open an English text (a story, a chapter) and see which words your dictionary is missing, most frequent first, each with an example sentence. Plurals, possessives, verb forms and comparatives count as one word (*rivers*, *river's* → *river*; *went* → *go*). Common words like *the* and *of* can be hidden, and names get their own group. Mark words **Not needed** (you can bring them back), or **Add** one with sound-shaped suggestions from your generator. Also checks your coverage of the Swadesh 207 and Leipzig–Jakarta 100 core lists. |
| **Word meanings** | Mark what kind of thing a noun is (person, animal, plant, place, object, substance, body part, food, idea, event, time, or your own kinds), and for verbs who can do it and what it's done to (*living things*, *things that can act*, or specific kinds). The sentence generator then only makes sensible sentences, and the grammar check flags ones like "the stone sees" in your own writing. For each flag choose **That's what I meant** or **It's a mistake**; the choice is remembered for that pair of words. **Dictionary → Fill in categories** goes through unmarked words quickly; the built-in word list and your local AI suggest kinds for you to review (see Automatic word categories). |
| **Windows app** | A Windows program that keeps all your languages on your PC and works offline, then syncs with your server: at start, a few seconds after each edit, every 5 minutes, and on **Sync now**. Both always end up the same. If one language was changed in both places, the newer edit wins and the older one stays in History on both sides ("Replaced by a newer edit from Matthew-PC"). Deletions sync too, and deleted projects and languages can be restored from **Recently deleted** on the Projects page for 90 days. A short drop in the connection is retried quietly in the background; "Offline" only shows after about two minutes without the server. The app checks for updates when it opens: when one has downloaded it asks **Restart now** or **Later** (Later installs it the next time you close the app) and never closes by itself. |
| **Characters** | A copy/paste page of common diacritics (macrons, acutes, carons…) and your own letters. It is also available as a keyboard button on every page that inserts at the cursor. |

Start with **Explore the sample** on the first screen. *Velisi* is a small example language that shows how all the parts connect.

## Install (Docker)

A ready-made image is published at `ghcr.io/magicswizardry/omnes-res` (amd64). Every push that changes `omnes-res/` builds it (`.github/workflows/omnes-res-image.yml`). Only pushes to `main` move `latest` and the version tag from `package.json` (e.g. `0.1.0`), so work in progress on other branches never reaches your server; those builds get only a `sha-<commit>` tag.

```bash
cd omnes-res
sudo docker compose up -d      # pulls the image; open http://<server>:8085
sudo docker compose pull && sudo docker compose up -d   # update
```

To build it yourself instead, run `sudo docker compose up -d --build`.

### On TrueNAS / HexOS: Custom App

On TrueNAS/HexOS the admin account isn't in the `docker` group, so shell Docker commands need `sudo`; without it you get "permission denied … docker.sock".

TrueNAS → **Apps** → **Discover Apps** → **Custom App**:

| Section | Field | Value |
|---|---|---|
| Application Name | Name | `omnes-res` |
| Image Configuration | Repository | `ghcr.io/magicswizardry/omnes-res` |
| | Tag | `latest` |
| | Pull Policy | Pull the image if it is not already present |
| Container Configuration | Restart Policy | Unless Stopped |
| Environment Variables | | `OMNES_PASSWORD` = your password, optionally `TZ` = your time zone |
| Network Configuration → Ports | | Container Port `8080`, Host Port `8085`, TCP |
| Portal Configuration | | Web UI, HTTP, Use Node IP, port `8085`, path `/` |
| Storage Configuration | Host Path | Mount Path `/data`, Host Path: a folder in a dataset you back up |
| | Host Path (second, **Add**) | Mount Path `/backups`, Host Path: a folder for automatic backups, ideally in another dataset or on another pool |

To update: **Apps** → omnes-res → **Update** if offered, or **Edit** → **Save**, which pulls `latest` again.

The `/data` folder holds a single SQLite database (`omnes-res.db`) with everything: languages, history, recordings and quiz progress.

**HexOS install script:** `hexos/omnes-res.json` is a HexOS custom install script for the same image (untested). HexOS Anywhere covers apps that HexOS installed.

### Access from outside, and HTTPS

- Since the app is reachable through HexOS Anywhere and Tailscale, **set `OMNES_PASSWORD`**. With it set, every API call needs a login. The login cookie lasts a year and starts again each time you open the app, so you only sign in again after a year of not using it. Logins are per address: the Tailscale address and the HexOS Anywhere address each need their own login. Without a password, there is no login.
- **Microphone recording needs HTTPS** (a browser rule). Over plain `http://` you can still upload audio files. To get HTTPS over Tailscale, run `tailscale serve --bg --https=443 http://localhost:8085` on the server and open `https://<server>.<tailnet>.ts.net`. HexOS Anywhere URLs are already HTTPS.
- On a phone, use "Add to Home Screen" to install it like an app.
- **Updates** show up on the next load, with no need for Ctrl+Shift+R. Windows that are already open show a small "Omnes Res was updated" bar with a Reload button.
- **The Windows app (recommended):** download [OmnesRes-Setup.exe](https://github.com/magicswizardry/cluade_apps/releases/download/omnes-res-desktop/OmnesRes-Setup.exe) (also linked under **Settings** in Omnes Res) and run it. The installer isn't signed, so the first time Windows says "Windows protected your PC": click **More info**, then **Run anyway**. In the app, open **Settings**, enter your server's address (e.g. `http://truenas.local:8085`) and password, and click **Connect and sync**. The password is used once: the PC gets its own key, which you can remove under Settings on the server. Your data is in `%APPDATA%\Omnes Res`, the app offers updates when it opens (Restart now / Later), and it works without a connection. Projects, languages, recordings and quiz progress sync; the password, API tokens, AI keys and backup settings stay separate.
- **As an installed web page:** open the app over HTTPS (the Tailscale `https://…ts.net` address above, or the HexOS Anywhere address; browsers only install sites served over HTTPS). In Edge choose **⋯ → Apps → Install this site as an app**; in Chrome, the install icon in the address bar. It then has its own window, Start menu entry and taskbar icon. It still needs the server, so it works wherever that address does.

### Settings

| Variable | Default | Meaning |
|---|---|---|
| `OMNES_PASSWORD` | *(empty)* | Password for login. Empty = no login. |
| `OMNES_PUBLIC_URL` | *(from the request)* | The public `https://…` address, if a proxy hides it. Only used for connector sign-in (OAuth). |
| `PORT` | `8080` | Port inside the container. |
| `DATA_DIR` | `/data` | Where the database lives. |
| `BACKUP_DIR` | `/backups` | Where automatic backups go. Backups only run when this folder exists (mounted). |
| `TZ` | `UTC` | Time zone, used for the time of day of daily and weekly backups. |

### Backups

**Automatic backups** are on by default: daily at 3 am (server time), keeping the newest 30, with recordings. They are written to `/backups`, so mount a folder there (the second Host Path above, or `./backups` in `docker-compose.yml`). Without that folder, the app shows a warning on **Export & history** and doesn't back up.

On **Export & history → Automatic backups** you can turn them off, choose every 6 or 12 hours, daily or weekly, the hour, how many to keep, and whether to include recordings. **Back up now** makes one immediately, and the card shows the last result and the backups in the folder.

Each backup is a folder `omnes-res-YYYY-MM-DD_HHMMSS/` with:

- `<project>.omnes.json`: one per project. Restore it with **Import** in the app (it is added as a copy, nothing is overwritten).
- `omnes-res.db`: a consistent copy of the whole database (history and quiz progress included). To restore everything, stop the app, replace `omnes-res.db` in the data folder with it, and delete `omnes-res.db-wal` and `omnes-res.db-shm` there.

You can also export by hand: **Export & history → Whole project + recordings** downloads one JSON file you can re-import on any server.

## How it fits together

```
src/engine/   pure TypeScript, shared by the browser and the server (unit-tested)
  core.ts         segmentation into sounds; the pattern language (C, V, {a,e}, ( ), #, +)
  rules.ts        sound-change rules: notation (t > tʃ / _i) and plain English
  phonotactics.ts syllabification, validation, stress, word generator
  morphology.ts   inflection slots, derivation, compounds, change previews
  orthography.ts  spelling ↔ IPA, alphabetical order
  gloss.ts        reverse form index and interlinear glossing
  search.ts       two-way dictionary search
  script.ts       text → glyphs, pen strokes → font outlines
  diachronic.ts   daughter languages, sync, ancestry and descendants
  syntax.ts       sentence structure: build and check clauses, grammar summary for models
  english.ts      plain English for generated sentences
  corpus.ts       sentence-pair generator, corpus alignment, JSONL/TSV export
src/server/   Fastify + SQLite (node:sqlite), login, espeak-ng TTS, recordings, quiz state,
              AI tools (HTTP + MCP), API tokens, chat proxy for OpenAI-compatible models
src/web/      React UI
```

Design rules that keep everything connected:

- **Words are stored as sounds (IPA).** Spelling always comes from your romanization table, so changing a spelling rule re-spells every word.
- **Inflected forms are never stored.** They are computed from the grammar, and only your irregular overrides are saved. A rule change can't leave stale forms behind. When a rule change makes an irregular form regular, the review offers to remove it.
- **One rule language.** Stem conditions, forbidden sequences, syllable patterns, boundary changes, ablaut and historical sound changes all use the same pattern syntax and the same engine.

The synthetic voice uses espeak-ng. espeak-ng can't read IPA directly, so at startup the server asks each espeak voice which IPA each of its phoneme names produces. For every word it then picks the voice that covers the most of your sounds. The voice is robotic but usually close. Your own recordings always take priority.

## Sound changes and language families

- **Sound changes** (per language): ordered rule sets in the same notation or plain English as everywhere else. You can switch individual rules off, add notes, see how many words each rule hits, and test any word. A live table shows what happens to the whole lexicon, including new sounds and sounds that disappear.
- **Create a daughter language** from a set. Every word is run through the rules and remembers its parent word and each step. Grammar, tags and scripts are copied, and new sounds join the inventory.
- **Sync with parent** (in the daughter): re-applies the parent's current rules to its current words. Words you haven't edited in the daughter follow along, words you edited by hand are kept (and shown with what the rules would give now), new parent words are added, and words whose parent word was deleted are reported. Words the daughter made up itself are never touched.
- **Family tree**: the project's languages as a tree, plus a table of related words (cognates) across every generation, with the sound changes between them.
- **Word history**: an inherited word shows its line back to the oldest ancestor, step by step, and every descendant in daughter languages.

## Using AI in your languages

The model chooses the words and the sentence structure. Omnes Res builds every form and checks the result, so the output stays correct when you change a rule. No retraining is needed.

**Sentence structure** (AI & corpus page): word order, adjective and possessor position, which case marks each role, verb agreement, question and negation words, and clause-joining words. It starts guessed from your grammar. The same settings drive the sentence checker, the sentence builder and the training-sentence generator.

**Tools for models.** There are eight tools: `language_overview`, `lookup`, `inflect`, `paradigm`, `analyze`, `check_sentence`, `build_sentence` and `list_languages`. Words can be given by spelling or by English gloss, and features by name ("plural", "past"). They are offered in three ways:

- **MCP** at `https://<your address>/mcp` (streamable HTTP). Create a token under **AI & corpus → Access tokens** and send it as `Authorization: Bearer omr_…`.
  - **LM Studio** (Program → Install → Edit `mcp.json`):
    ```json
    { "mcpServers": { "omnes-res": { "url": "https://servo.your-tailnet.ts.net/mcp", "headers": { "Authorization": "Bearer omr_…" } } } }
    ```
  - **Claude Code:** `claude mcp add --transport http omnes-res https://…/mcp --header "Authorization: Bearer omr_…"`
  - **Claude Desktop / claude.ai:** these sign in instead of sending a token. In claude.ai: **Settings → Connectors → Add custom connector**, paste `https://<your HexOS Anywhere address>/mcp`, leave the client ID and secret empty, and click **Connect**. An Omnes Res page opens: enter your password (if you're not already logged in on that address) and click **Allow**. The connector gets read-only access: it can look up words and build and check sentences, never change anything. It appears under **Access tokens** as "Claude (connected app)", where **Delete** cuts it off. This needs `OMNES_PASSWORD` set (otherwise anyone who can reach the address could approve themselves), and the address must be reachable from the internet over HTTPS. If sign-in complains about addresses behind a proxy, set `OMNES_PUBLIC_URL`.
- **Plain HTTP:** `POST /api/ai/tools/<name>` with the arguments as JSON (same token). `GET /api/ai/tools` lists them.
- **Inside the app:** set an OpenAI-compatible model address under **AI & corpus** (LM Studio: `http://<pc>:1234/v1` with its server running). The **Translation** page then gets an **Ask a model** panel. The server runs the tool loop, and you add the result to your text with one click. The request goes from the server to the model, so use an address the server can reach.

**Corpus.** On the Translation page, every text has a live grammar check (with one-click fixes) and a **Training corpus** section: approve the text, mark its kind (narration, description, dialogue, question, command) and who wrote it, and add tags. Approval freezes the aligned lines (sentence, English, IPA, gloss). If you later edit the text or the grammar changes, the page tells you to approve again.

**Training sentences.** The AI & corpus page generates grammatically correct English/conlang pairs from your dictionary. You can set how many and the seed (the same seed gives the same set), plus:
- **Mix and length:** the share of each sentence type, the shortest and longest sentence, and how often two clauses are joined.
- **Topics:** favor words with chosen tags, such as places, history or beliefs.
- **Formats:** JSONL in chat format (LM Studio, Unsloth, Axolotl), JSONL pairs, or TSV.
- **Directions:** English → your language, your language → English, or both.
- **Extras:** optionally the gloss in each answer, and your approved texts mixed in several times over.

Every generated sentence passes the checker, and a coverage report lists words that never appear. Generated sentences are correct but plain, and can be odd in meaning ("the river sang the temple") because words aren't yet marked for what they can do. Your approved writing is what teaches style.

Fine-tuning itself happens outside the app. With an Nvidia GPU, a LoRA on an 8B model (e.g. with Unsloth) is practical at home. AMD works but needs more setup, especially on Windows.

## Checker API for writing apps

Writing apps (for example a word-processor plugin) can check text against a language's dictionary and grammar. These routes only read. Use an access token (**AI & corpus → Access tokens**) as `Authorization: Bearer omr_…`, or the normal login cookie. A token opens these routes and the AI tools, and nothing that changes your data.

`language` is a language id from `/api/check/languages`, or its exact name (any case). Positions (`start`, `end`) are JavaScript string positions (UTF-16 code units) into the text you sent, so they work directly with `text.slice(start, end)`. Problems that concern a whole sentence span the whole sentence.

**List languages**
```sh
curl -H "Authorization: Bearer omr_…" https://<your address>/api/check/languages
```
```json
[{ "id": "lang_m2s43ixifck1", "name": "Velisi", "projectId": "proj_…", "projectName": "Velisi", "version": 42, "updated": "2026-12-13T16:40:00.000Z" }]
```
`version` goes up with every saved change, so you can cache results per version.

**Check text**
```sh
curl -H "Authorization: Bearer omr_…" -H "Content-Type: application/json" \
  -d '{"language":"Velisi","text":"Amunol mirachin kenm. Blorp talo."}' \
  https://<your address>/api/check/text
```
```json
{
  "language": "lang_m2s43ixifck1",
  "version": 42,
  "sentences": [
    { "start": 0, "end": 21, "text": "Amunol mirachin kenm.", "gloss": "singer river-PL-ACC see-1",
      "problems": [{ "kind": "grammar", "severity": "error", "start": 16, "end": 20,
                     "message": "The verb should agree with its subject in person (third person).", "suggestion": "ken" }],
      "ambiguities": [] },
    { "start": 22, "end": 33, "text": "Blorp talo.", "gloss": "??? house",
      "problems": [{ "kind": "unknown-word", "severity": "error", "start": 22, "end": 27, "message": "“Blorp” isn’t in the dictionary." }],
      "ambiguities": [] }
  ]
}
```
- `kind` is `unknown-word`, `grammar` (agreement, missing or extra arguments, wrong case), `order` (word order) or `meaning` (a word used against its meaning settings). `severity` is `error`, `warning` or `note`. `suggestion`, when present, is a replacement for the text from `start` to `end`.
- When a sentence can be read more than one way, `ambiguities` lists each clause as `{ "clause": 0, "options": ["…", "…"], "chosen": 0 }`. To pick a reading, send `"choices": { "<sentence start>": { "<clause>": <option> } }`, e.g. `{"0": {"0": 1}}`.

**Check many paragraphs at once** (up to 2,000 paragraphs or 2 million characters a request):
```sh
curl -H "Authorization: Bearer omr_…" -H "Content-Type: application/json" \
  -d '{"language":"Velisi","paragraphs":[{"id":"p1","text":"Amunol mirachin ken."},{"id":"p2","text":"Blorp talo."}]}' \
  https://<your address>/api/check/batch
```
```json
{ "language": "lang_m2s43ixifck1", "version": 42,
  "results": [{ "id": "p1", "sentences": [ … ] }, { "id": "p2", "sentences": [ … ] }] }
```
Each paragraph may carry its own `choices`. Positions are within that paragraph. A paragraph without an `id` gets its index.

**Known words** (for a spell-check pass; any case, any inflected form):
```sh
curl -H "Authorization: Bearer omr_…" -H "Content-Type: application/json" \
  -d '{"language":"Velisi","words":["Mirachin","blorp"]}' \
  https://<your address>/api/check/known
```
```json
{ "language": "lang_m2s43ixifck1", "version": 42,
  "words": [{ "word": "Mirachin", "known": true, "lemmas": [{ "id": "w_mirat", "gloss": "river" }] },
            { "word": "blorp", "known": false, "lemmas": [] }] }
```
Errors come back as `{ "error": "…" }` with status 400 (bad request), 401 (no or bad token), 404 (no such language) or 413 (too much at once).

## Development

```bash
npm install
npm run dev        # Vite on :5173 with the API on :8080
npm test           # engine tests
npm run build && npm start
```
