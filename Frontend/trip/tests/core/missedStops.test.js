// 지금 안에서 빠진 선택 장소: 들르면 늘어나는 시간과 가능 여부를 보이고, 누르면 가장 덜 늘어나는 자리에 넣습니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { removePlan } from '../../src/lib/dayPlans.js';
import { insertStop, keepRemoved, missedStops, planTime } from '../../src/lib/planBuilder.js';
import { forgetTimes } from '../../src/lib/routeTimes.js';
import { savedRoute } from './editorHarness.js';
import { fakeWindow } from './fakeBrowser.js';
import { openScreen } from './screenHarness.js';

const at = (id, lng, more = {}) => ({ id, name: id, lat: 35, lng, stayMin: 30, ...more });
const maybe = (id, lng, more) => at(id, lng, { optional: true, ...more });
const manual = (min, mode = 'TRANSIT') => ({ mode, min, source: 'manual' });
const names = (places) => places.map(({ name }) => name).join('');
const NIGHT = { lodging: at('home', 139) };
const stateOf = (places, info = {}) => ({ itinerary: { day1: [], day2: places, day3: [] }, locks: new Map(),
  dayInfo: { day1: NIGHT, day2: { ...NIGHT, startTime: '09:00', endTime: '12:00', plan: 'A', otherPlans: [], spare: [], ...info } } });
const table = (minutes, usual = 10) => (from, to) => ({ mode: 'TRANSIT', min: minutes[from.name + to.name] ?? usual });
const missed = (state, timeBetween) => missedStops(state, 'day2', 3, timeBetween);

test('빠진 선택 장소마다 가장 덜 늘어나는 자리와 늘어나는 시간을 구하고, 넣은 뒤의 합계와 맞는다', () => {
  const minutes = table({ homea: 10, ab: 40, bhome: 10, homex: 50, xa: 50, ax: 15, xb: 30, bx: 50, xhome: 50 });
  const state = stateOf([at('a', 139.1), at('b', 139.2)], { otherPlans: [{ plan: 'B', places: [at('a', 139.1), maybe('x', 139.3), at('c', 139.3)] }] });
  const [x, ...rest] = missed(state, minutes);
  assert.deepEqual([rest, x.place.name, x.addMin, x.leftMin, x.guessed, x.isKept], [[], 'x', 35, 180 - 120 - 35, false, false], '필수 장소 c는 보이지 않는다');
  const next = insertStop({ ...state, review: null }, 'day2', x.place, 3, minutes);
  assert.equal(names(next.itinerary.day2), 'axb');
  assert.equal(planTime({ ...state, ...next }, 'day2', next.itinerary.day2, 3, minutes).leftMin, x.leftMin);
  assert.deepEqual(names(state.itinerary.day2), 'ab', '원본은 바꾸지 않는다');
  assert.deepEqual(missed({ ...state, ...next }, minutes), []);
});

test('시간이 모자라면 음수로, 시각이 없으면 늘어나는 시간만 알린다', () => {
  const spare = [maybe('x', 139.3, { stayMin: 200 })];
  assert.equal(missed(stateOf([at('a', 139.1)], { spare }), table({}))[0].leftMin, 180 - 50 - 210);
  const [x] = missed(stateOf([at('a', 139.1)], { spare, endTime: null }), table({}));
  assert.deepEqual([x.addMin, x.leftMin, x.isKept], [210, null, true]);
});

test('비어 있는 안과 처음, 마지막 자리에도 넣고, 끊어진 구간의 적은 시간만 버린다', () => {
  const spare = [maybe('x', 139.3)];
  const empty = insertStop(stateOf([], { spare }), 'day2', spare[0], 3, table({}));
  assert.deepEqual([names(empty.itinerary.day2), empty.dayInfo.day2.spare], ['x', []]);
  const state = stateOf([at('a', 139.1, { travel: manual(7) }), at('b', 139.2, { travel: manual(8), returnTravel: manual(9) })], { spare });
  const last = insertStop(state, 'day2', spare[0], 3, table({ bx: 1, xhome: 1 }, 60));
  assert.equal(names(last.itinerary.day2), 'abx');
  assert.deepEqual(last.itinerary.day2.map(({ travel, returnTravel }) => [travel, returnTravel]), [[manual(7), null], [manual(8), null], [null, null]]);
});

