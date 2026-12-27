// 여행 마지막 날 일정이 자정을 넘길 때의 휴대폰 홈, 데스크톱 첫 화면, 상세. 홈은 목록의 lastDayEndMinute로, 상세는 직접 적은 값으로 끝을 안다.
import { afterEach, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import * as dayTimes from '../../src/lib/dayTime.js';
import * as todays from '../../src/lib/today.js';
import { tripRange } from '../../src/lib/phoneLayout.js';
import { httpError, openScreen } from './screenHarness.js';

const realStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
const kept = new Map();
beforeEach(() => {
  kept.clear();
  mock.timers.reset();
  mock.timers.enable({ apis: ['Date', 'setInterval'], now: at(30, 0, 10) });
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: {
    getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, String(value)), removeItem: (key) => kept.delete(key) } });
});
afterEach(() => {
  mock.timers.reset();
  if (realStorage) Object.defineProperty(globalThis, 'sessionStorage', realStorage);
  else delete globalThis.sessionStorage;
});

const at = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute);
const setNow = (...time) => mock.timers.setTime(at(...time).getTime());
const manual = (min) => ({ mode: 'WALK', min, source: 'manual' });
const spot = (name, lat, values) => ({ custom: { name, lat, lng: 138 }, stayMin: 30, optional: false, travel: null, returnTravel: null, ...values });
const DAY = { startTime: null, endTime: null, lodging: null, plan: 'A', otherPlans: [], spare: [] };
// 12/27~12/29. 마지막 날 23:00~23:30 역, 도보 50분, 00:20~00:50 공항. 끝은 그날 0시부터 1490분이다.
const END = 1490;
const route = ({ info, second, first, lodging = null } = {}, id = 1) => ({
  routeId: id, memberId: 7, title: `여행 ${id}`, startDate: '2026-12-27', endDate: '2026-12-29', editVersion: 1,
  places: [[spot('첫 곳', 35)], [spot('둘째 곳', 35.1)], [spot('역', 35.2, first), spot('공항', 35.3, { travel: manual(50), ...second })]],
  days: [DAY, { ...DAY, lodging }, { ...DAY, startTime: '23:00', ...info }],
});
const listed = (routeId, startDate = '2026-12-27', endDate = '2026-12-29') => ({ routeId, title: `여행 ${routeId}`, startDate, endDate });
const night = (routeId, lastDayEndMinute = END) => ({ ...listed(routeId), lastDayEndMinute });
const TODAY = listed(2, '2026-12-30', '2026-12-31');
const COMING = [listed(3, '2027-01-10', '2027-01-12'), listed(4, '2027-02-10', '2027-02-12')];

test('하루의 끝은 직접 적은 값으로만 안다', () => {
  const end = (change, extra) => {
    const { places, days } = route(change);
    return dayTimes.writtenEnd({ places: places[2], ...days[2], ...extra });
  };
  assert.equal(end(), END, '이동과 머무는 시간을 모두 적었다');
  assert.equal(end({ info: { endTime: '03:00' } }), END, '합을 알면 돌아갈 시각보다 합이 먼저다');
  assert.equal(end({ second: { travel: null } }), null, '이동을 적지 않았다');
  assert.equal(end({ second: { travel: { mode: 'WALK', min: 50, source: 'auto' } } }), null, '받은 이동 시간은 쓰지 않는다');
  assert.equal(end({ second: { travel: { mode: 'BUS', min: null, source: null } } }), null, '수단만 골랐다');
  assert.equal(end({ second: { stayMin: null } }), null, '머무는 시간의 기본값은 쓰지 않는다');
  assert.equal(end({ second: { stayMin: 0 } }), 1460, '직접 적은 0분');
  assert.equal(end({ second: { travel: null }, info: { endTime: '01:30' } }), 1530, '적어 둔 돌아갈 시각');
  assert.equal(end({ second: { travel: null }, info: { startTime: '09:00', endTime: '21:00' } }), 1260);
  assert.equal(end({ info: { startTime: null, endTime: '01:30' } }), null, '시작 시각이 없으면 자정을 넘기는지 모른다');
  assert.equal(end({}, { places: [], endTime: '01:30' }), null, '갈 곳이 없는 날');
  assert.equal(end({}, { start: { custom: {} } }), null, '숙소에서 오는 이동을 적지 않았다');
  assert.equal(end({ first: { travel: manual(20) } }, { start: { custom: {} } }), 1510);
  assert.equal(end({ first: { travel: manual(20) } }), END, '전날 숙소가 없으면 첫 이동은 세지 않는다');
});

