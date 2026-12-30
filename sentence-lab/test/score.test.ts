import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { madeUp } from '../../omnes-res/src/engine/sentence/lang.fixture';

it('the score command: a language file and sentences in, counts out', { timeout: 60000 }, () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), 'lab-score-'));
  try {
    writeFileSync(join(dir, 'l.json'), JSON.stringify({ languages: [madeUp()] }));
    writeFileSync(join(dir, 's.txt'), 'The boy sees the girl.\nFear took the boy.\n');
    execFileSync('node', ['tools/build-score.mjs'], { cwd: root });
    execFileSync('node', ['dist/score.mjs', join(dir, 'l.json'), join(dir, 's.txt'), '--out', join(dir, 'o.json')], { cwd: root });
    const r = JSON.parse(readFileSync(join(dir, 'o.json'), 'utf8'));
    expect([r.totals.sentences, r.totals.old.whole, r.totals.new.whole, r.totals.both.whole, r.totals.both.right, r.totals.reader.whole, r.totals.builder.whole]).toEqual([2, 1, 2, 2, 2, 2, 1]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