test('모르는 구간은 어림했다고 표시하고, 다른 날에 넣은 장소는 보이지 않는다', () => {
  const state = stateOf([at('a', 139.1)], { spare: [maybe('x', 139.3), maybe('y', 139.4)] });
  state.itinerary.day3 = [maybe('y', 139.4)];
  const found = missed(state, () => null);
  assert.deepEqual(found.map(({ place, guessed }) => [place.name, guessed]), [['x', true]]);
});

test('위치를 모르는 장소는 시간 없이 보이고 마지막에 넣는다', () => {
  const lost = maybe('x', null, { lat: null });
  const state = stateOf([at('a', 139.1)], { spare: [lost] });
  const [x] = missed(state, table({}));
  assert.deepEqual([x.addMin, x.leftMin], [null, null]);
  assert.equal(names(insertStop(state, 'day2', x.place, 3, table({})).itinerary.day2), 'ax');
});

test('안에서 뺀 선택 장소는 어느 안에도 없을 때만 남겨 둔다', () => {
  const [a, x, y] = [at('a', 139.1), maybe('x', 139.2, { travel: manual(5) }), maybe('y', 139.3)];
  const state = stateOf([a, x, y], { otherPlans: [{ plan: 'B', places: [y] }] });
  const without = (id) => ({ ...state, itinerary: { ...state.itinerary, day2: state.itinerary.day2.filter((place) => place.id !== id) } });
  const kept = keepRemoved(state, without('x'), 'day2').dayInfo.day2.spare;
  assert.deepEqual(kept.map(({ name, travel, returnTravel }) => [name, travel, returnTravel]), [['x', null, null]]);
  for (const id of ['a', 'y']) { const after = without(id); assert.equal(keepRemoved(state, after, 'day2'), after); }
  const dropped = keepRemoved(state, removePlan(state, 'day2', 'A'), 'day2');
  assert.deepEqual([names(dropped.itinerary.day2), names(dropped.dayInfo.day2.spare)], ['y', 'x']);
});

// ---- 화면 ----
const nested = { TabButton: 'components/TabButton.jsx', DayPlans: 'components/DayPlans.jsx', MissedStops: 'components/MissedStops.jsx',
  ItineraryListOptimized: 'components/ItineraryListOptimized.jsx', MapPage: 'pages/MapPage.jsx', MapDetailPage: 'pages/MapDetailPage.jsx' };
const viteEnv = { VITE_GOOGLE_MAPS_API_KEY: 'test-only' };
const textOf = (node) => (Array.isArray(node) ? node.map(textOf).join('') : typeof node === 'object' ? textOf(node?.props?.children) : typeof node === 'boolean' ? '' : String(node ?? ''));
const cards = (ui) => ui.find('place-card').map((node) => Number(node.props.place.name.replace('장소 ', '')));
const rows = (ui) => ui.find('rp-missed').map(textOf);
const button = (ui, label) => ui.find((node) => node.type === 'button' && label.test(node.props['aria-label'] ?? textOf(node)))[0];
const google = (n, more) => ({ id: 100 + n, googlePlaceId: `test-place-0${n}`, custom: null, optional: false, stayMin: 60, travel: null, returnTravel: null, ...more });
const saved = () => ({ ...savedRoute([[1, 2]]), places: [[google(1), google(2)]],
  days: [{ startTime: '09:00', endTime: '15:00', lodging: null, plan: 'A',
    otherPlans: [{ plan: 'B', places: [google(1), google(2), google(3, { optional: true, stayMin: 600 })] }], spare: [google(4, { optional: true })] }] });
const removeCard = async (ui, nth) => {
  const { place, onDelete } = ui.find('place-card')[nth].props;
  onDelete(place.id);
  ui.refresh();
  await ui.settle();
};
async function openEditor(t, route = saved()) {
  forgetTimes();
  t.after(forgetTimes);
  const asked = [];
  const ui = await openScreen('map.jsx', { params: { routeId: 'hash-55' }, api: { get: () => route, put: () => 55 }, viteEnv, nested,
    window: fakeWindow({ confirm: (text) => { asked.push(text); return true; } }) });
  await ui.settle();
  await ui.press(ui.find((node) => node.type === 'button' && /나의 일정/.test(textOf(node)))[0]);
  return Object.assign(ui, { asked });
}

