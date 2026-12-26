// 지도에 보이는 범위와 찾는 범위를 맞춥니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inView, radiusZoom, searchArea, viewAt } from '../../src/lib/mapView.js';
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
  flyToPlace({ ...mapAt(odaiba, 13, 390, 372), moveCamera: (camera) => moves.push(camera) }, { place: odaiba, radius: 700 });
  assert.equal(moves.length, 1);
  near(moves[0].zoom, radiusZoom(odaiba.lat, 700, { width: 390, height: 372 }), 1e-9);
});
