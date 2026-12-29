import { fileURLToPath } from 'node:url';
import { clauseBuilder, englishReader, sentenceReader } from '../src/engine';
import { buildClause } from '../src/grammar/from-spec';
import { englishFrom } from '../src/english/load-node';
import { buildBoth, buildWith } from '../src/english/choose';
import { readBoth, readNew, settle } from '../src/reading/read';

const english = englishFrom(fileURLToPath(new URL('../model', import.meta.url)));
const mode = process.env.LAB_MODE ?? 'both';
if (mode === 'new' || mode === 'reader' || mode === 'builder') englishReader.build = (l, s, before) => buildWith({ reader: mode === 'builder' ? 'old' : 'new', builder: mode === 'reader' ? 'old' : 'new' }, l, s, english, before);
if (mode === 'new' || mode === 'builder') clauseBuilder.build = buildClause;
if (mode === 'both') englishReader.build = (l, s, before) => {
  // (the tests change a language between two sentences, so the copy is made anew)
  const b = buildBoth(l, structuredClone(l), s, english, before);
  return (b.pick === 'new' ? b.new! : b.old).built;
};
if (mode === 'new' || mode === 'both') {
  sentenceReader.read = mode === 'new' ? readNew : readBoth;
  sentenceReader.settle = (l, _text, r, choices, said) => settle(l, r, choices, said);
}
