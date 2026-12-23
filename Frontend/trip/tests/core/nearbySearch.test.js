import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openScreen } from './screenHarness.js';

const place = (id, rating = 3.5, user_ratings_total = 50) => ({
  place_id: id, name: id, rating, user_ratings_total,
  geometry: { location: { lat: () => 37, lng: () => 127 } },
});

async function open(t, nearby) {
  const props = { results: [], onSearchResults: matches => { props.results = matches; }, setShowButton() {} };
  const ui = await openScreen('components/SearchPlaceButton.jsx', { props, modules: {
    'react-google-maps': { useMap: () => ({ getCenter: () => ({}) }), useMapsLibrary: () => ({}) },
    mapsPlaces: { nearby },
  } });
  t.after(ui.close);
  return { ui, props };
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

