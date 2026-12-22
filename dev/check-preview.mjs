// Feed to node --input-type=module in the Compose web container.
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';

globalThis.localStorage = {getItem: () => null};
const server = await createServer({
  mode: 'docker', optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, watch: null },
  plugins: [{
    name: 'preview-session',
    enforce: 'pre',
    load(id) {
      if (id.endsWith('/Login/AuthContext.jsx')) return 'export const useAuth = () => ({user:null});';
    },
  }],
});
try {
  const { default: Page } = await server.ssrLoadModule('/src/map.jsx');
  const state = {
    generateRequest: { days: 2 },
    aiResult: { optimized_places: [[{name: 'Demo 1'}], [{name: 'Demo 2'}]] },
  };
  const html = renderToStaticMarkup(h(MemoryRouter, {
    initialEntries: [{pathname: '/map', state}],
  }, h(Page)));
  assert.ok(html.includes('Demo 1') && html.includes('Demo 2'), 'Both days must be visible without a Maps key');
  console.log('Offline preview PASS');
} finally {
  await server.close();
}
