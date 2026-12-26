import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cameraPath, flyToPlace, flyToPlaces, stopZoom, zoomPath } from '../../src/lib/mapFlight.js';
import { openScreen } from './screenHarness.js';

const seoul = { lat: 37.5665, lng: 126.978 };
const busan = { lat: 35.1796, lng: 129.0756 };

test('위도에 맞춰 1 CSS cm가 100m가 된다', () => {
  for (const lat of [0, 37.5, -42, 70]) {
    const pixels = 256 * 2 ** stopZoom(lat);
    const metres = 40075016.686 * Math.cos(lat * Math.PI / 180) * (96 / 2.54) / pixels;
    assert.ok(Math.abs(metres - 100) < .001);
  }
});

test('2km 이상 이동은 가속하며 축소하고 감속하며 확대해 2초 안에 도착한다', () => {
  for (const start of [busan, { ...seoul, lng: 127.008 }, { lat: 48.86, lng: 2.35 }]) {
    const path = cameraPath(start, 17, seoul, 600, 800);
    assert.ok(path.duration <= 2000);
    const at = path.at;
    assert.equal(at(0).zoom, 17);
    assert.ok(at(.25).zoom > at(.5).zoom && at(.75).zoom > at(.5).zoom);
    const distance = (a, b) => Math.abs(at(a).center.lng - at(b).center.lng);
    assert.ok(distance(0, .1) < distance(.4, .5));
    assert.ok(distance(.5, .6) > distance(.9, 1));
    assert.deepEqual(at(1), { center: seoul, zoom: stopZoom(seoul.lat) });
  }
});

test('지도 중심에서 2km 미만이면 현재 줌을 유지하고 정확히 2km부터 줌을 사용한다', () => {
  const start = { lat: 0, lng: 0 };
  for (const metres of [0, 500, 1999.99, 2000, 2000.01]) {
    const end = { lat: metres / 6371000 * 180 / Math.PI, lng: 0 };
    const path = cameraPath(start, 15.25, end, 390, 400);
    if (metres < 2000) {
      assert.equal(path.duration, 1000);
      for (const t of [0, .2, .5, .8, 1]) assert.ok(!('zoom' in path.at(t)));
      assert.deepEqual(path.at(1), { center: end });
    } else {
      assert.ok(path.at(.5).zoom < 15.25);
      assert.deepEqual(path.at(1), { center: end, zoom: stopZoom(end.lat) });
    }
  }
});

test('날짜 변경선 양쪽의 가까운 위치는 짧은 쪽으로 줌 없이 이동한다', () => {
  const end = { lat: 0, lng: -179.995 };
  const path = cameraPath({ lat: 0, lng: 179.995 }, 15.25, end, 390, 400);
  assert.ok(Math.abs(path.at(.5).center.lng - 180) < 1e-9);
  assert.deepEqual(path.at(1), { center: end });
});

test('동작 줄이기 설정에서도 현재 지도 중심에서 같은 목적지까지의 거리로 도착 줌을 정한다', t => {
  const old = globalThis.window;
  globalThis.window = { matchMedia: () => ({ matches: true }) };
  t.after(() => { if (old === undefined) delete globalThis.window; else globalThis.window = old; });
  let current = { ...seoul, lng: 126.980 };
  const calls = [];
  const map = {
    getCenter: () => ({ toJSON: () => current }), getZoom: () => 14,
    getDiv: () => ({}), moveCamera: camera => calls.push(camera),
  };
  flyToPlace(map, { place: seoul });
  current = busan;
  flyToPlace(map, { place: seoul });
  assert.deepEqual(calls, [{ center: seoul }, { center: seoul, zoom: stopZoom(seoul.lat) }]);
});

