// 저장한 일정을 다시 열어 고칠 때 이미 정한 날짜와 순서가 저절로 바뀌거나 사라지지 않아야 한다. 실제 버튼을 누른다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lockAssigned, tripEnds } from '../../src/lib/itinerary.js';
import { orderByLodging } from '../../src/lib/lodging.js';
import { buildPlans } from '../../src/lib/planBuilder.js';
import { ids, savedRoute, searched, sentIds } from './editorHarness.js';
import { fakeWindow } from './fakeBrowser.js';
import { addFromMap, httpError, lostConnection, openScreen } from './screenHarness.js';

const nested = {
  TabButton: 'components/TabButton.jsx', ItineraryListNormal: 'components/ItineraryListNormal.jsx',
  ItineraryListOptimized: 'components/ItineraryListOptimized.jsx', DayPlans: 'components/DayPlans.jsx',
  PlanComparison: 'components/PlanComparison.jsx', MapPage: 'pages/MapPage.jsx',
};
const PLAN = [[1, 2], [3], [], [4, 5], [6, 7]];

const labelOf = ({ props }) => [props.children].flat(9).filter((child) => typeof child === 'string').join('').trim();
const button = (ui, label) => ui.find((node) => node.type === 'button' && (label instanceof RegExp ? label : new RegExp(`^${label}$`)).test(labelOf(node)))[0];
const press = (ui, label) => { assert.ok(button(ui, label), `버튼이 있어야 함: ${label}`); return ui.press(button(ui, label)); };
const primary = (ui) => { const found = ui.find('rp-primary'); assert.equal(found.length, 1); return found[0]; };
const menu = (ui) => ui.find('save-dropdown-menu')[0];
const pins = (ui) => ui.find('rp-pin').map((node) => node.props['aria-pressed']);
const numbers = (ui) => ui.find('place-card').map(({ props }) => Number(props.place.name.replace('장소 ', '')));
const OPTIMIZE = /코스로 최적화하기$|^다시 최적화$/;

/** 저장한 일정을 편집 화면에서 연다. optimize는 순서 계산 응답이고, 보낸 본문은 ui.sent에 남는다. */
async function open(t, { days = PLAN, optimize, api = {}, routeId = 'hash-55', ...options } = {}) {
  const sent = [];
  const before = globalThis.fetch;
  globalThis.fetch = async (_, init) => {
    const body = JSON.parse(init.body);
    sent.push(body);
    return { ok: true, status: 200, json: async () => ({ optimized_places: optimize(body) }) };
  };
  t.after(() => { globalThis.fetch = before; });
  const ui = await openScreen('map.jsx', {
    nested, params: { routeId }, viteEnv: { VITE_GOOGLE_MAPS_API_KEY: 'test-only' }, api: { get: () => savedRoute(days), put: () => null, ...api }, ...options,
  });
  ui.sent = sent;
  await ui.settle();
  await press(ui, /^나의 일정/);
  return ui;
}
const remove = async (ui, n) => {
  ui.find('place-card').find(({ props }) => props.place.name === `장소 ${n}`).props.onDelete(100 + n);
  ui.refresh();
  await ui.settle();
};
// 날짜를 무시하고 고루 나누는 응답과, 보낸 날짜는 지키지만 하루의 순서를 뒤집는 응답
const spread = ({ places, days }) => Array.from({ length: days }, (_, i) => places.filter((_, j) => j % days === i));
const reversed = ({ places, days }) => Array.from({ length: days }, (_, i) => places.filter((place) => place.fixed_day === i + 1).reverse());

test('저장한 일정을 고치고 최적화한 뒤 복원하면 고친 일정으로 돌아가 계속 저장할 수 있다', async (t) => {
  const ui = await open(t, { optimize: spread });
  await remove(ui, 3);
  await press(ui, OPTIMIZE);
  await press(ui, '전후 비교');
  await press(ui, '이전 일정으로 복원');
  assert.doesNotMatch(ui.text, /불러오는 중/);
  assert.deepEqual(numbers(ui), [1, 2, 4, 5, 6, 7]);
  assert.equal(primary(ui).props.disabled, false);
  await ui.press(primary(ui));
  assert.deepEqual(sentIds(ui.log.put[0]), ids([[1, 2], [], [], [4, 5], [6, 7]]));
});

