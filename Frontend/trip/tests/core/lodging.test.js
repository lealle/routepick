// 밤마다 숙소: 정하기, 나머지 밤 채우기, 목록과 지도, 순서 고정, 이어진 이동 값 비우기.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { savedRoute, searched } from './editorHarness.js';
import { openScreen } from './screenHarness.js';
import { dropStaleTravel } from '../../src/lib/dayInfo.js';
import { changeLodging, clearNightTravel, dayEnds, lodgingsOf, nightsText } from '../../src/lib/lodging.js';

const walk = { mode: 'WALK', min: 12, source: 'manual' };
const bus = { mode: 'BUS', min: 24, source: 'manual' };
const [H, G] = [searched(7), searched(8)];
const CABIN = { id: 'custom-1', isCustom: true, name: '', lat: 35.1, lng: 138.8, formatted_address: '지도에서 선택된 위치', photos: [] };
const FOUR_DAYS = { schedule: { startDate: '2026-12-28', endDate: '2026-12-31', diffDays: 3 } };

// ---- 값 ----
const state = (nights = {}, itinerary = { day1: [], day2: [], day3: [], day4: [] }) => ({
  itinerary, review: null, dayInfo: Object.fromEntries(Object.entries(nights).map(([day, lodging]) => [day, { lodging }])),
});
const nightsOf = ({ dayInfo }) => [1, 2, 3, 4].map((n) => dayInfo[`day${n}`]?.lodging?.id.slice(-1) ?? '-').join('');

test('처음 정하면 모든 밤을 채우고, 그 뒤에는 고른 밤만 바꾼다', () => {
  let now = changeLodging(state(), 2, H, 4);
  assert.equal(nightsOf(now), '777-', '마지막 날에는 밤이 없다');
  now = changeLodging(now, 1, G, 4);
  assert.equal(nightsOf(now), '877-');
  now = changeLodging(now, 2, null, 4);
  assert.equal(nightsOf(now), '8-7-');
  assert.equal(nightsOf(changeLodging(now, 3, G, 4)), '8-8-', '일부러 비운 밤은 채우지 않는다');
  assert.equal(now.dayInfo.day1.plan, 'A', '빈 날에도 하루의 기본값이 있다');
});

test('하루의 시작은 전날 숙소, 끝은 그날 숙소다. 첫날은 시작이, 마지막 날은 끝이 없다', () => {
  const { dayInfo } = state({ day1: H, day2: G, day3: H });
  assert.deepEqual([1, 2, 3].map((day) => { const { start, end } = dayEnds(dayInfo, day, 3); return [start, end]; }), [[null, H], [H, G], [G, null]]);
});

test('밤을 짧게 적고, 다시 연 직접 찍은 숙소도 같은 곳으로 본다', () => {
  assert.deepEqual([[1], [1, 2, 3], [1, 3, 4]].map(nightsText), ['1일차 밤 숙소', '1~3일차 밤 숙소', '1, 3~4일차 밤 숙소']);
  const saved = (n) => ({ ...CABIN, id: `custom-saved-${n}`, name: '산장' });
  assert.deepEqual(lodgingsOf(state({ day1: saved(1), day2: H, day3: saved(2) }).dayInfo, 4).map(({ nights }) => nights), [[1, 3], [2]]);
});

