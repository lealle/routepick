// 코스 최적화 결과: 앱이 아는 휴무와 하루 시간 초과를 줄이고, 남은 문제는 결과와 저장 직전에 알린다.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { courseWarnings } from '../../src/lib/courseCheck.js';
import { easeConflicts } from '../../src/lib/easeCourse.js';
import { calendarDay, fromDays, toDays, tripEnds } from '../../src/lib/itinerary.js';
import { orderByLodging } from '../../src/lib/lodging.js';
import { rememberHours } from '../../src/lib/openingHours.js';
import { forgetTimes, rememberTime } from '../../src/lib/routeTimes.js';
import { searched } from './editorHarness.js';
import { fakeWindow } from './fakeBrowser.js';
import { daysOf, DRAFT_PLAN, HAND_PLAN, hours, idOf, keyOf, nameOf, osaka, osakaGoogle, osakaRoute, periodsOf, SERVER_PLAN, START } from './osakaTrip.js';
import { addFromMap, httpError, openScreen } from './screenHarness.js';

const [SUN, MON, TUE, WED] = [0, 1, 2, 3];
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const sorted = (plan) => plan.map((day) => day.toSorted());
const calendarOf = (count) => Array.from({ length: count }, (_, i) => calendarDay(START, i)); // 일요일부터
const NINE_TO_SEVEN = { startTime: '09:00', endTime: '19:00' };
const minutes = (min) => () => ({ mode: 'TRANSIT', min });
const timed = (startTime, endTime) => ({ startTime, endTime });
const travel = (min) => ({ travel: { mode: 'TRANSIT', min, source: 'manual' } }); // 앞 장소에서 오는 시간을 직접 적음

beforeEach(() => {
  forgetTimes();
  SERVER_PLAN.flat().forEach((key) => rememberHours(idOf(key), periodsOf(key)));
});

/** 서버가 나눈 plan을 다시 본 결과. plan의 항목은 이름이거나 장소이고, info는 날짜별 시각과 숙소다. */
function ease(plan, { fixed = [], info = [], time = () => null, today } = {}) {
  const before = fromDays(plan.map((day) => day.map((item) => (typeof item === 'string' ? osaka(item) : item))));
  const count = plan.length;
  const locks = new Map(fixed.map((key) => [idOf(key), 'pinned']));
  const dayInfo = Object.fromEntries(info.map((value, i) => [`day${i + 1}`, value ?? {}]));
  const ends = tripEnds(before, count, locks);
  const itinerary = orderByLodging(before, dayInfo, count, ends);
  const result = easeConflicts({ before, itinerary, dayInfo, calendar: calendarOf(count), count, locks, ends, today }, time);
  return { ...result, given: itinerary, dayInfo, ends, count, plan: toDays(result.itinerary).map((places) => places.map(({ id }) => keyOf(id))) };
}

// ---- 날짜 다시 고르기 ----
test('휴무와 하루 한도를 넘긴 곳만 옮기면 손으로 고친 날짜와 같고, 넘긴 날에는 고정한 곳만 남는다', () => {
  for (const lodging of [null, osaka('hotel')]) {
    const info = [{ lodging }, { lodging }, { lodging, ...NINE_TO_SEVEN }, { lodging }];
    const { plan, itinerary, moved, dayInfo, ends } = ease(SERVER_PLAN, { fixed: ['usj', 'airport'], info });
    assert.deepEqual(sorted(plan), sorted(HAND_PLAN), lodging ? '숙소 있음' : '숙소 없음');
    assert.deepEqual(moved.toSorted((a, b) => (a.id < b.id ? -1 : 1)),
      [{ id: idOf('ajinoya'), from: 2, to: 1 }, { id: idOf('kaiyukan'), from: 3, to: 4 }, { id: idOf('wheel'), from: 3, to: 4 }]);
    assert.equal(orderByLodging(itinerary, dayInfo, 5, ends), itinerary, '바뀐 날도 숙소에서 가까운 순서다');
  }
});

test('바뀐 날은 숙소에서 돌아오는 가장 짧은 순서로 다시 정하고, 서버가 준 날짜와 순서 값도 맞춘다', () => {
  const lodging = osaka('hotel');
  const at = (key, lat, lng) => ({ id: idOf(key), name: key, lat, lng, stayMin: 60 });
  const served = (plan) => plan.map((places, d) => places.map((item, i) => ({ ...(typeof item === 'string' ? osaka(item) : item), day: d + 1, visit_order: i + 1, dist_from_prev_km: 1 })));
  const valuesOf = (itinerary) => toDays(itinerary).map((places) => places.map((place) => [place.day, place.visit_order, place.dist_from_prev_km]));
  rememberHours(idOf('west'), hours(9, 22, [MON])); // 일요일에 배정됐고 월요일에만 연다
  // 가장 가까운 틈에 끼우기만 하면 서쪽, 북, 동, 남 순서라 2.8km를 더 돈다
  const plan = [['castle', at('west', 34.66, 135.42)], [at('north', 34.71, 135.5), at('east', 34.68, 135.52), at('south', 34.63, 135.5)], ['umeda']];
  const { itinerary, dayInfo, ends, given } = ease(served(plan), { info: [{ lodging }, { lodging }] });
  assert.deepEqual(sorted(toDays(itinerary).map((places) => places.map(({ id }) => keyOf(id)))), [['castle'], ['east', 'north', 'south', 'west'], ['umeda']]);
  assert.equal(orderByLodging(itinerary, dayInfo, 3, ends), itinerary);
  assert.deepEqual(valuesOf(itinerary), [[[1, 1, undefined]], [1, 2, 3, 4].map((order) => [2, order, undefined]), [[3, 1, 1]]]);
  assert.equal(itinerary.day3, given.day3, '그대로인 날은 건드리지 않는다');
  // 숙소가 없어 순서를 다시 정하지 않는 날도 앞 장소와의 거리는 새로 넣은 곳 때문에 낡았다
  assert.deepEqual(valuesOf(ease(served([['castle'], ['ajinoya', 'glico']])).itinerary), [[[1, 1, undefined], [1, 2, undefined]], [[2, 1, undefined]]]);
});

