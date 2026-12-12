// Builds the whole game into one HTML file that runs by opening it in a browser:
// no server, no install, no network. Run with: npm run build:standalone
// Output: dist/standalone/frontier-lab.html
//
// The game already runs entirely in the browser; the hosted build only adds a server
// render of the first screen. This build mounts the same root component directly and
// inlines the script, the styles and the five pieces of artwork.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = path => readFileSync(join(root, path));
const version = JSON.parse(read('package.json').toString()).version;

// Use exactly the stylesheets the hosted page loads, in the same order.
const layout = read('app/layout.tsx').toString();
const styles = [...layout.matchAll(/^import "(\.\/[^"]+\.css)";$/gm)].map(match => match[1]);
if (styles.length < 10) throw new Error('Could not read the stylesheet list from app/layout.tsx.');

const ENTRY = 'virtual:standalone-entry';
const entrySource = [
  ...styles.map(file => `import ${JSON.stringify(join(root, 'app', file))};`),
  `import { createElement } from 'react';`,
  `import { createRoot } from 'react-dom/client';`,
  `import FrontierLab from ${JSON.stringify(join(root, 'src/ui/FrontierLab.tsx'))};`,
  `createRoot(document.getElementById('root')).render(createElement(FrontierLab));`,
].join('\n');

const dataUri = (path, type) => `data:${type};base64,${read(path).toString('base64')}`;
/** The hosted page loads artwork from /studio/. A file opened from disk has no server
 * root, so each of those addresses becomes the picture itself. */
const inlineArtwork = {
  name: 'standalone-inline-artwork',
  enforce: 'pre',
  transform(code, id) {
    if (!/\/src\/ui\/[^/]+\.tsx$/.test(id.split('?')[0]) || !code.includes('/studio/')) return null;
    return { code: code.replace(/(['"])\/studio\/([a-z0-9-]+\.webp)\1/g, (_, quote, file) => JSON.stringify(dataUri('public/studio/' + file, 'image/webp'))), map: null };
  },
};
// Vite embeds the offline worker in a Blob. The hosted build emits its own worker asset.
const inlineWorker = {
  name: 'standalone-inline-worker',
  enforce: 'pre',
  transform(code, id) {
    if (!id.endsWith('/src/persistence/simulation-client.ts')) return null;
    return 'import OfflineSimulationWorker from "./simulation.worker.ts?worker&inline";\n'
      + code.replace("new Worker(new URL('./simulation.worker.ts', import.meta.url))", 'new OfflineSimulationWorker()');
  },
};
const virtualEntry = {
  name: 'standalone-entry',
  resolveId: id => (id === ENTRY ? '\0' + ENTRY : null),
  load: id => (id === '\0' + ENTRY ? entrySource : null),
};

const result = await build({
  root,
  configFile: false,
  logLevel: 'warn',
  publicDir: false,
  plugins: [virtualEntry, inlineArtwork, inlineWorker],
  define: { 'process.env.NODE_ENV': '"production"' },
  oxc: { jsx: { runtime: 'automatic' } },
  build: {
    write: false,
    minify: true,
    cssCodeSplit: false,
    assetsInlineLimit: Number.MAX_SAFE_INTEGER,
    // A page opened from disk cannot load module scripts or extra chunks, so the
    // game is one classic script with every panel inside it.
    rollupOptions: { input: ENTRY, output: { format: 'iife', entryFileNames: 'game.js', assetFileNames: '[name][extname]' } },
  },
});

const output = (Array.isArray(result) ? result : [result]).flatMap(item => item.output);
const script = output.find(file => file.type === 'chunk' && file.isEntry)?.code;
const css = output.filter(file => file.type === 'asset' && file.fileName.endsWith('.css')).map(file => String(file.source)).join('\n');
if (!script || !css) throw new Error('The build did not produce both a script and a stylesheet.');
const leftover = [...script.matchAll(/["'`]\/studio\/[^"'`]+/g)].map(match => match[0]);
if (leftover.length) throw new Error('Artwork addresses were left pointing at a server: ' + leftover.join(', '));
if (/url\(\s*["']?\//.test(css)) throw new Error('A stylesheet still loads a file from a server root.');

const title = layout.match(/title: "([^"]+)"/)?.[1] ?? 'Frontier Lab';
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="Frontier Lab ${version} standalone">
<title>${title}</title>
<link rel="icon" href="${dataUri('public/favicon.svg', 'image/svg+xml')}">
<style>#root{display:contents}</style>
<style>${css.replace(/<\/style/gi, '<\\/style')}</style>
</head>
<body>
<noscript>Frontier Lab needs JavaScript to run.</noscript>
<div id="root"></div>
<script>${script.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--')}</script>
</body>
</html>
`;
const outDir = join(root, 'dist/standalone');
mkdirSync(outDir, { recursive: true });
const file = join(outDir, 'frontier-lab.html');
writeFileSync(file, html);
console.log(`Wrote ${file} (${(Buffer.byteLength(html) / 1024 / 1024).toFixed(2)} MB): script ${(script.length / 1024).toFixed(0)} KB, styles ${(css.length / 1024).toFixed(0)} KB, version ${version}.`);