test('끝나는 분 바로 전까지만, 마지막 날 바로 다음 날에만 이어진다', () => {
  const late = (now, end, [first, last] = ['2026-12-27', '2026-12-29']) => todays.lateMinute(first, last, now, end);
  assert.deepEqual([at(29, 23, 59), at(30, 0, 0), at(30, 0, 49), at(30, 0, 50), at(31, 0, 10), at(29, 0, 10), at(26, 12)].map((now) => late(now, END)),
    [null, 1440, 1489, null, null, null, null]);
  assert.equal(late(new Date(2027, 0, 1, 0, 10), END, ['2026-12-31', '2026-12-31']), 1450, '해를 넘긴 하루 여행');
  assert.equal(late(at(30, 0, 10), END, [undefined, undefined]), null);
  for (const end of [undefined, null, '1490', NaN, 1490.5, 1440, 1450]) assert.equal(late(at(30, 0, 10), end), null, String(end));
  assert.equal(late(at(30, 0, 10), 1451), 1450);
});

const textOf = (node) => [node].flat(9).map((child) => (child?.props ? textOf(child.props.children) : typeof child === 'string' || typeof child === 'number' ? child : '')).join('');
const DETAIL = /\/route\/hash-(\d+)$/;
async function home(t, { trips = [night(1)], routes = { 1: route() }, phone = true, user, viteEnv } = {}) {
  const asked = [];
  const ui = await openScreen('components/TodayTrip.jsx', { props: { phone }, nested: { TripHome: 'components/TripHome.jsx' }, user, viteEnv, api: { get: (url, options) => {
    asked.push({ url, options });
    if (url.includes('/member/')) return typeof trips === 'function' ? trips(url, options) : trips;
    const id = Number(DETAIL.exec(url)[1]);
    const found = routes[id];
    return typeof found === 'function' ? found() : found ?? route({}, id);
  } } });
  t.after(ui.close);
  await ui.settle();
  const details = () => asked.filter(({ url }) => DETAIL.test(url)).map(({ url }) => Number(DETAIL.exec(url)[1]));
  const pass = async (min) => { mock.timers.tick(min * 60000); await ui.settle(); };
  return Object.assign(ui, { asked, details, pass, lists: () => asked.filter(({ url }) => url.includes('/member/')), title: () => textOf(ui.find('h1')[0]) });
}
async function detail(t, saved = route(), { phone = true, nested, modules } = {}) {
  const ui = await openScreen('mapdetail.jsx', { params: { id: 'hash-1' }, api: { get: () => saved },
    nested: Object.fromEntries(Object.entries({ MapLink: 'components/MapLink.jsx', DayBar: 'components/DayBar.jsx', TodayBar: 'components/TodayBar.jsx', TripDay: 'components/TripDay.jsx', ...nested, MapDetailPage: 'pages/MapDetailPage.jsx' }).filter(([, file]) => file)),
    modules: { phoneLayout: { watchSize: () => () => {}, phoneSize: () => phone, tripRange }, RouteLegend: { default: 'route-legend' }, ...modules },
    viteEnv: { VITE_GOOGLE_MAPS_API_KEY: 'test-only' } });
  t.after(ui.close);
  await ui.settle();
  return Object.assign(ui, { pass: async (min) => { mock.timers.tick(min * 60000); await ui.settle(); } });
}
const touch = { currentTarget: { focus() {} } };
const button = (ui, label) => ui.find((node) => node.type === 'button' && textOf(node).includes(label))[0];
const press = (ui, label) => { assert.ok(button(ui, label), `${label} 단추가 없다`); return ui.press(button(ui, label), touch); };
const choose = async (ui, title) => { await press(ui, '여행 전환'); await press(ui, title); };

test('목록을 물을 때 기기의 오늘 날짜를 함께 보낸다', async (t) => {
  for (const [time, homeDate] of [[[29, 23, 59], '2026-12-29'], [[30, 0, 0], '2026-12-30']]) {
    for (const phone of [true, false]) {
      setNow(...time);
      const ui = await home(t, { phone });
      assert.deepEqual(ui.lists().map(({ url, options: sent }) => [url, sent]), [['/sts/api/route/member/hash-7', { params: { homeDate }, _skipLoginRedirect: true }]]);
    }
  }
});

