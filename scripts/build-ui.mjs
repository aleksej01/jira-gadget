import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { dirname, resolve } from 'path';

const outdir = resolve('dist/frontend');
mkdirSync(outdir, { recursive: true });

await build({
  entryPoints: ['src/frontend/index.tsx'],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['es2019'],
  outfile: `${outdir}/index.js`,
  loader: { '.ts': 'ts', '.tsx': 'tsx' },
  sourcemap: true,
});

const html = `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Jira Pie Gadget</title>
  </head>
  <body>
    <div id="root"></div>
    <script defer src="index.js"></script>
  </body>
</html>`;
writeFileSync(`${outdir}/index.html`, html);
console.log('Frontend built to', outdir);
