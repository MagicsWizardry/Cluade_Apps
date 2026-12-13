# Omnes Res

A conlang construction workbench for fiction writers, self-hosted in Docker. It works on desktop and phone.

Every part is connected. The grammar is structured data, not notes. It generates every inflected form, drives the word generator, checks new words, and glosses your sentences. Change a rule and every word that uses it updates, after a preview of what will change.

## What it does

| Area | What you get |
|---|---|
| **Sounds & spelling** | A clickable IPA chart (consonants, vowels, affricates, clicks…), a builder for custom sounds (long, aspirated, nasalized, diphthongs), weights for how common each sound is, and named sound groups. A group can be hand-picked or automatic (e.g. "all nasals"), and automatic groups update as your sounds change. Your romanization is a sound ↔ letters table whose order is your alphabetical order. |
| **Word generator** | A visual syllable-pattern builder like `(C)V(N)`, with weights per pattern and position. Word-length weights and forbidden sequences (`ji`, `CCC`, `#ŋ`). Each part of speech can have its own word shape (e.g. verbs end in a consonant). Samples update live as you change settings. Lock the words you like, regenerate the rest, then add them to the dictionary. |
| **Grammar** | Categories (with Leipzig gloss abbreviations), parts of speech and inflection classes. Each class is built from ordered **affix slots**: in each slot, the first rule that matches wins. Rules can depend on the stem ("ends in a vowel"). Operations: suffix, prefix, circumfix, infix, reduplication, or a sound change on the stem (ablaut). Classes can have extra stems. Boundary sound changes can apply to one class or to the whole language. Grammar edits stay a draft until you **Review & apply**, which lists every form that changes. |
| **Word-building** | Derivation rules (e.g. verb → agent noun, with a meaning template like "one who {}s") and compound patterns (linking sound, head). Built words stay linked to their source words and rules, so they update when either changes. |
| **Dictionary** | Fast search in both directions, including inflected forms (search *mirachin* and you find *mirat*). Filters by part of speech and tag, custom colored tags, and warnings for words that break your phonology. Each word has a full inflection table (tap a cell to make it irregular), a pronunciation with syllables and stress, a synthetic IPA voice, and your own recordings. |
| **Translation scratchpad** | Type in your language and get an interlinear gloss: word, morphemes and gloss (`mirach-i-n` / `river-PL-ACC`). Unknown words are highlighted; tap one to add it. Ambiguous words let you pick a reading. An English lookup inserts words, the gloss can also show your script, and Copy gives you aligned plain text for your manuscript. |
| **Scripts** | Alphabets, syllabaries and abugidas (vowel signs as combining marks), left-to-right or right-to-left. Draw glyphs with a mouse, finger or stylus, or import SVGs. Glyph slots can be filled in automatically (one per sound, every consonant + vowel, …). Any word or sentence can be shown in the script. **Font export (.otf):** typing your romanization with the font selected shows your script (multi-letter sounds and syllables become ligatures), and every glyph also has a Private Use Area code point. |
| **Quiz** | Vocabulary in both directions and grammar-form drills ("genitive plural of *talo*?"), by typing or multiple choice, filtered by part of speech or tag. Uses spaced repetition (Leitner boxes) saved on the server. |
| **Projects & export** | Multiple projects, each with multiple languages saved separately. Automatic saving with undo/redo and a version history (a snapshot every 10 minutes, restorable). JSON export and import (with or without recordings) and a printable glossary (alphabet order, IPA, grammar summary, English index, optional script column → print to PDF). |
| **Characters** | A copy/paste page of common diacritics (macrons, acutes, carons…) and your own letters. It is also available as a keyboard button on every page that inserts at the cursor. |

Start with **Explore the sample** on the first screen. *Velisi* is a small example language that shows how all the parts connect.

## Install (Docker)

```bash
cd omnes-res
docker compose up -d --build
# open http://<server>:8085
```

`docker-compose.yml`:

```yaml
services:
  omnes-res:
    build: .
    image: omnes-res:latest
    restart: unless-stopped
    ports:
      - "8085:8080"
    environment:
      - OMNES_PASSWORD=        # set one to require login
    volumes:
      - ./data:/data
```

### On HexOS / TrueNAS

