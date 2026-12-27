// 도착해서 떠날 때까지 문을 여는지 일정 목록에서 알립니다. 평소 영업시간을 모르면 아무 말도 하지 않습니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { googlePlace, savedRoute } from './editorHarness.js';
import { openScreen } from './screenHarness.js';
import { visitProblem } from '../../src/lib/openingHours.js';

const point = (day, hour, minute = 0) => ({ day, hour, minute });
const every = (days, from, to) => days.map((day) => ({ open: point(day, from), close: point(to > 24 || to === 0 ? (day + 1) % 7 : day, to % 24) }));
const at = (hour, minute = 0) => hour * 60 + minute;
const week = [0, 1, 2, 3, 4, 5, 6];

test('여는 시간 안에 머물면 말하지 않고, 일찍 닫거나 늦게 열면 시각을 알린다', () => {
  const museum = every([0, 2, 3, 4, 5, 6], 10, 18); // 월요일에 쉰다
  assert.equal(visitProblem(museum, '화', at(10), at(18)), null);
  assert.match(visitProblem(museum, '화', at(9, 30), at(11)), /^10:00에 열어요/);
  assert.match(visitProblem(museum, '화', at(17), at(19)), /^18:00에 닫아요 · 머무는 시간이 모자라요/);
  assert.match(visitProblem(museum, '화', at(18), at(19)), /^18:00에 닫아요 · 그 뒤에 도착해요/);
  assert.equal(visitProblem(museum, '월', at(12), at(13)), '쉬는 날이에요');
});

test('쉬는 시간, 자정을 넘기는 영업, 24시간 영업을 구분한다', () => {
  const lunchAndDinner = [...every(week, 11, 15), ...every(week, 17, 21)];
  assert.match(visitProblem(lunchAndDinner, '목', at(15, 30), at(16, 30)), /^17:00에 열어요/);
  assert.match(visitProblem(lunchAndDinner, '목', at(14, 30), at(15, 30)), /^15:00에 닫아요 · 머무는/);
  const bar = every([5, 6], 18, 26); // 금, 토 18시부터 다음 날 2시
  assert.equal(visitProblem(bar, '토', at(23), at(25)), null);
  assert.equal(visitProblem(bar, '일', at(0, 30), at(1, 30)), null, '토요일 밤에 연 가게가 아직 열려 있다');
  assert.match(visitProblem(bar, '토', at(25), at(27)), /^02:00에 닫아요/);
  assert.equal(visitProblem(bar, '일', at(12), at(13)), '쉬는 날이에요');
  assert.equal(visitProblem([{ open: point(0, 0) }], '수', at(3), at(5)), null);
  assert.equal(visitProblem(every(week, 0, 0), '수', at(23), at(26)), null, '날마다 0시에 이어지는 영업은 끊기지 않는다');
});

test('도착 시각을 모르면 쉬는 날만 알리고, 영업시간이나 요일을 모르면 말하지 않는다', () => {
  const weekdays = every([1, 2, 3, 4, 5], 9, 17);
  assert.equal(visitProblem(weekdays, '일', null, null), '쉬는 날이에요');
  assert.equal(visitProblem(weekdays, '월', null, null), null);
  for (const none of [undefined, null, []]) assert.equal(visitProblem(none, '월', at(3), at(4)), null);
  assert.equal(visitProblem(weekdays, undefined, at(3), at(4)), null);
});

const HOURS = { 1: every(week, 12, 20), 2: every(week, 9, 11), 3: every([0], 9, 11) };
const google = (id) => {
  const place = googlePlace(id);
  return { ...place, json: async () => ({ ...await place.json(), regularOpeningHours: { periods: HOURS[id.at(-1)] } }) };
};
const nested = {
  TabButton: 'components/TabButton.jsx', DayTotal: 'components/DayTotal.jsx', ItineraryListOptimized: 'components/ItineraryListOptimized.jsx',
  MapPage: 'pages/MapPage.jsx', MapDetailPage: 'pages/MapDetailPage.jsx',
};
const route = () => ({
  ...savedRoute([[1], [3, 4]], { startDate: '2026-12-28' }), // 월, 화
  days: ['10:00', null].map((startTime) => ({ startTime, endTime: null, lodging: null, plan: 'A', otherPlans: [], spare: [] })),
});

test('저장한 일정과 편집 화면에서 맞지 않는 곳 아래에 이유를, 하루 합계에 곳 수를 보인다', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 20, 12) }); // 떠나기 전
  for (const [path, params] of [['mapdetail.jsx', { id: 'hash-55' }], ['map.jsx', { routeId: 'hash-55' }]]) {
    const ui = await openScreen(path, { params, nested, viteEnv: { VITE_GOOGLE_MAPS_API_KEY: 'test-only' }, api: { get: route, google } });
    t.after(ui.close); // 상세의 시계가 계속 돌아 검사가 끝나지 않는다
    await ui.settle();
    assert.deepEqual(ui.find('rp-hours-problem').map((node) => node.props.children), ['12:00에 열어요 · 그 전에 도착해요', '쉬는 날이에요'], path);
    assert.equal(ui.find('rp-hours-note').length, 2, path);
    assert.match(ui.text, /연말과 공휴일은 다를 수 있어요/);
  }
});
