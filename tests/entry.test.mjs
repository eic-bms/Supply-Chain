import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
function start(hostname) {
  const actions = [];
  const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script, 'Expected an inline entry point');
  // Observe the import without executing React or reaching the network.
  runInNewContext(script.replace('import(', 'load('), {
    location: { hostname, replace: url => actions.push(['replace', url]) },
    load: path => actions.push(['load', path]),
  });
  return actions;
}

test('GitHub Pages forwards to the live portal without requesting raw TSX', () => {
  assert.doesNotMatch(html, /<script[^>]*src=["']\/src\/main\.tsx/);
  assert.deepEqual(start('eic-bms.github.io'), [['replace', 'https://eic-supply-chain-portal.modo151.workers.dev/']]);
});

test('Cloudflare and local Vite start the app without redirecting', () => {
  for (const host of ['eic-supply-chain-portal.modo151.workers.dev', 'localhost', '127.0.0.1']) {
    assert.deepEqual(start(host), [['load', '/src/main.tsx']]);
  }
});
