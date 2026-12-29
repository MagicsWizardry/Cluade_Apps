import { fileURLToPath } from 'node:url';
import { englishReader } from '../src/engine';
import { englishFrom } from '../src/english/load-node';
import { buildBoth, buildNew } from '../src/english/choose';

const english = englishFrom(fileURLToPath(new URL('../model', import.meta.url)));
const mode = process.env.LAB_MODE ?? 'both';
if (mode === 'new') englishReader.build = (l, s, before) => buildNew(l, s, english, before);
else if (mode === 'both') englishReader.build = (l, s, before) => {
  // (the tests change a language between two sentences, so the copy is made anew)
  const b = buildBoth(l, structuredClone(l), s, english, before);
  return (b.pick === 'new' ? b.new! : b.old).built;
};
