// 정보 창의 '근처 다른 곳': 편집 화면과 정보 창의 실제 코드를 눌러 봅니다. Google만 가짜입니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searched } from './editorHarness.js';
import { openScreen } from './screenHarness.js';

const nested = { TabButton: 'components/TabButton.jsx', NearbyAlternatives: 'components/NearbyAlternatives.jsx', LodgingAction: 'components/LodgingAction.jsx',
  PlaceInfo: 'components/PlaceInfo.jsx', MapPage: 'pages/MapPage.jsx' };
// 1일차는 12/31 (목), 2일차는 1/1 (금)
const state = { schedule: { startDate: '2026-12-31', endDate: '2027-01-01', diffDays: 1 } };
const point = (day, hour) => ({ day, hour, minute: 0 });
const friday = [{ open: point(5, 10), close: point(5, 20) }];
let spot = 40; // 검사마다 다른 자리에서 찾는다. 받은 결과는 화면을 다시 열어도 남기 때문이다

async function open(t, { reply } = {}) {
  const calls = [];
  const lat = ++spot;
  const answer = (id, more) => ({ id: `${id}-${lat}`, displayName: id, location: { lat: () => lat, lng: () => 127 }, rating: 4.4,
    userRatingCount: 1234, photos: [], types: [], ...more });
  const lib = { Place: class {
    constructor({ id }) { this.id = id; }
    async fetchFields() { calls.push(['details', this.id]); Object.assign(this, answer('x'), { id: this.id }); }
    static async searchNearby({ includedTypes: [type], locationRestriction }) {
      calls.push([type, locationRestriction.radius]);
      return { places: (await (reply ?? ((kind) => (kind === 'restaurant'
        ? [answer('식당', { regularOpeningHours: { periods: [{ open: point(4, 11), close: point(4, 21) }] } }), answer('금요일만', { regularOpeningHours: { periods: friday } })] : [answer('공원')])))(type)) };
    }
  } };
  const ui = await openScreen('map.jsx', { nested, state, viteEnv: { VITE_GOOGLE_MAPS_API_KEY: 'test-only' },
    document: { addEventListener() {}, removeEventListener() {} },
    modules: { 'react-google-maps': { Map: 'map', Marker: 'marker', APIProvider: 'google-provider', useMap: () => null, useMapsLibrary: () => lib } } });
  t.after(ui.close);
  const place = (n) => ({ ...searched(n), id: `plan-${lat}-${n}`, lat, lng: 127 + n });
  const show = async (item) => { ui.find('map-click')[0].props.onPlaceSelect(item); ui.refresh(); await ui.settle(); };
  await ui.press(ui.find('rp-day')[0]);
  for (const n of [1, 2]) { await show(place(n)); await press(ui, '담기'); }
  await ui.press(button(ui, /나의 일정/));
  calls.length = 0;
  return { ui, calls, place, show, answer };
}
const labelOf = (node) => {
  const text = (child) => (Array.isArray(child) ? child.map(text).join('') : typeof child === 'object' ? text(child?.props?.children) : child ?? '');
  return String(text(node.props.children)).trim();
};
const button = (ui, label) => ui.find((node) => node.type === 'button'
  && [labelOf(node), node.props['aria-label']].some((name) => (label instanceof RegExp ? label.test(name) : name === label)))[0];
const press = async (ui, label) => { assert.ok(button(ui, label), `버튼이 있어야 함: ${label}`); await ui.press(button(ui, label)); };
const pins = (ui, kind) => ui.find('map-pin').filter((pin) => pin.props.kind === kind);
const names = (ui, kind) => pins(ui, kind).map((pin) => pin.props.place.name);

test('누를 때만 관광지와 음식점을 한 번씩 찾고, 쉬는 곳을 뺀 결과와 핀을 보인다', async (t) => {
  const { ui, calls } = await open(t);
  await ui.press(pins(ui, 'stop')[0]);
  assert.deepEqual(calls.filter(([kind]) => kind !== 'details'), []);
  await press(ui, '근처 다른 곳');
  assert.deepEqual(calls.filter(([kind]) => kind !== 'details'), [['tourist_attraction', 700], ['restaurant', 700]]);
  assert.deepEqual(names(ui, 'nearby').sort(), ['공원', '식당']);
  assert.match(ui.text, /평소 영업시간 기준/);
  assert.match(ui.text, /리뷰 1,234개/);

  const sent = calls.length;
  await press(ui, '근처 다른 곳');
  assert.deepEqual(names(ui, 'nearby'), []);
  await press(ui, '근처 다른 곳');
  assert.equal(names(ui, 'nearby').length, 2);
  assert.equal(calls.length, sent, '다시 눌러도 새로 묻지 않는다');
});

test('핀이나 이름을 누르면 정보를 보고 그 자리에 바꿔 넣고, 바로 되돌린다', async (t) => {
  const { ui, calls } = await open(t);
  await ui.press(pins(ui, 'stop')[0]);
  await press(ui, '근처 다른 곳');
  const sent = calls.length;
  await ui.press(pins(ui, 'nearby').find((pin) => pin.props.place.name === '공원'));
  assert.equal(names(ui, 'nearby').length, 2, '후보를 보는 동안에도 핀이 남는다');
  await press(ui, '다른 후보 보기');
  await press(ui, /^공원 정보 보기/);
  await press(ui, '‘장소 1’ 대신 넣기');
  assert.deepEqual(names(ui, 'stop'), ['공원', '장소 2']);
  assert.deepEqual(names(ui, 'nearby'), []);
  assert.match(ui.text, /1일차 1번째/);
  await press(ui, '되돌리기');
  assert.deepEqual(names(ui, 'stop'), ['장소 1', '장소 2']);
  assert.equal(button(ui, '되돌리기'), undefined);
  assert.equal(calls.length, sent, '이미 받은 정보로 끝난다');
});

