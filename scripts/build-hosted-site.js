import { mkdir, readdir, readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { rolldown } from 'rolldown';
import { build } from 'vite';

await build();
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript',
  '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp',
  '.txt': 'text/plain', '.xml': 'application/xml',
};
const files = await readdir('dist', { recursive: true, withFileTypes: true });
const assets = Object.fromEntries(await Promise.all(files.filter((file) => file.isFile()).map(async (file) => {
  const path = join(file.parentPath, file.name);
  const name = path.slice('dist'.length + 1).replaceAll('\\', '/');
  return [name, [types[extname(name)] ?? 'application/octet-stream', (await readFile(path)).toString('base64')]];
})));
const bundle = await rolldown({
  input: 'server/site-worker.js',
  plugins: [{
    name: 'site-assets',
    resolveId: (id) => id === 'virtual:site-assets' ? '\0' + id : null,
    load: (id) => id === '\0virtual:site-assets' ? `export default ${JSON.stringify(assets)};` : null,
  }],
});
await mkdir('dist/server', { recursive: true });
await bundle.write({ file: 'dist/server/index.js', format: 'esm' });
await bundle.close();
