// 저장한 일정에서 날짜를 고르면 지도에 그날만 또렷하게 보이고, '전체'에서는 모든 날이 보인다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { savedRoute } from './editorHarness.js';
import { fakeWindow } from './fakeBrowser.js';
import { openScreen } from './screenHarness.js';

const HOTEL = { googlePlaceId: 'test-place-08' };
const info = { startTime: null, endTime: null, lodging: null, plan: 'A', otherPlans: [], spare: [] };
// 1일차 [1, 2], 2일차 [3], 3일차는 비었고 4일차 [5]. 숙소는 1일차 밤뿐이다.
async function openTrip(t) {
  const route = { ...savedRoute([[1, 2], [3], [], [5]], { startDate: '2026-12-27' }), days: [{ ...info, lodging: HOTEL }, info, info, info] };
  const ui = await openScreen('mapdetail.jsx', {
    params: { id: 'hash-55' }, api: { get: () => route }, viteEnv: { VITE_GOOGLE_MAPS_API_KEY: 'test-only' },
    nested: { DayBar: 'components/DayBar.jsx', LodgingLayer: 'components/LodgingLayer.jsx', ItineraryListOptimized: 'components/ItineraryListOptimized.jsx', MapDetailPage: 'pages/MapDetailPage.jsx' },
    modules: { RouteLegend: { default: 'route-legend' } },
  });
  t.after(ui.close);
  await ui.settle();
  return Object.assign(ui, {
    pick: (n) => ui.press(ui.find('day-bar')[0].props.children[n - 1]),
    all: () => ui.find('day-all')[0],
    pins: (faint) => ui.find('map-pin').filter(({ props }) => Boolean(props.faint) === faint).map(({ props }) => (props.kind === 'lodging' ? '숙소' : `${props.day}·${props.order}`)),
    lines: (faint) => ui.find('directions').filter(({ props }) => Boolean(props.faint) === faint).length,
    fitted: () => ui.find('recenter')[0].props,
    names: () => Object.values(ui.find('recenter')[0].props.itinerary).flat().map(({ name }) => name),
    legend: () => ui.find('route-legend')[0].props.days,
  });
}

test('처음에는 전체를 보이고, 날짜를 누르면 그날 번호만 남고 다른 날은 점과 옅은 선이 된다', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 20, 12) }); // 떠나기 전. 여행 중이면 오늘부터 보인다
  const ui = await openTrip(t);
  assert.equal(ui.all().props['aria-pressed'], true);
  assert.deepEqual(ui.pins(true), []);
  assert.equal(ui.pins(false).length, 5);
  assert.ok(ui.find('map-pin').every(({ props }) => props.joins !== false), '전체에서는 멀리서 볼 때 묶을 수 있다');
  assert.equal(ui.names().length, 4);

  await ui.pick(1);
  assert.equal(ui.all().props['aria-pressed'], false);
  assert.deepEqual(ui.pins(false).sort(), ['1·1', '1·2', '숙소']);
  assert.deepEqual(ui.pins(true).sort(), ['2·1', '4·1']);
  assert.ok(ui.find('map-pin').every(({ props }) => props.joins === false), '하루만 볼 때는 묶지 않는다');
  assert.deepEqual([ui.lines(false), ui.lines(true)], [2, 1], '1일차의 두 구간은 또렷하고 2일차에 숙소를 나서는 구간은 옅다');
  assert.deepEqual(ui.names(), ['장소 1', '장소 2']);
  assert.deepEqual(ui.fitted().lodgings, []);
  assert.deepEqual(ui.legend(), ['day1']);

  await ui.pick(4);
  assert.deepEqual(ui.pins(false), ['4·1']);
  assert.ok(ui.pins(true).includes('숙소'), '그날 나서거나 돌아가지 않는 숙소도 점으로 보인다');

  await ui.press(ui.all());
  assert.deepEqual(ui.pins(true), []);
  assert.equal(ui.names().length, 4);
  assert.equal(ui.fitted().lodgings.length, 1);
  assert.equal(ui.legend().length, 4);
});

test('갈 곳이 없는 날을 누르면 지도는 전체를 보인다', async (t) => {
  const ui = await openTrip(t);
  await ui.pick(3);
  assert.deepEqual(ui.pins(true), []);
  assert.equal(ui.names().length, 4);
  assert.equal(ui.find('day-bar')[0].props.children[2].props['aria-current'], 'true');
});

