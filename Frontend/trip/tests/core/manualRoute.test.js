// 설문과 AI 없이 장소를 골라 바로 저장하고, 다시 열어 고치는 흐름.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import process from 'node:process';
import { openEditor, searched, sentIds, dragInList } from './editorHarness.js';

const id = (n) => `demo-place-0${n}`;
const demoPlace = (n) => ({ id: id(n), name: `[예제] 장소 ${n}`, formatted_address: `예제 주소 ${n}`,
  lat: 37 + n / 100, lng: 127 + n / 100, rating: 0, reviews: 0, photos: [] });
const days = (list) => list.map((day) => day.map(id));
const FIVE_DAYS = { schedule: { startDate: '2026-12-01', endDate: '2026-12-05', diffDays: 4 } };
const PLAN = [[1, 2], [3], [], [4, 5], [6]];
const example = ({ places, days: n }) => ({ optimized_places: Array.from({ length: n }, (_, i) => places.filter((_, j) => j % n === i)) });

// Spring 계약: 장소는 googlePlaceId로 재사용하고, DB에 없는 장소가 일정에 있으면 Google을 부릅니다.
function fakeServer() {
  const places = new Map(); let route;
  const server = {
    places, googleCalls: 0, failPlace: null, failRoute: false,
    place(url, dto) {
      assert.equal(url, '/sts/api/place');
      if (dto.googlePlaceId === server.failPlace) throw new Error('합성 실패');
      if (!places.has(dto.googlePlaceId)) places.set(dto.googlePlaceId, { ...dto, id: 100 + places.size });
      return places.get(dto.googlePlaceId);
    },
    write(url, body) {
      server.googleCalls += body.places.flat().filter((p) => !places.has(p.placeId)).length;
      if (server.failRoute) throw new Error('합성 실패');
      route = body;
      return 55;
    },
    read: () => ({ ...route, places: route.places.map((day) => day.map((p, i) => ({ ...places.get(p.placeId), orderIndex: i + 1 }))) }),
  };
  server.api = { place: server.place, post: server.write, put: server.write, get: server.read };
  return server;
}

async function buildPlan(server, options = {}) {
  const ui = await openEditor({ demo: true, state: FIVE_DAYS, api: server.api, optimize: example, ...options });
  for (const [i, day] of PLAN.entries()) {
    await ui.act(() => ui.chooseDay(`day${i + 1}`));
    for (const n of day) await ui.act(() => ui.add(demoPlace(n)));
  }
  return ui;
}

test('5일 6장소를 직접 배치하고 순서를 바꿔 최적화 없이 저장한 뒤 다시 열어 고친다', async () => {
  const server = fakeServer();
  const ui = await buildPlan(server);
  await ui.act(() => ui.drag(dragInList(0, 1, 'day1')));
  assert.equal(ui.isOptimized, false);
  await ui.act(() => ui.save());
  const saved = days([[2, 1], [3], [], [4, 5], [6]]);
  assert.deepEqual(sentIds(ui.log.post[0]), saved);
  assert.equal(ui.log.post[0].body.endDate, '2026-12-05');
  assert.deepEqual(ui.log.navigate, ['/mapdetail/hash-55']);

  const again = await openEditor({ demo: true, routeId: 'hash-55', api: server.api });
  await again.settle();
  assert.deepEqual(Object.values(again.itinerary).map((day) => day.map((p) => p.place_id)), saved);
  await again.act(() => again.drag(dragInList(0, 1, 'day4')));
  await again.act(() => again.update());
  assert.deepEqual(sentIds(again.log.put[0]), days([[2, 1], [3], [], [5, 4], [6]]));

  assert.equal(server.places.size, 6);
  assert.equal(server.googleCalls, 0);
  assert.equal(ui.log.optimize.length + ui.log.generate.length + again.log.generate.length, 0);
});

test('예제 최적화는 실제 경로 계산이 아님을 알리고 장소를 모두 유지한다', async () => {
  const server = fakeServer();
  const ui = await buildPlan(server);
  await ui.act(() => ui.optimize());
  assert.match(ui.log.alerts.at(-1), /실제 이동 경로/);
  await ui.act(() => ui.save());
  assert.deepEqual(sentIds(ui.log.post[0]), days(PLAN)); // 날짜를 직접 고른 장소는 그 날짜에 남는다
  assert.equal(server.googleCalls, 0);
});

