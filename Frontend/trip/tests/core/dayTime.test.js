// 이동 시간, 머무는 시간, 하루 합계: 계산, 직접 입력, 저장, 받은 도보 시간 다시 쓰기.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { savedRoute, searched } from './editorHarness.js';
import { openScreen } from './screenHarness.js';
import { clockText, dayTime, durationText, setDayTime, setPlaceTime, usualStay } from '../../src/lib/dayTime.js';
import { forgetTimes, rememberTime, subscribe, timeBetween } from '../../src/lib/routeTimes.js';

beforeEach(forgetTimes);

const manual = (mode, min) => ({ mode, min, source: 'manual' });
const at = (id, km, more) => ({ id, name: id, lat: 35, lng: 139 + km / 91, ...more }); // 북위 35도에서 경도 1도는 약 91km
const HOTEL = at('hotel', 0);

// ---- 계산 ----
test('14:00에 도착해 18:00에 떠나고 이동 95분, 머무는 시간 105분이면 40분 남는다', () => {
  const places = [at('a', 3, { stayMin: 60, travel: manual('BUS', 24) }), at('b', 6, { stayMin: 45, travel: manual('TRANSIT', 40), returnTravel: manual('WALK', 31) })];
  const day = dayTime({ places, start: HOTEL, end: HOTEL, startTime: '14:00', endTime: '18:00' });
  assert.deepEqual([day.travelMin, day.stayMin, day.totalMin, day.missing, day.leftMin], [95, 105, 200, 0, 40]);
  assert.deepEqual(day.stops.map(({ arrive, leave }) => [clockText(arrive), clockText(leave)]), [['14:24', '15:24'], ['16:04', '16:49']]);
  assert.equal(clockText(day.finish), '17:20');
  assert.deepEqual(day.stops.map(({ rest }) => rest), [{ min: 176, missing: 0 }, { min: 76, missing: 0 }], '그곳에 머무는 시간부터 하루가 끝날 때까지');
  assert.equal(dayTime({ places, start: HOTEL, end: HOTEL, startTime: '14:00', endTime: '17:00' }).leftMin, -20);
});

test('적지 않은 구간은 채우지 않고 세기만 하며, 그 뒤의 도착 시각은 모른다', () => {
  const places = [at('a', 0, { stayMin: 30 }), at('b', 1, { stayMin: 30 }), at('c', 9, { stayMin: 30, travel: manual('BUS', 10) })];
  const day = dayTime({ places, start: null, end: null, startTime: '09:00', endTime: '12:00' });
  assert.deepEqual([day.travelMin, day.missing, day.leftMin, day.finish], [10, 1, 80, null]);
  assert.deepEqual(day.stops.map(({ arrive }) => clockText(arrive)), ['09:00', null, null]);
  assert.deepEqual(day.stops.map(({ rest }) => rest.missing), [1, 0, 0]);
  assert.deepEqual([day.stops[0].leg, day.stops[1].leg.min, day.stops[1].leg.source], [null, null, null]);
});

test('숙소가 없는 쪽의 이동은 값이 남아 있어도 합계에 넣지 않는다', () => {
  const places = [at('a', 3, { stayMin: 60, travel: manual('BUS', 24), returnTravel: manual('BUS', 30) })];
  const sums = (start, end) => { const day = dayTime({ places, start, end }); return [day.travelMin, day.missing, Boolean(day.stops[0].leg), Boolean(day.back)]; };
  assert.deepEqual(sums(null, null), [0, 0, false, false]);
  assert.deepEqual(sums(HOTEL, null), [24, 0, true, false]);
  assert.deepEqual(sums(null, HOTEL), [30, 0, false, true]);
  const empty = dayTime({ places: [], start: HOTEL, end: HOTEL });
  assert.deepEqual([empty.stops, empty.back, empty.totalMin, empty.missing, empty.leftMin], [[], null, 0, 0, null]);
});

