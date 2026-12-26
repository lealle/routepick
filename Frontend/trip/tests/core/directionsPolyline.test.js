// 지도 경로 선(DirectionsPolyline.jsx)을 실제 React로 실행합니다. Google 지도와 알림, DOM 껍데기만 가짜입니다.
// 유료 호출 수는 Route.computeRoutes가 불린 횟수로 셉니다. 실제 Google 응답과 화면의 모양은 확인하지 않습니다.
import { afterEach, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { setImmediate } from 'node:timers';
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { loadScreen } from './screenHarness.js';
import { forgetTimes, timeBetween } from '../../src/lib/routeTimes.js';

// src/utils 안의 확장자 없는 import를 Vite처럼 .js로 찾는다
registerHooks({
  resolve: (specifier, context, next) => next(/^\.\.?\/(?:.*\/)?[\w-]+$/.test(specifier) && context.parentURL?.includes('/src/') ? `${specifier}.js` : specifier, context),
});

const A = { lat: 37.55, lng: 126.9 };
const B = { lat: 37.56, lng: 127 };
const C = { lat: 37.6, lng: 127.1 };
const BEND = { lat: 37.555, lng: 126.95 };
const BLUE = '#155CC5';
const NONE = { routes: [] };
const found = (...path) => ({ routes: [{ path, durationMillis: 60_000 }] });

let calls; // computeRoutes 요청과 응답을 돌려줄 함수
let answer; // 바로 답할 때 쓰는 함수. 없으면 테스트가 calls[i].reply로 직접 답한다
let lines;
let notices;
let map;
let roots;
let DirectionsPolyline;

class Polyline {
  constructor(options) { this.options = options; this.map = options.map; lines.push(this); }
  setMap(next) { this.map = next; }
}
const drawn = () => lines.filter((line) => line.map);
const modes = () => calls.map(({ request }) => request.travelMode);
const settle = () => React.act(async () => { for (let i = 0; i < 5; i++) await new Promise(setImmediate); });

beforeEach(async () => {
  [calls, answer, lines, notices, map, roots] = [[], null, [], [], { id: 'map' }, []];
  mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const computeRoutes = (request) => new Promise((resolve, reject) => {
    calls.push({ request, reply: resolve, fail: reject });
    if (answer) Promise.resolve().then(() => answer(request)).then(resolve, reject);
  });
  globalThis.window = {
    HTMLIFrameElement: class {},
    google: { maps: { Polyline, importLibrary: async (name) => ({ routes: { Route: { computeRoutes } } })[name] } },
  };
  // 매번 새로 불러오므로 알림 간격 같은 모듈 상태가 다음 테스트로 넘어가지 않는다
  DirectionsPolyline = await loadScreen('components/DirectionsPolyline.jsx', {
    env: { window: globalThis.window, console: { log() {}, warn() {}, error() {} } },
    fakes: {
      react: React, 'react-google-maps': { useMap: () => map },
      notify: { notify: (message, tone) => notices.push({ message, tone }) },
    },
  });
});

afterEach(async () => {
  for (const root of roots) await React.act(async () => root.unmount());
  mock.timers.reset();
});

/** 구간들을 그리고, 다시 그리거나 떠나는 함수를 돌려줍니다. */
async function show(legs, { strict = false } = {}) {
  const listen = { addEventListener() {}, removeEventListener() {} };
  const document = { nodeType: 9, activeElement: null, body: null, ...listen };
  const root = createRoot({ nodeType: 1, nodeName: 'DIV', tagName: 'DIV', ownerDocument: document, ...listen });
  roots.push(root);
  const render = (next) => React.act(async () => root.render(React.createElement(strict ? React.StrictMode : React.Fragment, null,
    next.map((leg, i) => React.createElement(DirectionsPolyline, { key: i, color: BLUE, ...leg })))));
  await render(legs);
  await settle();
  return { render: async (next) => { await render(next); await settle(); }, leave: () => render([]) };
}

test('대중교통 경로가 있으면 한 번만 조회하고, 흰 테두리 위에 날짜 색 실선을 실제 경로대로 그린다', async () => {
  answer = () => found(A, BEND, B);
  await show([{ origin: A, destination: B }]);
  assert.deepEqual(modes(), ['TRANSIT']);
  assert.equal(drawn().length, 2);
  const [border, line] = drawn().map(({ options }) => options).sort((a, b) => a.zIndex - b.zIndex);
  assert.deepEqual([border.path, line.path], [[A, BEND, B], [A, BEND, B]]);
  assert.deepEqual([border.strokeColor, line.strokeColor, line.strokeOpacity], ['#FFFFFF', BLUE, 1]);
  assert.ok(border.strokeWeight > line.strokeWeight);
  assert.deepEqual([border.clickable, line.clickable], [false, false]); // 선 위를 눌러도 지도 클릭이 동작한다
  assert.deepEqual(notices, []);
});

test('대중교통 경로가 없으면 그 뒤에 도보 경로를 조회해 실선으로 그린다', async () => {
  await show([{ origin: A, destination: B }]);
  assert.deepEqual(modes(), ['TRANSIT']); // 답이 오기 전에는 도보를 미리 부르지 않는다
  calls[0].reply(NONE);
  await settle();
  assert.deepEqual(modes(), ['TRANSIT', 'WALKING']);
  calls[1].reply(found(A, BEND, B));
  await settle();
  assert.equal(drawn().length, 2);
  assert.deepEqual(drawn()[1].options.path, [A, BEND, B]);
});

test('두 조회가 모두 정상으로 비어 있을 때만 실선과 구분되는 점선 직선을 그린다', async () => {
  answer = ({ travelMode }) => (travelMode === 'TRANSIT' ? {} : NONE);
  await show([{ origin: A, destination: B }]);
  assert.deepEqual(modes(), ['TRANSIT', 'WALKING']);
  assert.equal(drawn().length, 1);
  const { path, strokeOpacity, icons } = drawn()[0].options;
  assert.deepEqual(path, [A, B]);
  assert.equal(strokeOpacity, 0); // 이어진 선은 숨기고 반복 무늬만 보인다
  assert.equal(icons.length, 1);
  assert.equal(icons[0].icon.strokeColor, BLUE);
  assert.match(icons[0].repeat, /^\d+px$/);
  assert.deepEqual(notices, []);
});

for (const [name, reply, expected] of [
  ['대중교통 조회가 거절되면', () => { throw new Error('PERMISSION_DENIED key=AIza-secret'); }, ['TRANSIT']],
  ['도보 조회가 끊기면', ({ travelMode }) => { if (travelMode === 'WALKING') throw new Error('network key=AIza-secret'); return NONE; }, ['TRANSIT', 'WALKING']],
  ['경로는 왔는데 좌표가 없으면', () => ({ routes: [{ durationMillis: 60_000 }] }), ['TRANSIT']],
]) {
  test(`${name} 선을 지어내지 않고 원문 없이 한 번 안내한다`, async () => {
    answer = reply;
    await show([{ origin: A, destination: B }, { origin: B, destination: C }, { origin: C, destination: A }]);
    assert.deepEqual([...new Set(modes())], expected);
    assert.equal(calls.length, 3 * expected.length);
    assert.deepEqual(lines, []);
    assert.equal(notices.length, 1);
    assert.equal(notices[0].tone, 'warning');
    assert.doesNotMatch(notices[0].message, /AIza|key|PERMISSION|network/i);
  });
}

test('실패 안내는 30초 안에 되풀이하지 않고, 그 뒤의 새 실패는 다시 안내한다', async () => {
  answer = () => { throw new Error('fail'); };
  const screen = await show([{ origin: A, destination: B }]);
  mock.timers.tick(29_000);
  await screen.render([{ origin: B, destination: C }]);
  assert.equal(notices.length, 1);
  mock.timers.tick(2_000);
  await screen.render([{ origin: C, destination: A }]);
  assert.equal(notices.length, 2);
});

test('StrictMode가 효과를 두 번 실행해도 유료 조회와 선은 늘지 않는다', async () => {
  answer = ({ travelMode }) => (travelMode === 'WALKING' ? found(A, BEND, B) : NONE);
  await show([{ origin: A, destination: B }], { strict: true });
  assert.deepEqual(modes(), ['TRANSIT', 'WALKING']);
  assert.equal(drawn().length, 2);
});

test('색이나 객체만 바뀌면 다시 조회하지 않고 선만 새 색으로 바꾼다', async () => {
  answer = () => found(A, BEND, B);
  const screen = await show([{ origin: A, destination: B }]);
  await screen.render([{ origin: { ...A }, destination: { ...B }, color: '#B84425' }]);
  assert.equal(calls.length, 1);
  assert.equal(drawn().length, 2);
  assert.equal(drawn()[1].options.strokeColor, '#B84425');
});

test('구간이 바뀌면 이전 선을 바로 지우고, 늦게 온 이전 응답은 그리지 않는다', async () => {
  const screen = await show([{ origin: A, destination: B }]);
  calls[0].reply(found(A, B));
  await settle();
  assert.equal(drawn().length, 2);
  await screen.render([{ origin: B, destination: C }]);
  assert.equal(drawn().length, 0);
  await screen.render([{ origin: C, destination: A }]);
  calls[2].reply(found(C, BEND, A));
  await settle();
  calls[1].reply(found(B, C));
  await settle();
  assert.equal(drawn().length, 2);
  assert.deepEqual(drawn()[0].options.path, [C, BEND, A]);
});

test('화면을 떠나면 선을 지우고, 늦은 빈 응답이나 오류로 도보 조회와 안내를 하지 않는다', async () => {
  const screen = await show([{ origin: A, destination: B }, { origin: B, destination: C }, { origin: C, destination: A }]);
  calls[0].reply(found(A, B));
  await settle();
  assert.equal(drawn().length, 2);
  await screen.leave();
  assert.equal(drawn().length, 0);
  calls[1].reply(NONE);
  calls[2].fail(new Error('late'));
  await settle();
  assert.equal(calls.length, 3);
  assert.equal(drawn().length, 0);
  assert.deepEqual(notices, []);
});

test('떠난 뒤 다시 연 같은 구간은 진행 중인 조회를 이어받는다', async () => {
  const screen = await show([{ origin: A, destination: B }]);
  await screen.leave();
  await screen.render([{ origin: A, destination: B }]);
  assert.equal(calls.length, 1);
  calls[0].reply(found(A, B));
  await settle();
  assert.equal(drawn().length, 2);
});

test('지도가 없거나 두 곳의 좌표가 같거나 좌표가 빠졌으면 조회하지 않는다', async () => {
  await show([{ origin: A, destination: { ...A } }, { origin: A, destination: { lat: null, lng: 127 } }, { origin: null, destination: B }]);
  map = null;
  await show([{ origin: A, destination: B }]);
  assert.equal(calls.length, 0);
  assert.deepEqual([lines, notices], [[], []]);
});

const TOKYO = { lat: 35.681, lng: 139.767 };
const NUMAZU = { lat: 35.103, lng: 138.86 };

test('일본 안의 구간은 늘 비어 있는 대중교통을 묻지 않고 도보만 한 번 조회한다', async () => {
  answer = () => found(TOKYO, NUMAZU);
  const [FUKUOKA, NAHA, SAPPORO] = [{ lat: 33.59, lng: 130.4 }, { lat: 26.21, lng: 127.68 }, { lat: 43.06, lng: 141.35 }];
  await show([[TOKYO, NUMAZU], [FUKUOKA, TOKYO], [NAHA, SAPPORO]].map(([origin, destination]) => ({ origin, destination })));
  assert.deepEqual(modes(), ['WALKING', 'WALKING', 'WALKING']);
});

test('한국의 끝에 있는 곳은 지금처럼 대중교통을 먼저 조회한다', async () => {
  answer = () => found(A, B);
  const [BUSAN, JEJU, ULLEUNG] = [{ lat: 35.16, lng: 129.16 }, { lat: 33.25, lng: 126.56 }, { lat: 37.48, lng: 130.9 }];
  await show([[BUSAN, A], [JEJU, A], [ULLEUNG, A], [BUSAN, { lat: 35.54, lng: 129.33 }]].map(([origin, destination]) => ({ origin, destination })));
  assert.deepEqual(modes(), ['TRANSIT', 'TRANSIT', 'TRANSIT', 'TRANSIT']);
});

test('선을 그리며 받은 이동 시간을 넘기고, 실패하거나 경로가 없으면 넘기지 않는다', async () => {
  forgetTimes();
  answer = ({ travelMode }) => (travelMode === 'WALKING' ? found(TOKYO, NUMAZU) : NONE);
  await show([{ origin: TOKYO, destination: NUMAZU }]);
  assert.deepEqual(timeBetween(TOKYO, NUMAZU), { mode: 'WALK', min: 1 });
  answer = ({ travelMode }) => (travelMode === 'TRANSIT' ? found(A, B) : NONE);
  await show([{ origin: A, destination: B }]);
  assert.deepEqual(timeBetween(A, B), { mode: 'TRANSIT', min: 1 });
  answer = () => NONE;
  await show([{ origin: B, destination: C }]);
  answer = () => { throw new Error('fail'); };
  await show([{ origin: C, destination: A }]);
  assert.deepEqual([timeBetween(B, C), timeBetween(C, A)], [null, null]);
  assert.equal(calls.length, 5, '시간을 보이려고 더 묻지 않는다');
});

test('고르지 않은 날의 경로는 테두리 없이 가늘고 옅게 그리고, 날을 바꿔도 다시 조회하지 않는다', async () => {
  answer = () => found(A, BEND, B);
  const screen = await show([{ origin: A, destination: B, faint: true }]);
  assert.equal(drawn().length, 1);
  const { path, strokeColor, strokeOpacity, strokeWeight, clickable } = drawn()[0].options;
  assert.deepEqual([path, strokeColor, clickable], [[A, BEND, B], BLUE, false]);
  assert.ok(strokeOpacity < .5 && strokeWeight < 5);
  await screen.render([{ origin: A, destination: B, faint: false }]);
  assert.equal(drawn().length, 2);
  await screen.render([{ origin: A, destination: B, faint: true }]);
  assert.equal(drawn().length, 1);
  assert.deepEqual(modes(), ['TRANSIT']);
});
