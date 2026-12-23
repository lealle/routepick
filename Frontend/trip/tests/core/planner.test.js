// 일정 편집기 사이드바: 날짜 고르기, 빈 화면, 최적화 또는 현재 순서 유지, 결과 확인, 저장.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import process from 'node:process';
import { dragInList, ids, savedRoute, searched, sentIds } from './editorHarness.js';
import { httpError, lostConnection, openScreen } from './screenHarness.js';

const REAL = { VITE_GOOGLE_MAPS_API_KEY: 'test-only' };
const DEMO = { DEV: true, MODE: 'docker', SSR: true, ROUTEPICK_LOCAL_API: true };
const nested = {
  TabButton: 'components/TabButton.jsx', ItineraryListNormal: 'components/ItineraryListNormal.jsx',
  ItineraryListOptimized: 'components/ItineraryListOptimized.jsx', MapPage: 'pages/MapPage.jsx',
};
const trip = (startDate, endDate, diffDays) => ({ schedule: { startDate, endDate, diffDays } });
const FIVE_DAYS = trip('2026-12-29', '2027-01-02', 4);
const PLAN = [[1, 2], [3], [], [4, 5], [6]];
const demoPlace = (n) => ({ ...searched(n), id: `demo-place-0${n}` });

/** 편집기를 엽니다. ai는 AI 요청의 응답 함수({ optimize, nearby, generations })이고, 부른 기록은 ui.ai에 남습니다. */
async function open(t, { ai = {}, demo = false, routeId, ...options } = {}) {
  const calls = [];
  const before = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const name = url.split('/').at(-1);
    calls.push(name);
    const data = await ai[name](JSON.parse(init.body));
    return { ok: true, status: 200, json: async () => data };
  };
  t.after(() => { globalThis.fetch = before; });
  const ui = await openScreen('map.jsx', { params: { routeId }, nested, viteEnv: demo ? DEMO : REAL, ...options });
  ui.ai = calls;
  await ui.settle();
  return ui;
}

const labelOf = (node) => {
  const text = (child) => (Array.isArray(child) ? child.map(text).join('') : typeof child === 'object' ? text(child?.props?.children) : child ?? '');
  return String(text(node.props.children)).trim();
};
const button = (ui, label) => ui.find((node) => node.type === 'button' && (label instanceof RegExp ? label.test(labelOf(node)) : labelOf(node) === label))[0];
const has = (ui, label) => Boolean(button(ui, label));
const only = (ui, name) => {
  const nodes = ui.find(name);
  assert.equal(nodes.length, 1, `화면에 하나 있어야 함: ${name}`);
  return nodes[0];
};
const primary = (ui) => only(ui, 'rp-primary');
const secondary = (ui) => only(ui, 'rp-secondary');
const press = (ui, label, event) => {
  assert.ok(button(ui, label), `버튼이 있어야 함: ${label}`);
  return ui.press(button(ui, label), event);
};
const days = (ui) => ui.find('rp-day');
const pressed = (nodes) => nodes.map((node) => node.props['aria-pressed']);
const cards = (ui) => ui.find('place-card').map((node) => node.props.place.name.replace('장소 ', '')).join('');
const showPlan = (ui) => press(ui, /나의 일정/);
const showSearch = (ui) => press(ui, /장소 찾기/);
// 날짜별 보기에 그려진 일정. 예: [['1', '2'], []]
const planOf = (ui) => ui.find('drag-context').length === 0 ? [] : ui.find('day-box').map((box) => {
  const names = [];
  const walk = (node) => {
    if (Array.isArray(node)) node.forEach(walk);
    else if (typeof node?.type === 'function') walk(node.type(node.props));
    else if (node?.type === 'place-card') names.push(Number(node.props.place.name.replace('장소 ', '')));
    else if (node?.props) walk(node.props.children);
  };
  walk(box);
  return names;
});

