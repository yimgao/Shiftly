// Browser integration fixture: node tests/auth-browser.mjs, then open :5198.
// Bundles the real provider/pages with an explicitly mocked auth transport.
import { build } from 'esbuild';
import { createServer } from 'node:http';
const result = await build({ alias: { '@': new URL('../src', import.meta.url).pathname }, entryPoints: ['tests/auth-browser.tsx'], bundle: true, write: false, format: 'esm', jsx: 'automatic', plugins: [{ name: 'mock-auth', setup(build) {
  build.onResolve({ filter: /^@\/lib\/supabase$/ }, () => ({ path: 'auth-transport', namespace: 'mock' }));
  build.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({ contents: 'export const getSupabase = () => window.authMock;', loader: 'js' }));
} } ] });
const bundle = result.outputFiles[0].text;
createServer((req, res) => {
  res.setHeader('Content-Type', req.url === '/test.js' ? 'application/javascript' : 'text/html');
  res.end(req.url === '/test.js' ? bundle : '<!doctype html><html><body><div id="root"></div><pre id="results">Running…</pre><script type="module" src="/test.js"></script></body></html>');
}).listen(5198, '127.0.0.1', () => console.log('Auth fixture ready on http://127.0.0.1:5198'));