test('다른 날을 담을 날짜로 골라 두어도 후보의 영업시간은 바꿔 넣을 날로 보인다', async (t) => {
  const { ui } = await open(t);
  await ui.press(ui.find('rp-day')[1]);
  await ui.press(pins(ui, 'stop')[0]);
  await press(ui, '근처 다른 곳');
  assert.match(ui.text, /11:00~21:00/);
  await press(ui, /^식당 정보 보기/);
  assert.match(ui.text, /12\/31 \(목\) 11:00~21:00/);
});

test('목록에서 바로 바꿀 수 있고, 창을 닫았다 열어도 되돌릴 수 있다', async (t) => {
  const { ui } = await open(t);
  await ui.press(pins(ui, 'stop')[1]);
  await press(ui, '근처 다른 곳');
  await press(ui, /^식당 바꿔 넣기/);
  assert.deepEqual(names(ui, 'stop'), ['장소 1', '식당']);
  await press(ui, '정보 닫기');
  await ui.press(pins(ui, 'stop')[0]);
  assert.equal(button(ui, '되돌리기'), undefined, '다른 장소에는 없다');
  await ui.press(pins(ui, 'stop')[1]);
  await press(ui, '되돌리기');
  assert.deepEqual(names(ui, 'stop'), ['장소 1', '장소 2']);
});

test('일정에 없는 장소에는 단추가 없고, 다른 장소를 열거나 창을 닫으면 결과 핀이 사라진다', async (t) => {
  const { ui, show, place } = await open(t);
  await ui.press(pins(ui, 'stop')[0]);
  await press(ui, '근처 다른 곳');
  await show(place(7));
  assert.equal(button(ui, '근처 다른 곳'), undefined);
  assert.deepEqual(names(ui, 'nearby'), []);
  await ui.press(pins(ui, 'stop')[0]);
  assert.equal(names(ui, 'nearby').length, 2);
  await press(ui, '정보 닫기');
  assert.deepEqual(names(ui, 'nearby'), []);
});

test('결과가 없으면 알리기만 하고, 실패하면 다시 시도할 수 있다', async (t) => {
  const none = await open(t, { reply: () => [] });
  await none.ui.press(pins(none.ui, 'stop')[0]);
  await press(none.ui, '근처 다른 곳');
  assert.match(none.ui.text, /근처에서 찾지 못했어요/);
  assert.equal(none.calls.filter(([kind]) => kind !== 'details').length, 2, '반경을 넓혀 다시 묻지 않는다');

  let broken = true;
  const failed = await open(t, { reply: () => { if (broken) throw new Error(); return []; } });
  await failed.ui.press(pins(failed.ui, 'stop')[0]);
  await press(failed.ui, '근처 다른 곳');
  assert.doesNotMatch(failed.ui.text, /근처에서 찾지 못했어요/);
  broken = false;
  await press(failed.ui, '다시 찾기');
  assert.match(failed.ui.text, /근처에서 찾지 못했어요/);
});

test('찾는 동안 창을 닫으면 늦게 온 결과가 다시 나타나지 않는다', async (t) => {
  const wait = Promise.withResolvers();
  const { ui, answer } = await open(t, { reply: () => wait.promise });
  await ui.press(pins(ui, 'stop')[0]);
  await press(ui, '근처 다른 곳');
  assert.match(ui.text, /찾는 중/);
  await press(ui, '정보 닫기');
  wait.resolve([answer('공원')]);
  await ui.settle();
  await ui.press(pins(ui, 'stop')[0]);
  assert.deepEqual(names(ui, 'nearby'), []);
});

test('주변 맛집 핀은 접힌 목록을 열고 해당 카드를 강조한다', async (t) => {
  const { ui } = await open(t);
  await ui.press(pins(ui, 'stop')[0]);
  await press(ui, '주변 맛집');
  ui.find('food-search')[0].props.onResults([{ ...searched(8), type: 'restaurant' }]);
  ui.refresh();
  await ui.press(ui.find('sidebar-toggle-btn')[0]);
  await ui.press(pins(ui, 'nearby')[0]);
  assert.equal(ui.find('rp-info').length, 0);
  assert.equal(ui.find('sidebar-container')[0].props.inert, false);
  assert.deepEqual(ui.find('food-panel')[0].props.selection, { id: searched(8).id, fromPin: true });
});

test('바꿔 넣은 뒤 숙소를 정하면 예전 숙소의 이동 시간이 살아나지 않게 되돌리기를 거둔다', async (t) => {
  const { ui } = await open(t);
  await ui.press(pins(ui, 'stop')[0]);
  await press(ui, '근처 다른 곳');
  await press(ui, '공원 바꿔 넣기');
  assert.ok(button(ui, '되돌리기'));
  await press(ui, '숙소로 정하기');
  assert.equal(button(ui, '되돌리기'), undefined);
  assert.equal(names(ui, 'stop')[0], '공원');
});
