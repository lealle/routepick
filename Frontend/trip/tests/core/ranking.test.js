// 랭킹은 지도 키가 있을 때만 Google을 부릅니다. 키가 없는 예제에서는 이유를 안내하고 아무 요청도 보내지 않습니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers';
import { openScreen } from './screenHarness.js';

const PATH = 'pages/Ranking/RankingComponent.jsx';

// Google 스크립트가 붙는 <head>. 붙은 스크립트는 load가 참이면 지도 SDK를 만들고, 거짓이면 실패합니다.
function google({ load = true, search = () => {} } = {}) {
  const calls = { scripts: [], searches: [], details: [] };
  const point = { lat: () => 37.5, lng: () => 127 };
  class Place {
    constructor({ id }) { this.id = id; }
    async fetchFields() { calls.details.push(this.id); Object.assign(this, sample(this.id)); }
    static async searchByText({ textQuery }) { calls.searches.push(textQuery); search(textQuery); return { places: [sample('p1'), sample('p2')] }; }
  }
  const sample = (id) => ({ id, displayName: `장소 ${id}`, location: point, rating: 4, userRatingCount: id === 'p1' ? 10 : 500,
    formattedAddress: '대한민국 서울 중구', photos: [], reviews: [{ text: `리뷰 ${id}` }] });
  const window = {};
  globalThis.window = window; // rankingUtils.js가 보는 전역. 화면 코드가 보는 window와 같은 객체다
  const document = {
    createElement: () => ({}),
    head: { appendChild(script) {
      calls.scripts.push(script.src);
      if (load) window.google = { maps: { importLibrary: async () => ({ Place }) } };
      setImmediate(() => (load ? script.onload() : script.onerror(new Error('합성 실패'))));
    } },
  };
  return { calls, document, window };
}

async function open(viteEnv, options) {
  const { calls, document, window } = google(options);
  const ui = await openScreen(PATH, { viteEnv, document, window });
  // 화면은 createStage가 만든 window를 쓰므로 SDK가 생기면 같은 값을 보게 한다
  await ui.settle();
  return { ui, calls, document, window };
}

for (const [name, viteEnv] of [['키가 정의되지 않음', {}], ['키가 빈 문자열', { VITE_GOOGLE_MAPS_API_KEY: '' }]]) {
  test(`${name}: Google 스크립트를 부르지 않고 키가 없다고 안내한다`, async () => {
    const { ui, calls } = await open(viteEnv);
    assert.deepEqual(calls, { scripts: [], searches: [], details: [] });
    assert.match(ui.text, /지도 키가 없/);
    assert.equal(ui.find('error-text').length, 0); // 고장이 아니라 정상 안내
    assert.doesNotMatch(ui.text, /분석 중|실패/);
    assert.equal(ui.find('google-credit').length, 0);
  });
}

test('키가 있으면 스크립트를 한 번 부르고 인기순 목록과 출처를 그린다', async () => {
  const { ui, calls } = await open({ VITE_GOOGLE_MAPS_API_KEY: 'test-only' });
  assert.deepEqual(calls.scripts, ['https://maps.googleapis.com/maps/api/js?key=test-only&libraries=places']);
  assert.ok(calls.searches.length > 0);
  assert.deepEqual(calls.details, ['p2', 'p1']);
  assert.deepEqual(ui.find('ranking-name').map((node) => node.props.children), ['장소 p2', '장소 p1']);
  assert.ok(ui.find('google-credit').length > 0);
  assert.doesNotMatch(ui.text, /지도 키가 없/);
});

test('키가 있는데 스크립트를 받지 못하면 기존 실패 안내가 나온다', async () => {
  const { ui, calls } = await open({ VITE_GOOGLE_MAPS_API_KEY: 'test-only' }, { load: false });
  assert.equal(calls.scripts.length, 1);
  assert.equal(ui.find('error-text').length, 1);
  assert.match(ui.text, /랭킹 데이터를 불러오는 데 실패했습니다/);
});

test('같은 접속에서 다시 열면 Google을 또 부르지 않고 받은 순위를 그린다', async () => {
  const viteEnv = { VITE_GOOGLE_MAPS_API_KEY: 'test-only' };
  const { ui, calls, document, window } = await open(viteEnv);
  const before = structuredClone(calls);
  ui.close();
  const again = await openScreen(PATH, { viteEnv, document, window });
  await again.settle();
  assert.deepEqual(calls, before);
  assert.equal(again.find('ranking-name').length, 2);
});

test('검색 하나가 실패해도 나머지로 순위를 그리고, 모두 실패하면 알린다', async () => {
  const viteEnv = { VITE_GOOGLE_MAPS_API_KEY: 'test-only' };
  let first;
  const some = await open(viteEnv, { search: (query) => { first ??= query; if (query === first) throw new Error('합성 실패'); } });
  assert.equal(some.ui.find('ranking-name').length, 2);
  const none = await open(viteEnv, { search: () => { throw new Error('합성 실패'); } });
  assert.equal(none.ui.find('error-text').length, 1);
});

test('사진 없는 랭킹은 빈 사진 칸을 생략하고 지도 버튼에 장소명을 읽어 준다', async () => {
  const { ui } = await open({ VITE_GOOGLE_MAPS_API_KEY: 'test-only' });
  assert.equal(ui.find('ranking-img-box').length, 0);
  assert.deepEqual(ui.find('btn-rank-add').map(node => node.props['aria-label']),
    ['장소 p2 지도에서 보기', '장소 p1 지도에서 보기']);
});