test('홈과 상세가 같은 시각에 같은 날과 같은 다음 장소를 고른다', async (t) => {
  const partly = { second: { travel: null }, info: { endTime: '01:00' } };
  const hotel = { lodging: { custom: { name: '숙소', lat: 35.1, lng: 138 } } };
  for (const [name, change, end, time, day, next] of [
    ['자정 전', {}, END, [29, 23, 40], 3, '공항'], ['자정 정각', {}, END, [30, 0, 0], 3, '공항'], ['가는 길', {}, END, [30, 0, 19], 3, '공항'],
    ['공항에 머무는 동안', {}, END, [30, 0, 49], 3, null], ['끝난 분', {}, END, [30, 0, 50], null, null], ['다음 날 낮', {}, END, [30, 12, 0], null, null],
    ['돌아갈 시각 전', partly, 1500, [30, 0, 59], 3, null], ['돌아갈 시각', partly, 1500, [30, 1, 0], null, null],
    ['이동을 모르고 돌아갈 시각도 없음', { second: { travel: null } }, null, [30, 0, 10], null, null],
    ['머무는 시간을 적지 않음', { second: { stayMin: null } }, null, [30, 0, 10], null, null],
    ['전날 숙소에서 오는 이동', { ...hotel, first: { travel: manual(20) } }, 1510, [30, 0, 39], 3, '공항'],
    ['전날 숙소에서 오는 이동을 모름', hotel, null, [30, 0, 10], null, null],
  ]) {
    await t.test(name, async (inner) => {
      setNow(...time);
      const front = await home(inner, { trips: [night(1, end)], routes: { 1: route(change) } });
      const page = await detail(inner, route(change));
      const shown = [/12\.27 - 12\.29 · (\d)일차/.exec(front.text)?.[1] ?? null, page.find('rt-dates')[0].props.children.findIndex((node) => (time[0] === 30 ? /진행 중/ : /오늘/).test(textOf(node))) + 1 || null];
      assert.deepEqual(shown.map((n) => n && Number(n)), [day, day]);
      const foot = textOf(page.find('rt-foot')[0]);
      assert.equal(/다음 장소 · /.test(front.text) && front.text.includes('공항') ? '공항' : null, next);
      assert.equal(/다음 장소 · .*공항/.test(foot) ? '공항' : null, next);
    });
  }
});

test('홈을 켜 둔 채 자정을 넘겨도 끝날 때까지 남고 목록과 일정을 다시 받지 않는다', async (t) => {
  setNow(29, 23, 50);
  const ui = await home(t);
  assert.match(ui.text, /다음 장소 · 다음 날 00:20/);
  await ui.pass(20);
  assert.match(ui.text, /3일차.*다음 장소 · 00:20/);
  await ui.pass(39);
  assert.equal(ui.title(), '여행 1');
  await ui.pass(1);
  assert.equal(ui.title(), '어디로 떠날까요?');
  assert.equal(ui.asked.length, 2);
});

test('오늘 여행이 먼저고, 이어지는 어젯밤 일정은 전환 목록에서 고를 수 있다', async (t) => {
  const ui = await home(t, { trips: [night(1), TODAY] });
  assert.equal(ui.title(), '여행 2');
  assert.deepEqual(ui.details(), [2]);
  await choose(ui, '여행 1');
  assert.match(ui.text, /3일차.*다음 장소 · 00:20/);
  await ui.pass(40);
  assert.equal(ui.title(), '여행 2', '끝나면 전환 목록에서도 빠진다');
  assert.equal(button(ui, '여행 전환'), undefined);
});