test('장소를 지워도 큰 버튼은 저장이고, 최적화는 더 보기를 열어야 보인다', async (t) => {
  const ui = await open(t, { optimize: spread });
  assert.equal(labelOf(primary(ui)), '저장');
  await remove(ui, 2);
  assert.equal(labelOf(primary(ui)), '저장');
  assert.equal(menu(ui).props.hidden, true);
  assert.ok(JSON.stringify(menu(ui)).includes('최적화'), '최적화는 메뉴 안에 있다');
  await press(ui, '더 보기');
  assert.equal(button(ui, '더 보기').props['aria-expanded'], true);
  assert.equal(menu(ui).props.hidden, false);
  await press(ui, '더 보기');
  await ui.press(primary(ui));
  assert.deepEqual(sentIds(ui.log.put[0]), ids([[1], [3], [], [4, 5], [6, 7]]));
  assert.deepEqual(ui.sent, []);
});

test('더 보기 메뉴는 바깥을 누르거나 Esc를 누르면 닫히고, 메뉴 안을 누르면 열려 있다', async (t) => {
  const window = fakeWindow();
  const ui = await open(t, { window });
  const fire = (type, detail) => { window.fire(type, detail); ui.refresh(); return menu(ui).props.hidden; };
  const inside = { closest: () => ({}) }; const outside = { closest: () => null };
  await press(ui, '더 보기');
  assert.equal(fire('pointerdown', { target: inside }), false);
  assert.equal(fire('keydown', { key: 'Tab', target: outside }), false);
  assert.equal(fire('pointerdown', { target: outside }), true);
  await press(ui, '더 보기');
  assert.equal(fire('keydown', { key: 'Escape', target: inside }), true);
  assert.deepEqual(window.listeners.filter(({ type }) => type === 'pointerdown'), []);
});

test('날짜를 정하지 않은 장소가 있으면 메뉴 대신 나누는 버튼이 보이고, 저장도 누를 수 있다', async (t) => {
  const ui = await open(t, { routeId: null, optimize: spread, state: { schedule: { startDate: '2026-12-01', endDate: '2026-12-02', diffDays: 1 } } });
  addFromMap(ui, searched(1));
  ui.refresh();
  assert.deepEqual([labelOf(primary(ui)), primary(ui).props.disabled], ['저장', false]);
  assert.equal(menu(ui), undefined);
  await press(ui, '2일 코스로 최적화하기');
  assert.equal(primary(ui).props.disabled, false);
});

test('저장한 일정을 다시 열면 모든 날짜가 고정돼 있어 최적화해도 다른 날로 옮기지 않는다', async (t) => {
  const ui = await open(t, { optimize: spread });
  assert.deepEqual(pins(ui), Array(7).fill(true));
  await press(ui, OPTIMIZE);
  assert.deepEqual(ui.sent[0].places.map((place) => place.fixed_day), [1, 1, 2, 4, 4, 5, 5]);
  await ui.press(primary(ui));
  assert.deepEqual(sentIds(ui.log.put[0]).map((day) => day.toSorted()), ids(PLAN));
});

test('고정을 모두 풀면 날짜까지 다시 나눈다', async (t) => {
  const ui = await open(t, { optimize: spread });
  await press(ui, '날짜 고정 모두 풀기');
  assert.deepEqual(pins(ui), Array(7).fill(false));
  assert.equal(button(ui, '날짜 고정 모두 풀기'), undefined);
  await press(ui, OPTIMIZE);
  await ui.press(primary(ui));
  assert.deepEqual(sentIds(ui.log.put[0]), ids([[1, 6], [2, 7], [3], [4], [5]]));
});

test('최적화해도 첫날의 첫 장소와 마지막 날의 끝 장소는 자리를 지키고 가운데 날의 순서만 바뀐다', async (t) => {
  const ui = await open(t, { optimize: reversed });
  await press(ui, OPTIMIZE);
  await ui.press(primary(ui));
  assert.deepEqual(sentIds(ui.log.put[0]), ids([[1, 2], [3], [], [5, 4], [6, 7]]));
});

test('다른 플랜으로 바꿔도 저장한 날짜는 고정돼 있다', async (t) => {
  const route = savedRoute([[1], [2]]);
  const day = { startTime: null, endTime: null, plan: 'A', lodging: null, otherPlans: [], spare: [] };
  route.days = [{ ...day, otherPlans: [{ plan: 'B', places: [{ id: 104, googlePlaceId: 'test-place-04', orderIndex: 1 }] }] }, day];
  const ui = await open(t, { api: { get: () => route }, optimize: spread });
  const other = ui.find((node) => node.type === 'button' && node.props['aria-pressed'] === false && /장소 4/.test(JSON.stringify(node)))[0];
  assert.ok(other, '다른 플랜을 고르는 버튼');
  await ui.press(other);
  assert.deepEqual([numbers(ui), pins(ui)], [[4, 2], [true, true]]);
});