HexOS runs on x86-64. The image is built on `node:22-bookworm-slim` (amd64).

1. Copy the `omnes-res` folder to the server (or `git clone` this repository), e.g. into a dataset like `/mnt/pool/apps/omnes-res`.
2. From a shell on the server: `cd /mnt/pool/apps/omnes-res && sudo docker compose up -d --build`. On TrueNAS/HexOS the admin account isn't in the `docker` group, so Docker commands need `sudo`; without it you get "permission denied … docker.sock".

**To list it under TrueNAS Apps** (so it starts, stops and shows logs there):

1. Build the image once: `sudo docker compose build`. If it's running from the command line, stop it with `sudo docker compose down` (your data stays).
2. TrueNAS web UI → **Apps** → **Discover Apps** → ⋮ menu → **Install via YAML**. Name it `omnes-res` and paste the YAML below. Use full paths; `pull_policy: never` tells TrueNAS to use the locally built image instead of looking for it online.

```yaml
services:
  omnes-res:
    image: omnes-res:latest
    pull_policy: never
    restart: unless-stopped
    ports:
      - "8085:8080"
    environment:
      - OMNES_PASSWORD=change-me
      - TZ=UTC
    volumes:
      - /mnt/pool/apps/omnes-res/data:/data
```

To update later: `git pull`, `sudo docker compose build`, then in **Apps** stop and start Omnes Res.

**Or with TrueNAS's Custom App form** (Apps → Discover Apps → Custom App): image repository `omnes-res`, tag `latest`, pull policy *Never pull*; port: container 8080 → host 8085 (TCP); storage: host path → mount path `/data`; environment variable `OMNES_PASSWORD`; add a Web UI portal (HTTP, port 8085, path `/`).

**HexOS install script:** `hexos/omnes-res.json` is a HexOS custom install script for the same image (untested). HexOS Anywhere covers apps that HexOS installed.
3. Point the `/data` volume at a dataset you back up. It holds a single SQLite database (`omnes-res.db`) with everything: languages, history, recordings and quiz progress.

### Access from outside, and HTTPS

- Since the app is reachable through HexOS Anywhere and Tailscale, **set `OMNES_PASSWORD`**. With it set, every API call needs a login (session cookie, valid one year). Without it, there is no login.
- **Microphone recording needs HTTPS** (a browser rule). Over plain `http://` you can still upload audio files. To get HTTPS over Tailscale, run `tailscale serve --bg --https=443 http://localhost:8085` on the server and open `https://<server>.<tailnet>.ts.net`. HexOS Anywhere URLs are already HTTPS.
- On a phone, use "Add to Home Screen" to install it like an app.

### Settings

| Variable | Default | Meaning |
|---|---|---|
| `OMNES_PASSWORD` | *(empty)* | Password for login. Empty = no login. |
| `PORT` | `8080` | Port inside the container. |
| `DATA_DIR` | `/data` | Where the database lives. |

### Backups

Copy the `data/` folder while the container is stopped. You can also use **Export & history → Whole project + recordings**, which produces a single JSON file you can re-import on any server.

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
  diachronic.ts   Phase 2 engine: daughter languages via sound changes
