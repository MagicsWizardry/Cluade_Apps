"""Turns spaCy's small English model (en_core_web_sm 3.8.0, MIT) into the two files the app reads.

Only needed to make them again, never to run the app:
    pip install spacy numpy, unpack the model, then
    python export-model.py <folder with config.cfg> <folder for english.bin and english.json>
Then name them after the version (ENGLISH in model.ts) and put them in public/assets/.
Weights are written as 16-bit floats, one after another, in the order listed in english.json.
"""
import json, sys
import numpy as np
import spacy
from spacy.lang.norm_exceptions import BASE_NORMS
from spacy.strings import hash_string
from spacy.symbols import IDS

src, out = sys.argv[1], sys.argv[2]
nlp = spacy.load(src, exclude=["ner"])
parser, tagger = nlp.get_pipe("parser"), nlp.get_pipe("tagger")
arrays, listed, at = [], [], 0


def put(name, a):
    global at
    a = np.asarray(a, dtype=np.float32)
    listed.append({"name": name, "shape": list(a.shape), "at": at})
    at += a.size
    arrays.append(a.reshape(-1).astype("<f2"))


count = {}
for pipe in ("tok2vec", "tagger", "parser"):
    for node in nlp.get_pipe(pipe).model.walk():
        if not node.param_names or not all(node.has_param(p) for p in node.param_names):
            continue
        k = f"{pipe}.{node.name}"
        i = count[k] = count.get(k, -1) + 1
        for p in node.param_names:
            put(f"{k}.{i}.{p}", node.get_param(p))
# (the model keeps only the hash of each word here, so the app looks words up by their hash)
norms = {}
for key, value in nlp.vocab.lookups.get_table("lexeme_norm").items():
    norms[str(key if isinstance(key, int) else hash_string(key))] = value if isinstance(value, str) else nlp.vocab.strings[value]
for word, norm in BASE_NORMS.items():
    norms[str(hash_string(word))] = norm
with open(f"{out}/english.bin", "wb") as f:
    f.write(np.concatenate(arrays).tobytes())
json.dump(
    {
        "from": "en_core_web_sm 3.8.0 (MIT, Explosion)",
        "arrays": listed,
        "moves": [parser.moves.get_class_name(i) for i in range(parser.moves.n_moves)],
        "tags": list(tagger.labels),
        "norms": norms,
        "symbols": {k: v for k, v in IDS.items() if k},
    },
    open(f"{out}/english.json", "w"),
    ensure_ascii=False,
    separators=(",", ":"),
)
