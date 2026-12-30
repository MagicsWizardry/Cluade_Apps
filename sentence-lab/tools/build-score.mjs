// The score command as one file, dist/score.mjs. It reads the parser's model from ../omnes-res/public/assets.
import { build } from 'esbuild';
await build({ entryPoints: ['src/score.ts'], bundle: true, platform: 'node', format: 'esm', target: 'node22', outfile: 'dist/score.mjs', logLevel: 'warning' });