async function add(ui, place) {
  ui.find(ui.find('map-click').length ? 'map-click' : 'place-card')[0].props[ui.find('map-click').length ? 'onPlaceSelect' : 'onAdd'](place);
  ui.refresh();
  await ui.settle();
}
async function drag(ui, move) {
  ui.find('drag-context')[0].props.onDragEnd(move);
  ui.refresh();
  await ui.settle();
}
async function build(t, options = {}, plan = PLAN) {
  const ui = await open(t, { state: FIVE_DAYS, ...options });
  for (const [i, day] of plan.entries()) {
    if (days(ui).length) await ui.press(days(ui)[i]);
    for (const n of day) await add(ui, searched(n));
  }
  await showPlan(ui);
  return ui;
}
const NO_REVIEW = [/저장하기/, /수정하기/, /전체 순서/, /다시 최적화/];
function assertEditing(ui) {
  for (const label of NO_REVIEW) assert.equal(has(ui, label), false, `편집 중에 보임: ${label}`);
}
const spread = ({ places, days: count }) => ({ optimized_places: Array.from({ length: count }, (_, i) => places.filter((_, j) => j % count === i)) });
const SPREAD = [[1, 6], [2], [3], [4], [5]];

for (const zone of ['Asia/Seoul', 'America/Los_Angeles', 'Pacific/Kiritimati']) {
  test(`날짜 버튼에 시작일부터 이어지는 월일과 요일이 보인다: ${zone}`, async (t) => {
    const before = process.env.TZ;
    process.env.TZ = zone;
    t.after(() => { if (before === undefined) delete process.env.TZ; else process.env.TZ = before; });
    const ui = await open(t, { state: FIVE_DAYS });
    assert.equal(ui.find('select').length, 0);
    assert.deepEqual(days(ui).map((node) => node.props.children.map(labelOf)), [
      ['1일차', '12/29 (화)'], ['2일차', '12/30 (수)'], ['3일차', '12/31 (목)'], ['4일차', '1/1 (금)'], ['5일차', '1/2 (토)'],
    ]);
    assert.deepEqual(pressed(days(ui)), [true, false, false, false, false]);
  });
}

test('하루 일정에는 날짜 버튼이 없다', async (t) => {
  const ui = await open(t, { state: trip('2026-12-29', '2026-12-29', 0) });
  assert.equal(days(ui).length + ui.find('select').length, 0);
});

test('고른 날은 탭을 오가도 남고, 새 장소만 그 날에 들어간다', async (t) => {
  const ui = await build(t);
  assert.deepEqual(planOf(ui), PLAN);
  await ui.press(days(ui)[2]);
  assert.deepEqual(planOf(ui), PLAN);
  await showSearch(ui);
  await showPlan(ui);
  assert.deepEqual(pressed(days(ui)), [false, false, true, false, false]);
  await add(ui, searched(7));
  assert.deepEqual(planOf(ui), [[1, 2], [3], [7], [4, 5], [6]]);
});

test('탭 버튼은 지금 보고 있는 탭을 알려 준다', async (t) => {
  const ui = await open(t);
  assert.deepEqual(pressed(ui.find('tab-button')), [true, false]);
  await showPlan(ui);
  assert.deepEqual(pressed(ui.find('tab-button')), [false, true]);
});

test('빈 일정은 장소 찾기로 안내하고 최적화와 저장을 보여 주지 않는다', async (t) => {
  const ui = await open(t, { state: FIVE_DAYS });
  await showPlan(ui);
  assert.equal(ui.find('rp-empty').length, 1);
  assert.equal(has(ui, /최적화하기|현재 순서/), false);
  assertEditing(ui);
  await ui.press(ui.find((node) => node.type === 'button' && labelOf(node) === '장소 찾기').at(-1));
  assert.equal(ui.find('search-tab').length, 1);
  assert.deepEqual([ui.ai, ui.log.alerts], [[], []]);
});