test('걸어서 20분 안이면 도보, 넘으면 전철이 기본이고 긴 도보 시간을 전철 시간으로 쓰지 않는다', () => {
  const leg = (km, travel, found) => {
    const { mode, min, source } = dayTime({ places: [at('a', 0), at('b', km, { travel })] }, () => found ?? null).stops[1].leg;
    return [mode, min, source];
  };
  const walk = (min) => ({ mode: 'WALK', min });
  assert.deepEqual(leg(1), ['WALK', null, null]);
  assert.deepEqual(leg(2), ['TRANSIT', null, null]);
  assert.deepEqual(leg(1, null, walk(20)), ['WALK', 20, 'auto']);
  assert.deepEqual(leg(1, null, walk(21)), ['TRANSIT', null, null]);
  assert.deepEqual(leg(1, { mode: 'WALK', min: null, source: null }, walk(21)), ['WALK', 21, 'auto'], '도보를 직접 고르면 받은 도보 시간을 쓴다');
  assert.deepEqual(leg(1, { mode: 'BUS', min: null, source: null }, walk(12)), ['BUS', null, null]);
  assert.deepEqual(leg(9, null, { mode: 'TRANSIT', min: 34 }), ['TRANSIT', 34, 'auto'], '한국에서 받은 대중교통 시간');
  assert.deepEqual(leg(1, manual('WALK', 0), walk(12)), ['WALK', 0, 'manual'], '직접 적은 값이 먼저다');
  assert.deepEqual(leg(9, { mode: 'TRANSIT', min: 59, source: 'transitous' }), ['TRANSIT', 59, 'auto']);
  assert.deepEqual(leg(0), ['WALK', 0, 'auto'], '같은 자리면 이동이 없다');
  assert.equal(dayTime({ places: [at('a', 0), { id: 'x', lat: null, lng: null }] }).missing, 1, '위치를 몰라도 멈추지 않는다');
});

test('머무는 시간의 기본값은 장소 종류로 정하고, 직접 적은 0분도 지킨다', () => {
  const stay = (...types) => usualStay({ types });
  assert.ok(stay('museum', 'tourist_attraction') > stay('tourist_attraction'), '더 자세한 종류를 먼저 본다');
  assert.equal(stay('ramen_restaurant', 'food'), stay('restaurant'));
  assert.equal(usualStay({ type: 'restaurant' }), stay('restaurant'));
  assert.equal(usualStay({}), 60);
  const [zero, usual] = dayTime({ places: [at('a', 0, { stayMin: 0 }), at('b', 1)] }).stops;
  assert.deepEqual([zero.stayMin, zero.isUsual, usual.stayMin, usual.isUsual], [0, false, 60, true]);
});

test('자정을 넘기는 일정과 글자', () => {
  const day = dayTime({ places: [at('a', 0, { stayMin: 90 })], startTime: '23:00', endTime: '01:00' });
  assert.deepEqual([day.leftMin, clockText(day.finish)], [30, '다음 날 00:30']);
  assert.deepEqual([0, 45, 60, 95].map(durationText), ['0분', '45분', '1시간', '1시간 35분']);
  assert.equal(dayTime({ places: [at('a', 0)], startTime: '23:00' }).leftMin, null);
});

test('시간을 고쳐도 확인한 일정은 확인한 상태로 남고 원본은 그대로다', () => {
  const itinerary = { day1: [at('a', 0), at('b', 1)] };
  const review = { source: 'optimized', itinerary };
  const next = setPlaceTime({ itinerary, review }, 'day1', 1, { travel: manual('BUS', 24) });
  assert.equal(next.itinerary.day1[1].travel.min, 24);
  assert.equal(next.review.itinerary, next.itinerary);
  assert.equal(itinerary.day1[1].travel, undefined);
  const stale = { source: 'optimized', itinerary: {} };
  assert.equal(setPlaceTime({ itinerary, review: stale }, 'day1', 0, { stayMin: 5 }).review, stale);
  assert.deepEqual(setDayTime({ day2: { lodging: HOTEL } }, 'day2', { startTime: '09:00' }).day2,
    { startTime: '09:00', endTime: null, lodging: HOTEL, plan: 'A', otherPlans: [], spare: [] });
});

