// 여행 날짜의 영업시간: Google이 오늘부터 7일을 날짜별로 준 시간(연말 휴무, 단축 영업)을 평소 요일 시간보다 먼저 봅니다.
import { after, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { googlePlace, savedRoute } from './editorHarness.js';
import { openScreen } from './screenHarness.js';
import { pickAlternatives } from '../../src/lib/alternatives.js';
import { calendarDay } from '../../src/lib/itinerary.js';
import { getDetails, nearby, receivedPlace, searchText } from '../../src/lib/mapsPlaces.js';
import { datedHours, hoursOn, knownHours, visitProblem } from '../../src/lib/openingHours.js';
import { loadPlaceDetails } from '../../src/lib/placeDetails.js';

const JAPAN = 9 * 60;
const NOW = Date.parse('2026-12-26T15:30:00Z'); // 일본은 12/27 (일) 0시 30분, 미국은 아직 12/26이다
mock.timers.enable({ apis: ['Date'], now: NOW });
const zone = process.env.TZ;
after(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; });

const at = (hour, minute = 0) => hour * 60 + minute;
const point = (day, hour, minute = 0) => ({ day, hour, minute });
const daily = (from, to) => [0, 1, 2, 3, 4, 5, 6].map((day) => ({ open: point(day, from), close: point(to >= 24 ? (day + 1) % 7 : day, to % 24) }));
const ymd = (iso) => { const [year, month, day] = iso.split('-').map(Number); return { year, month, day }; };
const weekdayOf = (iso) => new Date(iso).getUTCDay();
const DATES = ['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'];

// 같은 시간을 두 API의 모양으로 만든다. JS API의 시각에는 date와 truncated가 없고 specialDays는 Date다.
const stamp = (iso, hour, minute = 0, more) => ({ ...point(weekdayOf(iso), hour, minute), date: ymd(iso), ...more });
const rest = (periods, special = []) => ({ openNow: false, periods, specialDays: special.map((iso) => ({ date: ymd(iso) })) });
const js = ({ periods, specialDays }) => ({
  periods: periods.map(({ open, close }) => ({ open: point(open.day, open.hour, open.minute), close: close && point(close.day, close.hour, close.minute) })),
  specialDays: specialDays.map(({ date: { year, month, day } }) => new Date(year, month - 1, day)),
});
const SHAPES = { REST: (value) => value, JS: js };
const day = (iso, from, to) => ({ open: stamp(iso, from), close: stamp(iso, to) });
/** 평소 10~20시. 12/30은 15시까지, 12/31과 1/1은 쉰다. */
const USUAL = daily(10, 20);
const YEAR_END = rest([...DATES.slice(0, 3).map((iso) => day(iso, 10, 20)), day('2026-12-30', 10, 15), day('2027-01-02', 10, 20)],
  ['2026-12-30', '2026-12-31', '2027-01-01']);
const read = (current) => datedHours(current, JAPAN);
const on = (periods, current, iso) => hoursOn(periods, '일월화수목금토'[weekdayOf(iso)], { current, date: iso });
const visit = (periods, current, iso, arrive, leave) => visitProblem(periods, '일월화수목금토'[weekdayOf(iso)], arrive, leave, { current, date: iso });