const pressFindPlaces = (ui) => ui.press(only(ui, 'rp-empty').props.children.at(-1));
for (const [name, options, label] of [['실제', {}, '장소 검색'], ['예제', { demo: true }, '예제 장소 검색']]) {
  test(`빈 화면의 장소 찾기는 검색 입력으로 초점을 옮기고 고른 날을 남긴다: ${name} 모드`, async (t) => {
    const ui = await open(t, { state: FIVE_DAYS, ...options });
    await showPlan(ui);
    await ui.press(days(ui)[2]);
    await pressFindPlaces(ui);
    assert.equal(ui.focused?.props['aria-label'], label);
    assert.deepEqual(pressed(days(ui)), [false, false, true, false, false]);
  });

  test(`검색 입력에 초점을 둘 수 없으면 열린 장소 찾기 탭으로 옮긴다: ${name} 모드`, async (t) => {
    const ui = await open(t, { state: FIVE_DAYS, ...options, canFocus: (node) => node.type !== 'input' });
    await showPlan(ui);
    await pressFindPlaces(ui);
    assert.ok(ui.focused, '초점이 사라짐');
    assert.equal(labelOf(ui.focused), '장소 찾기');
    assert.equal(ui.focused.props['aria-pressed'], true);
  });
}

test('탭을 직접 누르거나 장소를 담을 때는 초점을 옮기지 않는다', async (t) => {
  let moved = 0;
  const ui = await open(t, { state: FIVE_DAYS, canFocus: () => { moved++; return true; } });
  await showPlan(ui);
  await showSearch(ui);
  assert.equal(moved, 0);
  await showPlan(ui);
  await pressFindPlaces(ui);
  assert.equal(moved, 1);
  await add(ui, searched(1));
  await showPlan(ui);
  await showSearch(ui);
  assert.equal(moved, 1);
});

test('장소를 모두 지우면 다시 빈 화면이 된다', async (t) => {
  const ui = await build(t, {}, [[1]]);
  await press(ui, '현재 순서 유지');
  ui.find('place-card')[0].props.onDelete(searched(1).id);
  ui.refresh();
  assert.equal(ui.find('rp-empty').length, 1);
  assertEditing(ui);
});

test('장소가 있으면 기간에 맞는 최적화가 주 동작이고 저장은 아직 없다', async (t) => {
  const ui = await build(t);
  assert.equal(labelOf(primary(ui)), '5일 코스로 최적화하기');
  assert.equal(labelOf(secondary(ui)), '현재 순서 유지');
  assertEditing(ui);
});

test('현재 순서 유지는 요청 없이 확인 단계로만 넘어가고, 저장하면 직접 정한 순서를 보낸다', async (t) => {
  const ui = await build(t, { api: { post: () => 55 } });
  await press(ui, '현재 순서 유지');
  assert.deepEqual([ui.ai, ui.log.post, ui.log.put, ui.log.place, ui.log.alerts], [[], [], [], [], []]);
  assert.equal(ui.find('directions').length, 0); // 경로 표시도 Google에 요청한다
  assert.match(ui.text, /직접 정한 순서/);
  assert.doesNotMatch(ui.text, /최적화한 결과|최적화 완료/);
  assert.equal(labelOf(primary(ui)), '일정 저장하기');
  assert.equal(labelOf(secondary(ui)), '다시 최적화');
  await press(ui, '일정 저장하기');
  assert.deepEqual(sentIds(ui.log.post[0]), ids(PLAN));
  assert.deepEqual([ui.log.post[0].body.startDate, ui.log.post[0].body.endDate], ['2026-12-29', '2027-01-02']);
  assert.deepEqual(ui.ai, []);
});

test('장소가 하나여도 현재 순서를 유지해 저장할 수 있다', async (t) => {
  const ui = await build(t, { state: trip('2026-12-29', '2026-12-29', 0), api: { post: () => 55 } }, [[1]]);
  await press(ui, '현재 순서 유지');
  await press(ui, '일정 저장하기');
  assert.deepEqual(sentIds(ui.log.post[0]), ids([[1]]));
});

