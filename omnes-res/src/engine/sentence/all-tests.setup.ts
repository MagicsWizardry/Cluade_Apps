// For all-tests.config.ts. The tests call translate.ts and syntax.ts themselves, so the new way is put in there for good.
import { fileURLToPath } from 'node:url';
import { clauseBuilder, englishReader, sentenceReader } from './engine';
import { buildClause } from './grammar/from-spec';
import { englishFrom } from './english/load-node';
import { buildBoth, buildWith } from './english/choose';
import { readBoth, readNew, settle } from './reading/read';

const english = englishFrom(fileURLToPath(new URL('../../../public/assets', import.meta.url)));
const mode = process.env.READING ?? 'both';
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