for (const [name, shape] of Object.entries(SHAPES)) {
  test(`${name}: 7일 안의 날짜는 그날 시간을, 밖의 날짜는 평소 시간을 쓴다`, () => {
    const current = read(shape(YEAR_END));
    assert.deepEqual(on(USUAL, current, '2026-12-29'), { text: '10:00~20:00', dated: true });
    assert.deepEqual(on(USUAL, current, '2026-12-30'), { text: '10:00~15:00', dated: true, changed: true });
    assert.deepEqual(on(USUAL, current, '2026-12-31'), { closed: true, dated: true, changed: true });
    assert.deepEqual(on(USUAL, current, '2026-12-27'), { text: '10:00~20:00', dated: true }, '창의 첫날');
    assert.deepEqual(on(USUAL, current, '2027-01-02'), { text: '10:00~20:00', dated: true }, '창의 마지막 날');
    assert.deepEqual(on(USUAL, current, '2026-12-26'), { text: '10:00~20:00' }, '첫날의 전날');
    assert.deepEqual(on(USUAL, current, '2027-01-07'), { text: '10:00~20:00' }, '12/31과 요일이 같은 다음 주');
  });

  test(`${name}: 그날만 일찍 닫거나 쉬면 평소와 다르다고 알리고, 평소와 같은 이유면 덧붙이지 않는다`, () => {
    const current = read(shape(YEAR_END));
    assert.equal(visit(USUAL, current, '2026-12-30', at(16), at(17)), '평소와 달리 15:00에 닫아요 · 그 뒤에 도착해요');
    assert.equal(visit(USUAL, current, '2026-12-30', at(14), at(16)), '평소와 달리 15:00에 닫아요 · 머무는 시간이 모자라요');
    assert.equal(visit(USUAL, current, '2026-12-31', at(12), at(13)), '평소와 달리 쉬는 날이에요');
    assert.equal(visit(USUAL, current, '2026-12-31', null, null), '평소와 달리 쉬는 날이에요');
    assert.equal(visit(USUAL, current, '2026-12-30', at(9), at(11)), '10:00에 열어요 · 그 전에 도착해요');
    assert.equal(visit(USUAL, current, '2026-12-30', at(11), at(12)), null);
    assert.equal(visit(USUAL, current, '2027-01-07', at(12), at(13)), null);
  });

  test(`${name}: 7일을 모두 쉬면 periods가 비어 있거나 없다. 평소에 연다고 하지 않는다`, () => {
    const { periods, ...closedWeek } = shape(rest([], DATES));
    for (const current of [read({ ...closedWeek, periods }), read(closedWeek)]) {
      assert.deepEqual(on(USUAL, current, '2026-12-29'), { closed: true, dated: true, changed: true });
      assert.equal(visit(USUAL, current, '2026-12-29', at(12), at(13)), '평소와 달리 쉬는 날이에요');
      assert.deepEqual(on(USUAL, current, '2027-01-03'), { text: '10:00~20:00' });
    }
  });

  test(`${name}: 자정을 넘기는 영업은 연 날의 시간이고, 창의 양 끝에서 잘려도 이어서 본다`, () => {
    const cut = { truncated: true };
    const bar = daily(18, 26); // 날마다 18시부터 다음 날 2시
    const nights = DATES.slice(0, -1).map((iso, i) => ({ open: stamp(iso, 18), close: stamp(DATES[i + 1], 2) }));
    const current = read(shape(rest([
      { open: stamp(DATES[0], 0, 0, cut), close: stamp(DATES[0], 2) }, ...nights,
      { open: stamp(DATES[6], 18), close: stamp(DATES[6], 23, 59, cut) },
    ])));
    for (const iso of [DATES[0], DATES[3], DATES[6]]) assert.deepEqual(on(bar, current, iso), { text: '18:00~다음 날 02:00', dated: true }, iso);
    assert.equal(visit(bar, current, DATES[0], at(0, 30), at(1, 30)), null, '전날 밤에 연 가게가 아직 열려 있다');
    assert.equal(visit(bar, current, DATES[6], at(23), at(25)), null, '마지막 날 자정 뒤는 평소 시간으로 잇는다');
    assert.match(visit(bar, current, DATES[6], at(23), at(27)), /^02:00에 닫아요/);

    const early = read(shape(rest([...nights, { open: stamp(DATES[6], 18), close: stamp(DATES[6], 22) }], [DATES[6]])));
    assert.deepEqual(on(bar, early, DATES[6]), { text: '18:00~22:00', dated: true, changed: true });
    assert.equal(visit(bar, early, DATES[6], at(24, 30), at(25)), '평소와 달리 22:00에 닫아요 · 그 뒤에 도착해요', '일찍 닫은 날은 평소의 새벽 영업을 잇지 않는다');
  });

  test(`${name}: 24시간 영업은 잘린 끝 날에도 24시간이고, 하루만 쉬면 그날은 쉰다`, () => {
    const cut = { truncated: true };
    const always = [{ open: point(0, 0) }];
    const open = read(shape(rest([{ open: stamp(DATES[0], 0, 0, cut), close: stamp(DATES[6], 23, 59, cut) }])));
    for (const iso of DATES) assert.deepEqual(on(always, open, iso), { text: '24시간 영업', dated: true }, iso);
    assert.deepEqual(on(null, open, DATES[6]), { text: '24시간 영업', dated: true }, '평소 시간을 몰라도 같다');
    assert.equal(visit(always, open, DATES[6], at(23), at(26)), null);

    const holiday = read(shape(rest([
      { open: stamp(DATES[0], 0, 0, cut), close: stamp(DATES[4], 18) }, { open: stamp(DATES[6], 9), close: stamp(DATES[6], 23, 59, cut) },
    ], DATES.slice(4))));
    assert.deepEqual(on(always, holiday, DATES[4]), { text: '00:00~18:00', dated: true, changed: true });
    assert.deepEqual(on(always, holiday, DATES[5]), { closed: true, dated: true, changed: true });
    assert.deepEqual(on(always, holiday, DATES[6]), { text: '09:00~24:00', dated: true, changed: true });
    assert.equal(visit(always, holiday, DATES[4], at(19), at(20)), '평소와 달리 18:00에 닫아요 · 그 뒤에 도착해요');
  });

  test(`${name}: 섣달그믐부터 새해 저녁까지 이어서 열면 새해 첫날을 쉬는 날로 보지 않는다`, () => {
    const shrine = read(shape(rest([{ open: stamp('2026-12-31', 9), close: stamp('2027-01-01', 18) }], ['2026-12-31', '2027-01-01'])));
    assert.deepEqual(on(USUAL, shrine, '2026-12-31'), { text: '09:00~다음 날 18:00', dated: true, changed: true });
    assert.deepEqual(on(USUAL, shrine, '2027-01-01'), { text: '00:00~18:00', dated: true, changed: true });
  });

  test(`${name}: 브라우저가 어느 시간대에 있어도 장소의 날짜로 본다`, () => {
    for (const tz of ['Asia/Seoul', 'UTC', 'America/Los_Angeles', 'Pacific/Kiritimati']) {
      process.env.TZ = tz;
      const current = read(shape(YEAR_END));
      assert.equal(on(USUAL, current, '2026-12-30').text, '10:00~15:00', tz);
      assert.deepEqual(on(USUAL, current, '2026-12-31'), { closed: true, dated: true, changed: true }, tz);
      assert.deepEqual(on(USUAL, current, '2027-01-02'), { text: '10:00~20:00', dated: true }, tz);
      assert.equal(on(USUAL, current, '2027-01-03').dated, undefined, tz);
    }
  });
}