test('숙소를 바꾸거나 지우면 그 숙소와 이어진 이동만 비운다', () => {
  const place = (id, more) => ({ id, travel: null, returnTravel: null, ...more });
  const itinerary = {
    day1: [place('a', { travel: { ...walk } }), place('b', { travel: { ...walk }, returnTravel: { ...bus } })],
    day2: [place('c', { travel: { ...bus } }), place('d', { travel: { ...walk }, returnTravel: { ...bus } })],
    day3: [place('e', { travel: { ...bus } })],
  };
  const now = state({ day1: H, day2: H }, itinerary);
  now.dayInfo.day1.otherPlans = [{ plan: 'B', places: [place('p', { returnTravel: bus })] }];
  now.dayInfo.day2.otherPlans = [{ plan: 'B', places: [place('q', { travel: bus, returnTravel: bus })] }];
  now.review = { source: 'optimized', itinerary, before: { itinerary: { ...itinerary }, source: 'manual' } };
  for (const next of [G, null]) {
    const after = changeLodging(now, 1, next, 3);
    const seen = (list) => Object.values(list).flat().map(({ travel, returnTravel }) => [travel, returnTravel]);
    const expected = [[walk, null], [walk, null], [null, null], [walk, bus], [bus, null]];
    assert.deepEqual(seen(after.itinerary), expected);
    assert.equal(after.review.itinerary, after.itinerary, '확인한 일정은 확인한 상태로 남는다');
    assert.deepEqual(seen(after.review.before.itinerary), expected, '복원해도 옛 숙소의 이동은 돌아오지 않는다');
    assert.equal(after.dayInfo.day1.otherPlans[0].places[0].returnTravel, null);
    assert.deepEqual([after.dayInfo.day2.otherPlans[0].places[0].travel, after.dayInfo.day2.otherPlans[0].places[0].returnTravel], [null, bus]);
    assert.equal(dropStaleTravel(itinerary, after.itinerary), after.itinerary);
  }
  assert.deepEqual(itinerary.day2[0].travel, bus, '원본은 그대로다');
  assert.equal(changeLodging(now, 1, { ...H }, 3).itinerary, itinerary, '같은 숙소를 다시 고르면 이동을 지우지 않는다');
  assert.equal(clearNightTravel(itinerary, []), itinerary);
});

// ---- 화면 ----
const nested = {
  RouteLegend: 'components/RouteLegend.jsx', TabButton: 'components/TabButton.jsx', TripInfoForm: 'components/TripInfoForm.jsx',
  LodgingStop: 'components/LodgingStop.jsx', LodgingLayer: 'components/LodgingLayer.jsx', LodgingAction: 'components/LodgingAction.jsx',
  ItineraryListOptimized: 'components/ItineraryListOptimized.jsx', PlaceInfo: 'components/PlaceInfo.jsx',
};
const modules = { 'react-google-maps': { Map: 'map', Marker: 'marker', APIProvider: 'google-provider', useMap: () => null, useMapsLibrary: () => null } };
const document = { addEventListener() {}, removeEventListener() {} };
const viteEnv = { VITE_GOOGLE_MAPS_API_KEY: 'test-only' };

async function open(t, { optimize, ...options } = {}) {
  const before = globalThis.fetch;
  globalThis.fetch = async (_, init) => ({ ok: true, status: 200, json: async () => optimize(JSON.parse(init.body)) });
  t.after(() => { globalThis.fetch = before; });
  const ui = await openScreen('map.jsx', { state: options.routeId ? null : FOUR_DAYS, params: { routeId: options.routeId }, viteEnv, modules, document,
    nested: { ...nested, MapPage: 'pages/MapPage.jsx' }, ...options });
  await ui.settle();
  return ui;
}
const textOf = (node) => (Array.isArray(node) ? node.map(textOf).join('') : typeof node === 'object' ? textOf(node?.props?.children) : typeof node === 'boolean' ? '' : String(node ?? ''));
const buttons = (ui, label) => ui.find((node) => node.type === 'button' && (label instanceof RegExp ? label.test(textOf(node)) : textOf(node) === label));
const press = (ui, label, i = 0) => { assert.ok(buttons(ui, label)[i], `버튼이 있어야 함: ${label}`); return ui.press(buttons(ui, label)[i]); };
const click = async (ui, place) => { ui.find('map-click')[0].props.onPlaceSelect(place); ui.refresh(); await ui.settle(); };
const pins = (ui, kind) => ui.find('map-pin').filter(({ props }) => props.kind === kind);
/** 날짜마다 [출발 숙소, 돌아갈 숙소] 줄의 글자. */
const rows = (ui) => ui.find('day-box').map((box) => {
  const found = [];
  const walkTree = (node) => {
    if (Array.isArray(node)) node.forEach(walkTree);
    else if (typeof node?.type === 'function') walkTree(node.type(node.props));
    else if (String(node?.props?.className).split(' ').includes('rp-lodging')) found.push(textOf(node).replace('×', ''));
    else if (node?.props) walkTree(node.props.children);
  };
  walkTree(box);
  return found;
});
const status = (ui) => textOf(ui.find('rp-info-actions')[0].props.children[0]);