const at = (id, lat, more) => ({ id, lat, lng: 139, ...more });

test('처음과 끝을 지킬 장소는 날짜를 고정한 것만이고 하루 일정에는 없다', () => {
  const days = { day1: [at('a', 1), at('b', 2)], day2: [at('c', 3), at('d', 4)] };
  assert.deepEqual(tripEnds(days, 2, lockAssigned(days)), { first: 'a', last: 'd' });
  assert.deepEqual(tripEnds(days, 2, new Map([['b', 'pinned'], ['d', 'pinned']])), { first: null, last: 'd' });
  assert.deepEqual(tripEnds({ day1: days.day1 }, 1, lockAssigned(days)), { first: null, last: null });
  assert.deepEqual([...lockAssigned({ day0: [at('x', 0)], ...days }).keys()], ['a', 'b', 'c', 'd'], '미지정은 고정하지 않는다');
});

test('숙소가 있어도 첫날은 도착한 곳에서 시작하고 마지막 날은 떠나는 곳에서 끝난다', () => {
  const hotel = at('hotel', 10);
  const days = { day1: [at('near', 9), at('far', 5), at('airport', 7)], day2: [at('airport2', 7), at('a', 6), at('b', 9)] };
  const next = orderByLodging(days, { day1: { lodging: hotel } }, 2, { first: 'airport', last: 'airport2' });
  assert.deepEqual(next.day1.map(({ id }) => id), ['airport', 'far', 'near']);
  assert.deepEqual(next.day2.map(({ id }) => id), ['b', 'a', 'airport2']);
  assert.equal(orderByLodging(next, { day1: { lodging: hotel } }, 2, { first: 'airport', last: 'airport2' }), next, '이미 맞으면 그대로 둔다');
});

test('시간에 맞춰 플랜을 짤 때도 마지막 날은 떠나는 곳에서 끝난다', () => {
  const day2 = [at('b', 35.3), at('a', 35.2), at('airport', 35.25)];
  const itinerary = { day1: [], day2 };
  const state = { itinerary, dayInfo: { day2: { startTime: '09:00', endTime: '21:00' } }, locks: lockAssigned(itinerary) };
  const made = buildPlans(state, 'day2', 2, () => null);
  assert.equal(made.state.itinerary.day2.at(-1).id, 'airport');
});

for (const [name, error, message] of [
  ['연결 끊김', () => lostConnection(), /저장됐는지 확인하지 못했습니다/],
  ['서버 오류', () => httpError(500), /^저장하지 못했습니다/],
]) {
  test(`수정이 실패하면 고친 내용이 남아 있음을 알리고 다시 저장할 수 있다: ${name}`, async (t) => {
    let respond = () => { throw error(); };
    const ui = await open(t, { api: { put: () => respond() } });
    await remove(ui, 2);
    await ui.press(primary(ui));
    assert.equal(ui.log.alerts.length, 1);
    assert.match(ui.log.alerts[0], message);
    assert.match(ui.log.alerts[0], /고친 내용은 이 화면에 그대로/);
    assert.match(ui.text, /저장을 마치지 못했어요/);
    assert.equal(labelOf(primary(ui)), '다시 저장');
    respond = () => null;
    await press(ui, '다시 저장');
    assert.deepEqual(sentIds(ui.log.put[1]), ids([[1], [3], [], [4, 5], [6, 7]]));
    assert.deepEqual(ui.log.navigate, ['/mapdetail/hash-55']);
  });
}

test('응답을 못 받은 뒤 다시 저장하다 충돌하면 앞선 저장이 들어갔을 수 있다고 알린다', async (t) => {
  let respond = () => { throw lostConnection(); };
  const ui = await open(t, { api: { put: () => respond() } });
  await ui.press(primary(ui));
  respond = () => { throw httpError(409, { success: false, code: 'ROUTE_EDIT_CONFLICT' }); };
  await press(ui, '다시 저장');
  assert.match(ui.log.alerts.at(-1), /앞서 보낸 저장/);
  assert.match(ui.text, /앞서 보낸 저장/);
  assert.doesNotMatch(ui.text, /저장을 마치지 못했어요/, '안내는 하나만 보인다');
  assert.ok(button(ui, '내 내용으로 덮어쓰기'));
});