test('빠진 장소를 누르면 넣고, 경로를 새로 조회하지 않으며, 저장한다', async (t) => {
  const ui = await openEditor(t);
  assert.equal(rows(ui).length, 2);
  assert.match(rows(ui)[0], /장소 3들르면 약 .*초과약 \+\d+시간/);
  assert.match(rows(ui)[1], /장소 4들르면 약 .*남음약 \+1시간/);
  assert.equal(textOf(ui.find('h4')[0]), '더 들를 수 있는 곳', '어림한 구간이 있으면 하루 합계와 다른 시간을 제목에 적지 않는다');
  await ui.press(button(ui, /장소 4.*넣기/));
  assert.deepEqual([...cards(ui)].sort(), [1, 2, 4]);
  assert.equal(rows(ui).length, 1);
  assert.equal(ui.find('directions').length, 0);
  assert.doesNotMatch(ui.text, /확인한 뒤 일정이 바뀌었습니다/);
  await ui.press(ui.find((node) => node.type === 'button' && textOf(node) === '수정하기')[0]);
  const { places, days } = ui.log.put[0].body;
  assert.deepEqual([places[0].length, days[0].spare, days[0].otherPlans[0].places.length], [3, [], 3]);
});

test('이동 시간을 모두 알면 제목에 남는 시간을 적는다', async (t) => {
  const route = saved();
  route.places[0][1].travel = { mode: 'BUS', min: 20, source: 'manual' };
  const ui = await openEditor(t, route);
  assert.equal(textOf(ui.find('h4')[0]), '남는 3시간 40분에 들를 수 있는 곳');
});

test('안에서 뺀 선택 장소는 목록에 남고, 목록에서 지우면 사라진다', async (t) => {
  const ui = await openEditor(t);
  await ui.press(button(ui, /장소 4.*넣기/));
  await removeCard(ui, cards(ui).indexOf(4));
  assert.match(rows(ui)[1], /장소 4/);
  assert.equal(button(ui, /장소 3.*지우기/), undefined, '다른 안에 있는 장소는 그 안에서 뺀다');
  await ui.press(button(ui, /장소 4.*지우기/));
  assert.equal(rows(ui).length, 1);
  await removeCard(ui, 0);
  assert.equal(rows(ui).length, 1, '필수 장소는 남겨 두지 않는다');
});

test('안을 지워도 그 안에만 있던 선택 장소는 남는다', async (t) => {
  const ui = await openEditor(t);
  await ui.press(ui.find('day-plan')[1]);
  await ui.press(ui.find((node) => node.type === 'button' && textOf(node) === '이 플랜 지우기')[0]);
  assert.match(ui.asked[0], /선택 장소는/);
  assert.deepEqual(cards(ui), [1, 2]);
  assert.deepEqual(rows(ui).map((text) => text.match(/장소 \d/)[0]).sort(), ['장소 3', '장소 4']);
});

test('담은 곳을 모두 빼도 남겨 둔 선택 장소를 볼 수 있다', async (t) => {
  const route = saved();
  route.days[0].otherPlans = [];
  const ui = await openEditor(t, route);
  await removeCard(ui, 0);
  await removeCard(ui, 0);
  assert.deepEqual([cards(ui), rows(ui).length], [[], 1]);
  await ui.press(button(ui, /장소 4.*넣기/));
  assert.deepEqual(cards(ui), [4]);
});

test('저장한 일정 화면에서도 들를 수 있는 곳을 보이고 누를 수는 없다', async () => {
  const ui = await openScreen('mapdetail.jsx', { params: { id: 'hash-55' }, api: { get: saved }, viteEnv, nested });
  await ui.settle();
  assert.equal(rows(ui).length, 2);
  assert.equal(button(ui, /넣기|지우기/), undefined);
});