test('안을 바꿨다 돌아와 일정 객체가 달라도, 목록이 같으면 확인한 상태로 남는다', () => {
  const day1 = [{ ...searched(1), returnTravel: bus }];
  const itinerary = { day1, day2: [], day3: [], day4: [] };
  const now = { ...state({ day1: H }, itinerary), review: { source: 'optimized', itinerary: { ...itinerary } } };
  const after = changeLodging(now, 1, G, 4);
  assert.equal(after.itinerary.day1[0].returnTravel, null);
  assert.equal(after.review.itinerary, after.itinerary);
});

test('정보 창에서 정한 숙소가 모든 밤에 들어가고, 목록 양 끝과 지도에 번호 없이 보이고, 저장된다', async (t) => {
  const ui = await open(t, { api: { post: () => 55 } });
  await ui.press(ui.find('rp-day')[0]);
  await click(ui, searched(1));
  await press(ui, '담기');
  await click(ui, H);
  assert.equal(status(ui), '');
  await press(ui, '숙소로 정하기');
  assert.equal(status(ui), '1~3일차 밤 숙소');
  await press(ui, '담기'); // 숙소도 방문 장소로 담을 수 있다
  assert.deepEqual(ui.log.alerts, []);
  await press(ui, /나의 일정/);
  assert.match(ui.text, /나의 일정 \( 2 \)/);
  assert.deepEqual(rows(ui), [['돌아갈 숙소장소 7'], ['출발 숙소장소 7', '돌아갈 숙소장소 7'], ['출발 숙소장소 7', '돌아갈 숙소장소 7'], ['출발 숙소장소 7']]);
  assert.equal(pins(ui, 'lodging').length, 1, '같은 숙소의 핀은 하나다');
  assert.deepEqual([pins(ui, 'lodging')[0].props.day, pins(ui, 'lodging')[0].props.order], [undefined, undefined]);

  await press(ui, '저장');
  const { places, days } = ui.log.post[0].body;
  assert.deepEqual(places.map((day) => day.map(({ placeId }) => placeId)), [[searched(1).id, H.id], [], [], []]);
  assert.deepEqual(days.map(({ lodging }) => lodging), [...Array(3).fill({ placeId: H.id, custom: null }), null]);
});

test('여러 밤을 정한 뒤에는 묵을 밤을 골라 바꾸고 뺀다', async (t) => {
  const ui = await open(t);
  await click(ui, H);
  await press(ui, '숙소로 정하기');
  await click(ui, G);
  await press(ui, '숙소로 정하기');
  const nights = () => buttons(ui, /일차 밤$/).map((node) => [textOf(node), node.props['aria-pressed']]);
  assert.deepEqual(nights(), [['1일차 밤', false], ['2일차 밤', false], ['3일차 밤', false]], '누르기 전에는 바뀌지 않는다');
  await press(ui, '2일차 밤');
  assert.equal(status(ui), '2일차 밤 숙소');
  assert.deepEqual(nights()[1], ['✓ 2일차 밤', true], '색만으로 구분하지 않는다');
  await ui.press(pins(ui, 'lodging')[0]);
  assert.equal(status(ui), '1, 3일차 밤 숙소', '숙소 핀을 누르면 몇째 밤인지 보인다');
  await ui.press(pins(ui, 'lodging')[1]);
  if (!buttons(ui, '✓ 2일차 밤').length) await press(ui, '묵는 밤 바꾸기'); // 하네스는 닫은 단추의 상태를 기억한다
  await press(ui, '✓ 2일차 밤');
  assert.equal(status(ui), '');
  assert.equal(pins(ui, 'lodging').length, 1);
});