test('날짜를 고르지 않고 담은 예제 장소는 예제 규칙대로 날짜에 나눈다', async () => {
  const server = fakeServer();
  const ui = await openEditor({ demo: true, state: FIVE_DAYS, api: server.api, optimize: example });
  for (const n of [1, 2, 3, 4, 5, 6]) await ui.act(() => ui.add(demoPlace(n)));
  await ui.act(() => ui.optimize());
  await ui.act(() => ui.save());
  assert.deepEqual(sentIds(ui.log.post[0]), days([[1, 6], [2], [3], [4], [5]]));
});

test('예제 최적화가 실패해도 직접 배치한 일정을 그대로 저장할 수 있다', async () => {
  const server = fakeServer();
  const ui = await buildPlan(server, { optimize: () => { throw new Error('합성 실패'); } });
  await ui.act(() => ui.optimize());
  await ui.act(() => ui.save());
  assert.deepEqual(sentIds(ui.log.post[0]), days(PLAN));
});

test('예제 장소 등록이 실패하면 일정을 보내지 않고, 다시 저장하면 등록된 장소를 재사용한다', async () => {
  const server = fakeServer();
  const ui = await buildPlan(server);
  server.failPlace = id(4);
  await ui.act(() => ui.save());
  assert.equal(ui.log.post.length, 0);
  assert.match(ui.log.alerts.join(), /저장하지 않았습니다/);
  server.failPlace = null;
  await ui.act(() => ui.save());
  assert.deepEqual(sentIds(ui.log.post[0]), days(PLAN));
  assert.equal(server.places.size, 6);
});

test('일정 저장이 실패하면 화면을 옮기지 않고 편집 내용을 유지한다', async () => {
  const server = fakeServer();
  const ui = await buildPlan(server);
  server.failRoute = true;
  await ui.act(() => ui.save());
  assert.deepEqual(ui.log.navigate, []);
  assert.deepEqual(Object.values(ui.itinerary).map((day) => day.map((p) => p.id)), days(PLAN));
});

test('같은 장소는 다른 날에도 다시 추가하지 않는다', async () => {
  const ui = await buildPlan(fakeServer());
  await ui.act(() => ui.chooseDay('day3'));
  await ui.act(() => ui.add(demoPlace(1)));
  assert.deepEqual(Object.values(ui.itinerary).map((day) => day.map((p) => p.id)), days(PLAN));
});

test('미지정 장소가 남아 있으면 등록과 저장을 시작하지 않는다', async () => {
  const ui = await openEditor({ demo: true, state: FIVE_DAYS });
  await ui.act(() => ui.add(demoPlace(1)));
  await ui.act(() => ui.save());
  assert.equal(ui.log.place.length + ui.log.post.length, 0);
  await ui.act(() => ui.drag({ type: 'PLACE', source: { droppableId: 'day0', index: 0 },
    destination: { droppableId: 'calendar-day5', index: 0 } }));
  assert.equal(ui.itinerary.day5[0].id, id(1));
  assert.equal(ui.itinerary.day0, undefined);
});

test('장소가 하나도 없는 새 일정은 저장하지 않는다', async () => {
  const ui = await openEditor({ demo: true, state: FIVE_DAYS });
  await ui.act(() => ui.save());
  assert.equal(ui.log.post.length, 0);
});

test('실제 모드에서는 예제 장소를 등록하거나 저장하지 않는다', async () => {
  const ui = await openEditor({ state: FIVE_DAYS });
  await ui.act(() => ui.chooseDay('day1'));
  await ui.act(() => ui.add(searched(1)));
  await ui.act(() => ui.add(demoPlace(1)));
  await ui.act(() => ui.save());
  assert.equal(ui.log.place.length + ui.log.post.length, 0);
  await ui.act(() => ui.remove(id(1)));
  await ui.act(() => ui.save());
  assert.deepEqual(sentIds(ui.log.post[0]).flat(), ['test-place-01']);
  assert.equal(ui.log.place.length, 0);
});

test('예제 모드에서는 서버가 Google을 찾게 될 실제 장소를 추가하지 않는다', async () => {
  const ui = await openEditor({ demo: true, state: FIVE_DAYS });
  await ui.act(() => ui.add(searched(1)));
  assert.equal(ui.list.length, 0);
});

