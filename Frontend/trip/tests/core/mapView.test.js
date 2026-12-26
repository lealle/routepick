// 지도에 보이는 범위와 찾는 범위를 맞춥니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { areaOf, hasMoved, inView, panIntoSight, pointOn, radiusZoom, searchArea, viewAt } from '../../src/lib/mapView.js';
import { cameraPath, flyToPlace } from '../../src/lib/mapFlight.js';
import { NEARBY_KINDS } from '../../src/lib/nearbyKinds.js';
import { calcDistance } from '../../src/utils/calcDistance.js';

const odaiba = { lat: 35.6285, lng: 139.785 };
const phone = { width: 390, height: 664, top: 72 };
const mapAt = (center, zoom, width = 1000, height = 800) => ({
  getCenter: () => ({ toJSON: () => center }), getZoom: () => zoom, getDiv: () => ({ clientWidth: width, clientHeight: height }),
});
const near = (a, b, by) => assert.ok(Math.abs(a - b) <= by, `${a} != ${b}`);

test('보이는 네 모서리와 크기를 배율에서 계산한다', () => {
  const view = viewAt(odaiba, 13, { width: 356, height: 664 }); // 실제 지도에서 잰 값은 5.5 x 10.3km다
  near(view.width, 5500, 60);
  near(view.height, 10300, 60);
  near(calcDistance(view.lat, view.lng, view.north, view.east), view.radius, 15);
  assert.equal(view.lng, odaiba.lng);
});

test('검색창이 덮은 위쪽은 보이는 범위에 넣지 않는다', () => {
  const [whole, below] = [viewAt(odaiba, 14, { ...phone, top: 0 }), viewAt(odaiba, 14, phone)];
  assert.ok(below.north < whole.north && below.south === whole.south);
  const under = { lat: (whole.north + below.north) / 2, lng: odaiba.lng };
  assert.deepEqual([inView(whole, under), inView(below, under)], [true, false]);
});

test('날짜 변경선에 걸친 화면에서도 안팎을 가린다', () => {
  const view = viewAt({ lat: 0, lng: 179.99 }, 13, phone);
  assert.equal(inView(view, { lat: 0, lng: -179.99 }), true);
  assert.equal(inView(view, { lat: 0, lng: 179 }), false);
});

test('반경에 맞춘 배율에서는 그 반경이 화면에 꼭 찬다', () => {
  for (const [box, side] of [[phone, 390], [{ width: 390, height: 372, top: 0 }, 372], [{ width: 1040, height: 900 }, 900]]) {
    for (const radius of [300, 700, 5000]) {
      const view = viewAt(odaiba, radiusZoom(odaiba.lat, radius, box), { ...box, top: 0 });
      const shown = Math.min(view.width, view.height);
      assert.ok(shown >= 2 * radius && shown <= 2.4 * radius, `${side}px 지도에 ${radius}m가 ${shown}m로 보인다`);
    }
  }
});

test('보고 있는 곳이 적당하면 그 화면에서 찾고 지도를 옮기지 않는다', () => {
  const { view, focus } = searchArea(mapAt(odaiba, 15), [{ lat: 35.1, lng: 138.8 }], NEARBY_KINDS.restaurant);
  assert.equal(focus, undefined);
  assert.equal(inView(view, odaiba), true);
});

test('여행 전체를 보고 있으면 가장 가까운 일정 장소로 다가가 그 화면에서 찾는다', () => {
  const [numazu, tokyo] = [{ lat: 35.0838, lng: 138.856 }, { lat: 35.63, lng: 139.7946 }];
  const { view, focus } = searchArea(mapAt({ lat: 35.5, lng: 139.6 }, 8.4, 390, 664), [numazu, tokyo], NEARBY_KINDS.restaurant);
  assert.deepEqual(focus, { place: tokyo, radius: NEARBY_KINDS.restaurant.most });
  assert.equal(inView(view, tokyo), true);
  assert.ok(view.width < 5000);
});

test('담은 곳이 없으면 보고 있던 가운데로 다가간다', () => {
  const { focus } = searchArea(mapAt(odaiba, 6), [], NEARBY_KINDS.tourist_attraction);
  assert.deepEqual(focus.place, odaiba);
});

