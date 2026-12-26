// 여행 중에 연 저장한 일정과 첫 화면: 오늘 날짜, 다음에 갈 곳, 오늘 지도.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayTime } from '../../src/lib/dayTime.js';
import { holdTop } from '../../src/lib/holdTop.js';
import { isDayOver, lastStop, nextStop, tripDayOn } from '../../src/lib/today.js';
import { savedRoute } from './editorHarness.js';
import { httpError, openScreen } from './screenHarness.js';

const at = (day, hour = 9, minute = 0) => new Date(2026, 11, day, hour, minute); // 2026년 12월, 기기 시각
const travel = (min, mode = 'TRANSIT') => ({ mode, min, source: 'manual' });
const spot = (n, values) => ({ id: n, name: `장소 ${n}`, lat: 35 + n, lng: 139, stayMin: 60, ...values });
const HOTEL = { place_id: 'hotel', name: '호텔', lat: 35, lng: 139 };

test('기기 날짜로 여행 며칠째인지 센다. 여행 전과 뒤, 날짜를 모르는 일정에는 오늘이 없다', () => {
  const day = (now) => tripDayOn('2026-12-27', '2026-12-30', now);
  assert.deepEqual([at(26, 23, 59), at(27, 0, 0), at(28), at(30, 23, 59), at(31, 0, 0)].map(day), [null, 1, 2, 4, null]);
  assert.equal(tripDayOn('2026-12-28', '2026-12-28', at(28)), 1);
  assert.equal(tripDayOn(undefined, undefined, at(28)), null);
  assert.equal(tripDayOn('2026-12-31', '2027-01-02', new Date(2027, 0, 1, 8)), 2, '해를 넘긴 여행');
});

test('다음에 갈 곳은 아직 도착하지 않은 첫 장소이고, 다 돌면 돌아갈 숙소다', () => {
  const time = dayTime({
    places: [spot(1, { travel: travel(110) }), spot(2, { travel: travel(4, 'WALK'), returnTravel: travel(85) })],
    start: HOTEL, end: HOTEL, startTime: '08:00',
  }); // 09:50~10:50, 10:54~11:54, 13:19 호텔
  const next = (hour, minute) => { const stop = nextStop(time, at(28, hour, minute)); return stop && [stop.place.name, stop.arrive]; };
  assert.deepEqual(next(7, 0), ['장소 1', 590], '숙소를 나서기 전');
  assert.deepEqual(next(9, 49), ['장소 1', 590]);
  assert.deepEqual(next(9, 50), ['장소 2', 654], '도착한 때부터 그다음을 보인다');
  assert.deepEqual(next(10, 53), ['장소 2', 654]);
  assert.deepEqual(next(11, 0), ['호텔', 799]);
  assert.equal(next(13, 19), null, '숙소에 도착하면 다음이 없다');
  assert.deepEqual(nextStop(time, at(28, 10, 0)).leg.mode, 'WALK');
});

test('도착 시각을 모르는 곳부터는 다음을 짐작하지 않는다', () => {
  const next = (values, hour) => nextStop(dayTime({ places: [spot(1), spot(2, values), spot(3, { travel: travel(5) })], startTime: '09:00' }), at(28, hour))?.place.name ?? null;
  assert.equal(next({ travel: travel(10) }, 9), '장소 2');
  assert.equal(next({}, 8), '장소 1');
  assert.equal(next({}, 9), null, '장소 2까지 걸리는 시간을 모른다');
  assert.equal(nextStop(dayTime({ places: [spot(1)] }), at(28)), null, '하루 시작 시각이 없다');
  assert.equal(nextStop(dayTime({ places: [], startTime: '09:00', end: HOTEL }), at(28)), null, '장소가 없는 날');
});

