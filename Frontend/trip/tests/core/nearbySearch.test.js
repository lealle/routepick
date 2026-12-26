import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openScreen } from './screenHarness.js';

const place = (id, rating = 3.5, user_ratings_total = 50, at = { lat: 37, lng: 127 }) => ({
  place_id: id, name: id, rating, user_ratings_total,
  geometry: { location: { lat: () => at.lat, lng: () => at.lng } },
});

// 1000x800 지도. 배율 13이면 폭이 약 15km다
async function open(t, nearby, { zoom = 13, stops } = {}) {
  const moves = [];
  const props = { results: [], stops, onSearchResults: matches => { props.results = matches; }, setShowButton() {}, onMove: focus => moves.push(focus) };
  const map = { getCenter: () => ({ toJSON: () => ({ lat: 37, lng: 127 }) }), getZoom: () => zoom, getDiv: () => ({ clientWidth: 1000, clientHeight: 800 }) };
  const ui = await openScreen('components/SearchPlaceButton.jsx', { props, modules: {
    'react-google-maps': { useMap: () => map, useMapsLibrary: () => ({}) },
    mapsPlaces: { nearby },
  } });
  t.after(ui.close);
  return { ui, props, moves };
}

test('주변 검색은 필터 적용 후의 개수만 목록에서 알린다', async t => {
  const { ui, props } = await open(t, async () => [place('park'), place('low', 3.4), place('few', 4, 49)]);
  await ui.press(ui.find('tour')[0]);
  assert.deepEqual(props.results.map(p => p.id), ['park']);
  assert.match(ui.text, /관광명소 1 곳/);
  assert.equal(ui.find(n => n.props.role === 'status').length, 1);
  assert.deepEqual(ui.log.alerts, []);
});

test('늦은 요청은 새 결과를 덮지 않고, 실패와 빈 결과는 구분한다', async t => {
  const first = Promise.withResolvers();
  const replies = [() => first.promise, () => [place('museum')], () => { throw new Error(); }, () => []];
  const { ui, props } = await open(t, () => replies.shift()());
  await ui.press(ui.find('restaurant')[0]);
  await ui.press(ui.find('tour')[0]);
  first.resolve([place('cafe')]);
  await ui.settle();
  assert.equal(props.results[0].id, 'museum');
  await ui.press(ui.find('restaurant')[0]);
  assert.match(ui.text, /이전 결과/);
  assert.equal(props.results[0].id, 'museum');
  await ui.press(ui.find('restaurant')[0]);
  assert.match(ui.text, /결과가 없어요/);
  assert.deepEqual(props.results, []);
});

test('화면에 보이는 곳만 목록에 넣고, 화면을 다 덮는 원으로 찾는다', async t => {
  const asked = [];
  const { ui, props, moves } = await open(t, async (lib, center, radius, type) => {
    asked.push({ center, radius, type });
    return [place('here'), place('off', 4, 900, { lat: 37, lng: 127.05 })]; // 4.4km 동쪽
  }, { zoom: 15 }); // 폭 약 3.8km
  await ui.press(ui.find('restaurant')[0]);
  assert.deepEqual(props.results.map(p => p.id), ['here']);
  assert.deepEqual(moves, []);
  assert.ok(Math.abs(asked[0].center.lat - 37) < 1e-9 && asked[0].center.lng === 127);
  assert.ok(asked[0].radius > 1900 && asked[0].radius < 3000, String(asked[0].radius));
  assert.match(ui.text, /보이는 지도 안/);
});

test('여행 전체를 보고 있으면 가까운 일정 장소로 지도를 옮기고 그곳에서 찾는다', async t => {
  const stop = { lat: 37.3, lng: 127.2 };
  const asked = [];
  const { ui, props, moves } = await open(t, async (lib, center) => { asked.push(center); return [place('near', 4, 80, stop)]; },
    { zoom: 8, stops: [{ lat: 35, lng: 129 }, stop] });
  await ui.press(ui.find('tour')[0]);
  assert.deepEqual(moves, [{ place: stop, radius: 5000 }]);
  assert.ok(Math.abs(asked[0].lat - stop.lat) < .001 && asked[0].lng === stop.lng);
  assert.deepEqual(props.results.map(p => p.id), ['near']);
});