test('최신 선택만 남고 일정이 동시에 바뀌어도 전체 경로 맞춤이 끼어들지 않는다', async t => {
  const frames = new Map(), calls = [];
  let serial = 0, drag, current = seoul;
  const div = Object.assign(new EventTarget(), { clientWidth: 700, clientHeight: 700 });
  const map = {
    getCenter: () => ({ toJSON: () => current }), getZoom: () => 14,
    getDiv: () => div, moveCamera: camera => calls.push(camera),
    addListener: (_, fn) => { drag = fn; return { remove() { drag = null; } }; },
  };
  const globals = { window: {}, ResizeObserver: class { observe() {} disconnect() {} }, requestAnimationFrame: fn => { frames.set(++serial, fn); return serial; },
    cancelAnimationFrame: id => frames.delete(id) };
  for (const [name, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => old ? Object.defineProperty(globalThis, name, old) : delete globalThis[name]);
  }
  const props = { center: seoul, itinerary: { day1: [seoul, busan] }, focus: { place: busan } };
  const ui = await openScreen('components/MapRecenter.jsx', { props, modules: { 'react-google-maps': { useMap: () => map } } });
  const first = serial;
  props.itinerary = { day1: [seoul, busan, { ...busan, lng: 129.08 }] };
  current = busan; // 첫 이동 중 지도가 부산 근처까지 온 시점에 음식점 추가
  props.focus = { place: props.itinerary.day1[2] };
  ui.refresh();
  assert.equal(frames.has(first), false);
  assert.equal(frames.size, 1);
  frames.get(serial)(performance.now() + 1001);
  assert.deepEqual(calls, [{ center: props.focus.place }]);
  props.focus = { place: busan };
  ui.refresh();
  drag();
  assert.equal(frames.size, 0);
  props.focus = { place: seoul };
  ui.refresh();
  ui.close();
  assert.equal(frames.size, 0);
});

const world = (lat) => Math.asinh(Math.tan(lat * Math.PI / 180)) / (2 * Math.PI) * 256;
// 화면 가운데에서 본 장소의 위치(px)
const onScreen = ({ center, zoom }, { lat, lng }) => [(lng - center.lng) / 360 * 256 * 2 ** zoom, (world(center.lat) - world(lat)) * 2 ** zoom];

test('묶음을 누르면 든 장소가 화면 안에 다 들어오도록 확대하고, 한 점을 중심으로 커져 휘지 않는다', () => {
  const start = { lat: 35.6, lng: 139.6 };
  const places = [{ lat: 35.7148, lng: 139.7967 }, { lat: 35.7118, lng: 139.7945 }, { lat: 35.7141, lng: 139.7774 }];
  const { at, duration } = zoomPath(start, 10, places, 390, 266);
  assert.ok(duration >= 400 && duration <= 1100);
  assert.deepEqual([at(0).zoom, at(0).center.lat.toFixed(9), at(0).center.lng], [10, '35.600000000', 139.6]);
  const end = at(1);
  assert.ok(end.zoom >= 12 && end.zoom <= 17);
  for (const place of places) {
    const [x, y] = onScreen(end, place);
    assert.ok(Math.abs(x) <= 390 * .3 + 1e-6 && Math.abs(y) <= 266 * .25 + 1e-6);
  }
  // 화면에서 움직이지 않는 점 하나가 있다
  const scale = 2 ** end.zoom / 2 ** 10;
  const fixed = { lng: (end.center.lng * scale - start.lng) / (scale - 1) };
  const seat = onScreen(at(0), { ...start, ...fixed })[0];
  for (const t of [.2, .5, .8, 1]) assert.ok(Math.abs(onScreen(at(t), { ...start, ...fixed })[0] - seat) < 1e-6);
  let last = 10;
  for (let t = .05; t <= 1; t += .05) { assert.ok(at(t).zoom > last); last = at(t).zoom; }
});

test('같은 자리의 장소와 멀리 떨어진 장소를 묶어도 두 단계 넘게 확대하고 건물보다 가까이 가지 않는다', () => {
  assert.equal(zoomPath(seoul, 9, [busan, busan], 800, 600).at(1).zoom, 17);
  assert.equal(zoomPath(seoul, 9, [busan, seoul], 390, 266).at(1).zoom, 11);
  assert.equal(zoomPath(seoul, 16.5, [seoul, seoul], 800, 600).at(1).zoom, 17);
  assert.equal(zoomPath(seoul, 18, [seoul, seoul], 800, 600).at(1).zoom, 18, '이미 더 가까우면 멀어지지 않는다');
});

test('동작 줄이기 설정이면 묶음을 눌러도 한 번에 확대한다', t => {
  const old = globalThis.window;
  globalThis.window = { matchMedia: () => ({ matches: true }) };
  t.after(() => { if (old === undefined) delete globalThis.window; else globalThis.window = old; });
  const calls = [];
  flyToPlaces({ getCenter: () => ({ toJSON: () => seoul }), getZoom: () => 9, getDiv: () => ({ clientWidth: 800, clientHeight: 600 }), moveCamera: camera => calls.push(camera) }, [busan, busan]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].zoom, 17);
  assert.ok(Math.abs(calls[0].center.lat - busan.lat) < 1e-9 && Math.abs(calls[0].center.lng - busan.lng) < 1e-9);
});