test('문제가 없는 일정은 순서도 객체도 그대로다', () => {
  const { itinerary, given, moved } = ease([['castle'], ['glico', 'kuromon'], ['usj']], { info: [{}, {}, NINE_TO_SEVEN] });
  assert.equal(itinerary, given);
  assert.deepEqual(moved, []);
});

test('고정한 곳과 여행 기간에 여는 날이 없는 곳은 옮기지 않는다', () => {
  const info = [{}, {}, NINE_TO_SEVEN];
  const all = ease(SERVER_PLAN, { fixed: SERVER_PLAN.flat(), info });
  assert.equal(all.itinerary, all.given);
  rememberHours(idOf('ajinoya'), hours(11, 22, [5, 6])); // 금, 토만 연다
  assert.ok(ease(SERVER_PLAN, { fixed: ['usj', 'airport'], info }).plan[1].includes('ajinoya'));
  // 이치란은 두 날 모두 쉰다. 1일차에서 빼면 아지노야가 들어갈 자리가 나지만, 쉬는 날로 보내며 바꾸지는 않는다
  rememberHours(idOf('ajinoya'), periodsOf('ajinoya'));
  rememberHours(idOf('ichiran'), hours(11, 22, [TUE]));
  const closed = ease([['castle', 'ichiran'], ['ajinoya', 'glico']], { fixed: ['castle'], info: [timed('10:00', '13:30')] });
  assert.equal(closed.itinerary, closed.given);
});

test('쉬는 곳은 여는 날인지 아는 날로만, 시간을 넘긴 곳은 영업시간을 몰라도 옮긴다', () => {
  for (const key of ['wheel', 'kaiyukan']) rememberHours(idOf(key), null);
  assert.deepEqual(sorted(ease(SERVER_PLAN, { fixed: ['usj', 'airport'], info: [{}, {}, NINE_TO_SEVEN] }).plan), sorted(HAND_PLAN));
  // 28일부터 7일의 시간만 받아 28일에 쉬는 것은 알지만 27일에 여는지는 모른다
  const first = Date.parse('2026-12-28') / 86_400_000;
  rememberHours(idOf('ajinoya'), null, { first, spans: [], special: [] });
  const { itinerary, given } = ease([['castle'], ['ajinoya', 'glico']]);
  assert.equal(itinerary, given);
});

test('시간을 넘긴 날에서는 옮길 날에 여는지 아는 곳부터 옮긴다', () => {
  const plan = [['castle'], ['usj', 'wheel', 'umeda']];
  const next = () => sorted(ease(plan, { fixed: ['usj'], info: [{}, timed('09:00', '20:00')] }).plan);
  assert.deepEqual(next(), [['castle', 'umeda'], ['usj', 'wheel']], '둘 다 알면 가까운 곳');
  rememberHours(idOf('umeda'), null);
  assert.deepEqual(next(), [['castle', 'wheel'], ['umeda', 'usj']]);
});

test('받는 날이 한도를 넘거나 이동할 틈이 없어지면 그날로 옮기지 않는다', () => {
  // 1일차는 성 2시간에 식당 1시간을 더하면 꼭 3시간이라 이동할 시간이 없고, 3일차는 유니버설만으로 1시간 남는다
  const plan = [['castle'], ['ajinoya', 'glico'], ['usj']];
  const fixed = ['castle', 'usj'];
  const full = ease(plan, { fixed, info: [timed('12:00', '15:00'), {}, NINE_TO_SEVEN] });
  assert.equal(full.itinerary, full.given);
  assert.deepEqual(sorted(ease(plan, { fixed, info: [timed('12:00', '15:30'), {}, NINE_TO_SEVEN] }).plan), [['ajinoya', 'castle'], ['glico'], ['usj']]);
  // 시각을 정하지 않은 날도 끝없이 채우지 않는다
  const packed = ease([[osaka('castle', { stayMin: 700 })], ['ajinoya', 'glico']]);
  assert.equal(packed.itinerary, packed.given);
});

test('새로 넣은 곳 때문에 그날 다른 곳이 문 닫은 뒤로 밀리면 옮기지 않는다', () => {
  // 14시 글리코 1시간, 30분 이동, 15시 30분부터 성 2시간 30분이면 꼭 18시에 끝난다. 성 앞에 식당을 넣으면 성이 먼저 닫는다
  const plan = [['glico', osaka('castle', { stayMin: 150 })], ['ajinoya', 'umeda']];
  const from = (startTime) => ease(plan, { fixed: ['glico', 'castle'], info: [{ startTime }], time: minutes(30) });
  const late = from('14:00');
  assert.equal(late.itinerary, late.given);
  assert.deepEqual(sorted(from('11:00').plan), [['ajinoya', 'castle', 'glico'], ['umeda']]);
  // 이동 시간을 몰라도 머무는 시간만으로 18시를 넘기면 확실히 늦는다. 13시에 시작하면 17시 30분에 끝날 수도 있다
  const unknown = (startTime) => ease(plan, { fixed: ['glico', 'castle'], info: [{ startTime }] });
  assert.deepEqual(sorted(unknown('14:00').plan), [['castle', 'glico'], ['ajinoya', 'umeda']]);
  assert.deepEqual(sorted(unknown('13:00').plan), [['ajinoya', 'castle', 'glico'], ['umeda']]);
  // 아직 안 열었을 뿐이면 이동 시간에 따라 연 뒤에 닿을 수도 있다
  assert.deepEqual(sorted(ease([['glico'], ['ajinoya', 'umeda']], { fixed: ['glico'], info: [timed('09:00')] }).plan), [['ajinoya', 'glico'], ['umeda']]);
});