test('하루가 끝난 것과 도착 시각을 모르는 것을 구분한다', () => {
  const day = (values, end = HOTEL) => dayTime({ places: [spot(1), spot(2, values)], end, startTime: '09:00' });
  const known = day({ travel: travel(10), returnTravel: travel(20) }); // 09:00~10:00, 10:10~11:10, 11:30 호텔
  const seen = (time, hour, minute) => [lastStop(time, at(28, hour, minute))?.place.name ?? null, isDayOver(time, at(28, hour, minute))];
  assert.deepEqual(seen(known, 8, 59), [null, false]);
  assert.deepEqual(seen(known, 9, 0), ['장소 1', false]);
  assert.deepEqual(seen(known, 11, 20), ['장소 2', false], '숙소로 돌아가는 길');
  assert.deepEqual(seen(known, 11, 30), ['호텔', true]);

  const flight = day({ travel: travel(10) }, null); // 돌아갈 숙소가 없는 마지막 날
  assert.deepEqual(seen(flight, 11, 9), ['장소 2', false], '마지막 장소에 머무는 동안에는 끝나지 않았다');
  assert.deepEqual(seen(flight, 11, 10), ['장소 2', true]);

  assert.deepEqual(seen(day({}), 20, 0), ['장소 1', false], '장소 2의 도착 시각을 모르면 끝났다고 하지 않는다');
  assert.deepEqual(seen(dayTime({ places: [spot(1)] }), 20, 0), [null, false], '시작 시각이 없다');
  assert.deepEqual(seen(dayTime({ places: [], startTime: '09:00', end: HOTEL }), 20, 0), [null, false], '장소가 없다');
});

// 1일차 [1, 2], 2일차 [3, 4], 3일차 [5]. 2일차는 09:00에 시작하고 장소 4까지 도보 10분이다.
const trip = (change = {}) => {
  const route = savedRoute([[1, 2], [3, 4], [5]], { startDate: '2026-12-27' });
  const day = { startTime: null, endTime: null, lodging: null, plan: 'A', otherPlans: [], spare: [] };
  route.places[1][0].stayMin = 60;
  Object.assign(route.places[1][1], { travel: travel(10, 'WALK'), stayMin: 30 });
  return { ...route, days: [day, { ...day, startTime: '09:00', ...change }, day] };
};
const nested = {
  MapLink: 'components/MapLink.jsx', TodayBar: 'components/TodayBar.jsx', DayBar: 'components/DayBar.jsx',
  ItineraryListOptimized: 'components/ItineraryListOptimized.jsx', MapDetailPage: 'pages/MapDetailPage.jsx',
};
async function openTrip(t, now, route = trip()) {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now });
  const ui = await openScreen('mapdetail.jsx', { params: { id: 'hash-55' }, api: { get: () => route }, nested, modules: { RouteLegend: { default: 'route-legend' } }, viteEnv: { VITE_GOOGLE_MAPS_API_KEY: 'test-only' } });
  t.after(ui.close);
  await ui.settle();
  return ui;
}
const bar = (ui) => ui.find('today-bar')[0];
const scrolledDays = (ui) => (ui.log.scrolls ?? []).map(({ node }) => node.props['data-day']);
const mapPlaces = (ui) => Object.values(ui.find('recenter')[0].props.itinerary).flat().map(({ name }) => name);
const legendDays = (ui) => ui.find('route-legend')[0].props.days;

