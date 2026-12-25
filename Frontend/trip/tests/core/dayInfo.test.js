// 직접 찍은 장소, 숙소, 시각, 이동, 여러 안을 열고 저장할 때 잃지 않습니다. 화면에 아직 보이지 않는 값도 같습니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dragInList, openDetail, openEditor, savedRoute, searched } from './editorHarness.js';

const NONE = { stayMin: null, optional: false, travel: null, returnTravel: null };
const walk = { mode: 'WALK', min: 12, source: 'manual' };
const train = { mode: 'TRANSIT', min: 59, source: 'transitous' };
const bus = { mode: 'BUS', min: 24, source: 'manual' };
const VIEW = { name: '전망 좋은 곳', lat: 35.1, lng: 138.8 };
const HOME = { name: '친구 집', lat: 35.2, lng: 139 };
const clicked = { id: 'custom-1766361600000', isCustom: true, name: VIEW.name, lat: VIEW.lat, lng: VIEW.lng,
  formatted_address: '지도에서 선택된 위치', rating: 0, user_ratings_total: 0, photos: [], isPOI: false };
const google = (n, values) => ({ id: 100 + n, googlePlaceId: `test-place-0${n}`, custom: null, ...NONE, ...values });
const custom = (spot, values) => ({ id: null, googlePlaceId: null, custom: spot, ...NONE, ...values });
const numbered = (places) => places.map((place, i) => ({ ...place, orderIndex: i + 1 }));
const EMPTY = { startTime: null, endTime: null, lodging: null, plan: 'A', otherPlans: [], spare: [] };

/** 서버 응답. 1일차에 모든 값이 있고 2일차 숙소는 직접 찍은 곳, 3일차는 기본값입니다. */
function trip() {
  const route = savedRoute([[], [], []]);
  route.places = [
    numbered([google(1, { stayMin: 60, travel: train }), custom(VIEW, { optional: true, travel: walk }), google(2, { stayMin: 0, returnTravel: bus })]),
    [], numbered([google(3)]),
  ];
  route.days = [
    { startTime: '09:00', endTime: '18:00', lodging: { googlePlaceId: 'test-place-07', custom: null }, plan: 'B',
      otherPlans: [{ plan: 'A', places: numbered([google(2, { travel: walk }), google(4)]) }, { plan: 'C', places: numbered([custom(HOME)]) }],
      spare: numbered([google(5, { stayMin: 30, optional: true })]) },
    { ...EMPTY, endTime: '20:30', lodging: { googlePlaceId: null, custom: HOME } },
    EMPTY,
  ];
  return route;
}

const spotOf = ({ placeId, googlePlaceId, custom: spot }) => ({ placeId: placeId ?? googlePlaceId ?? null, custom: spot ?? null });
const valuesOf = (place) => ({ ...spotOf(place), stayMin: place.stayMin, optional: place.optional, travel: place.travel, returnTravel: place.returnTravel });
/** 요청과 응답에서 저장되는 값만 같은 모양으로 꺼냅니다. */
const contentOf = ({ places, days }) => ({
  places: places.map((day) => day.map(valuesOf)),
  days: days.map((day) => ({ ...day, lodging: day.lodging && spotOf(day.lodging), spare: day.spare.map(valuesOf),
    otherPlans: day.otherPlans.map(({ plan, places: list }) => ({ plan, places: list.map(valuesOf) })) })),
});
const open = async (route = trip(), options = {}) => {
  const ui = await openEditor({ routeId: 'hash-55', api: { get: () => route }, ...options });
  await ui.settle();
  return ui;
};

test('지도에서 직접 찍은 장소는 이름과 위치를 담아 저장한다', async () => {
  const ui = await openEditor({ state: { schedule: { startDate: '2026-12-28', endDate: '2026-12-28', diffDays: 0 } } });
  await ui.act(() => ui.add(searched(1)));
  await ui.act(() => ui.add(clicked));
  await ui.act(() => ui.save());
  assert.deepEqual(ui.log.alerts.filter((text) => /저장할 수 없/.test(text)), []);
  assert.deepEqual(contentOf(ui.log.post[0].body), {
    places: [[{ placeId: 'test-place-01', custom: null, ...NONE }, { placeId: null, custom: VIEW, ...NONE }]], days: [EMPTY],
  });
});

test('저장된 일정을 열어 그대로 저장하면 받은 값을 모두 돌려보낸다', async () => {
  const ui = await open();
  await ui.act(() => ui.update());
  assert.deepEqual(contentOf(ui.log.put[0].body), contentOf(trip()));
  assert.equal(ui.window.fire('beforeunload').defaultPrevented, false);
});

test('다시 연 직접 찍은 장소는 이름, 위치, 순서가 같고 Google에 묻지 않는다', async () => {
  const detail = await openDetail({ id: 'hash-55', api: { get: trip } });
  await detail.settle();
  assert.equal(detail.view, 'ready');
  const ui = await open();
  for (const { itinerary } of [detail, ui]) {
    assert.deepEqual(itinerary.day1.map((place) => place.name), ['장소 1', VIEW.name, '장소 2']);
    const { name, lat, lng, isCustom, optional, travel } = itinerary.day1[1];
    assert.deepEqual({ name, lat, lng, isCustom, optional, travel }, { ...VIEW, isCustom: true, optional: true, travel: walk });
  }
  assert.deepEqual([...ui.log.google].sort(), [1, 2, 3, 4, 5, 7].map((n) => `test-place-0${n}`), '숙소와 다른 안까지 한 번씩만 묻는다');
  assert.deepEqual(ui.log.alerts, []);
});

