// Browser integration fixture: node tests/invites-browser.mjs, then open :5199.
// Bundles the real pages/components with an explicitly mocked Supabase transport.
import { build } from 'esbuild';
import { createServer } from 'node:http';
import { writeFileSync } from 'node:fs';
const result = await build({ alias: { '@': new URL('../src', import.meta.url).pathname }, entryPoints: ['tests/invites-browser.tsx'], bundle: true, write: false, format: 'esm', jsx: 'automatic', plugins: [{ name: 'mock-supabase', setup(build) {
  build.onResolve({ filter: /^@\/lib\/supabase$/ }, () => ({ path: 'supabase-transport', namespace: 'mock' }));
  build.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({ contents: 'export const getSupabase = () => window.authMock;', loader: 'js' }));
} } ] });
const bundle = result.outputFiles[0].text;
const OUT = '/tmp/invites-browser-results.txt';
createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/results') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      writeFileSync(OUT, body);
      res.setHeader('Content-Type', 'application/json');
      res.end('{"ok":true}');
    });
    return;
  }
  res.setHeader('Content-Type', req.url === '/test.js' ? 'application/javascript' : 'text/html');
  res.end(req.url === '/test.js' ? bundle : '<!doctype html><html><body><div id="root"></div><pre id="results">Running…</pre><script type="module" src="/test.js"></script><script>setTimeout(()=>{fetch("/results",{method:"POST",body:document.getElementById("results").textContent})},2500);</script></body></html>');
}).listen(5199, '127.0.0.1', () => console.log('Invites fixture ready on http://127.0.0.1:5199'));