test('JS API의 특별한 날은 UTC 0시로 와도, 브라우저의 0시로 와도 같은 날이다', () => {
  for (const tz of ['Asia/Seoul', 'America/Los_Angeles']) {
    process.env.TZ = tz;
    const { periods } = js(YEAR_END);
    for (const special of [new Date(Date.UTC(2026, 11, 30)), new Date(2026, 11, 30), new Date('2026-12-30T00:00:00+09:00')]) {
      const current = read({ periods, specialDays: [special] });
      assert.equal(on(USUAL, current, '2026-12-30').changed, true, `${tz} ${special.toISOString()}`);
      assert.equal(on(USUAL, current, '2026-12-31').changed, undefined, `${tz} ${special.toISOString()}`);
    }
  }
});

test('날짜별 시간이나 시차를 모르면 평소 시간을 쓰고, 평소 시간만 모르면 날짜별 시간을 쓴다', () => {
  assert.equal(datedHours(undefined, JAPAN), null);
  assert.equal(datedHours(null, JAPAN), null);
  assert.equal(datedHours(YEAR_END, undefined), null);
  assert.deepEqual(on(USUAL, null, '2026-12-30'), { text: '10:00~20:00' });
  assert.deepEqual(hoursOn(USUAL, '수', { current: read(YEAR_END) }), { text: '10:00~20:00' }, '날짜를 모른다');
  assert.deepEqual(on(undefined, read(YEAR_END), '2026-12-30'), { text: '10:00~15:00', dated: true }, '견줄 평소 시간이 없다');
  assert.equal(visit(undefined, read(YEAR_END), '2026-12-31', at(12), at(13)), '쉬는 날이에요');
  assert.equal(on(undefined, read(YEAR_END), '2027-01-03'), null);
});

test('특별한 날이어도 시간이 평소와 같으면 다르다고 하지 않는다', () => {
  const current = read(rest(DATES.map((iso) => day(iso, 10, 20)), ['2026-12-30']));
  assert.deepEqual(on(USUAL, current, '2026-12-30'), { text: '10:00~20:00', dated: true });
});