test('새 값이 없는 응답도 연다', async () => {
  const ui = await open(savedRoute([[1], [2]]));
  await ui.act(() => ui.update());
  assert.deepEqual(contentOf(ui.log.put[0].body), {
    places: [[{ placeId: 'test-place-01', custom: null, ...NONE }], [{ placeId: 'test-place-02', custom: null, ...NONE }]], days: [EMPTY, EMPTY],
  });
});

test('최적화해도 직접 찍은 장소와 값이 남고, 앞 장소가 달라진 이동만 버린다', async () => {
  // 서버는 이동 값을 모르는 채로 그대로 돌려줄 수 있다
  // 숙소가 있는 날은 숙소 기준으로 순서를 다시 정한다. 그 경우는 lodging.test.js가 본다.
  const route = trip();
  route.days[0].lodging = null;
  const ui = await open(route, { optimize: ({ places: [a, view, b, c] }) => ({ optimized_places: [[b, a, view], [], [c]] }) });
  await ui.act(() => ui.optimize());
  assert.deepEqual(ui.log.alerts, []);
  await ui.act(() => ui.update());
  const [day] = contentOf(ui.log.put[0].body).places;
  // 저장한 일정의 첫날 첫 장소(1)는 자리를 지켜 이동 값도 남는다. 전망은 앞 장소가 2로 바뀌어 비운다.
  assert.deepEqual(day, [
    { placeId: 'test-place-01', custom: null, ...NONE, stayMin: 60, travel: train },
    { placeId: 'test-place-02', custom: null, ...NONE, stayMin: 0 },
    { placeId: null, custom: VIEW, ...NONE, optional: true },
  ]);
  assert.deepEqual(contentOf(ui.log.put[0].body).days, contentOf(route).days);
});

test('장소를 옮기거나 지우거나 더해도 앞 장소가 달라진 이동만 버린다', async () => {
  const travels = (ui) => ui.itinerary.day1.map(({ travel, returnTravel }) => [travel, returnTravel]);
  const moved = await open();
  await moved.act(() => moved.drag(dragInList(2, 1, 'day1'))); // 1, 2, 전망
  assert.deepEqual(travels(moved), [[train, null], [null, null], [null, null]]);
  const removed = await open();
  await removed.act(() => removed.remove(removed.itinerary.day1[0].id));
  assert.deepEqual(travels(removed), [[null, null], [null, bus]]);
  const added = await open();
  await added.act(() => added.chooseDay('day1'));
  await added.act(() => added.add(searched(6)));
  assert.deepEqual(travels(added).slice(0, 3), [[train, null], [walk, null], [null, null]]);
});

test('숙소나 다른 안에 Google ID도 위치도 없는 장소가 있으면 보내지 않고 이름을 알린다', async () => {
  const { toPayload, unsavablePlaces } = await import('../../src/lib/dayInfo.js');
  const dining = { id: 'dining_x', name: '번호 없는 식당', lat: 1, lng: 2 };
  const day = { startTime: null, endTime: null, lodging: null, plan: 'A', otherPlans: [], spare: [] };
  for (const info of [{ lodging: dining }, { spare: [dining] }, { otherPlans: [{ plan: 'B', places: [dining] }] }]) {
    assert.deepEqual(unsavablePlaces({ day1: [searched(1)] }, { day1: { ...day, ...info } }), [dining]);
  }
  assert.deepEqual(unsavablePlaces({ day1: [clicked, { id: 'custom-1', isCustom: true, name: '위치 없음' }] }, {}).map((p) => p.name), ['위치 없음']);

  // 서버가 거절할 조합은 만들지 않는다: 마지막 날의 숙소, 마지막이 아닌 장소의 returnTravel, 출처 없는 분, 기간 밖의 날
  const info = { ...day, lodging: { ...searched(7), googlePlaceId: 'test-place-07' } };
  const { places, days } = toPayload({ day1: [{ ...searched(1), returnTravel: bus, travel: { mode: 'CAR', min: 9 } }, { ...searched(2), returnTravel: bus }] },
    { day1: info, day2: info, day3: info }, 2);
  assert.deepEqual(places.map((list) => list.map(({ travel, returnTravel }) => [travel, returnTravel])),
    [[[{ mode: 'CAR', min: null, source: null }, null], [null, bus]], []]);
  assert.deepEqual(days.map(({ lodging }) => lodging), [{ placeId: 'test-place-07', custom: null }, null]);
});

test('이전 일정으로 되돌리면 그때의 이동도 돌아온다', async () => {
  const { dropStaleTravel } = await import('../../src/lib/dayInfo.js');
  const before = { day1: [{ id: 'a', travel: train }, { id: 'b', travel: walk }, { id: 'c', travel: bus }] };
  const [a, b, c] = before.day1;
  const after = dropStaleTravel(before, { day1: [a, c, b] });
  assert.deepEqual(after.day1.map(({ travel }) => travel), [train, null, null]);
  assert.equal(dropStaleTravel(after, before), before);
  assert.equal(dropStaleTravel(before, { ...before, day2: [] }).day1, before.day1);
  // 날짜가 바뀌면 떠나는 숙소가 달라진다. 미지정 목록에는 앞 장소가 없다.
  assert.deepEqual(dropStaleTravel(before, { day1: [], day2: [a, b] }).day2.map(({ travel }) => travel), [null, walk]);
  assert.deepEqual(dropStaleTravel(before, { day0: [a, b], day1: [] }).day0.map(({ travel }) => travel), [null, null]);
});