test('다른 날의 점을 누르면 그날로 바뀌고 목록에서 그 장소를 찾는다. 전체에서는 그대로 전체다', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 20, 12) }); // 떠나기 전. 여행 중이면 오늘부터 보인다
  const ui = await openTrip(t);
  const press = (day) => ui.press(ui.find('map-pin').find(({ props }) => props.day === day));
  await press(2);
  assert.equal(ui.names().length, 4);
  await ui.pick(1);
  const shown = ui.fitted().itinerary;
  await press(1);
  assert.equal(ui.fitted().itinerary, shown, '보고 있는 날의 핀을 누르면 지도를 다시 맞추지 않는다');
  await press(4);
  assert.deepEqual(ui.pins(false), ['4·1']);
  assert.equal(ui.find('day-bar')[0].props.children[3].props['aria-current'], 'true');
  assert.equal(ui.log.scrolls.at(-1).options.block, 'center');
});

/** 날짜 줄만 열고 목록의 스크롤을 흉내 낸다. scrollTo(n)은 n일차의 제목을 맨 위로 올린다. */
async function openBar(t, view) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const saved = { Element: globalThis.Element, getComputedStyle: globalThis.getComputedStyle };
  t.after(() => Object.assign(globalThis, saved));
  class Element {}
  Object.assign(globalThis, { Element, getComputedStyle: () => ({ scrollMarginTop: '0px' }) });
  let top = 1;
  const boxes = [1, 2, 3, 4].map((n) => ({ dataset: { day: `day${n}` }, getBoundingClientRect: () => ({ top: (n - top) * 500 }) }));
  const list = { querySelectorAll: () => boxes, querySelector: () => null };
  const sidebar = Object.assign(new Element(), { contains: (node) => node === list, getBoundingClientRect: () => ({ top: 0 }), get scrollTop() { return top * 500; }, clientHeight: 400, scrollHeight: 9999 });
  const window = fakeWindow();
  const views = [];
  const props = { list: { current: list }, view, days: [1, 2, 3, 4].map((n) => ({ key: `day${n}`, name: `${n}일차`, color: '#123456' })), onView: (next) => { views.push(next); props.view = next; } };
  const ui = await openScreen('components/DayBar.jsx', { props, window });
  t.after(ui.close);
  return Object.assign(ui, {
    views, props,
    hand: () => window.fire('pointerdown'),
    scrollTo(n) { top = n; window.fire('scroll', { target: sidebar }); ui.refresh(); },
    wait(ms) { t.mock.timers.tick(ms); ui.refresh(); },
    current: () => ui.find('day-bar')[0].props.children.findIndex(({ props: own }) => own['aria-current']) + 1,
  });
}

test('하루만 볼 때 목록을 손으로 다른 날까지 밀면 멈춘 뒤 지도도 그날로 바뀐다', async (t) => {
  const ui = await openBar(t, { day: 'day1' });
  ui.scrollTo(2);
  ui.wait(1000);
  assert.equal(ui.current(), 2);
  assert.deepEqual(ui.views, [], '사진이 늦게 들어와 저절로 밀린 목록은 따라가지 않는다');
  ui.scrollTo(1);
  ui.hand();
  ui.scrollTo(2);
  ui.wait(100);
  ui.scrollTo(3);
  ui.wait(100);
  assert.deepEqual(ui.views, [], '지나가는 날에는 지도를 옮기지 않는다');
  ui.wait(200);
  assert.deepEqual(ui.views, [{ day: 'day3' }]);
  ui.scrollTo(4); // 손을 뗀 뒤 이어서 미끄러지는 목록
  ui.wait(300);
  assert.deepEqual(ui.views.at(-1), { day: 'day4' });
});

test('전체를 볼 때는 목록을 밀어도 지도는 전체로 둔다', async (t) => {
  const ui = await openBar(t, { day: null });
  ui.hand();
  ui.scrollTo(3);
  ui.wait(1000);
  assert.equal(ui.current(), 3);
  assert.deepEqual(ui.views, []);
});

test('지도에서 고른 날은 목록이 앞날에 걸쳐 있어도 손으로 밀기 전까지 바뀌지 않는다', async (t) => {
  const ui = await openBar(t, { day: 'day1' });
  ui.hand();
  ui.props.view = { day: 'day4', hold: true };
  ui.refresh();
  assert.equal(ui.current(), 4);
  ui.scrollTo(3); // 누른 장소를 가운데로 옮기면 3일차가 위에 걸친다
  ui.wait(1000);
  assert.equal(ui.current(), 4);
  assert.deepEqual(ui.views, []);
  ui.hand();
  ui.scrollTo(3);
  ui.wait(1000);
  assert.deepEqual(ui.views, [{ day: 'day3' }]);
});
