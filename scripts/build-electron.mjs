import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

fs.rmSync(path.resolve('dist-electron'), { recursive: true, force: true });

await esbuild.build({
  entryPoints: ['electron/main/index.ts'],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  external: ['electron'],
  outfile: 'dist-electron/electron/main/index.js',
  logLevel: 'info',
});

await esbuild.build({
  entryPoints: ['electron/preload/index.ts'],
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  external: ['electron'],
  outfile: 'dist-electron/electron/preload/index.js',
  logLevel: 'info',
});