test('이어지는 여행이 몇 건이든 빠짐없이 한 번씩 보이고 요청은 목록과 카드 하나뿐이다', async (t) => {
  for (const count of [0, 1, 5, 30]) {
    const ids = Array.from({ length: count }, (_, i) => i + 10);
    for (const [name, others, first, after] of [['오늘 여행', [TODAY], 2, []], ['다음 여행', COMING, ids[0] ?? 3, [3, 4]]]) {
      await t.test(`${count}건과 ${name}`, async (inner) => {
        const ui = await home(inner, { trips: [...others, ...ids.map((id) => night(id))] });
        assert.equal(ui.title(), `여행 ${first}`);
        assert.equal(ui.lists().length, 1);
        assert.deepEqual(ui.details(), [first]);
        const all = after.length ? [...ids, ...after] : [2, ...ids];
        if (all.length > 1) {
          await press(ui, '여행 전환');
          assert.deepEqual(ui.find((node) => node.type === 'button' && 'aria-pressed' in node.props).map((node) => node.props.key), all.map((id) => `hash-${id}`));
        } else assert.equal(button(ui, '여행 전환'), undefined);
        const wide = await home(inner, { phone: false, trips: [...others, ...ids.map((id) => night(id))] });
        assert.deepEqual(wide.find('today-trip').map(({ props }) => props.to), (after.length ? ids : all).map((id) => `/mapdetail/hash-${id}`));
        assert.equal(wide.asked.length, 1);
      });
    }
  }
});

test('직접 고른 여행은 어젯밤 일정이든 다음 여행이든 다시 열어도 그대로다', async (t) => {
  const trips = [night(1), night(5), ...COMING];
  for (const title of ['여행 5', '여행 4']) {
    const first = await home(t, { trips });
    await choose(first, title);
    first.close();
    const again = await home(t, { trips });
    assert.equal(again.title(), title);
    assert.deepEqual(again.details(), [Number(title.slice(3))]);
  }
  await choose(await home(t, { trips }), '여행 5');
  setNow(30, 0, 50);
  assert.equal((await home(t, { trips })).title(), '여행 3');
  assert.equal(kept.size, 0, '끝난 여행을 고른 기록은 전처럼 지운다');
});

test('자정 전에 고른 마지막 날 여행은 자정이 지나 새 여행이 시작돼도 그대로다', async (t) => {
  setNow(29, 23, 50);
  const ui = await home(t, { trips: [night(1), night(5), TODAY] });
  await choose(ui, '여행 5');
  await ui.pass(20);
  assert.equal(ui.title(), '여행 5');
  assert.deepEqual(ui.details(), [1, 5]);
  await ui.pass(40);
  assert.equal(ui.title(), '여행 2');
});

test('끝을 모르거나 필드를 주지 않는 서버에서는 전과 같다', async (t) => {
  for (const trip of [listed(1), night(1, null), night(1, '1490'), night(1, 1450)]) {
    const ui = await home(t, { trips: [trip, ...COMING] });
    assert.equal(ui.title(), '여행 3');
    assert.deepEqual(ui.details(), [3]);
  }
  assert.equal((await home(t, { trips: [listed(1)] })).title(), '어디로 떠날까요?');
});

test('비로그인, 목록을 받는 동안, 실패는 전과 같고 다시 시도하면 그때의 날짜로 묻는다', async (t) => {
  assert.deepEqual((await home(t, { user: null })).asked, []);
  assert.equal((await home(t, { trips: () => new Promise(() => {}) })).title(), '여행을 불러오는 중');
  setNow(29, 23, 59);
  let answer = () => { throw httpError(503); };
  const ui = await home(t, { trips: () => answer() });
  assert.equal(ui.title(), '여행을 불러오지 못했어요');
  await ui.pass(5);
  answer = () => [night(1)];
  await press(ui, '다시 시도');
  assert.equal(ui.title(), '여행 1');
  assert.deepEqual(ui.lists().map(({ options: sent }) => sent.params?.homeDate), ['2026-12-29', '2026-12-30']);
  const failed = await home(t, { routes: { 1: () => { throw httpError(503); } } });
  assert.equal(failed.title(), '여행 1');
  assert.match(failed.text, /오늘 일정을 불러오지 못했어요/);
});

test('회원이 바뀌면 이전 회원의 어젯밤 일정과 늦은 답을 쓰지 않는다', async (t) => {
  const user = { memberId: 7 };
  const waiting = {};
  const ui = await home(t, { user, trips: (url) => new Promise((resolve) => { waiting[/hash-(\d+)$/.exec(url)[1]] = resolve; }) });
  user.memberId = 8;
  await ui.settle();
  waiting[7]([night(1)]);
  await ui.settle();
  assert.equal(ui.title(), '여행을 불러오는 중');
  waiting[8]([night(5)]);
  await ui.settle();
  assert.equal(ui.title(), '여행 5');
  assert.deepEqual(ui.details(), [5]);
  user.memberId = undefined;
  await ui.settle();
  assert.equal(ui.title(), '어디로 떠날까요?');
  assert.equal(ui.lists().length, 2);
});

