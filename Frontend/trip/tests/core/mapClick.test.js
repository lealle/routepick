// 지도에서 누른 곳은 정보 창으로만 넘깁니다. 담거나 조회하거나 이름을 묻지 않습니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openScreen } from './screenHarness.js';

async function openMap() {
  const listeners = new Set();
  const map = { registered: 0, addListener: (_, run) => { map.registered++; listeners.add(run); return { remove: () => listeners.delete(run) }; } };
  const opened = [];
  const props = { onPlaceSelect: () => assert.fail('이전 화면의 함수를 불렀습니다.') };
  const ui = await openScreen('components/MapClickHandler.jsx', {
    props,
    modules: { 'react-google-maps': { useMap: () => map, useMapsLibrary: () => assert.fail('정보는 정보 창이 조회합니다.') } },
  });
  props.onPlaceSelect = (place) => { opened.push(place); }; // 부모가 다시 그려지며 함수가 바뀐다
  ui.refresh();
  const click = (event) => [...listeners].forEach((run) => run({ stop() { event.stopped = true; }, ...event }));
  return { ui, map, listeners, click, opened };
}

test('장소를 누르면 화면이 다시 그려진 뒤에도 최신 정보 창에 그 장소를 연다', async () => {
  const { ui, map, click, opened } = await openMap();
  const event = { placeId: 'p1' };
  click(event);
  await ui.settle();
  assert.deepEqual(opened, [{ id: 'p1', isPOI: true }]);
  assert.equal(map.registered, 1);
  assert.deepEqual(ui.log.alerts, []);
});

test('빈 땅을 누르면 이름을 묻는 창 없이 이름을 적을 장소를 연다', async () => {
  const { ui, click, opened } = await openMap();
  click({ latLng: { lat: () => 35.1, lng: () => 138.8 } });
  assert.deepEqual(ui.log.prompts, []);
  assert.match(opened[0].id, /^custom-/);
  assert.deepEqual([opened[0].isCustom, opened[0].name, opened[0].lat, opened[0].lng], [true, '', 35.1, 138.8]);
});

test('화면을 떠나면 더는 듣지 않는다', async () => {
  const { ui, listeners } = await openMap();
  ui.close();
  assert.equal(listeners.size, 0);
});