test('보기를 바꿔도 날짜, 순서, 빈 날, 요청이 그대로다', async (t) => {
  const ui = await build(t, { api: { post: () => 55 } });
  await press(ui, '현재 순서 유지');
  assert.deepEqual(pressed(only(ui, 'rp-views').props.children), [true, false]);
  await press(ui, '전체 순서');
  assert.deepEqual(pressed(only(ui, 'rp-views').props.children), [false, true]);
  assert.equal(ui.find('day-box').length, 0);
  assert.equal(cards(ui), '123456');
  await press(ui, '날짜별');
  assert.deepEqual(planOf(ui), PLAN);
  await press(ui, '전체 순서');
  await press(ui, '일정 저장하기');
  assert.deepEqual(sentIds(ui.log.post[0]), ids(PLAN));
  assert.deepEqual(ui.ai, []);
});

test('전체 순서에서 장소를 누르면 그 장소의 날짜와 자리에 음식점을 넣는다', async (t) => {
  const ui = await build(t);
  await press(ui, '현재 순서 유지');
  await press(ui, '전체 순서');
  ui.find('place-card')[3].props.onClick();
  ui.refresh();
  only(ui, 'food-panel').props.onAddRestaurant({ ...searched(8), placeId: searched(8).id });
  ui.refresh();
  assert.deepEqual(ui.log.alerts, []);
  assert.deepEqual(planOf(ui), [[1, 2], [3], [], [4, 8, 5], [6]]);
});

test('최적화에 성공하면 결과 확인 단계로 넘어가고 다시 최적화할 수 있다', async (t) => {
  const ui = await build(t, { ai: { optimize: spread }, api: { post: () => 55 } });
  await press(ui, '5일 코스로 최적화하기');
  assert.deepEqual(planOf(ui), SPREAD);
  assert.match(ui.text, /최적화한 결과/);
  await press(ui, '다시 최적화');
  assert.deepEqual(ui.ai, ['optimize', 'optimize']);
  await press(ui, '일정 저장하기');
  assert.equal(ui.log.post.length, 1);
});

for (const [name, reply] of [
  ['서버 오류', () => { throw new Error('합성 실패'); }],
  ['장소가 빠진 응답', ({ places }) => ({ optimized_places: [places.slice(1), [], [], [], []] })],
]) {
  test(`최적화가 실패하면 초안을 두고 확인 단계로 넘어가지 않는다: ${name}`, async (t) => {
    const ui = await build(t, { ai: { optimize: reply } });
    await press(ui, '5일 코스로 최적화하기');
    assert.equal(ui.log.alerts.length, 1);
    assert.doesNotMatch(ui.log.alerts[0], /완료/);
    assert.deepEqual(planOf(ui), PLAN);
    assertEditing(ui);
    assert.equal(primary(ui).props.disabled, false);
  });
}

test('확인한 일정을 다시 최적화하다 실패하면 확인한 내용이 남아 그대로 저장할 수 있다', async (t) => {
  const ui = await build(t, { ai: { optimize: () => { throw new Error('합성 실패'); } }, api: { post: () => 55 } });
  await press(ui, '현재 순서 유지');
  await press(ui, '다시 최적화');
  assert.match(ui.text, /직접 정한 순서/);
  await press(ui, '일정 저장하기');
  assert.deepEqual(sentIds(ui.log.post[0]), ids(PLAN));
});

test('최적화를 기다리는 동안 다시 눌러도 요청은 한 번이고 저장과 현재 순서 유지를 막는다', async (t) => {
  let finish;
  const ui = await build(t, { ai: { optimize: (body) => new Promise((resolve) => { finish = () => resolve(spread(body)); }) } });
  const start = primary(ui); // 다시 그려지기 전의 같은 버튼
  start.props.onClick({});
  await ui.press(start);
  assert.deepEqual(ui.ai, ['optimize']);
  assert.match(labelOf(primary(ui)), /최적화하는 중/);
  assert.deepEqual([primary(ui), secondary(ui)].map((node) => node.props.disabled), [true, true]);
  assertEditing(ui);
  finish();
  await ui.settle();
  assert.deepEqual(planOf(ui), SPREAD);
  assert.equal(has(ui, '일정 저장하기'), true);
});