test('어젯밤 일정 때문에 Google에 새로 묻지 않고, 자정 전에 받은 이름은 그대로 쓴다', async (t) => {
  const asked = [];
  const { fetch } = globalThis;
  t.after(() => { globalThis.fetch = fetch; });
  globalThis.fetch = async (url) => { asked.push(String(url)); return Response.json({ displayName: { text: '하네다 공항' } }); };
  const google = (station) => route({ first: { custom: undefined, googlePlaceId: station }, second: { custom: undefined, googlePlaceId: 'airport' } });
  const viteEnv = { VITE_GOOGLE_MAPS_API_KEY: 'test-only' };
  const late = await home(t, { routes: { 1: google('station') }, viteEnv });
  assert.match(late.text, /다음 장소 · 00:20.*일정에서 장소 확인/);
  assert.deepEqual(asked, []);

  setNow(29, 23, 50);
  const open = await home(t, { routes: { 1: google('station-2') }, viteEnv });
  assert.match(open.text, /하네다 공항/);
  const before = asked.length;
  await open.pass(20);
  assert.match(open.text, /하네다 공항/);
  assert.equal(asked.length, before);
});

test('넓은 상세도 끝날 때까지 마지막 날을 진행 중으로 보인다', async (t) => {
  const bar = (ui) => ui.find('today-bar').map(textOf).join();
  const ui = await detail(t, route(), { phone: false });
  assert.match(bar(ui), /진행 중.*3일차.*다음 *00:20/);
  await ui.pass(40);
  assert.equal(bar(ui), '');
});

test('상세에서 다른 날을 보고 있으면 마지막 날이 끝나도 그날에 머문다', async (t) => {
  const pins = (ui) => ui.find('map-pin').filter(({ props }) => !props.faint).map(({ props }) => props.place.name);
  await t.test('넓은 화면', async (inner) => {
    const ui = await detail(inner, route(), { phone: false });
    assert.deepEqual(pins(ui), ['역', '공항']);
    await ui.press(ui.find('day-bar')[0].props.children[1]);
    assert.deepEqual(pins(ui), ['둘째 곳']);
    await ui.pass(40);
    assert.deepEqual(pins(ui), ['둘째 곳']);
  });
  await t.test('넓은 화면에서 고르지 않음', async (inner) => {
    const ui = await detail(inner, route(), { phone: false });
    await ui.pass(40);
    assert.deepEqual(pins(ui), ['역', '공항']);
  });
  // 가짜 화면은 key가 바뀌어도 새로 만들지 않으므로 휴대폰은 key와 today를 직접 본다. key가 바뀌면 React가 1일차부터 다시 연다.
  await t.test('휴대폰', async (inner) => {
    const seen = (ui) => ui.find('trip-day').map(({ props }) => [props.key, props.today])[0];
    const ui = await detail(inner, route(), { nested: { TripDay: undefined }, modules: { TripDay: { default: 'trip-day' } } });
    const [key, today] = seen(ui);
    assert.equal(today, 3);
    await ui.pass(40);
    assert.deepEqual(seen(ui), [key, null]);
  });
  await t.test('휴대폰, 여행 중 날이 바뀌면 전처럼 새 오늘로 다시 연다', async (inner) => {
    setNow(28, 23, 50);
    const ui = await detail(inner, route(), { nested: { TripDay: undefined }, modules: { TripDay: { default: 'trip-day' } } });
    const keyOf = () => ui.find('trip-day')[0].props.key;
    const before = keyOf();
    await ui.pass(20);
    assert.notEqual(keyOf(), before);
  });
});

test('상세는 저장한 안으로 끝을 정하고, 다른 안을 눌러 봐도 오늘이 바뀌지 않는다', async (t) => {
  const early = route({ info: { otherPlans: [{ plan: 'B', places: [spot('가까운 곳', 35.2)] }] } });
  const ui = await detail(t, early, { phone: false, nested: { DayPlans: undefined, ItineraryListOptimized: undefined }, modules: { ItineraryListOptimized: { default: 'list' } } });
  const plans = ui.find('list')[0].props.renderPlans('day3');
  plans.props.onSwitch('day3', 'B');
  await ui.settle();
  assert.deepEqual(ui.find('map-pin').filter(({ props }) => !props.faint).map(({ props }) => props.place.name), ['가까운 곳']);
  assert.match(ui.find('today-bar').map(textOf).join(), /3일차/);
});

