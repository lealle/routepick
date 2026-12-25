// 필수와 선택 장소: 목록에서 눌러 바꾸고, 그날의 모든 안에 함께 적용하고, 저장해 다시 엽니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { savedRoute, searched } from './editorHarness.js';
import { openScreen } from './screenHarness.js';

const load = () => import('../../src/lib/needs.js');
const [a, b, c] = [1, 2, 3].map(searched);

test('한 곳을 바꾸면 그날의 다른 안과 남겨 둔 목록에 있는 같은 장소도 바뀌고, 확인한 상태는 남는다', async () => {
  const { setOptional } = await load();
  const itinerary = { day1: [a, b], day2: [c] };
  const dayInfo = { day1: { plan: 'A', otherPlans: [{ plan: 'B', places: [{ ...b, id: 'other-id', place_id: b.id }], locks: ['pinned'] }], spare: [] },
    day2: { plan: 'A', otherPlans: [{ plan: 'B', places: [b] }], spare: [] } };
  const next = setOptional({ itinerary, dayInfo, review: { source: 'saved', itinerary } }, 'day1', 1, true);
  assert.deepEqual(next.itinerary.day1.map((p) => p.optional), [undefined, true]);
  assert.equal(next.review.itinerary, next.itinerary);
  assert.equal(next.dayInfo.day1.otherPlans[0].places[0].optional, true);
  assert.deepEqual(next.dayInfo.day1.otherPlans[0].locks, ['pinned']);
  assert.equal(next.dayInfo.day2, dayInfo.day2, '다른 날은 그대로다');
  assert.equal(itinerary.day1[1].optional, undefined, '원본은 바꾸지 않는다');
});

test('다시 필수로 바꾼 장소는 남겨 둔 선택 장소에 두지 않는다', async () => {
  const { setOptional } = await load();
  const spot = { id: 'custom-1', isCustom: true, name: '전망', lat: 35, lng: 139, optional: true };
  const dayInfo = { day1: { plan: 'A', otherPlans: [], spare: [{ ...spot, id: 'custom-saved-2' }, { ...a, optional: true }] } };
  const next = setOptional({ itinerary: { day1: [spot] }, dayInfo, review: null }, 'day1', 0, false);
  assert.deepEqual(next.dayInfo.day1.spare.map(({ id }) => id), [a.id]);
});

test('선택 장소가 하나라도 있는지는 다른 안과 남겨 둔 목록까지 본다', async () => {
  const { hasOptional } = await load();
  assert.equal(hasOptional({ day1: [a] }, {}), false);
  assert.equal(hasOptional({ day1: [{ ...a, optional: true }] }, {}), true);
  assert.equal(hasOptional({ day1: [a] }, { day1: { spare: [{ ...b, optional: true }] } }), true);
  assert.equal(hasOptional({ day1: [a] }, { day1: { otherPlans: [{ plan: 'B', places: [{ ...b, optional: true }] }] } }), true);
  assert.equal(hasOptional({ day1: [a] }, { day1: { lodging: { ...b, optional: true } } }), false, '숙소는 방문할 곳이 아니다');
});

// ---- 화면 ----
const nested = { TabButton: 'components/TabButton.jsx', NeedMark: 'components/NeedMark.jsx', DayPlans: 'components/DayPlans.jsx',
  ItineraryListOptimized: 'components/ItineraryListOptimized.jsx', MapPage: 'pages/MapPage.jsx', MapDetailPage: 'pages/MapDetailPage.jsx' };
const viteEnv = { VITE_GOOGLE_MAPS_API_KEY: 'test-only' };
const NONE = { startTime: null, endTime: null, lodging: null, plan: 'A', otherPlans: [], spare: [] };
const textOf = (node) => (Array.isArray(node) ? node.map(textOf).join('') : typeof node === 'object' ? textOf(node?.props?.children) : typeof node === 'boolean' ? '' : String(node ?? ''));
const marks = (ui) => ui.find('rp-need-mark').map(textOf); // 필수에는 표시가 없고, 편집 화면에서만 바꾸는 단추가 있다
const pins = (ui) => ui.find('map-pin').map((node) => node.props.optional);
const route = (optional = []) => {
  const data = { ...savedRoute([[1, 2], [3]]), days: [NONE, NONE] };
  data.places.flat().forEach((place) => { place.optional = optional.includes(place.googlePlaceId); });
  return data;
};

test('편집 화면에서 필수를 누르면 선택으로 바뀌고, 지도에도 보이고, 저장한다', async () => {
  const ui = await openScreen('map.jsx', { params: { routeId: 'hash-55' }, api: { get: () => route(), put: () => 55 }, viteEnv, nested });
  await ui.settle();
  await ui.press(ui.find((node) => node.type === 'button' && /나의 일정/.test(textOf(node)))[0]);
  assert.deepEqual(marks(ui), ['선택으로', '선택으로', '선택으로']);
  assert.deepEqual(pins(ui), [undefined, undefined, undefined], '모두 필수면 지도에는 표시하지 않는다');
  const [, second] = ui.find('rp-need-mark');
  assert.match(second.props['aria-label'], /장소 2.*필수.*선택/);
  let stopped = false;
  await ui.press(second, { stopPropagation() { stopped = true; } });
  assert.ok(stopped, '주변 음식점을 함께 찾지 않는다');
  assert.deepEqual(marks(ui), ['선택으로', '선택', '선택으로']);
  assert.equal(ui.find('rp-need-shape').length, 1, '선택 장소에만 세모를 그린다');
  assert.match(ui.find('rp-need-mark')[1].props['aria-label'], /장소 2.*선택.*필수/);
  assert.deepEqual(pins(ui), [false, true, false]);
  assert.match(ui.text, /저장된 일정입니다/, '순서가 그대로라 확인한 상태가 남는다');
  await ui.press(ui.find((node) => node.type === 'button' && textOf(node) === '수정하기')[0]);
  assert.deepEqual(ui.log.put[0].body.places.map((day) => day.map((p) => p.optional)), [[false, true], [false]]);
  await ui.press(ui.find('rp-need-mark')[1]);
  assert.deepEqual(marks(ui), ['선택으로', '선택으로', '선택으로']);
});

test('저장한 일정 화면은 선택 장소에만 표시를 보이고 누를 수 없다', async () => {
  for (const [optional, expected] of [[[], []], [['test-place-02'], ['선택']]]) {
    const ui = await openScreen('mapdetail.jsx', { params: { id: 'hash-55' }, api: { get: () => route(optional) }, viteEnv, nested });
    await ui.settle();
    assert.deepEqual(marks(ui), expected);
    assert.ok(ui.find('rp-need-mark').every((node) => node.type !== 'button'));
    assert.deepEqual(pins(ui), optional.length ? [false, true, false] : [undefined, undefined, undefined]);
  }
});
