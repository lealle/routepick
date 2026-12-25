// 빌드한 화면(vite preview)을 바깥 주소로 열 때의 허용 주소와 Origin 처리. 실제 설정 파일로 서버를 켜서 확인한다.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';

const root = fileURLToPath(new URL('../../', import.meta.url));
const TUNNEL = 'some-name.trycloudflare.com';
const received = [];
let api, outDir;

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));

before(async () => {
  api = http.createServer((req, res) => { received.push(req.headers); res.end('api'); });
  process.env.ROUTEPICK_API = `http://127.0.0.1:${await listen(api)}`;
  outDir = await mkdtemp(join(tmpdir(), 'routepick-trip-'));
  await writeFile(join(outDir, 'index.html'), '<div id="root"></div>');
});

after(async () => {
  api.close();
  delete process.env.ROUTEPICK_API;
  await rm(outDir, { recursive: true, force: true });
});

async function withPreview(hosts, run) {
  if (hosts) process.env.ROUTEPICK_HOSTS = hosts;
  else delete process.env.ROUTEPICK_HOSTS;
  const server = await preview({
    root, configFile: join(root, 'vite.config.js'), logLevel: 'silent',
    build: { outDir }, preview: { host: '127.0.0.1', port: 0 },
  });
  const { port } = server.httpServer.address();
  const get = (path, headers) => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path, headers, agent: false }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    }).on('error', reject);
  });
  try {
    await run(get);
  } finally {
    await server.close();
    delete process.env.ROUTEPICK_HOSTS;
  }
}

const originSeenByApi = async (get, headers) => {
  received.length = 0;
  assert.equal(await get('/sts/api/x', headers), 200);
  return received[0].origin;
};

test('허용한 바깥 주소로 화면과 하위 주소를 연다', () => withPreview('.trycloudflare.com', async (get) => {
  assert.equal(await get('/', { host: TUNNEL }), 200);
  assert.equal(await get('/map/abc', { host: TUNNEL, accept: 'text/html' }), 200);
  assert.equal(await get('/', { host: 'evil.example' }), 403);
}));

test('ROUTEPICK_HOSTS가 없으면 바깥 주소를 거절한다', () => withPreview(null, async (get) => {
  assert.equal(await get('/', { host: TUNNEL }), 403);
  assert.equal(await get('/', { host: 'localhost' }), 200);
}));

test('같은 주소에서 보낸 요청만 Origin을 빼고 API로 보낸다', () => withPreview('.trycloudflare.com', async (get) => {
  assert.equal(await originSeenByApi(get, { host: TUNNEL, origin: `https://${TUNNEL}` }), undefined);
  for (const origin of ['https://evil.example', 'https://other.trycloudflare.com', `https://${TUNNEL}.evil.example`, 'null']) {
    assert.equal(await originSeenByApi(get, { host: TUNNEL, origin }), origin);
  }
}));

test('ROUTEPICK_HOSTS가 없으면 Origin을 바꾸지 않는다', () => withPreview(null, async (get) => {
  assert.equal(await originSeenByApi(get, { host: 'localhost', origin: 'http://localhost' }), 'http://localhost');
}));
