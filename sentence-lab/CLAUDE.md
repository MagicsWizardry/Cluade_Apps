# Sentence lab

The page and the counting tool for the way sentences are read and built in Omnes Res. The code itself is in
`../omnes-res/src/engine/sentence/` since 1.24.0 (its `CLAUDE.md` has the notes); this folder only uses it. Nothing here goes into the app.

**The repository is public.** No real dictionary, language file, test language or text by the owner; not in tests either.
Private files go in `private/` (ignored by git) or outside the repository.

    npm ci
    npm run dev          the page: old and new side by side
    npm test             the score command on a made-up language
    npm run build        typecheck, the page (dist/page), the score command (dist/score.mjs)
    node dist/score.mjs <language file> <sentences> --out r.json [--language name] [--passage] [--part 1/4]
    node tools/run-ts.mjs file.ts   runs a script that uses the engine

`old` is the setting on Old, `both` the setting on New; `reader`, `builder` and `new` are parts of the new way, for finding out where a mistake comes from.