test('최적화하는 동안 일정을 바꾸면 늦은 결과를 버리고 바꾼 초안을 남긴다', async (t) => {
  let finish;
  const ui = await build(t, { ai: { optimize: (body) => new Promise((resolve) => { finish = () => resolve(spread(body)); }) } });
  await press(ui, '5일 코스로 최적화하기');
  await drag(ui, dragInList(0, 1, 'day1'));
  finish();
  await ui.settle();
  assert.deepEqual(planOf(ui), [[2, 1], [3], [], [4, 5], [6]]);
  assertEditing(ui);
  assert.doesNotMatch(ui.log.alerts.join(), /완료/);
});

test('화면을 떠난 뒤 온 최적화 응답은 완료라고 알리지 않는다', async (t) => {
  let finish;
  const ui = await build(t, { ai: { optimize: (body) => new Promise((resolve) => { finish = () => resolve(spread(body)); }) } });
  await press(ui, '5일 코스로 최적화하기');
  ui.close();
  finish();
  await ui.settle();
  assert.deepEqual(ui.log.alerts, []);
});

test('더블클릭의 두 번째 클릭이 바뀐 버튼을 누르지 않는다', async (t) => {
  const ui = await build(t);
  await press(ui, '현재 순서 유지', { detail: 1 });
  await ui.press(secondary(ui), { detail: 2 });
  assert.deepEqual(ui.ai, []);
  assert.match(ui.text, /직접 정한 순서/);
});

for (const [name, change, expected] of [
  ['추가', (ui) => add(ui, searched(7)), [[1, 6], [2], [3], [4], [5, 7]]],
  ['삭제', async (ui) => { ui.find('place-card')[0].props.onDelete(searched(1).id); ui.refresh(); }, [[6], [2], [3], [4], [5]]],
  ['날짜 간 이동', (ui) => drag(ui, { type: 'PLACE', source: { droppableId: 'day1', index: 0 }, destination: { droppableId: 'day2', index: 1 } }), [[6], [2, 1], [3], [4], [5]]],
  ['날짜 순서 변경', (ui) => drag(ui, { type: 'DAY', source: { droppableId: 'all-days', index: 0 }, destination: { droppableId: 'all-days', index: 1 } }), [[2], [1, 6], [3], [4], [5]]],
]) {
  test(`결과를 확인한 뒤 ${name}하면 낡은 결과임을 알리고 다시 확인한 뒤 저장한다`, async (t) => {
    const ui = await build(t, { ai: { optimize: spread }, api: { post: () => 55 } });
    await press(ui, '5일 코스로 최적화하기');
    await change(ui);
    assert.deepEqual(planOf(ui), expected);
    assertEditing(ui);
    assert.match(ui.text, /일정이 바뀌/);
    assert.doesNotMatch(ui.text, /최적화한 결과/);
    await press(ui, '현재 순서 유지');
    assert.match(ui.text, /직접 정한 순서/);
    await press(ui, '일정 저장하기');
    assert.deepEqual(sentIds(ui.log.post[0]), ids(expected));
    assert.deepEqual(ui.ai, ['optimize']);
  });
}

test('저장이 실패해도 확인 단계와 초안이 남아 다시 저장할 수 있다', async (t) => {
  let respond = () => { throw lostConnection(); };
  const ui = await build(t, { api: { post: () => respond() } });
  await press(ui, '현재 순서 유지');
  await press(ui, '일정 저장하기');
  assert.match(ui.log.alerts[0], /확인하지 못했습니다/);
  assert.deepEqual(planOf(ui), PLAN);
  respond = () => 55;
  await press(ui, '일정 저장하기');
  assert.deepEqual(ui.log.post.map(sentIds), [ids(PLAN), ids(PLAN)]);
});