test('직접 고른 위치는 적은 이름으로 숙소가 되고, 정보를 모르는 동안에는 누를 수 없다', async (t) => {
  const ui = await open(t);
  await click(ui, { id: 'poi', isPOI: true });
  assert.equal(buttons(ui, '숙소로 정하기')[0].props.disabled, true);
  await click(ui, CABIN);
  assert.equal(ui.find('marker').length, 1);
  ui.find('rp-info-input')[0].props.onChange({ target: { value: '산장' } });
  ui.refresh();
  await press(ui, '숙소로 정하기');
  assert.equal(ui.find('marker').length, 0, '집 핀으로 바뀐다');
  assert.equal(pins(ui, 'lodging')[0].props.place.name, '산장');
  assert.equal(textOf(ui.find('h2')[0]), '산장');
});

test('날짜 제목 옆에서 밤을 고르면 검색에서 그 밤의 숙소를 정하고 일정으로 돌아온다', async (t) => {
  const ui = await open(t, { state: { ...FOUR_DAYS, placeToAdd: G }, window: { history: { replaceState() {} } } });
  await click(ui, searched(1));
  await press(ui, '담기');
  await click(ui, H);
  await press(ui, '숙소로 정하기');
  await press(ui, /나의 일정/);
  assert.equal(ui.find('rp-lodging-set').length, 3, '마지막 날에는 없다');
  let stopped = false;
  await ui.press(ui.find('rp-lodging-set')[1], { stopPropagation() { stopped = true; } });
  assert.ok(stopped, '제목 줄의 주변 음식점 찾기가 함께 눌리지 않는다');
  assert.match(ui.text, /2 일차 밤 숙소를 고르세요/);
  await ui.press(ui.find('place-card').flatMap((card) => card.props.children).find((node) => textOf(node) === '숙소로 정하기'));
  assert.deepEqual(rows(ui).map((list) => list.at(-1)), ['돌아갈 숙소장소 7', '돌아갈 숙소장소 8', '돌아갈 숙소장소 7', '출발 숙소장소 7']);
  await ui.press(ui.find('rp-lodging-remove')[1]);
  assert.deepEqual(rows(ui)[2], ['돌아갈 숙소장소 7']);
  assert.match(ui.text, /나의 일정 \( 1 \)/);
});

/** 저장된 3일 일정. 이틀 밤 모두 장소 7에서 묵고, 장소마다 이동 값이 있습니다. */
function saved() {
  const route = savedRoute([[1, 2], [3, 4], [5]]);
  route.places.forEach((day) => day.forEach((place, i) => { place.travel = walk; if (i === day.length - 1) place.returnTravel = bus; }));
  route.places[2][0].returnTravel = null;
  const lodging = { googlePlaceId: 'test-place-07', custom: null };
  route.days = [lodging, lodging, null].map((spot) => ({ startTime: null, endTime: null, lodging: spot, plan: 'A', otherPlans: [], spare: [] }));
  return JSON.parse(JSON.stringify(route)); // 응답처럼 이동 값이 저마다 다른 객체다
}

test('저장된 일정의 숙소를 바꾸면 이어진 이동을 비워 저장하고, 확인한 상태는 남는다', async (t) => {
  const ui = await open(t, { routeId: 'hash-55', api: { get: saved, put: () => 55 } });
  await click(ui, G);
  await press(ui, '숙소로 정하기');
  await press(ui, '1일차 밤');
  await press(ui, /나의 일정/);
  await press(ui, '저장');
  const { places, days } = ui.log.put[0].body;
  assert.deepEqual(days.map(({ lodging }) => lodging?.placeId ?? null), ['test-place-08', 'test-place-07', null]);
  assert.deepEqual(places.map((day) => day.map(({ travel, returnTravel }) => [travel?.min ?? null, returnTravel?.min ?? null])),
    [[[12, null], [12, null]], [[null, null], [12, 24]], [[12, null]]]);
});