test('이미 하는 조회에 같은 요금 단계의 항목만 더하고, 날짜별 시간을 메모리에 남긴다', async () => {
  // Enterprise와 그 아래 단계의 항목. 리뷰 같은 Enterprise + Atmosphere 항목이 섞이면 요금이 오른다.
  const allowed = ['id', 'displayName', 'location', 'formattedAddress', 'rating', 'userRatingCount', 'photos', 'types',
    'regularOpeningHours', 'currentOpeningHours', 'utcOffsetMinutes'];
  const calls = [];
  const answer = (id) => ({ id, displayName: id, location: { lat: () => 35, lng: () => 138 }, regularOpeningHours: { periods: USUAL },
    currentOpeningHours: js(YEAR_END), utcOffsetMinutes: JAPAN });
  class Place {
    constructor({ id }) { this.id = id; }
    async fetchFields({ fields }) { calls.push(fields); Object.assign(this, answer(this.id)); }
    static async searchByText({ fields }) { calls.push(fields); return { places: [answer('js-text')] }; }
    static async searchNearby({ fields }) { calls.push(fields); return { places: [answer('js-near')] }; }
  }
  await searchText({ Place }, '카페');
  await nearby({ Place }, { lat: 35, lng: 138 }, 700, 'restaurant');
  await getDetails({ Place }, 'js-details');
  assert.equal(calls.length, 3);
  for (const fields of calls) assert.deepEqual([...fields].sort(), [...allowed].sort());
  for (const id of ['js-text', 'js-near', 'js-details']) {
    const { openingPeriods, currentHours } = receivedPlace(id);
    assert.deepEqual(on(openingPeriods, currentHours, '2026-12-31'), { closed: true, dated: true, changed: true }, id);
    assert.deepEqual(on(knownHours(id).periods, knownHours(id).current, '2026-12-30').text, '10:00~15:00', id);
  }

  let sent = 0;
  await loadPlaceDetails(['rest-one'], 'test-only', async () => { sent++; return { ok: true, status: 200, json: async () => ({
    displayName: { text: '이름' }, location: { latitude: 35, longitude: 138 }, regularOpeningHours: { periods: USUAL }, currentOpeningHours: YEAR_END, utcOffsetMinutes: JAPAN }) }; });
  assert.equal(sent, 1);
  assert.deepEqual(on(knownHours('rest-one').periods, knownHours('rest-one').current, '2026-12-30'), { text: '10:00~15:00', dated: true, changed: true });
});

test('근처 다른 곳은 그날만 쉬는 곳을 빼고, 그날 시간을 보인다', () => {
  const place = (id) => ({ id, name: id, rating: 4, reviews: 200, type: 'restaurant', lat: 35, lng: 138 });
  const found = [{ place: place('쉼'), openingPeriods: USUAL, currentHours: read(YEAR_END) }, { place: place('엶'), openingPeriods: USUAL }];
  const pick = (iso) => pickAlternatives(found, { center: { lat: 35, lng: 138 }, itinerary: {}, weekday: '일월화수목금토'[weekdayOf(iso)], date: iso });
  assert.deepEqual(pick('2026-12-31').map((item) => item.place.id), ['엶']);
  assert.deepEqual(pick('2026-12-30').map((item) => item.hours.text), ['10:00~15:00', '10:00~20:00']);
});

// 화면
async function openInfo(id, more, visitDate) {
  const answer = { id, displayName: `가게 ${id}`, location: { lat: () => 35, lng: () => 138 }, photos: [], types: [], regularOpeningHours: { periods: USUAL }, ...more };
  const lib = { Place: class { async fetchFields() { Object.assign(this, answer); } } };
  const ui = await openScreen('components/PlaceInfo.jsx', {
    props: { place: { id, isPOI: true }, position: null, visitDate, onAdd() {}, onClose() {} },
    modules: { 'react-google-maps': { useMapsLibrary: () => lib } }, document: { addEventListener() {}, removeEventListener() {} },
  });
  await ui.settle();
  return ui.text;
}

test('정보 창은 그날 시간인지 평소 시간인지, 평소와 다른지 같은 줄에서 알린다', async () => {
  const current = { currentOpeningHours: js(YEAR_END), utcOffsetMinutes: JAPAN };
  const short = await openInfo('i1', current, calendarDay('2026-12-30'));
  assert.match(short, /12\/30 \(수\) 10:00~15:00 이날 영업시간 기준 · 평소와 달라요/);
  assert.doesNotMatch(short, /평소 영업시간 기준/);
  assert.match(await openInfo('i2', current, calendarDay('2026-12-31')), /12\/31 \(목\) 이날은 쉽니다 이날 영업시간 기준 · 평소와 달라요/);
  const same = await openInfo('i3', current, calendarDay('2026-12-29'));
  assert.match(same, /10:00~20:00 이날 영업시간 기준/);
  assert.doesNotMatch(same, /평소/);
  assert.match(await openInfo('i4', current, calendarDay('2027-01-07')), /10:00~20:00 평소 영업시간 기준/);
  assert.match(await openInfo('i5', {}, calendarDay('2026-12-30')), /10:00~20:00 평소 영업시간 기준/);
});