test('여행 2일차에 열면 2일차 목록과 지도가 바로 보이고, 다음 장소와 길찾기가 위에 있다', async (t) => {
  const ui = await openTrip(t, at(28, 9, 30));
  assert.deepEqual(scrolledDays(ui), ['day2']);
  assert.deepEqual(mapPlaces(ui), ['장소 3', '장소 4']);
  assert.deepEqual(ui.find('recenter')[0].props.lodgings, [], '먼 숙소까지 넣으면 오늘 장소가 작아진다');
  assert.equal(ui.find('map-pin').length, 5, '다른 날의 핀도 지도에 남는다');
  assert.deepEqual(legendDays(ui), ['day2'], '날짜가 하나면 색 안내는 그리지 않아 핀을 가리지 않는다');
  assert.ok(bar(ui));
  assert.match(ui.text, /오늘 12\/28 \(월\) · 2 ?일차/);
  assert.match(ui.text, /다음 10:10 장소 4/);
  assert.match(ui.text, /도보 10분/);
  const link = ui.find('rp-map-link').find(({ props }) => props['aria-label'] === '지금 있는 곳에서 장소 4까지 길찾기');
  const query = Object.fromEntries(new URL(link.props.href).searchParams);
  assert.deepEqual(query, { api: '1', destination: '장소 4', destination_place_id: 'test-place-04', travelmode: 'walking' }, '출발지는 휴대폰의 현재 위치에 맡긴다');
});

test('시간이 지나면 다음 장소가 바뀌고, 이미 내린 목록과 지도는 다시 움직이지 않는다', async (t) => {
  const ui = await openTrip(t, at(28, 8, 0));
  assert.match(ui.text, /다음 09:00 장소 3/);
  const shown = ui.find('recenter')[0].props.itinerary;
  t.mock.timers.tick(61 * 60 * 1000);
  await ui.settle();
  assert.match(ui.text, /다음 10:10 장소 4/);
  t.mock.timers.tick(2 * 60 * 60 * 1000);
  await ui.settle();
  assert.match(ui.text, /오늘 12\/28/);
  assert.doesNotMatch(ui.text, /다음 \d/);
  assert.deepEqual(scrolledDays(ui), ['day2']);
  assert.equal(ui.find('recenter')[0].props.itinerary, shown);
});

test('도착 시각을 모르는 날에는 날짜만 보인다', async (t) => {
  const ui = await openTrip(t, at(28), trip({ startTime: null }));
  assert.match(ui.text, /오늘 12\/28 \(월\) · 2 ?일차/);
  assert.doesNotMatch(ui.text, /다음 \d/);
  assert.deepEqual(scrolledDays(ui), ['day2']);
});

test('여행 전과 뒤에는 지금까지처럼 전체 일정과 지도를 보인다', async (t) => {
  for (const now of [at(26, 20), at(30)]) {
    await t.test(String(now.getDate()), async (inner) => {
      const ui = await openTrip(inner, now);
      assert.equal(bar(ui), undefined);
      assert.deepEqual(scrolledDays(ui), []);
      assert.equal(mapPlaces(ui).length, 5);
      assert.equal(legendDays(ui).length, 3);
    });
  }
});

test('오늘 갈 곳이 없으면 지도는 전체 일정에 맞춘다', async (t) => {
  const route = savedRoute([[1], [], [2]], { startDate: '2026-12-27' });
  const ui = await openTrip(t, at(28), route);
  assert.equal(mapPlaces(ui).length, 2);
  assert.deepEqual(scrolledDays(ui), ['day2']);
});

test('사진이 늦게 들어와 목록이 밀리면 오늘을 다시 맨 위에 맞추고, 화면을 만지면 멈춘다', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const saved = { window: globalThis.window, ResizeObserver: globalThis.ResizeObserver };
  t.after(() => Object.assign(globalThis, saved));
  const watched = new Set();
  let grow;
  globalThis.window = new EventTarget();
  globalThis.ResizeObserver = class {
    constructor(callback) { grow = () => watched.size && callback(); }
    observe(node) { watched.add(node); }
    disconnect() { watched.clear(); }
  };
  let aligned = 0;
  const [list, target] = [{ children: ['미지정', '날짜별 목록'] }, { scrollIntoView: () => { aligned += 1; } }];

  holdTop(list, target);
  assert.deepEqual([...watched], list.children, '목록이 스크롤 상자면 그 높이는 그대로라 안쪽을 지켜본다');
  grow();
  assert.equal(aligned, 2);
  window.dispatchEvent(new Event('touchstart'));
  grow();
  assert.equal(aligned, 2, '사용자가 보던 곳을 빼앗지 않는다');

  holdTop(list, target);
  t.mock.timers.tick(8000);
  grow();
  assert.equal(aligned, 3, '다 들어올 만큼 지나면 멈춘다');
});