test('순서가 바뀌어 모르게 된 이동은 줄었다고 보지 않는다', () => {
  // 1일차는 머무름 3시간에 이동 1시간으로 10분 넘는다. 머무는 시간이 같은 곳끼리 바꾸면 이동을 모르게 될 뿐이다
  const same = ease([['glico', osaka('umeda', travel(30)), osaka('ichiran', travel(30))], ['tsutenkaku', osaka('harukas', travel(30))]],
    { info: [timed('10:00', '13:50'), timed('10:00', '12:30')] });
  assert.equal(same.itinerary, same.given);
  // 이동 1시간을 아는 날에 1시간짜리를 끼우면 적어도 4시간이다
  const into = (endTime, monday = ['ajinoya', 'harukas']) => ease([['glico', osaka('umeda', travel(60))], monday], { fixed: ['glico', 'umeda'], info: [timed('10:00', endTime)] });
  for (const endTime of ['12:50', '13:30', '14:00']) assert.deepEqual(sorted(into(endTime).plan), [['glico', 'umeda'], ['ajinoya', 'harukas']], endTime);
  assert.deepEqual(sorted(into('14:10').plan), [['ajinoya', 'glico', 'umeda'], ['harukas']]);
  // 새 구간의 시간을 모두 알면 그 시간으로 센다
  const known = ease([['glico', osaka('umeda', travel(60))], ['ajinoya', 'harukas']], { fixed: ['glico', 'umeda'], info: [timed('10:00', '13:30')], time: minutes(10) });
  assert.deepEqual(sorted(known.plan), [['ajinoya', 'glico', 'umeda'], ['harukas']]);
  // 시각을 정하지 않은 날의 상한 12시간도 그 1시간을 넣어 센다
  const untimed = (stayMin) => ease([[osaka('glico', { stayMin }), osaka('umeda', travel(60))], ['ajinoya', 'harukas']], { fixed: ['glico', 'umeda'] }).plan[0].length;
  assert.deepEqual([untimed(540), untimed(560)], [3, 2]);
  // 두 곳을 이어서 끼워도 그 1시간을 잊지 않는다
  rememberHours(idOf('ichiran'), periodsOf('ajinoya'));
  assert.deepEqual(into('14:40', ['ajinoya', 'ichiran', 'harukas']).plan.map((places) => places.length), [3, 2]);
});

test('멀리 있던 곳을 빼면 그 뒤 구간에 적어 둔 시간은 더 세지 않는다', () => {
  // 2일차 4시간: 세 곳 3시간에 식당에서 우메다까지 3시간 20분을 적어 두었다. 식당만 옮기면 남은 두 곳은 2시간이다
  const { plan } = ease([['castle'], ['glico', 'ajinoya', osaka('umeda', travel(200))]], { info: [{}, timed('09:00', '13:00')] });
  assert.deepEqual(sorted(plan), [['ajinoya', 'castle'], ['glico', 'umeda']]);
});

test('쉬는 곳을 빼면 바로 가는 이동이 길어 한도를 넘기는 날에서는 옮기지 않는다', () => {
  // 2일차 4시간: 식당을 거치면 3시간 20분이고, 빼면 두 곳 2시간에 바로 가는 시간을 더한다
  const plan = [['castle'], ['glico', 'ajinoya', 'umeda']];
  const direct = (min) => ease(plan, { info: [{}, { startTime: '09:00', endTime: '13:00' }],
    time: (from, to) => ({ mode: 'TRANSIT', min: [from, to].some(({ id }) => id === idOf('ajinoya')) ? 10 : min }) });
  const longer = direct(130);
  assert.equal(longer.itinerary, longer.given);
  assert.deepEqual(sorted(direct(120).plan), [['ajinoya', 'castle'], ['glico', 'umeda']]);
});

test('한 곳만 옮길 자리가 없으면 다른 날의 한 곳과 맞바꾼다', () => {
  const plan = [['glico', 'kuromon'], ['ajinoya', osaka('ichiran', { stayMin: 45 })]];
  const info = [{ startTime: '12:00', endTime: '15:00' }, { startTime: '12:00', endTime: '14:00' }];
  // 1일차 160분/180분, 2일차 115분/120분. 60분짜리끼리만 바꿀 수 있다
  const swapped = ease(plan, { info, time: minutes(10) });
  assert.deepEqual(sorted(swapped.plan), [['ajinoya', 'kuromon'], ['glico', 'ichiran']]);
  const kept = ease(plan, { info, time: minutes(10), fixed: ['glico'] });
  assert.equal(kept.itinerary, kept.given, '고정한 곳과는 바꾸지 않는다');
});

test('여행하는 동안에는 이미 지난 날로 옮기지 않는다', () => {
  const on = (today) => sorted(ease(SERVER_PLAN, { fixed: ['usj', 'airport'], info: [{}, {}, NINE_TO_SEVEN], today }).plan);
  for (const today of [null, 1]) assert.deepEqual(on(today), sorted(HAND_PLAN), '여행 중이 아니거나 첫날이면 지난 날이 없다');
  const [, second, third, fourth, last] = sorted(HAND_PLAN);
  assert.deepEqual(on(2), [['castle'], second, third, ['ajinoya', ...fourth], last]);
  // 지난 1일차에 쉰 식당은 남은 날로 보낼 수 있지만, 2일차의 한 곳을 지난 날로 보내며 바꾸지는 않는다
  rememberHours(idOf('ajinoya'), hours(11, 22, EVERY_DAY.filter((day) => day !== SUN)));
  const swap = (today) => ease([['ajinoya', osaka('ichiran', { stayMin: 45 })], ['glico', 'kuromon']],
    { info: [timed('12:00', '14:00'), timed('12:00', '15:00')], time: minutes(10), today });
  assert.deepEqual(sorted(swap(1).plan), [['glico', 'ichiran'], ['ajinoya', 'kuromon']]);
  assert.deepEqual(swap(2).moved, []);
  assert.deepEqual(sorted(ease([['ajinoya', 'castle'], ['glico']], { today: 2 }).plan), [['castle'], ['ajinoya', 'glico']]);
});

