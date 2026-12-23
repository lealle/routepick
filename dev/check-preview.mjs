// Feed to node --input-type=module in the Compose web container. ASCII only: PowerShell pipes break other text.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { Server, Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';

const DAYS = [['Demo 1', 'Demo 2'], ['Demo 3']];

Server.prototype.listen = () => { throw new Error('check-preview must not open a port'); };
Socket.prototype.connect = () => { throw new Error('check-preview must not open a connection'); };
globalThis.localStorage = {getItem: () => null};

// The running dev server owns node_modules/.vite. Vite would delete its files because this config differs.
const cacheDir = await mkdtemp(join(tmpdir(), 'routepick-preview-'));
let server;
try {
  server = await createServer({
    mode: 'docker', cacheDir, optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    plugins: [{
      name: 'preview-session',
      enforce: 'pre',
      load(id) {
        if (id.endsWith('/Login/AuthContext.jsx')) return 'export const useAuth = () => ({user:null});';
      },
    }],
  });
  // Fixed messages: a failure must not print the key, the API address or the page.
  const { env, define } = server.config;
  assert.ok(!env.VITE_GOOGLE_MAPS_API_KEY, 'Only the keyless example is checked: VITE_GOOGLE_MAPS_API_KEY is set');
  assert.ok(define['import.meta.env.ROUTEPICK_LOCAL_API'] === 'true', 'ROUTEPICK_API must point to the local example API');

  const { default: Page } = await server.ssrLoadModule('/src/map.jsx');
  const state = {
    generateRequest: { days: DAYS.length },
    aiResult: { optimized_places: DAYS.map((names) => names.map((name) => ({id: name, name}))) },
  };
  const html = renderToStaticMarkup(h(MemoryRouter, {
    initialEntries: [{pathname: '/map', state}],
  }, h(Page)));
  const all = (text, pattern) => [...text.matchAll(pattern)].map((match) => match[1].trim());

  const shown = html.split('class="day-box"').slice(1).map((box) => ({
    title: all(box, /class="rp-stop-title"[^>]*>([^<]*)/g).join(),
    names: all(box, /class="result-title"[^>]*>([^<]*)/g),
  }));
  assert.deepEqual(shown, DAYS.map((names, i) => ({title: `${i + 1}\uC77C\uCC28`, names})), 'Each day must list its own places in order');
  assert.deepEqual(all(html, /class="rp-day"[^>]*data-rfd-droppable-id="calendar-(day\d+)"/g), DAYS.map((_, i) => `day${i + 1}`), 'Every day must be selectable');
  const [, attributes = 'disabled'] = html.match(/<button type="button" class="rp-primary"([^>]*)>[^<]*\uC800\uC7A5\uD558\uAE30/) ?? [];
  assert.ok(!attributes.includes('disabled'), 'The save button must be shown and enabled');
  assert.ok(html.includes('class="demo-map" role="note"'), 'The keyless example notice must replace the map');
  assert.ok(!/googleapis|maps\.google/.test(html), 'The keyless page must not refer to Google Maps');
  console.log('Offline preview PASS');
} finally {
  await server?.close();
  await rm(cacheDir, { recursive: true, force: true });
}
