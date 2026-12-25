import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cameraPath, stopZoom } from '../../src/lib/mapFlight.js';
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

test('근거리와 장거리 이동은 가속하며 축소하고 감속하며 확대해 2초 안에 도착한다', () => {
  for (const start of [busan, { ...seoul, lng: 126.980 }, { lat: 48.86, lng: 2.35 }]) {
    const path = cameraPath(start, 17, seoul, false, 600, 800);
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

test('날짜 변경선에서는 짧은 쪽으로 이동하고, 추가 이동은 1초 동안 줌을 건드리지 않는다', () => {
  const end = { lat: 0, lng: -179 };
  const path = cameraPath({ lat: 0, lng: 179 }, 15.25, end, true, 390, 400);
  assert.equal(path.duration, 1000);
  assert.equal(path.at(.5).center.lng, 180);
  for (const t of [0, .2, .5, .8, 1]) assert.ok(!('zoom' in path.at(t)));
  assert.deepEqual(path.at(1), { center: end });
});

test('최신 선택만 남고 일정이 동시에 바뀌어도 전체 경로 맞춤이 끼어들지 않는다', async t => {
  const frames = new Map(), calls = [];
  let serial = 0, drag;
  const div = Object.assign(new EventTarget(), { clientWidth: 700, clientHeight: 700 });
  const map = {
    getCenter: () => ({ toJSON: () => seoul }), getZoom: () => 14,
    getDiv: () => div, moveCamera: camera => calls.push(camera),
    addListener: (_, fn) => { drag = fn; return { remove() { drag = null; } }; },
  };
  const globals = { window: {}, requestAnimationFrame: fn => { frames.set(++serial, fn); return serial; },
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
  props.focus = { place: props.itinerary.day1[2], panOnly: true };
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