test('반경이 있는 이동은 가까운 곳이어도 그 반경이 보이는 배율로 끝난다', () => {
  const zoom = radiusZoom(odaiba.lat, 700, phone);
  for (const start of [{ lat: 35.6286, lng: 139.7851 }, { lat: 35.1, lng: 138.8 }]) {
    const path = cameraPath(start, 13, odaiba, phone.width, phone.height, zoom);
    assert.ok(path.duration <= 2000);
    assert.deepEqual(path.at(1), { center: odaiba, zoom });
    near(path.at(0).zoom, 13, 1e-9);
  }
});

test('동작 줄이기 설정에서도 반경에 맞는 배율로 옮긴다', (t) => {
  const old = globalThis.window;
  globalThis.window = { matchMedia: () => ({ matches: true }) };
  t.after(() => { if (old === undefined) delete globalThis.window; else globalThis.window = old; });
  const moves = [];
  flyToPlace({ ...mapAt(odaiba, 13, 390, 740), moveCamera: (camera) => moves.push(camera) }, { place: odaiba, radius: 700 });
  assert.equal(moves.length, 1);
  near(moves[0].zoom, radiusZoom(odaiba.lat, 700, { width: 390, height: 740, top: 72 }), 1e-9);
});

test('장소를 정해 찾으면 보고 있던 곳과 상관없이 그 둘레로 간다', () => {
  const base = { place: { lat: 35.0838, lng: 138.856, name: '누마즈항' }, radius: 700 };
  const { view, camera, focus } = searchArea(mapAt(odaiba, 15, 390, 590), [odaiba], NEARBY_KINDS.restaurant, base);
  assert.equal(focus, base);
  assert.deepEqual([camera.lat, camera.lng], [base.place.lat, base.place.lng]);
  assert.equal(inView(view, base.place), true);
});

test('지도 위의 자리를 배율에 맞춰 px로 구한다', () => {
  const map = mapAt(odaiba, 15, 390, 740);
  assert.deepEqual(pointOn(map, odaiba), { x: 195, y: 370 });
  const view = viewAt(odaiba, 15, { width: 390, height: 740 });
  const corner = pointOn(map, { lat: view.north, lng: view.east });
  near(corner.x, 390, 1e-6);
  near(corner.y, 0, 1e-6);
});

test('확대하거나 크게 옮겼을 때만 다시 찾기를 권한다', () => {
  const camera = { ...odaiba, zoom: 15 };
  const moved = (center, zoom) => hasMoved(mapAt(center, zoom, 390, 590), camera);
  assert.deepEqual([moved(odaiba, 15), moved({ ...odaiba, lat: odaiba.lat + .001 }, 15.1)], [false, false]);
  assert.deepEqual([moved(odaiba, 16), moved(odaiba, 14.5), moved({ ...odaiba, lng: odaiba.lng + .008 }, 15)], [true, true, true]);
});

test('정보 창에 가린 핀만 보이는 곳까지 민다', () => {
  const pans = [];
  const map = { ...mapAt(odaiba, 15, 390, 740), panBy: (x, y) => pans.push([x, y]) };
  const sight = { top: 116, right: 24, bottom: 440, left: 24 };
  panIntoSight(map, odaiba, { ...sight, bottom: 100 });
  assert.deepEqual(pans, []);
  panIntoSight(map, odaiba, sight); // 가운데(370)는 740-440=300보다 70px 아래다
  assert.deepEqual(pans, [[0, 70]]);
});

test('하루 장소가 다 들어오는 자리를 구한다', () => {
  const places = [{ lat: 35.63, lng: 139.7946 }, { lat: 35.6252, lng: 139.7755 }];
  const { place, radius } = areaOf(places);
  const view = viewAt(place, radiusZoom(place.lat, radius, phone), phone);
  for (const stop of places) assert.equal(inView(view, stop), true);
  assert.equal(areaOf([odaiba]).radius, 500);
});

test('정보 창을 함께 여는 이동은 장소를 가운데보다 위에 둔다', (t) => {
  const old = globalThis.window;
  globalThis.window = { matchMedia: () => ({ matches: true }) };
  t.after(() => { if (old === undefined) delete globalThis.window; else globalThis.window = old; });
  let camera;
  flyToPlace({ ...mapAt({ lat: 35.1, lng: 138.8 }, 9, 390, 740), moveCamera: (next) => { camera = next; } }, { place: odaiba, lift: .25 });
  const { x, y } = pointOn(mapAt(camera.center, camera.zoom, 390, 740), odaiba);
  near(x, 195, 1e-6);
  near(y, 370 - 185, .5);
});
