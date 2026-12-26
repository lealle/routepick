// 핀 번호를 놓을 자리: 줌하는 동안 튀지 않게 밀기, 멀리서 볼 때 묶기, 고르지 않은 날은 제자리에 두기.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placePins } from '../../src/lib/pinPlaces.js';

// 도쿄에 1·3·4일차와 숙소, 누마즈에 2일차가 몰린 4일 일정
const TRIP = [
  [1, 35.5494, 139.7798], [1, 35.6984, 139.7731], [1, 35.7141, 139.7774],
  [2, 35.0829, 138.8573], [2, 35.0836, 138.8560], [2, 35.1030, 138.8597], [2, 35.0245, 138.8925],
  [3, 35.6298, 139.7943], [3, 35.6250, 139.7756], [4, 35.7148, 139.7967], [4, 35.7118, 139.7945], [undefined, 35.6285, 139.7387],
];
const mercator = (lat) => Math.asinh(Math.tan(lat * Math.PI / 180));
const pinsAt = (pins, zoom, [width, height], center = { lat: 35.4, lng: 139.3 }) => pins.forEach((pin, i) => {
  const [, lat, lng] = TRIP[i];
  const world = 256 * 2 ** zoom;
  pin.x = width / 2 + (lng - center.lng) / 360 * world;
  pin.y = height / 2 + (mercator(center.lat) - mercator(lat)) / (2 * Math.PI) * world;
});
const keyOf = (node, pins) => (node.places ?? [node.source]).map((pin) => pins.indexOf(pin)).join();
const overlap = (a, b) => Math.min(
  (a.w + b.w) / 2 - Math.abs(a.x + a.dx - b.x - b.dx),
  (a.h + b.h) / 2 - Math.abs(a.y - a.up + a.dy - b.y + b.up - b.dy),
);
const worstOverlap = (nodes) => Math.max(0, ...nodes.flatMap((a, i) => nodes.slice(i + 1).map((b) => overlap(a, b))));
const place = (points, zoom, options) => placePins(points, { zoom, width: 1140, height: 800, ...options });

test('확대와 축소를 하는 내내 번호가 튀지 않고 서로 읽을 수 있게 떨어져 있다', () => {
  const centers = { 도쿄: { lat: 35.68, lng: 139.77 }, 누마즈: { lat: 35.08, lng: 138.86 }, 사이: { lat: 35.4, lng: 139.3 } };
  const cases = Object.entries(centers).flatMap(([place, center]) => [undefined, 1, 2, 3, 4].flatMap((day) => [['휴대폰', [390, 266]], ['PC', [1140, 800]]]
    .map(([device, size]) => [`${place}, ${device}, ${day ? `${day}일차만` : '전체'}`, day, size, center])));
  for (const [name, picked, size, center] of cases) {
    const pins = TRIP.map(([day]) => ({ day, joins: !picked, faint: Boolean(picked && day && day !== picked) }));
    let before, settled = 0;
    const zooms = Array.from({ length: 300 }, (_, i) => 14 - i * .02);
    for (const zoom of [...zooms, ...zooms.toReversed()]) {
      pinsAt(pins, zoom, size, center);
      const nodes = placePins(pins, { zoom, width: size[0], height: size[1], before, moving: true }).filter(({ source }) => !source?.faint);
      const last = new Map(before?.map((node) => [keyOf(node, pins), node]));
      // 넓은 묶음이 생기면 옆 번호는 몇 프레임에 나눠 비켜나므로 그동안에는 겹칠 수 있다.
      // 크기에 핀 사이 여백 6px이 들어 있어 보이는 겹침은 재는 값보다 작다.
      settled = before && nodes.every((node) => last.has(keyOf(node, pins))) ? settled + 1 : 0;
      if (settled > 3) assert.ok(worstOverlap(nodes) < 16, `${name} ${zoom.toFixed(2)}: ${worstOverlap(nodes).toFixed(1)}px 겹침`);
      for (const node of nodes) {
        const old = last.get(keyOf(node, pins));
        const jump = old ? Math.hypot(node.dx - old.dx, node.dy - old.dy) : 0;
        assert.ok(jump < 15, `${name} ${zoom.toFixed(2)}: ${jump.toFixed(1)}px 튐`);
      }
      before = nodes;
    }
  }
});

test('줌이 멈추면 겹침이 남지 않고, 줌하던 자리에서 크게 옮기지 않는다', () => {
  const pins = TRIP.map(([day]) => ({ day, joins: false }));
  let before;
  for (let zoom = 13; zoom > 9; zoom -= .05) {
    pinsAt(pins, zoom, [1140, 800]);
    before = placePins(pins, { zoom, width: 1140, height: 800, before, moving: true });
  }
  const settled = placePins(pins, { zoom: 9, width: 1140, height: 800, before });
  assert.ok(worstOverlap(settled) < 1.5, `${worstOverlap(settled).toFixed(1)}px 겹침`);
  settled.forEach((node, i) => assert.ok(Math.hypot(node.dx - before[i].dx, node.dy - before[i].dy) < 20));
});

test('겹치지 않는 핀은 제자리에 있고, 가까이 왔다가 멀어지면 돌아온다', () => {
  const pins = [{ x: 300, y: 300 }, { x: 330, y: 300 }];
  const near = place(pins, 16);
  assert.ok(near.every(({ dx }) => dx !== 0));
  assert.ok(worstOverlap(near) < 1);
  pins[1].x = 500;
  assert.deepEqual(place(pins, 16, { before: near }).map(({ dx, dy }) => [dx, dy]), [[0, 0], [0, 0]]);
});

test('멀리서 볼 때 거의 한 점인 곳은 묶고, 확대하면 같은 자리라도 나눈다', () => {
  const pins = [{ x: 300, y: 300, day: 1, joins: true }, { x: 308, y: 304, day: 3, joins: true }, { x: 500, y: 300, day: 3, joins: true }];
  const [group, alone, ...rest] = place(pins, 9);
  assert.deepEqual(group.places, pins.slice(0, 2));
  assert.deepEqual([group.x, group.y], [304, 302], '묶음은 장소들의 가운데에 둔다');
  assert.equal(alone.source, pins[2]);
  assert.deepEqual(rest, []);
  pins[1].x = 300;
  pins[1].y = 300;
  const apart = place(pins, 14);
  assert.deepEqual(apart.map(({ source }) => source), pins);
  assert.ok(worstOverlap(apart) < 1);
});

test('검색 결과처럼 묶지 않는 핀과 이름표를 연 핀은 묶음에 들어가지 않는다', () => {
  const pins = [{ x: 300, y: 300, day: 1, joins: true }, { x: 302, y: 300, joins: false }, { x: 304, y: 300, day: 1, joins: true, preview: { w: 200, h: 100 } }];
  const nodes = place(pins, 9);
  assert.ok(nodes.every(({ places }) => !places));
  assert.equal(nodes.length, 3);
});

test('고르지 않은 날의 점은 제자리에 있고 고른 날의 번호를 밀지 않는다', () => {
  const pins = [{ x: 300, y: 300, day: 1 }, { x: 302, y: 300, day: 2, faint: true, joins: true }, { x: 304, y: 300, day: 3, faint: true, joins: true }];
  assert.deepEqual(place(pins, 9).map(({ source, dx, dy }) => [source, dx, dy]), pins.map((pin) => [pin, 0, 0]));
});