test('받은 시간은 구간과 방향마다 기억하고 새로 받을 때 알린다', () => {
  let told = 0;
  const stop = subscribe(() => { told++; });
  rememberTime(HOTEL, at('a', 1), { mode: 'WALK', durationMin: 12 });
  rememberTime(HOTEL, at('b', 1.5), { mode: null, durationMin: null });
  stop();
  assert.equal(told, 1);
  assert.deepEqual(timeBetween({ ...HOTEL }, at('other', 1)), { mode: 'WALK', min: 12 });
  assert.equal(timeBetween(at('a', 1), HOTEL), null);
});

// ---- 화면 ----
const nested = {
  TabButton: 'components/TabButton.jsx', SearchResultItem: 'components/SearchResultItem.jsx', LodgingStop: 'components/LodgingStop.jsx', LodgingLayer: 'components/LodgingLayer.jsx',
  LegTime: 'components/LegTime.jsx', StayTime: 'components/StayTime.jsx', DayTotal: 'components/DayTotal.jsx',
  ItineraryListOptimized: 'components/ItineraryListOptimized.jsx',
};
const viteEnv = { VITE_GOOGLE_MAPS_API_KEY: 'test-only' };
const textOf = (node) => (Array.isArray(node) ? node.map(textOf).join('') : typeof node === 'object' ? textOf(node?.props?.children) : typeof node === 'boolean' ? '' : String(node ?? ''));
const button = (ui, label) => ui.find((node) => node.type === 'button' && label.test(textOf(node)))[0];
const press = (ui, label) => { assert.ok(button(ui, label), `버튼이 있어야 함: ${label}`); return ui.press(button(ui, label)); };
const lines = (ui, name) => ui.find(name).map(textOf);
const pickMode = (ui, mode) => { ui.find((node) => node.props.type === 'radio' && node.props.value === mode)[0].props.onChange(); ui.refresh(); };
const type = (ui, match, value) => { ui.find(match)[0].props.onChange({ target: { value } }); ui.refresh(); };
const submit = async (ui) => { ui.find('rp-time-form')[0].props.onSubmit({ preventDefault() {}, stopPropagation() {} }); ui.refresh(); await ui.settle(); };

/** 저장된 이틀 일정. 첫날은 장소 1, 2를 들러 숙소(장소 7)로 간다. */
function saved() {
  const route = savedRoute([[1, 2], [3]]);
  const lodging = { googlePlaceId: 'test-place-07', custom: null };
  Object.assign(route.places[0][0], { stayMin: 60 });
  Object.assign(route.places[0][1], { stayMin: 45, travel: manual('BUS', 24), returnTravel: { mode: 'TRANSIT', min: null, source: null } });
  route.days = [{ startTime: '14:00', endTime: '18:00', lodging }, { startTime: null, endTime: null, lodging: null }]
    .map((day) => ({ ...day, plan: 'A', otherPlans: [], spare: [] }));
  return JSON.parse(JSON.stringify(route));
}
async function openEditor(options = {}) {
  const ui = await openScreen('map.jsx', { params: { routeId: 'hash-55' }, api: { get: saved, put: () => 55 }, viteEnv,
    nested: { ...nested, MapPage: 'pages/MapPage.jsx' }, ...options });
  await ui.settle();
  await press(ui, /나의 일정/);
  return ui;
}