test('날짜를 고르지 않으면 사용자의 오늘 날짜부터 3일로 저장한다', async (t) => {
  const zone = process.env.TZ;
  process.env.TZ = 'Asia/Seoul';
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-21T15:30:00Z') }); // 한국 12월 22일 00:30
  t.after(() => { mock.timers.reset(); if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; });
  const ui = await openEditor();
  await ui.act(() => ui.chooseDay('day1'));
  await ui.act(() => ui.add(searched(1)));
  await ui.act(() => ui.save());
  const { startDate, endDate } = ui.log.post[0].body;
  assert.deepEqual([startDate, endDate], ['2026-12-22', '2026-12-24']);
});

// 저장해 둔 6장소 일정을 새 화면에서 다시 엽니다(새로고침과 같습니다).
async function reopen(server, options = { demo: true }) {
  if (!server.places.size) {
    const first = await buildPlan(server);
    await first.act(() => first.save());
  }
  const ui = await openEditor({ ...options, routeId: 'hash-55', api: server.api });
  await ui.settle();
  return ui;
}
const registered = (ui) => ui.log.place.map(({ body }) => body.googlePlaceId);

for (const [name, open, press, log, registrations] of [
  ['저장', (server) => buildPlan(server), (ui) => ui.save(), 'post', 6],
  ['수정', (server) => reopen(server), (ui) => ui.update(), 'put', 0], // 조회 응답으로 이미 저장된 것을 확인한 장소
]) {
  test(`장소 등록부터 ${name}이 끝날 때까지 다시 눌러도 요청은 한 번이고, 실패하면 다시 시도할 수 있다`, async () => {
    const server = fakeServer();
    const ui = await open(server);
    let fail;
    ui.log.place.length = 0;
    server.api[log] = () => new Promise((_, reject) => { fail = reject; });
    await ui.act(() => { press(ui); press(ui); }); // 등록 중
    await ui.act(() => press(ui)); // 일정 저장 중
    assert.equal(ui.log.place.length, registrations);
    assert.equal(ui.log[log].length, 1);
    await ui.act(() => fail(new Error('합성 실패')));
    server.api[log] = server.write;
    await ui.act(() => press(ui));
    assert.equal(ui.log[log].length, 2);
    assert.deepEqual(sentIds(ui.log[log][1]), days(PLAN));
  });
}

test('저장된 예제 일정은 순서만 바꾸거나 새로고침한 뒤 수정해도 장소를 다시 등록하지 않는다', async () => {
  const server = fakeServer();
  for (const expected of [[[1, 2], [3], [], [5, 4], [6]], PLAN]) {
    const ui = await reopen(server);
    await ui.act(() => ui.drag(dragInList(0, 1, 'day4')));
    await ui.act(() => ui.update());
    assert.deepEqual(sentIds(ui.log.put[0]), days(expected));
    assert.deepEqual(registered(ui), []);
  }
  assert.equal(server.googleCalls, 0);
});

test('저장된 일정에 새 예제 장소를 더하면 그 장소만 등록한다', async () => {
  const server = fakeServer();
  const ui = await reopen(server);
  await ui.act(() => ui.remove(ui.itinerary.day1[0].id));
  await ui.act(() => ui.chooseDay('day1'));
  await ui.act(() => ui.add(demoPlace(1))); // 뺐다가 다시 넣은 장소는 이미 저장되어 있다
  await ui.act(() => ui.add(demoPlace(7)));
  await ui.act(() => ui.update());
  assert.deepEqual(sentIds(ui.log.put[0]), days([[2, 1, 7], [3], [], [4, 5], [6]]));
  assert.deepEqual(registered(ui), [id(7)]);
  assert.equal(server.googleCalls, 0);
});

test('등록이 중간에 실패하면 다음 시도에서는 확인되지 않은 장소부터 등록한다', async () => {
  const server = fakeServer();
  const ui = await buildPlan(server);
  server.failPlace = id(4);
  await ui.act(() => ui.save());
  server.failPlace = null;
  ui.log.place.length = 0;
  await ui.act(() => ui.save());
  assert.deepEqual(registered(ui), [4, 5, 6].map(id));
  assert.deepEqual(sentIds(ui.log.post[0]), days(PLAN));
  assert.equal(server.googleCalls, 0);
});