test('떠나는 날은 다른 날이 없을 때만 쓰고, 공항은 끝에 남는다', () => {
  const plan = [['castle'], ['ajinoya', 'glico'], ['airport']];
  assert.deepEqual(sorted(ease(plan, { fixed: ['airport'], info: [{}, { lodging: osaka('hotel') }] }).plan), [['ajinoya', 'castle'], ['glico'], ['airport']]);
  rememberHours(idOf('ajinoya'), hours(11, 22, [TUE]));
  assert.deepEqual(ease(plan, { fixed: ['airport'] }).plan, [['castle'], ['glico'], ['ajinoya', 'airport']]);
});

test('한 곳을 옮겨 자리가 난 날에는 앞에서 못 넣은 곳을 넣는다', () => {
  // 1일차 3시간 30분은 성 2시간과 시장 1시간 30분으로 꽉 차 이동할 틈이 없고, 3일차는 유니버설만으로 1시간 남는다
  const { plan } = ease([['castle', 'kuromon'], ['ajinoya', 'harukas'], ['usj']], { fixed: ['castle', 'usj'], info: [timed('10:00', '13:30'), {}, NINE_TO_SEVEN] });
  assert.deepEqual(sorted(plan), [['ajinoya', 'castle'], ['harukas', 'kuromon'], ['usj']]);
});

test('도착한 곳 앞과 떠나는 곳 뒤에는 넣지 않는다', () => {
  // 화요일 9시부터 10시까지만 연다. 공항 1시간 뒤에 가면 이미 닫았다
  rememberHours(idOf('ajinoya'), hours(9, 10, [TUE]));
  assert.deepEqual(ease([['castle'], ['ajinoya', 'glico'], ['airport']], { fixed: ['airport'], info: [{}, {}, timed('09:00')] }).plan,
    [['castle'], ['glico'], ['ajinoya', 'airport']]);
  // 일요일 11시부터 12시까지만 연다. 공항보다 먼저 들르는 길이 짧지만 도착한 뒤에만 갈 수 있다
  rememberHours(idOf('ajinoya'), hours(11, 12, [SUN]));
  assert.deepEqual(ease([['airport', 'castle'], [osaka('ajinoya', { lat: 34.4, lng: 135.2 }), 'glico']], { fixed: ['airport'], info: [timed('10:00')] }).plan,
    [['airport', 'ajinoya', 'castle'], ['glico']]);
});

test('50km 넘게 돌아가야 하는 날과 같은 장소가 이미 있는 날로는 옮기지 않는다', () => {
  const far = ease([[osaka('castle', { lat: 35.68, lng: 139.77 })], ['ajinoya', 'glico']]);
  assert.equal(far.itinerary, far.given);
  const again = osaka('ajinoya', { id: `${idOf('ajinoya')}~`, place_id: idOf('ajinoya') });
  const twice = ease([['ajinoya', 'castle'], [again, 'glico']]);
  assert.equal(twice.itinerary, twice.given);
});

test('그대로인 구간에 적어 둔 이동 시간은 센다', () => {
  // 3일차: 관람차 60분, 유니버설 540분. 관람차에서 유니버설로 가는 30분을 적어 두어 30분을 넘긴다
  const plan = [['castle'], [], ['wheel', osaka('usj', travel(30))]];
  const { plan: next, itinerary } = ease(plan, { fixed: ['usj'], info: [{}, {}, NINE_TO_SEVEN] });
  assert.deepEqual(next[2], ['usj']);
  assert.equal(itinerary.day3[0].travel.min, 30, '지울지는 받는 쪽이 정한다');
});

test('2주 동안 날마다 쉬는 곳이 하나씩 있어도 모두 여는 날로 옮긴다', () => {
  const lodging = osaka('hotel');
  const plan = Array.from({ length: 14 }, (_, day) => Array.from({ length: 5 }, (_, i) => {
    const id = idOf(`long-${day}-${i}`);
    rememberHours(id, hours(0, 23, EVERY_DAY.filter((weekday) => i || weekday !== day % 7))); // 날마다 첫 곳이 쉰다
    return { id, name: id, lat: 34.6 + ((i * 37 + day * 11) % 120) / 1000, lng: 135.42 + ((i * 53 + day * 29) % 120) / 1000, stayMin: 50 };
  }));
  const { itinerary, moved } = ease(plan, { info: Array(13).fill({ lodging }) });
  assert.deepEqual(toDays(itinerary).flatMap((places, day) => places.filter(({ id }) => id.endsWith('-0') && Number(id.split('-')[2]) % 7 === day % 7)), []);
  assert.deepEqual([moved.length, toDays(itinerary).flat().length], [14, 70]);
});

test('장소와 문제가 많아도 순서를 다시 정해 보는 횟수에 끝이 있다', () => {
  let asked = 0;
  const count = 5;
  const plan = Array.from({ length: count }, (_, day) => Array.from({ length: 12 }, (_, i) => {
    const id = `osaka-many-${day}-${i}`;
    rememberHours(id, hours(0, 23, EVERY_DAY.filter((weekday) => weekday !== day))); // 모두 배정된 날에 쉰다
    return { id, name: id, lat: 34.6 + i / 100, lng: 135.4 + day / 100, stayMin: 50 };
  }));
  const { plan: next } = ease(plan, { info: Array(4).fill({ lodging: osaka('hotel') }), time: () => { asked++; return { mode: 'TRANSIT', min: 30 }; } });
  assert.deepEqual(next.flat().toSorted(), plan.flat().map(({ id }) => keyOf(id)).toSorted(), '빠지거나 겹치는 곳이 없다');
  assert.ok(asked < 20_000, `이동 시간을 읽은 횟수: ${asked}`);
});

// ---- 남은 문제 ----
/** plan을 그대로 둔 결과의 안내. 장소마다 [일차들, 이름, 사유]다. */
function warn(plan, { fixed = [], info = [], moved = [], time = () => null } = {}) {
  const itinerary = fromDays(plan.map((day) => day.map((item) => (typeof item === 'string' ? osaka(item) : item))));
  const dayInfo = Object.fromEntries(info.map((value, i) => [`day${i + 1}`, value ?? {}]));
  return courseWarnings({ itinerary, dayInfo, calendar: calendarOf(plan.length), count: plan.length,
    locks: new Map(fixed.map((key) => [idOf(key), 'pinned'])), moved }, time).map(({ days, name, text }) => [days.join(), name, text]);
}

