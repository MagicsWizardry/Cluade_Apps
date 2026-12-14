// Puts together desktop/app: the Electron main + preload, the whole Omnes Res server in one file, and the web page.
// Run `npm run build` in omnes-res/ first (it makes dist/web).
import { build } from 'esbuild';
import { cpSync, existsSync, mkdirSync, rmSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const out = join(here, 'app');
if (!existsSync(join(root, 'dist/web/index.html'))) throw new Error('Run "npm run build" in omnes-res first');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const common = { bundle: true, platform: 'node', target: 'node22', logLevel: 'warning', legalComments: 'none' };
await build({ ...common, entryPoints: [join(here, 'src/main.ts')], outfile: join(out, 'main.cjs'), format: 'cjs', external: ['electron'] });
await build({ ...common, entryPoints: [join(here, 'src/preload.ts')], outfile: join(out, 'preload.cjs'), format: 'cjs', external: ['electron'] });
// the server with all its packages inside, so the app needs no node_modules
await build({
  ...common,
  entryPoints: [join(root, 'src/server/index.ts')],
  outfile: join(out, 'server/index.mjs'),
  format: 'esm',
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
});
cpSync(join(root, 'dist/web'), join(out, 'web'), { recursive: true });
copyFileSync(join(root, 'public/icon-512.png'), join(out, 'icon.png'));
console.log('desktop/app ready');
