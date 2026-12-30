// node tools/run-ts.mjs file.ts [args]: bundles a script that uses the engine, and runs it.
import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const dir = await mkdtemp(join(tmpdir(), 'lab-'));
const out = join(dir, 'run.mjs');
await build({ entryPoints: [process.argv[2]], bundle: true, platform: 'node', format: 'esm', target: 'node22', outfile: out, logLevel: 'warning' });
process.argv.splice(1, 2, process.argv[2]);
try { await import(pathToFileURL(out).href); } finally { await rm(dir, { recursive: true, force: true }); }