test('쉬는 곳에는 고정했는지와 여행 중 여는 날을 덧붙인다', () => {
  const plan = [['castle'], ['ajinoya', 'glico'], [], []];
  assert.deepEqual(warn(plan), [['2', nameOf('ajinoya'), '쉬는 날이에요 · 1, 3, 4일차에 열어요']]);
  assert.deepEqual(warn(plan, { fixed: ['ajinoya'] }), [['2', nameOf('ajinoya'), '쉬는 날이에요 · 날짜를 고정해 두었어요 · 1, 3, 4일차에 열어요']]);
  rememberHours(idOf('ajinoya'), hours(11, 22, [5, 6]));
  assert.deepEqual(warn(plan), [['2', nameOf('ajinoya'), '쉬는 날이에요 · 여행 기간에 여는 날이 없어요']]);
});

test('하루 한도를 넘긴 분은 이동 시간이 비어 있으면 최소라고 적는다', () => {
  const day3 = ['usj', 'wheel', 'kaiyukan'];
  const info = [{}, {}, NINE_TO_SEVEN];
  const walk = (from, to) => (keyOf(from.id) === 'wheel' && keyOf(to.id) === 'kaiyukan' ? { mode: 'WALK', min: 5 } : null);
  const overOf = (places, more) => warn([[], [], places], { info, ...more }).filter(([, name]) => name === null); // 장소마다의 영업시간은 뺀다
  assert.deepEqual(overOf(day3, { time: walk }), [['3', null, '최소 2시간 5분 초과 · 이동 1구간 미입력']]);
  assert.deepEqual(overOf(day3, { time: minutes(20), fixed: day3 }), [['3', null, '2시간 40분 초과 · 모두 날짜를 고정해 두었어요']]);
  assert.deepEqual(overOf(['wheel', 'usj']), [['3', null, '이동 1구간에 쓸 시간이 없어요']]);
});

test('시각을 정한 날에 이동 시간이 비어 있으면 끝나는지 모른다고 한 줄로 모으고, 정하지 않은 날은 말하지 않는다', () => {
  const [lodging, evening] = [osaka('hotel'), { startTime: '09:00', endTime: '21:00' }];
  assert.deepEqual(warn([['castle', 'glico'], ['kuromon', 'harukas'], ['usj'], []], { info: [{ lodging }, { lodging }, { lodging, ...NINE_TO_SEVEN }] }),
    [['3', null, '이동 2구간 미입력 · 시간 안에 끝나는지 아직 몰라요']]);
  assert.deepEqual(warn([['castle', 'glico'], [], ['usj', 'umeda']], { info: [NINE_TO_SEVEN, {}, evening] }),
    [['1,3', null, '이동 2구간 미입력 · 시간 안에 끝나는지 아직 몰라요']]);
  assert.deepEqual(warn([['castle', 'glico'], [], ['usj']], { info: [NINE_TO_SEVEN, {}, NINE_TO_SEVEN], time: minutes(20) }), []);
});

test('영업시간과 맞지 않는 곳과, 옮겼지만 확인하지 못한 곳도 알린다', () => {
  assert.deepEqual(warn([['castle']], { info: [{ startTime: '17:00' }] }), [['1', nameOf('castle'), '18:00에 닫아요 · 머무는 시간이 모자라요']]);
  rememberHours(idOf('wheel'), null);
  const moved = [{ id: idOf('wheel'), from: 3, to: 1 }, { id: idOf('kaiyukan'), from: 3, to: 2 }];
  assert.deepEqual(warn([['wheel'], ['kaiyukan'], ['usj']], { moved }), [['1', nameOf('wheel'), '이날 여는지 몰라요 · 3일차에서 옮겼어요']]);
  assert.deepEqual(warn([[], ['wheel', 'kaiyukan'], ['usj']], { moved }), [], '손으로 다시 옮기면 더는 말하지 않는다');
  const leaving = [{ id: idOf('ajinoya'), from: 2, to: 3 }];
  assert.deepEqual(warn([[], [], ['ajinoya', 'airport']], { moved: leaving, fixed: ['airport'] }), [['3', nameOf('ajinoya'), '떠나는 날 시각에 맞는지 몰라요 · 2일차에서 옮겼어요']]);
  assert.deepEqual(warn([[], [], ['ajinoya', 'airport']], { moved: leaving, fixed: ['airport'], info: [{}, {}, { startTime: '11:00', endTime: '19:00' }], time: minutes(60) }), []);
});

// ---- 화면 ----

const nested = { // 안에 그려지는 것을 먼저 적는다
  TabButton: 'components/TabButton.jsx', DayTotal: 'components/DayTotal.jsx', ItineraryListOptimized: 'components/ItineraryListOptimized.jsx',
  PlanComparison: 'components/PlanComparison.jsx', CourseWarnings: 'components/CourseWarnings.jsx', MapPage: 'pages/MapPage.jsx',
};
const textOf = (node) => (Array.isArray(node) ? node.map(textOf).join('') : typeof node === 'object' ? textOf(node?.props?.children) : typeof node === 'boolean' ? '' : String(node ?? ''));
const button = (ui, label) => ui.find((node) => node.type === 'button' && (label instanceof RegExp ? label.test(textOf(node).trim()) : textOf(node).trim() === label))[0];
const press = (ui, label) => { assert.ok(button(ui, label), `버튼이 있어야 함: ${label}`); return ui.press(button(ui, label)); };
const OPTIMIZE = /코스로 최적화하기$|^다시 최적화$/;
const SAVE = /^(다시 )?저장$/;