src/server/   Fastify + SQLite (node:sqlite), login, espeak-ng TTS, recordings, quiz state
src/web/      React UI
```

Design rules that keep everything connected:

- **Words are stored as sounds (IPA).** Spelling always comes from your romanization table, so changing a spelling rule re-spells every word.
- **Inflected forms are never stored.** They are computed from the grammar, and only your irregular overrides are saved. A rule change can't leave stale forms behind. When a rule change makes an irregular form regular, the review offers to remove it.
- **One rule language.** Stem conditions, forbidden sequences, syllable patterns, boundary changes, ablaut and (in Phase 2) historical sound changes all use the same pattern syntax and the same engine.

The synthetic voice uses espeak-ng. espeak-ng can't read IPA directly, so at startup the server asks each espeak voice which IPA each of its phoneme names produces. For every word it then picks the voice that covers the most of your sounds. The voice is robotic but usually close. Your own recordings always take priority.

## Phase 2: sound changes and language families (data model in place)

The data model already holds everything Phase 2 needs, so no migration will be required:

- `LanguageDoc.parentId` and `LanguageDoc.branch { fromLanguageId, soundChangeSetId, createdAt }` describe the family tree.
- `LanguageDoc.soundChanges: SoundChangeSet[]` holds ordered lists of rules (`{ rule, note, enabled }`) written in the same notation or plain English as everywhere else.
- `Word.origin = { type: 'inherited', parentLanguageId, parentWordId, history: [{ rule, before, after }] }` records each word's full history, step by step.
- The engine part already exists and is tested: `deriveDaughter(parent, soundChangeSet, name)` creates a daughter language with every word evolved and its history recorded. New sounds are added to the inventory automatically.

Still to build in Phase 2: a sound-change editor with a live before/after table across the lexicon, a "create daughter language" flow, a family tree view, a word history timeline (proto-form → each change → modern form, across generations), and re-running changes when the parent changes.

### Phase 2, part B: using AI in your languages

The goal, over time, is a local model (e.g. in LM Studio) or Claude that can translate into your languages and write in them freely. It gets there in three steps, each useful on its own.

**1. AI-assisted writing (no training needed).** The model chooses the words and the sentence shape, and the engine builds and checks every form. This stays correct when you change a rule, while a trained model would need retraining.
- A local HTTP API under `/api/ai/…`, guarded by per-device API tokens (a server-side `api_tokens` table that never enters exports): `lookup` (English ↔ conlang, with glosses), `inflect` (word + bundle → form), `paradigm`, `analyze` (sentence → gloss and readings, unknown words), `check` (sentence → problems: unknown words, wrong agreement or case, word order, phonotactics), `build` (a structured clause → a sentence in correct word order), and `context` (a compact grammar summary, style notes and examples, sized for a model's prompt).
- An **MCP endpoint** (`/mcp`, streamable HTTP) exposing the same tools, so LM Studio, Claude Desktop or Claude Code can call them directly. LM Studio on another PC reaches it over Tailscale.
- In the scratchpad, an optional "ask a model" panel (pointed at any OpenAI-compatible URL such as LM Studio's) drafts a translation through those tools. Its sentences are checked and marked before you keep them.

**2. Training corpus.** Every scratchpad text gets a status (draft or approved), a type (narration, description, dialogue, question, command), worldbuilding tags, and a source (you, an AI you approved, or the generator). On approval the text's aligned lines (conlang, English, IPA, gloss, word ids) are frozen. If you later change the grammar, the app flags approved lines whose forms no longer match, so you can update or keep them.

**3. Sentence-pair generator and export.** This builds grammatically correct English/conlang pairs from your dictionary and rules, at the scale of tens of thousands, for fine-tuning.
- **Syntax settings:** word order, modifier and genitive position, which case each clause role takes, verb agreement, and how questions, commands and negation are formed.
- **Sentence templates:** typed frames with slots ("subject verb object", "where is X?", dialogue lines…) and an English frame, filled from the dictionary. Bundles left open vary (tense, number, person) so the whole paradigm is covered.
- **Variety controls:** weights per sentence type, a sentence-length range, joined clauses with connector words, and topic steering by tag kind (places, history, beliefs, people, culture, nature) so the data reflects your world. The settings use a fixed seed, so runs can be reproduced.
- **Export:** JSONL in chat format (`{"messages":[…]}` for LM Studio / Unsloth / Axolotl), plain pairs, or TSV. Translation in both directions, plus "write in the language" prompts. Your approved corpus is mixed in, and deduplication and a coverage report (which words and forms appear, and how often) are included.
- **Caveat:** generated text is correct but plain. Your own approved writing is what teaches style, so the export weights it more heavily.

The data model for all of this is already in `src/engine/types.ts` (`Syntax`, `Tag.kind`, `Text.status/genre/source/approved`, `CorpusLine`, `SentenceTemplate`, `GeneratorSettings`, `AiSettings`). All fields are optional, so current data needs no migration.

Fine-tuning itself happens outside the app. With an Nvidia GPU, a LoRA on an 8B model (e.g. with Unsloth) is practical at home. AMD works but needs more setup, especially on Windows.

## Development

```bash
npm install
npm run dev        # Vite on :5173 with the API on :8080
npm test           # engine tests
npm run build && npm start
```