test('저장하는 동안에는 저장과 다시 최적화를 막는다', async (t) => {
  let finish;
  const ui = await build(t, { api: { post: () => new Promise((resolve) => { finish = () => resolve(55); }) } });
  await press(ui, '현재 순서 유지');
  await press(ui, '일정 저장하기');
  assert.deepEqual([primary(ui), secondary(ui)].map((node) => node.props.disabled), [true, true]);
  finish();
  await ui.settle();
  assert.equal(ui.log.navigate.length, 1);
});

test('저장된 일정은 불러오는 동안 기다리게 하고, 불러오면 기존 순서로 바로 수정할 수 있다', async (t) => {
  let finish;
  const ui = await open(t, { routeId: 'hash-55', api: { get: () => new Promise((resolve) => { finish = () => resolve(savedRoute(PLAN)); }), put: () => 55 } });
  await showPlan(ui);
  assert.match(ui.text, /불러오는 중/);
  assert.equal(ui.find('rp-primary').length + days(ui).length, 0);
  assertEditing(ui);
  finish();
  await ui.settle();
  assert.deepEqual(planOf(ui), PLAN);
  assert.equal(labelOf(days(ui)[0]), '1일차12/1 (화)');
  assert.match(ui.text, /저장된 일정/);
  assert.equal(labelOf(primary(ui)), '수정하기');
  await press(ui, '수정하기');
  assert.deepEqual(sentIds(ui.log.put[0]), ids(PLAN));
  assert.deepEqual(ui.ai, []);
});

test('저장된 일정의 순서를 바꾸면 다시 확인한 뒤 수정한다', async (t) => {
  const ui = await open(t, { routeId: 'hash-55', api: { get: () => savedRoute(PLAN), put: () => 55 } });
  await showPlan(ui);
  await drag(ui, dragInList(0, 1, 'day4'));
  assertEditing(ui);
  await press(ui, '현재 순서 유지');
  await press(ui, '수정하기');
  assert.deepEqual(sentIds(ui.log.put[0]), ids([[1, 2], [3], [], [5, 4], [6]]));
});

for (const [name, error, message, retry] of [
  ['다른 회원', () => httpError(403, ''), /작성자만/, false],
  ['연결 끊김', () => lostConnection(), /연결/, true],
]) {
  test(`저장된 일정을 불러오지 못하면 빈 일정과 구분해 이유를 알린다: ${name}`, async (t) => {
    let respond = () => { throw error(); };
    const ui = await open(t, { routeId: 'hash-55', api: { get: () => respond() } });
    await showPlan(ui);
    assert.match(ui.text, /일정을 불러오지 못했습니다/);
    assert.match(ui.text, message);
    assert.doesNotMatch(ui.text, /불러오는 중/);
    assert.equal(ui.find('rp-primary').length, 0);
    assert.equal(has(ui, '다시 불러오기'), retry);
    if (!retry) return;
    respond = () => savedRoute(PLAN);
    await press(ui, '다시 불러오기');
    assert.deepEqual(planOf(ui), PLAN);
  });
}

test('장소 없이 저장된 일정은 결과처럼 보이지 않고 빈 화면으로 안내한다', async (t) => {
  const ui = await open(t, { routeId: 'hash-55', api: { get: () => savedRoute([[], []]) } });
  await showPlan(ui);
  assert.equal(ui.find('rp-empty').length, 1);
  assertEditing(ui);
});

const AI = { ...FIVE_DAYS, generateRequest: { days: 5 } };
const course = () => ({ optimized_places: PLAN.map((day) => day.map(searched)) });