test('근처 다른 곳 목록은 어느 시간인지 알리고, 섞이면 평소 시간인 곳을 줄에 적는다', async () => {
  const choice = (name, hours) => ({ place: { id: name, name, type: 'restaurant' }, distance: 100, hours });
  const open = async (...choices) => (await openScreen('components/NearbyAlternatives.jsx', {
    props: { around: { status: 'done' }, choices, day: '12/30 (수)' }, modules: { 'react-google-maps': { useMapsLibrary: () => null } } })).text;
  const mixed = await open(choice('가', { text: '10:00~15:00', dated: true, changed: true }), choice('나', { text: '10:00~20:00' }));
  assert.match(mixed, /10:00~15:00 · 평소와 달라요/);
  assert.match(mixed, /평소 10:00~20:00/);
  assert.match(mixed, /12\/30 \(수\) · 이날 영업시간 기준/);
  const usual = await open(choice('나', { text: '10:00~20:00' }), choice('다', null));
  assert.match(usual, /m 10:00~20:00/);
  assert.match(usual, /영업시간 정보 없음/);
  assert.match(usual, /12\/30 \(수\) · 평소 영업시간 기준/);
});

const nested = {
  TabButton: 'components/TabButton.jsx', DayTotal: 'components/DayTotal.jsx', ItineraryListOptimized: 'components/ItineraryListOptimized.jsx',
  MapPage: 'pages/MapPage.jsx', MapDetailPage: 'pages/MapDetailPage.jsx',
};
/** 1일차 12/30 (수) 16시 시작, 2일차 12/31 (목). 장소 4는 원래 목요일에 쉰다. dated는 날짜별 시간을 아는 장소의 번호다. */
async function openTrip(path, params, dated) {
  const google = (id) => {
    const n = Number(id.at(-1));
    const place = googlePlace(id);
    return { ...place, json: async () => ({ ...await place.json(), utcOffsetMinutes: JAPAN,
      regularOpeningHours: { periods: n === 4 ? USUAL.filter(({ open }) => open.day !== 4) : USUAL }, ...(dated.includes(n) && { currentOpeningHours: YEAR_END }) }) };
  };
  const get = () => ({ ...savedRoute([[1], [3, 4]], { startDate: '2026-12-30' }),
    days: ['16:00', null].map((startTime) => ({ startTime, endTime: null, lodging: null, plan: 'A', otherPlans: [], spare: [] })) });
  const ui = await openScreen(path, { params, nested, viteEnv: { VITE_GOOGLE_MAPS_API_KEY: 'test-only' }, api: { get, google } });
  await ui.settle();
  const textOf = (node) => (Array.isArray(node) ? node.map(textOf).join('') : typeof node === 'object' ? textOf(node?.props?.children) : node ?? '');
  ui.close(); // 상세의 시계가 계속 돌아 검사가 끝나지 않는다
  assert.equal(ui.log.google.length, 3, '장소마다 한 번만 묻는다');
  return { problems: ui.find('rp-hours-problem').map(textOf), notes: ui.find('rp-hours-note').map(textOf) };
}

test('일정 목록은 그날 시간으로 견주고, 하루 합계에 어느 시간을 봤는지 적는다', async () => {
  for (const [path, params] of [['mapdetail.jsx', { id: 'hash-55' }], ['map.jsx', { routeId: 'hash-55' }]]) {
    assert.deepEqual(await openTrip(path, params, [1, 3, 4]), {
      problems: ['평소와 달리 15:00에 닫아요 · 그 뒤에 도착해요', '평소와 달리 쉬는 날이에요', '쉬는 날이에요'],
      notes: ['영업시간과 맞지 않는 곳 1곳. 이날 영업시간 기준이에요.', '영업시간과 맞지 않는 곳 2곳. 이날 영업시간 기준이에요.'],
    }, path);
    assert.deepEqual(await openTrip(path, params, [3]), {
      problems: ['평소와 달리 쉬는 날이에요', '쉬는 날이에요'],
      notes: ['영업시간과 맞지 않는 곳 2곳. 1곳은 평소 시간 기준이라 연말과 공휴일은 다를 수 있어요.'],
    }, path);
    assert.deepEqual(await openTrip(path, params, []), {
      problems: ['쉬는 날이에요'], notes: ['영업시간과 맞지 않는 곳 1곳. 평소 시간 기준이라 연말과 공휴일은 다를 수 있어요.'],
    }, path);
  }
});