test('구간, 머무는 시간, 합계를 보이고 직접 적은 값을 저장해 다시 연다', async () => {
  const ui = await openEditor();
  assert.deepEqual(lines(ui, 'rp-leg-time'), ['버스 24분', '전철시간 적기', '전철시간 적기']);
  assert.match(lines(ui, 'rp-day-total')[0], /남는 시간 계산 전미입력 1구간 제외.*1시간 51분이 넘으면 18:00.*이동 24분.*머무름 1시간 45분/);
  assert.deepEqual(lines(ui, 'rp-clock'), ['14:00 도착', '15:24 도착'], '도착 시각은 왼쪽 칸에 따로 세운다');

  await press(ui, /버스 24분/);
  type(ui, (node) => node.props['aria-label'] === '이동 시간(분)', '30');
  assert.deepEqual(ui.find((node) => node.props.type === 'radio').map((node) => [node.props.value, node.props.checked]), [['WALK', false], ['TRANSIT', false], ['BUS', true], ['CAR', false]]);
  pickMode(ui, 'CAR');
  await submit(ui);
  assert.equal(ui.find('rp-time-form').length, 0);
  assert.match(lines(ui, 'rp-leg-time')[0], /자동차 30분/);

  await ui.press(ui.find('rp-leg-time')[1]);
  type(ui, (node) => node.props['aria-label'] === '이동 시간(분)', '20');
  await submit(ui);
  assert.doesNotMatch(lines(ui, 'rp-day-total')[0], /미입력/);

  await ui.press(ui.find('rp-stay-time')[0]);
  type(ui, (node) => node.props['aria-label'] === '머무는 시간(분)', '90');
  await submit(ui);
  type(ui, (node) => node.props['aria-label'] === '1일차 돌아갈 시각', '16:45');
  assert.match(lines(ui, 'rp-day-total')[0], /20분 초과/);
  assert.match(ui.text, /저장된 일정/, '시간만 고치면 확인한 상태가 남는다');

  await press(ui, /^저장$/);
  const { places, days } = ui.log.put[0].body;
  assert.deepEqual(places[0].map(({ stayMin, travel, returnTravel }) => [stayMin, travel, returnTravel]),
    [[90, null, null], [45, manual('CAR', 30), manual('TRANSIT', 20)]]);
  assert.deepEqual([places[1][0].stayMin, places[1][0].travel], [null, null], '기본값은 저장하지 않는다');
  assert.deepEqual([days[0].startTime, days[0].endTime], ['14:00', '16:45']);
});

test('이동 시간이 비어 있으면 남는 시간을 말하지 않고, 빈 구간에 쓸 수 있는 시간을 알린다', async () => {
  // 09시에 숙소에서 나가 9시간 머물고 19시까지 돌아온다. 가는 길과 오는 길에 적은 분을 받는다
  const show = async (...legs) => {
    const [travel, returnTravel] = legs.map((min) => (min === null ? null : manual('TRANSIT', min)));
    const [startTime, endTime] = ['09:00', '19:00'];
    const time = dayTime({ places: [at('usj', 9, { stayMin: 540, travel, returnTravel })], start: HOTEL, end: HOTEL, startTime, endTime });
    const ui = await openScreen('components/DayTotal.jsx', { props: { time, day: 3, startTime, endTime } });
    return lines(ui, 'rp-day-total')[0];
  };
  const empty = await show(null, null);
  assert.match(empty, /남는 시간 계산 전미입력 2구간 제외.*1시간이 넘으면 19:00/);
  assert.doesNotMatch(empty, /남음|이동 0분/, '모르는 시간을 0분이나 여유로 보이지 않는다');
  assert.match(await show(40, null), /남는 시간 계산 전미입력 1구간 제외.*20분이 넘으면 19:00.*이동 40분/);
  assert.match(await show(60, null), /이동할 시간 없음미입력 1구간 제외/);
  assert.match(await show(65, null), /최소 5분 초과미입력 1구간 제외/);
  const [over, left] = [await show(40, 40), await show(20, 20)];
  assert.match(over, /까지 돌아가기20분 초과/);
  assert.match(left, /까지 돌아가기20분 남음/);
  for (const known of [over, left]) assert.doesNotMatch(known, /미입력|최소|계산 전|넘으면/);
});

