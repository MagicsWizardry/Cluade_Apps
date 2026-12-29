# Sentence lab

Reads and builds sentences beside Omnes Res (`../omnes-res`), and is meant to take over from `syntax.ts`, `translate.ts`
and `context.ts` there. Nothing uses it yet but its own page and the score command.

**Stages.** The owner approves each before it starts, and wants a report after it.
1. An English reader on a parsed tree, its result passed to the old builder. *Built; waiting for the owner's scores.*
2. One set of grammar rules, used for reading and for building. In three parts: building, reading, saying it in English.
3. The switch in Omnes Res, with a setting to go back.

## Rules

- **Nothing in `omnes-res/` is changed from here.** Another coder works there. What's needed is imported, never copied, and only through `src/engine.ts`. If something there has to change, ask.
- **The repository is public.** No real dictionary, language file, test language, or text by the owner; no names, server addresses or keys; not in commits or tests either. Tests use the made-up language in `test/lang.ts` and made-up sentences. Private files go in `private/` (ignored by git) or outside the repository.
- Everything comes from the language's own settings. Nothing is tied to one language.
- The dictionary has the last word on what a word is.
- Nothing disappears without a word: what can't be read or built is listed in `missing`.
- What's settled in `../omnes-res/CLAUDE.md` holds here too.
- Merge only when the owner says so.

## How English is read

1. `src/english/tokenize.ts` cuts the sentence up, `model.ts` gives each word a tag and what it hangs on. This is spaCy's `en_core_web_sm` 3.8.0 (MIT, see `model/LICENSE.txt`), its arithmetic written out in TypeScript: no Python, no network. `tools/export-model.py` made `model/english.*` from the published package; it's needed again only for another model.
2. `mend.ts` puts right the slips the parser makes again and again, in the tree.
3. `read.ts` goes over the tree with the dictionary, and makes the `EnglishClauseReading[]` the old builder takes. It also collects signs that the tree is wrong: `left` (known words nothing was made of) and `odd` (a verb with an object it can't take, a word that isn't the kind it was taken for, two subjects).
4. `best.ts`: with such signs, it parses again with that ruled out, up to three times, then tries a comma where the first clause may end. The reading with the least trouble stays.
5. `choose.ts` builds with both readers, reads both back, and keeps the old answer unless the new one is better.

A wrong reading: first see whether the tree is wrong (→ `mend.ts`, only for something that holds for any language) or what was made of it (→ `read.ts`).

**The switch.** `translate.ts` has no way in for another reader, so `tools/hook.mjs` renames two functions while the file is *loaded*. If the file changes so that this no longer fits, loading stops with an error that names what's missing.

**Two counts.** `whole`: `compareEnglish` finds no difference. `right`: whole, and who does what is the same (`roles.ts`). `right` parses both English sentences with this same parser, so it can't see a mistake the parser makes in both. The old engine's tests are the check that doesn't depend on it.

**Copies.** The old engine keeps what it worked out by language object. Each mode gets its own copy (`copyFor` in `lab.ts`), or one would be handed the other's answers.

## Commands

    npm ci
    npm run dev          the page: old and new side by side
    npm test             own tests
    npm run build        typecheck, the page (dist/page), the score command (dist/score.mjs)
    npm run test:old     the old engine's tests with the new reader in it (first: npm ci --prefix ../omnes-res)
                         LAB_MODE=both (default) or new
    node dist/score.mjs <language file> <sentences> --out r.json [--language name] [--passage] [--part 1/4]

`LAB_MODE=both` must pass every test. `new` passes them all at the end of stage 1; keep it there, since that shows a fault
which the old answer would hide.

Decided against for now: Link Grammar as a second parser. Most sentences still wrong are read without a sign of trouble, and get lost in building or in reading back.