test('AI가 만든 일정으로 들어오면 추가 요청 없이 확인하고 저장할 수 있다', async (t) => {
  const ui = await open(t, { state: { ...AI, aiResult: course() }, api: { post: () => 55 } });
  assert.deepEqual(planOf(ui), PLAN);
  assert.match(ui.text, /AI가 만든 일정/);
  await press(ui, '일정 저장하기');
  assert.deepEqual(sentIds(ui.log.post[0]), ids(PLAN));
  assert.deepEqual(ui.ai, []);
});

test('AI 일정을 만드는 중과 실패를 빈 일정과 구분한다', async (t) => {
  let fail;
  const ui = await open(t, { state: AI, ai: { generations: () => new Promise((_, reject) => { fail = () => reject(new Error('합성 실패')); }) } });
  await showPlan(ui);
  assert.match(ui.text, /만드는 중/);
  assert.equal(ui.find('rp-primary').length, 0);
  fail();
  await ui.settle();
  assert.doesNotMatch(ui.text, /만드는 중/);
  assert.match(ui.text, /만들지 못했습니다/);
  await ui.press(only(ui, 'rp-empty').props.children.at(-1));
  assert.equal(ui.find('search-tab').length, 1);
});

test('AI 일정을 만드는 동안 직접 담은 장소를 늦은 결과로 덮지 않는다', async (t) => {
  let finish;
  const ui = await open(t, { state: AI, ai: { generations: () => new Promise((resolve) => { finish = () => resolve({ status: 'DONE', jobId: 'j', result: course() }); }) } });
  await add(ui, searched(9));
  finish();
  await ui.settle();
  await showPlan(ui);
  assert.deepEqual(planOf(ui), [[9], [], [], [], []]);
  assertEditing(ui);
  assert.match(ui.log.alerts.join(), /적용하지 않았습니다/);
});

test('예제 모드는 나누기만 했음을 알리고 실제 최적화라고 하지 않는다', async (t) => {
  const ui = await open(t, { demo: true, state: { ...FIVE_DAYS, placeToAdd: demoPlace(1) }, ai: { optimize: spread } });
  await add(ui, demoPlace(1));
  await showPlan(ui);
  assert.equal(labelOf(primary(ui)), '5일 예제로 나누기');
  assert.match(ui.text, /실제 경로 계산이 아닙니다/);
  await press(ui, '5일 예제로 나누기');
  assert.match(ui.text, /실제 이동 경로는 계산하지 않았습니다/);
  assert.doesNotMatch(ui.text, /최적화/);
  assert.equal(labelOf(secondary(ui)), '예제로 다시 나누기');
  assert.equal(ui.find('google-provider').length + ui.find('btn-save-toggle').length, 0);
});

test('주변 맛집은 최적화한 뒤에도 현재 순서를 유지한 뒤에도 찾을 수 있다', async (t) => {
  for (const label of ['5일 코스로 최적화하기', '현재 순서 유지']) {
    const ui = await build(t, { ai: { optimize: spread, nearby: () => ({ recommendations: [searched(8)] }) } });
    assert.equal(ui.find('btn-save-toggle').length, 0);
    await press(ui, label);
    await ui.press(only(ui, 'btn-save-toggle'));
    assert.equal(only(ui, 'btn-save-toggle').props['aria-expanded'], true);
    await press(ui, '주변 맛집 찾기');
    assert.equal(ui.ai.at(-1), 'nearby');
    assert.equal(ui.find('nearby-panel').length, 1);
  }
});

test('접힌 사이드바는 키보드로 들어갈 수 없고 버튼이 상태를 알려 준다', async (t) => {
  const ui = await open(t);
  const fold = () => only(ui, 'rp-fold');
  assert.deepEqual([fold().props['aria-expanded'], fold().props['aria-label'], only(ui, 'sidebar-container').props.inert], [true, '사이드바 접기', false]);
  await ui.press(fold());
  assert.deepEqual([fold().props['aria-expanded'], fold().props['aria-label'], only(ui, 'sidebar-container').props.inert], [false, '사이드바 열기', true]);
});
