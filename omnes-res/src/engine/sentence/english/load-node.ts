/** The parser's model from disk, for the server, the score command and the tests. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ENGLISH, loadEnglish, type English } from './model';

export function englishFrom(folder: string): English {
  const b = readFileSync(join(folder, `${ENGLISH}.bin`));
  return loadEnglish({ info: JSON.parse(readFileSync(join(folder, `${ENGLISH}.json`), 'utf8')), weights: b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer });
}