/** 편집 화면을 연다. answer(places)는 순서 계산의 답이고, 저장 직전 질문은 ui.asked에 남고 reply()로 답한다. */
async function open(t, answer, { now = '2026-12-20', ...options }) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(`${now}T12:00:00Z`) }); // 떠나기 전
  const [sent, asked] = [[], []];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    sent.push(url);
    const plan = await answer(JSON.parse(init.body).places);
    return { ok: true, status: 200, json: async () => ({ optimized_places: plan.map((places, d) => places.map((place, i) => ({ ...place, day: d + 1, visit_order: i + 1, dist_from_prev_km: 1 }))) }) };
  };
  t.after(() => { globalThis.fetch = real; });
  const window = fakeWindow({ confirm: (text) => { asked.push(text); return ui.reply(text); } });
  window.history.back = () => window.history.go(-1);
  const ui = await openScreen('map.jsx', { nested, viteEnv: { VITE_GOOGLE_MAPS_API_KEY: 'test-only' }, window, ...options });
  Object.assign(ui, { sent, asked, reply: () => true });
  t.after(ui.close);
  await ui.settle();
  await press(ui, /^나의 일정/);
  return ui;
}
/** 저장해 둔 오사카 일정을 열고 fixed만 날짜를 고정한다. fixed가 없으면 모두 고정된 그대로 둔다. 순서 계산은 날짜별 이름 plan으로 답한다. */
async function openTrip(t, { plan = SERVER_PLAN, fixed = ['usj', 'airport'], route = osakaRoute(), unknown, put = () => 55, before = async () => {}, now } = {}) {
  const answer = async (places) => { await before(); return plan.map((keys) => keys.map((key) => places.find(({ place_id: id }) => id === idOf(key))).filter(Boolean)); };
  const ui = await open(t, answer, { now, params: { routeId: 'hash-55' }, api: { get: () => route, google: osakaGoogle(unknown), put } });
  await ui.settle(); // 장소 정보까지 받는다
  if (!fixed) return ui;
  await press(ui, '날짜 고정 모두 풀기');
  for (const key of fixed) await ui.press(ui.find('rp-pin').find((node) => node.props['aria-label'].startsWith(nameOf(key))));
  return ui;
}
/** 날짜마다 화면에 있는 장소. */
const shown = (ui) => ui.find('day-box').map((box) => {
  const found = [];
  const walk = (node) => {
    if (Array.isArray(node)) node.forEach(walk);
    else if (node?.type === 'place-card') found.push(keyOf(node.props.place.place_id ?? node.props.place.id));
    else if (typeof node?.type === 'function') walk(node.type(node.props));
    else if (node?.props) walk(node.props.children);
  };
  walk(box);
  return found;
});
const sentPlan = ({ body }) => body.places.map((places) => places.map(({ placeId }) => keyOf(placeId)));
const notes = (ui) => ui.find('rp-course-check').flatMap((box) => [box.props.children].flat(9)).filter((node) => node?.type === 'ul').flatMap((list) => list.props.children).map((row) => textOf(row));
const remove = async (ui, key) => {
  const { props } = ui.find('place-card').find((node) => node.props.place.name === nameOf(key));
  props.onDelete(props.place.id);
  ui.refresh();
  await ui.settle();
};
const NO_HOTEL = () => osakaRoute(DRAFT_PLAN, daysOf(null));

test('오사카 5일: 월요일에 쉬는 식당과 19시를 넘기는 두 곳을 다른 날로 옮기고, 고정한 날짜와 숙소와 장소 수는 그대로다', async (t) => {
  const ui = await openTrip(t);
  await press(ui, OPTIMIZE);
  assert.deepEqual(sorted(shown(ui)), sorted(HAND_PLAN));
  assert.doesNotMatch(ui.text, /쉬는 날이에요|초과/);
  const day3 = textOf(ui.find('rp-day-total')[2]);
  assert.match(day3, /남는 시간 계산 전.*미입력 2구간 제외/, '유니버설에서 숙소까지 오가는 시간을 모른다');
  assert.doesNotMatch(day3, /1시간 남음/);
  assert.equal(ui.sent.length, 1, '순서 계산 말고 다른 요청은 없다');
  await press(ui, SAVE);
  const [{ body }] = ui.log.put;
  assert.deepEqual(sentPlan({ body }), shown(ui), '보이는 순서 그대로 저장한다');
  assert.deepEqual(body.days.map(({ startTime, endTime, lodging }) => [startTime, endTime, lodging?.placeId ?? null]),
    [[null, null, idOf('hotel')], [null, null, idOf('hotel')], ['09:00', '19:00', idOf('hotel')], [null, null, idOf('hotel')], [null, null, null]]);
});

test('복원하면 옮기기 전의 날짜, 고정, 적어 둔 이동 시간이 돌아온다', async (t) => {
  const route = osakaRoute();
  const travel = { mode: 'TRANSIT', min: 25, source: 'manual' };
  const legs = [['glico', 'castle'], ['ajinoya', 'glico'], ['tsutenkaku', 'kuromon']].map(([key]) => key);
  for (const place of route.places[0]) if (legs.includes(keyOf(place.googlePlaceId))) place.travel = { ...travel };
  const ui = await openTrip(t, { route });
  const seen = () => ui.find('place-card').map(({ props: { place } }) => [keyOf(place.place_id), place.travel?.min ?? null]);
  const first = [shown(ui), seen(), ui.find('rp-pin').map((node) => node.props['aria-pressed'])];
  await press(ui, OPTIMIZE);
  assert.equal(new Map(seen()).get('ajinoya'), null, '앞 장소가 달라진 구간의 시간은 지운다');
  await press(ui, '전후 비교');
  await press(ui, '이전 일정으로 복원');
  assert.deepEqual([shown(ui), seen(), ui.find('rp-pin').map((node) => node.props['aria-pressed'])], first);
  assert.deepEqual(notes(ui), []);
});