test('기간을 줄이면 마지막 날의 숙소를 숨기고 보내지 않으며, 다시 늘리면 돌아온다', async (t) => {
  const route = saved();
  route.places[2] = [];
  const ui = await open(t, { routeId: 'hash-55', api: { get: () => route, put: () => 55 } });
  await press(ui, /나의 일정/);
  const resize = async (endDate) => {
    await press(ui, '제목·날짜 수정');
    ui.nodes.find((node) => node.props.name === 'endDate').props.onChange({ target: { name: 'endDate', value: endDate } });
    ui.refresh();
    ui.find('rp-trip-form')[0].props.onSubmit({ preventDefault() {} });
    ui.refresh();
    await ui.settle();
  };
  await resize('2026-12-02');
  assert.deepEqual(rows(ui), [['돌아갈 숙소장소 7'], ['출발 숙소장소 7']]);
  await press(ui, '저장');
  const [{ body }] = ui.log.put;
  assert.deepEqual(body.days.map(({ lodging }) => lodging?.placeId ?? null), ['test-place-07', null]);
  assert.equal(body.places[1].at(-1).returnTravel, null, '없는 숙소로 가는 이동은 보내지 않는다');
  await resize('2026-12-03');
  assert.deepEqual(rows(ui), [['돌아갈 숙소장소 7'], ['출발 숙소장소 7', '돌아갈 숙소장소 7'], ['출발 숙소장소 7']]);
});

test('최적화하면 숙소가 있는 날은 숙소를 시작과 끝으로 정하고, 없는 날은 받은 순서를 따른다', async (t) => {
  const swap = ({ places }) => ({ optimized_places: [[places[1], places[0], places[2]], [places[4], places[3]], [places[6], places[5], places[7]]] });
  const route = savedRoute([[1, 2, 3], [4, 5], [6, 8, 9]]);
  const ui = await open(t, { routeId: 'hash-55', optimize: swap, api: { get: () => route } });
  await click(ui, searched(7));
  await press(ui, '숙소로 정하기'); // 첫 밤과 둘째 밤
  await press(ui, '묵는 밤 바꾸기');
  await press(ui, '✓ 1일차 밤');
  await press(ui, /나의 일정/);
  await press(ui, '날짜 고정 모두 풀기'); // 저장한 일정은 첫날의 첫 장소와 마지막 날의 끝 장소를 지킨다
  await press(ui, '다시 최적화');
  const order = ui.find('place-card').map((node) => Number(node.props.place.name.slice(3)));
  assert.deepEqual(order.slice(0, 3), [2, 1, 3], '숙소가 없는 날은 받은 순서 그대로다');
  assert.deepEqual(order.slice(3, 5), [4, 5], '7에 가까운 5로 끝난다');
  assert.deepEqual(order.slice(5), [6, 8, 9], '7에서 가까운 6부터 간다');
});