const HOME = 'pages/Intro/IntroCommponent.jsx';
const LIST = '/sts/api/route/member/hash-7';
const listed = (n, startDate, endDate) => ({ routeId: n, title: `일정 ${n}`, startDate, endDate });
async function openHome(t, get, options = {}) {
  t.mock.timers.enable({ apis: ['Date'], now: at(28) });
  const asked = [];
  const ui = await openScreen(HOME, { nested: { TodayTrip: 'components/TodayTrip.jsx' }, api: { get: (url) => { asked.push(url); return get(url); } }, ...options });
  t.after(ui.close);
  await ui.settle();
  return Object.assign(ui, { asked });
}
const todayLinks = (ui) => ui.find('today-trip').map(({ props }) => props.to);

test('첫 화면은 오늘이 들어 있는 일정만 바로 여는 줄을 보인다', async (t) => {
  const ui = await openHome(t, () => [listed(1, '2026-12-01', '2026-12-03'), listed(2, '2026-12-27', '2026-12-30'), listed(3, '2026-12-29', '2026-12-31')]);
  assert.deepEqual(ui.asked, [LIST]);
  assert.deepEqual(todayLinks(ui), ['/mapdetail/hash-2']);
  assert.match(ui.text, /일정 2 오늘 12\/28 \(월\) · 2 ?일차/);
  assert.match(ui.text, /오늘 일정 보기/);
});

test('로그인하지 않았거나 목록을 받지 못하면 첫 화면은 그대로다', async (t) => {
  await t.test('비로그인', async (inner) => {
    const ui = await openHome(inner, () => [], { user: null });
    assert.deepEqual(ui.asked, []);
    assert.deepEqual(todayLinks(ui), []);
  });
  for (const [name, answer] of [['로그인 끊김', () => { throw httpError(401, ''); }], ['배열이 아닌 응답', () => '<html>']]) {
    await t.test(name, async (inner) => {
      const ui = await openHome(inner, answer);
      assert.deepEqual(todayLinks(ui), []);
      assert.deepEqual([ui.log.alerts, ui.log.navigate], [[], []]);
    });
  }
});

test('여행 중에는 날짜 줄에서 오늘을 알아볼 수 있다', async (t) => {
  const labels = (ui) => ui.find('day-bar')[0].props.children.map(({ props }) => [props.children, props['aria-label']]);
  assert.deepEqual(labels(await openTrip(t, at(28, 10))), [['12/27 일', '1일차 12/27 (일)'], ['12/28 오늘', '2일차 12/28 (월) 오늘'], ['12/29 화', '3일차 12/29 (화)']]);
});

test('화면을 켜 둔 채 날이 바뀌면 고른 날 대신 새 오늘을 지도에 보이고, 전체를 골랐으면 전체로 둔다', async (t) => {
  for (const [name, button, expected] of [['고른 날', (ui) => ui.find('day-bar')[0].props.children[0], ['장소 5']], ['전체', (ui) => ui.find('day-all')[0], ['장소 1', '장소 2', '장소 3', '장소 4', '장소 5']]]) {
    await t.test(name, async (inner) => {
      const ui = await openTrip(inner, at(28, 23, 30));
      assert.deepEqual(mapPlaces(ui), ['장소 3', '장소 4']);
      await ui.press(button(ui));
      inner.mock.timers.tick(60 * 60 * 1000);
      await ui.settle();
      assert.deepEqual(mapPlaces(ui), expected);
      assert.equal(scrolledDays(ui).at(-1), 'day3', '목록은 새 오늘로 옮긴다');
    });
  }
});