test('고른 안만 옮기고, 다른 안과 남겨 둔 장소는 그날에 그대로 저장한다', async (t) => {
  const days = daysOf(null);
  const [, other, spare] = osakaRoute([[], ['ajinoya', 'glico'], ['ajinoya']]).places; // 2일차에 쉬는 식당도 있다
  days[1] = { ...days[1], otherPlans: [{ plan: 'B', places: other }], spare };
  const ui = await openTrip(t, { route: osakaRoute(DRAFT_PLAN, days) });
  await press(ui, OPTIMIZE);
  assert.deepEqual(sorted(shown(ui)), sorted(HAND_PLAN));
  await press(ui, SAVE);
  const [{ body }] = ui.log.put;
  const keysOf = (places) => places.map(({ placeId }) => keyOf(placeId));
  assert.deepEqual(body.days.map((day) => [day.plan, day.otherPlans.map(({ plan, places }) => [plan, keysOf(places)]), keysOf(day.spare)]),
    [['A', [], []], ['A', [['B', ['ajinoya', 'glico']]], ['ajinoya']], ['A', [], []], ['A', [], []], ['A', [], []]]);
});

test('기다리는 동안 여행 시작일을 바꾸면 바뀐 요일로 본다', async (t) => {
  let release;
  const waiting = new Promise((resolve) => { release = resolve; });
  const ui = await openTrip(t, { route: NO_HOTEL(), before: () => waiting });
  await press(ui, '제목·날짜 수정');
  await press(ui, OPTIMIZE);
  ui.find((node) => node.props.onApply)[0].props.onApply({ title: '연말 오사카', startDate: '2026-12-29', endDate: '2027-01-02' }, 5); // 화요일부터라 월요일이 없다
  ui.refresh();
  release();
  await ui.settle();
  assert.ok(shown(ui)[1].includes('ajinoya'));
});

test('여행 이튿날 다시 최적화하면 쉬는 식당을 지난 첫날이 아니라 남은 날로 옮긴다', async (t) => {
  const ui = await openTrip(t, { now: '2026-12-28' });
  await press(ui, OPTIMIZE);
  assert.deepEqual(shown(ui).map((places) => places.includes('ajinoya')), [false, false, false, true, false]);
});

test('날짜를 정하지 않은 장소를 저장하다 나누기를 골라도 휴무를 피한다', async (t) => {
  rememberHours(searched(1).id, hours(9, 18, EVERY_DAY.filter((day) => day !== MON)));
  const ui = await open(t, (places) => [[places[1]], [places[0]]], { state: { schedule: { startDate: START, endDate: '2026-12-28', diffDays: 1 } } });
  for (const n of [1, 2]) { addFromMap(ui, searched(n)); ui.refresh(); }
  ui.log.choose = () => 'split';
  await press(ui, SAVE);
  assert.deepEqual(sorted(shown(ui)), [[searched(1).id, searched(2).id], []]);
  assert.deepEqual(ui.log.post, [], '나눈 결과를 본 뒤 직접 저장한다');
});

// ---- 결과와 저장 직전의 안내 ----
const CLOSED = `2일차 ${nameOf('ajinoya')} 쉬는 날이에요 · 날짜를 고정해 두었어요 · 1, 3, 4, 5일차에 열어요`;
const OVER = '3일차 최소 2시간 초과 · 이동 2구간 미입력 · 모두 날짜를 고정해 두었어요';
const fixedTrip = (t, more) => openTrip(t, { fixed: null, route: osakaRoute(SERVER_PLAN, daysOf(null)), ...more });

test('줄이지 못한 문제는 결과에 일차와 사유로 남고, 고치면 그 줄이 사라진다', async (t) => {
  const ui = await fixedTrip(t);
  assert.deepEqual(notes(ui), [], '최적화하기 전에는 말하지 않는다');
  await press(ui, OPTIMIZE);
  assert.deepEqual(sorted(shown(ui)), sorted(SERVER_PLAN));
  assert.deepEqual(notes(ui).map((line) => line.replace(/\s+/g, ' ').trim()), [CLOSED, OVER]);
  assert.match(textOf(ui.find('rp-day-total')[2]), /최소 2시간 초과/, '날짜 아래의 합계와 같은 수다');
  await remove(ui, 'ajinoya');
  assert.equal(notes(ui).length, 1);
  for (const key of ['wheel', 'kaiyukan']) await remove(ui, key);
  assert.deepEqual(notes(ui), []);
  await press(ui, SAVE);
  assert.deepEqual([ui.asked, ui.log.put.length], [[], 1], '남은 문제가 없으면 묻지 않는다');
});

test('남은 문제는 목록과 함께 움직이고, 새 결과가 나올 때만 그 자리로 올린다', async (t) => {
  const ui = await fixedTrip(t);
  const raised = () => (ui.log.scrolls ?? []).filter(({ node }) => node.props.className === 'rp-course-check').length;
  await press(ui, OPTIMIZE);
  const inList = [ui.find('itinerary-scroll')[0].props.children].flat(9).map((node) => node?.type?.name);
  assert.equal(inList[0], 'CourseWarnings', '목록 위에 따로 두면 작은 휴대폰에서 일정이 가려진다');
  assert.equal(raised(), 1);
  await remove(ui, 'ajinoya');
  assert.equal(raised(), 1, '고치는 동안에는 보던 자리를 지킨다');
  await press(ui, OPTIMIZE);
  assert.equal(raised(), 2);
});

test('문제가 남은 결과는 저장하기 전에 묻고, 돌아가면 아무것도 보내지 않는다', async (t) => {
  const ui = await fixedTrip(t);
  await press(ui, OPTIMIZE);
  ui.reply = () => false;
  const shownBefore = shown(ui);
  await press(ui, SAVE);
  assert.equal(ui.asked[0].replace(/\s+/g, ' '), `${CLOSED} ${OVER}`, '결과에 보이는 글과 같다');
  assert.equal(ui.asked[0].split('\n').length, 2, '한 줄에 하나씩이다');
  assert.deepEqual([ui.log.put, ui.log.post, ui.log.place, ui.log.alerts], [[], [], [], []]);
  assert.deepEqual([shown(ui), button(ui, SAVE).props.disabled], [shownBefore, false], '그대로 고치거나 다시 저장할 수 있다');

  ui.reply = () => true;
  await press(ui, SAVE);
  assert.deepEqual([ui.asked.length, ui.log.put.length], [2, 1]);
  assert.deepEqual(sorted(sentPlan(ui.log.put[0])), sorted(SERVER_PLAN));
});