test('일정 수정이 실패하면 저장 확인을 버리고, 서버에서 사라진 장소까지 다시 등록한다', async () => {
  const server = fakeServer();
  const ui = await reopen(server);
  server.failRoute = true;
  await ui.act(() => ui.update());
  assert.deepEqual(registered(ui), []);
  server.places.clear(); // 편집하는 동안 DB를 새로 만든 경우
  server.failRoute = false;
  server.googleCalls = 0;
  await ui.act(() => ui.update());
  assert.deepEqual(registered(ui), [1, 2, 3, 4, 5, 6].map(id));
  assert.deepEqual(sentIds(ui.log.put[1]), days(PLAN));
  assert.equal(server.googleCalls, 0);
});

// 브라우저 저장소의 로그인 계정. 다른 탭에서 로그인하면 바뀝니다. 이 화면을 연 계정은 7입니다.
function signedIn(t) {
  const account = { memberId: 7 };
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true, value: { getItem: (key) => (key === 'user' ? JSON.stringify(account) : null) },
  });
  t.after(() => (before ? Object.defineProperty(globalThis, 'localStorage', before) : delete globalThis.localStorage));
  return account;
}
const shown = (ui) => Object.values(ui.itinerary).map((day) => day.map((p) => p.place_id ?? p.id));
const WITH_NEW = days([[1, 2, 7], [3], [], [4, 5], [6]]);

for (const [name, open, press, log, plan, registrations] of [
  ['새 일정 저장', (server) => buildPlan(server), (ui) => ui.save(), 'post', days(PLAN), [1, 2, 3, 4, 5, 6]],
  ['새 장소를 더한 수정', async (server) => {
    const ui = await reopen(server);
    await ui.act(() => ui.chooseDay('day1'));
    await ui.act(() => ui.add(demoPlace(7)));
    return ui;
  }, (ui) => ui.update(), 'put', WITH_NEW, [7]],
  ['새 장소가 없는 수정', (server) => reopen(server), (ui) => ui.update(), 'put', days(PLAN), []],
]) {
  test(`편집 중 다른 계정으로 바뀌면 장소도 일정도 보내지 않고, 같은 계정으로 돌아오면 이어서 저장한다: ${name}`, async (t) => {
    const account = signedIn(t);
    const server = fakeServer();
    const ui = await open(server);
    account.memberId = 8;
    await ui.act(() => press(ui));
    assert.deepEqual([ui.log.place.length, ui.log[log].length], [0, 0]);
    assert.equal(ui.log.alerts.length, 1);
    assert.match(ui.log.alerts[0], /다른 계정/);
    assert.deepEqual(shown(ui), plan);
    assert.deepEqual(ui.log.navigate, []);
    account.memberId = 7;
    await ui.act(() => press(ui));
    assert.deepEqual(registered(ui), registrations.map(id));
    assert.deepEqual(sentIds(ui.log[log][0]), plan);
    assert.equal(server.googleCalls, 0);
  });
}

for (const [when, last] of [['중간', 2], ['마지막', 6]]) {
  test(`장소를 차례로 등록하는 ${when}에 계정이 바뀌면 다음 쓰기를 멈추고, 돌아오면 남은 것만 보낸다`, async (t) => {
    const account = signedIn(t);
    const server = fakeServer();
    const ui = await buildPlan(server);
    server.api.place = (...args) => {
      if (ui.log.place.length === last) account.memberId = 8; // 이 요청의 응답을 기다리는 동안 바뀜
      return server.place(...args);
    };
    await ui.act(() => ui.save());
    assert.equal(ui.log.place.length, last);
    assert.equal(ui.log.post.length, 0);
    assert.equal(ui.log.alerts.length, 1);
    assert.match(ui.log.alerts[0], /다른 계정/);
    assert.deepEqual(shown(ui), days(PLAN));
    server.api.place = server.place;
    account.memberId = 7;
    await ui.act(() => ui.save());
    assert.deepEqual(registered(ui), [1, 2, 3, 4, 5, 6].map(id)); // 두 번의 시도를 합쳐 한 번씩
    assert.deepEqual(sentIds(ui.log.post[0]), days(PLAN));
  });
}

test('실제 모드에서는 저장된 예제 일정을 열어도 등록하거나 수정하지 않는다', async () => {
  const ui = await reopen(fakeServer(), {});
  await ui.act(() => ui.update());
  assert.equal(ui.log.place.length + ui.log.put.length, 0);
});