test('여행 전에 연 상세를 켜 두면 첫날 자정에 1일차가 오늘이 된다', async (t) => {
  for (const phone of [true, false]) {
    await t.test(phone ? '휴대폰' : '넓은 화면', async (inner) => {
      setNow(26, 23, 50);
      const ui = await detail(inner, route(), phone
        ? { nested: { TripDay: undefined }, modules: { TripDay: { default: 'trip-day' } } } : { phone });
      const today = () => (phone ? ui.find('trip-day')[0].props.today : Number(/(\d)일차/.exec(ui.find('today-bar').map(textOf).join())?.[1]) || null);
      assert.equal(today(), null);
      await ui.pass(9);
      assert.equal(today(), null);
      await ui.pass(1);
      assert.equal(today(), 1);
    });
  }
});

test('마지막 날 전에 연 홈은 마지막 날에 목록을 한 번 더 받아, 자정을 넘겨도 끝날 때까지 남는다', async (t) => {
  // 서버처럼 homeDate나 그 전날에 끝나는 여행에만 끝을 준다.
  const server = (url, { params: { homeDate } }) => [['2026-12-29', '2026-12-30'].includes(homeDate) ? night(1) : listed(1)];
  const dates = (ui) => ui.lists().map(({ options }) => options.params.homeDate);
  for (const day of [26, 27, 28]) {
    await t.test(`12월 ${day}일에 연 홈`, async (inner) => {
      setNow(day, 23, 50);
      const ui = await home(inner, { trips: server });
      await ui.pass((29 - day) * 1440);
      assert.deepEqual(dates(ui), [`2026-12-${day}`, '2026-12-29']);
      await ui.pass(20);
      assert.equal(ui.title(), '여행 1');
      assert.match(ui.text, /3일차.*다음 장소 · 00:20/);
      await ui.pass(40);
      assert.equal(ui.title(), '어디로 떠날까요?');
      assert.equal(dates(ui).length, 2);
    });
  }
  await t.test('마지막 날 내내 화면이 꺼져 있었으면 자정 뒤에 받는다', async (inner) => {
    setNow(28, 23, 50);
    const ui = await home(inner, { trips: server });
    setNow(30, 0, 9);
    await ui.pass(1);
    assert.deepEqual(dates(ui), ['2026-12-28', '2026-12-30']);
    assert.match(ui.text, /3일차.*다음 장소 · 00:20/);
  });
});

test('마지막 날에 목록을 다시 받지 못하면 보던 여행을 그대로 두고, 받을 때까지 다시 묻는다', async (t) => {
  setNow(28, 23, 50);
  let isDown = false;
  const ui = await home(t, { trips: (url, { params: { homeDate } }) => {
    if (isDown) throw httpError(503);
    return [homeDate === '2026-12-29' ? night(1) : listed(1)];
  } });
  isDown = true;
  await ui.pass(11);
  assert.equal(ui.title(), '여행 1');
  assert.doesNotMatch(ui.text, /불러오지 못했어요/);
  isDown = false;
  await ui.pass(1);
  const asked = ui.lists().length;
  await ui.pass(1438);
  assert.match(ui.text, /3일차.*다음 장소 · 00:20/);
  assert.equal(ui.lists().length, asked, '받은 뒤에는 다시 묻지 않는다');
});

test('넓은 첫 화면도 켜 두면 날이 바뀔 때 새 오늘을 보이고, 여행이 끝나면 거둔다', async (t) => {
  setNow(28, 23, 50);
  const ui = await home(t, { phone: false, trips: (url, { params: { homeDate } }) => [homeDate === '2026-12-29' ? night(1) : listed(1)] });
  const shown = () => ui.find('today-trip').map(textOf).join();
  assert.match(shown(), /오늘 12\/28 \(월\) · 2일차/);
  await ui.pass(20);
  assert.match(shown(), /오늘 12\/29 \(화\) · 3일차/);
  await ui.pass(1440);
  assert.match(shown(), /진행 중 · 12\/29 \(화\) · 3일차/);
  await ui.pass(40);
  assert.equal(shown(), '');
});
