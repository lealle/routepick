import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cameraPath, flyToPlace, stopZoom } from '../../src/lib/mapFlight.js';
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