test('경로를 그리며 받은 도보 시간은 화면에만 쓰고 저장하지 않는다', async () => {
  const ui = await openEditor();
  rememberTime(searched(7), searched(3), { mode: 'WALK', durationMin: 12 });
  ui.refresh();
  assert.equal(lines(ui, 'rp-leg-time')[2], '도보 12분자동');
  await ui.press(ui.find('rp-leg-time')[2]);
  const input = () => ui.find((node) => node.props['aria-label'] === '이동 시간(분)')[0];
  assert.equal(input().props.value, '', '받은 값을 직접 적은 값처럼 채우지 않는다');
  await submit(ui);
  await press(ui, /^저장$/);
  assert.equal(ui.log.put[0].body.places[1][0].travel, null);
});

test('입력을 눌러도 주변 음식점을 찾지 않고, 지도는 누를 때만 연다', async () => {
  const ui = await openEditor();
  for (const row of ui.find('rp-time')) {
    let stopped = false;
    row.props.onClick({ stopPropagation() { stopped = true; } });
    assert.ok(stopped, '장소 줄의 주변 음식점 찾기가 함께 눌리지 않는다');
  }
  await ui.press(ui.find('rp-leg-time')[1]);
  assert.equal(ui.find('iframe').length, 0);
  await press(ui, /지도에서 보기/);
  const url = new URL(ui.find('iframe')[0].props.src);
  assert.equal(url.origin + url.pathname, 'https://www.google.com/maps/embed/v1/directions');
  assert.deepEqual(['origin', 'destination', 'mode', 'key'].map((name) => url.searchParams.get(name)),
    ['place_id:test-place-02', 'place_id:test-place-07', 'transit', 'test-only']);
});

test('번호를 누르면 그곳부터 하루가 끝날 때까지의 시간을 보인다', async () => {
  const ui = await openEditor();
  const number = () => ui.find('result-index')[0];
  assert.equal(number().type, 'button');
  let stopped = false;
  await ui.press(number(), { stopPropagation() { stopped = true; } });
  assert.ok(stopped, '번호를 눌러도 주변 음식점을 찾지 않는다');
  assert.match(ui.text, /여기부터 하루 끝까지 2시간 9분 · 미입력 1구간 제외/);
  await ui.press(number());
  assert.doesNotMatch(ui.text, /여기부터/);
});

test('저장한 일정 화면에는 시간과 합계가 읽기 전용으로 보인다', async () => {
  const ui = await openScreen('mapdetail.jsx', { params: { id: 'hash-55' }, api: { get: saved }, viteEnv,
    nested: { ...nested, MapDetailPage: 'pages/MapDetailPage.jsx' } });
  await ui.settle();
  assert.deepEqual(lines(ui, 'rp-leg-time'), ['버스 24분', '전철시간 미입력', '전철시간 미입력']);
  assert.match(lines(ui, 'rp-day-total')[0], /미입력 1구간 제외/);
  assert.equal(lines(ui, 'rp-clock')[0], '14:00 도착');
  assert.match(lines(ui, 'rp-stay-time')[0], /1시간 머무름.*15:00 출발/);
  assert.equal(ui.find((node) => ['input', 'select', 'form'].includes(node.type)).length, 0);
  assert.equal(ui.find((node) => node.type === 'button' && /rp-(leg|stay)-time/.test(node.props.className)).length, 0);
});

test('안을 바꿨다 돌아와 일정 객체가 달라도, 목록이 같으면 시간을 적은 뒤에도 확인한 상태로 남는다', () => {
  const itinerary = { day1: [{ id: 'a' }], day2: [] };
  const next = setPlaceTime({ itinerary, review: { source: 'optimized', itinerary: { ...itinerary } } }, 'day1', 0, { stayMin: 30 });
  assert.equal(next.itinerary.day1[0].stayMin, 30);
  assert.equal(next.review.itinerary, next.itinerary);
});