test('숙소가 있는 날을 최적화해도 직접 찍은 장소, 머무는 시간, 필수·선택, 숙소가 남고 앞 장소가 달라진 이동만 비운다', async (t) => {
  const route = saved();
  const view = { name: '전망 좋은 곳', lat: 35.1, lng: 138.8 };
  const travel = (min) => ({ mode: 'BUS', min, source: 'manual' });
  const google = (n, more) => ({ id: 100 + n, googlePlaceId: `test-place-0${n}`, custom: null, optional: false, stayMin: null, ...more });
  route.places = [
    [google(1, { stayMin: 60, travel: travel(1) }), { id: null, googlePlaceId: null, custom: view, stayMin: 30, optional: true, travel: travel(2) },
      google(2, { stayMin: 0, optional: true, travel: travel(3) }), google(3, { travel: travel(4), returnTravel: travel(5) })],
    [google(4, { stayMin: 45, travel: travel(6), returnTravel: travel(7) })], [google(5, { travel: travel(8) })],
  ];
  // 서버는 숙소를 모른 채 거꾸로 답한다. 화면은 숙소(장소 7)에서 가까운 3으로 끝낸다.
  const ui = await open(t, { routeId: 'hash-55', api: { get: () => route, put: () => 55 },
    optimize: ({ places }) => ({ optimized_places: [places.slice(0, 4).reverse(), [places[4]], [places[5]]] }) });
  await press(ui, /나의 일정/);
  await press(ui, '날짜 고정 모두 풀기'); // 저장한 일정은 첫날의 첫 장소와 마지막 날의 끝 장소를 지킨다
  await press(ui, '다시 최적화');
  await press(ui, '저장');
  const { places, days } = ui.log.put[0].body;
  assert.deepEqual(places.map((day) => day.map((p) => [p.placeId ?? p.custom, p.stayMin, p.optional, p.travel?.min ?? null, p.returnTravel?.min ?? null])), [
    [[view, 30, true, null, null], ['test-place-01', 60, false, null, null], ['test-place-02', 0, true, null, null], ['test-place-03', null, false, 4, 5]],
    [['test-place-04', 45, false, 6, 7]], [['test-place-05', null, false, 8, null]],
  ]);
  assert.deepEqual(days.map(({ lodging }) => lodging?.placeId ?? null), ['test-place-07', 'test-place-07', null]);
});

test('최적화를 기다리는 동안 정한 숙소도 순서에 쓴다', async (t) => {
  const { promise, resolve } = Promise.withResolvers();
  const ui = await open(t, { routeId: 'hash-55', api: { get: () => savedRoute([[], [6, 5]]) },
    optimize: ({ places }) => promise.then(() => ({ optimized_places: [[], places] })) });
  await click(ui, searched(4));
  await press(ui, /나의 일정/);
  await press(ui, '날짜 고정 모두 풀기'); // 저장한 일정은 첫날의 첫 장소와 마지막 날의 끝 장소를 지킨다
  await press(ui, '다시 최적화');
  await press(ui, '숙소로 정하기');
  resolve();
  await ui.settle();
  assert.deepEqual(ui.find('place-card').map((node) => node.props.place.name), ['장소 5', '장소 6']);
});

test('경로는 숙소에서 시작해 숙소로 끝나고, 있던 구간은 다시 조회하지 않는다', async (t) => {
  const route = savedRoute([[1, 2], [], [3]]);
  const ui = await open(t, { routeId: 'hash-55', api: { get: () => route } });
  await press(ui, /나의 일정/);
  const lines = () => ui.find('directions').map(({ props }) => [props.origin, props.destination].map(({ lat }) => Math.round((lat - 37) * 100)).join('-')).sort();
  assert.deepEqual(lines(), ['1-2']);
  const { color, key } = ui.find('directions')[0].props;
  await click(ui, H);
  await press(ui, '숙소로 정하기');
  assert.deepEqual(lines(), ['1-2', '2-7', '7-3'], '갈 곳이 없는 날은 조회하지 않는다');
  assert.equal(ui.find('directions').find(({ props }) => props.destination.lat === H.lat).props.color, color);
  assert.ok(ui.find('directions').some(({ props }) => props.key === key && props.destination.lat === searched(2).lat));
});

test('저장한 일정 화면에도 숙소가 읽기 전용으로 보인다', async () => {
  const ui = await openScreen('mapdetail.jsx', { params: { id: 'hash-55' }, api: { get: saved }, viteEnv, modules,
    nested: { ...nested, MapDetailPage: 'pages/MapDetailPage.jsx' } });
  await ui.settle();
  assert.deepEqual(rows(ui), [['돌아갈 숙소장소 7지도'], ['출발 숙소장소 7지도', '돌아갈 숙소장소 7지도'], ['출발 숙소장소 7지도']], '숙소마다 지도 링크가 붙는다');
  assert.equal(pins(ui, 'lodging').length, 1);
  assert.equal(ui.find('directions').length, 6, '장소 사이 2구간과 숙소를 오가는 4구간');
  assert.equal(ui.find('rp-lodging-set').length + ui.find('rp-lodging-remove').length, 0);
});
