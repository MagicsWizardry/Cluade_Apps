/** The parser's model from disk, for the score command and the tests. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadEnglish, type English } from './model';

export function englishFrom(folder: string): English {
  const b = readFileSync(join(folder, 'english.bin'));
  return loadEnglish({ info: JSON.parse(readFileSync(join(folder, 'english.json'), 'utf8')), weights: b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer });
}