test('묻는 동안이나 저장하는 동안 다시 눌러도 저장은 한 번이다', async (t) => {
  let release;
  const waiting = new Promise((resolve) => { release = resolve; });
  const ui = await fixedTrip(t, { put: () => waiting });
  await press(ui, OPTIMIZE);
  const { onClick } = button(ui, SAVE).props;
  onClick({});
  onClick({});
  await ui.settle();
  onClick({});
  await ui.settle();
  release(55);
  await ui.settle();
  assert.equal(ui.log.put.length, 1);
});

test('확인한 내용 그대로 다시 저장할 때는 또 묻지 않고, 문제가 달라지면 다시 묻는다', async (t) => {
  let fail = true;
  const ui = await fixedTrip(t, { put: () => { if (fail) throw httpError(500); return 55; } });
  await press(ui, OPTIMIZE);
  await press(ui, SAVE);
  await press(ui, SAVE);
  assert.deepEqual([ui.asked.length, ui.log.put.length], [1, 2]);
  await remove(ui, 'ajinoya');
  fail = false;
  await press(ui, SAVE);
  assert.deepEqual([ui.asked.length, ui.log.put.length], [2, 3]);
});

test('최적화하지 않은 일정은 문제가 있어도 전처럼 바로 저장한다', async (t) => {
  const ui = await fixedTrip(t);
  assert.match(ui.text, /쉬는 날이에요/);
  await press(ui, SAVE);
  assert.deepEqual([ui.asked, ui.log.put.length], [[], 1]);
});

test('새 일정은 문제를 먼저 묻고, 돌아가면 제목도 묻지 않고 만들지 않는다', async (t) => {
  rememberHours(searched(1).id, hours(9, 18, [TUE, WED]));
  const ui = await open(t, (places) => [[], places], { state: { schedule: { startDate: START, endDate: '2026-12-28', diffDays: 1 } }, api: { post: () => 55 } });
  await ui.press(ui.find('rp-day')[1]);
  addFromMap(ui, searched(1));
  ui.refresh();
  await press(ui, OPTIMIZE);
  assert.match(notes(ui).join(), /2일차.*장소 1.*쉬는 날이에요.*여행 기간에 여는 날이 없어요/);
  ui.reply = () => false;
  await press(ui, SAVE);
  assert.deepEqual([ui.asked.length, ui.log.prompts, ui.log.post], [1, [], []]);
  ui.reply = () => true;
  await press(ui, SAVE);
  assert.deepEqual([ui.asked.length, ui.log.prompts.length, ui.log.post.length], [2, 1, 1]);
});

test('숙소에 오가는 시간이 비어 있으면 끝나는지 모른다고 알리고, 적은 만큼 다시 센다', async (t) => {
  const ui = await openTrip(t);
  await press(ui, OPTIMIZE);
  const seen = () => notes(ui).map((line) => line.replace(/\s+/g, ' ').trim());
  assert.deepEqual(seen(), ['3일차 이동 2구간 미입력 · 시간 안에 끝나는지 아직 몰라요']);
  // 3일차 유니버설로 가는 길과 돌아오는 길에 시간을 적는다
  const write = async (min) => {
    for (const end of ['to', 'from']) {
      ui.find((node) => node.props.leg && keyOf(node.props.leg[end].place_id ?? '') === 'usj')[0].props.onChange({ mode: 'TRANSIT', min, source: 'manual' });
      ui.refresh();
      await ui.settle();
    }
  };
  await write(40);
  assert.deepEqual(seen(), ['3일차 20분 초과 · 모두 날짜를 고정해 두었어요']);
  await write(20);
  assert.deepEqual(seen(), []);
  await press(ui, SAVE);
  assert.deepEqual([ui.asked, ui.log.put.length], [[], 1]);
});

test('영업시간을 모르는 곳을 옮겼으면 어디서 옮겼는지와 함께 알린다', async (t) => {
  rememberHours(idOf('wheel'), null);
  const ui = await openTrip(t, { unknown: ['wheel'], route: NO_HOTEL() });
  await press(ui, OPTIMIZE);
  assert.deepEqual(sorted(shown(ui)), sorted(HAND_PLAN));
  assert.deepEqual(notes(ui).map((line) => line.replace(/\s+/g, ' ').trim()), [`4일차 ${nameOf('wheel')} 이날 여는지 몰라요 · 3일차에서 옮겼어요`]);
});

test('안내는 지도에서 이동 시간을 받을 때마다 스스로 다시 읽고, 화면을 닫으면 멈춘다', async () => {
  const listeners = new Set();
  const routeTimes = { timesVersion: () => 0, subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener); } };
  const ui = await openScreen('components/CourseWarnings.jsx', { props: { read: () => [] }, modules: { routeTimes } });
  assert.equal(listeners.size, 1, '문제가 없을 때도 기다린다');
  ui.close();
  assert.equal(listeners.size, 0);
});

test('지도에서 이동 시간을 늦게 받아도 안내와 저장 직전 확인이 함께 바뀐다', async (t) => {
  const ui = await openTrip(t);
  await press(ui, OPTIMIZE);
  assert.equal(notes(ui).length, 1);
  const [hotel, usj] = [osaka('hotel'), osaka('usj')];
  rememberTime(hotel, usj, { mode: 'TRANSIT', durationMin: 25 });
  rememberTime(usj, hotel, { mode: 'TRANSIT', durationMin: 25 });
  ui.refresh();
  assert.deepEqual(notes(ui), []);
  await press(ui, SAVE);
  assert.deepEqual([ui.asked, ui.log.put.length], [[], 1]);
});
