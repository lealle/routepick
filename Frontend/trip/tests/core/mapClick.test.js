// 지도에서 장소를 고르면, 정보를 받는 동안 화면이 다시 그려져도 그 장소를 잃지 않습니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openScreen } from './screenHarness.js';

async function openMap() {
  const listeners = new Set();
  const map = { registered: 0, addListener: (_, run) => { map.registered++; listeners.add(run); return { remove: () => listeners.delete(run) }; } };
  let answer;
  const props = { onPlaceSelect: () => true };
  const places = {};
  const ui = await openScreen('components/MapClickHandler.jsx', {
    props,
    modules: {
      'react-google-maps': { useMap: () => map, useMapsLibrary: () => places },
      mapsPlaces: { getDetails: () => new Promise((resolve, reject) => { answer = { resolve, reject }; }) },
    },
  });
  const click = () => [...listeners].forEach((run) => run({ stop() {}, placeId: 'p1' }));
  const place = { place_id: 'p1', name: '경복궁', geometry: { location: { lat: () => 37, lng: () => 127 } } };
  return { ui, props, map, listeners, click, reply: () => answer.resolve(place) };
}

test('조회하는 동안 화면이 다시 그려져도 고른 장소를 최신 일정에 추가한다', async () => {
  const { ui, props, map, click, reply } = await openMap();
  click();
  const added = [];
  props.onPlaceSelect = (place) => { added.push(place.name); return true; }; // 부모가 다시 그려지며 함수가 바뀐다
  ui.refresh();
  reply();
  await ui.settle();
  assert.deepEqual(added, ['경복궁']);
  assert.match(ui.log.alerts.join(), /경복궁 · 일정에 추가했어요/);
  assert.equal(map.registered, 1);
});

test('화면을 떠난 뒤 온 응답은 버린다', async () => {
  const { ui, props, listeners, click, reply } = await openMap();
  const added = [];
  props.onPlaceSelect = (place) => { added.push(place.name); return true; };
  ui.refresh();
  click();
  ui.close();
  reply();
  await ui.settle();
  assert.deepEqual(added, []);
  assert.equal(listeners.size, 0);
});

test('빈 곳을 찍으면 저장할 수 있는 길이의 이름으로 직접 찍은 장소를 담는다', async () => {
  const listeners = [];
  const map = { addListener: (_, run) => { listeners.push(run); return { remove() {} }; } };
  const added = [];
  await openScreen('components/MapClickHandler.jsx', {
    props: { onPlaceSelect: (place) => added.push(place) },
    window: { prompt: () => '가'.repeat(120) },
    modules: { 'react-google-maps': { useMap: () => map, useMapsLibrary: () => ({}) }, mapsPlaces: {} },
  });
  listeners[0]({ stop() {}, latLng: { lat: () => 35, lng: () => 138 } });
  assert.equal(added[0].isCustom, true);
  assert.match(added[0].id, /^custom-/);
  assert.equal(added[0].name, '가'.repeat(100));
});
