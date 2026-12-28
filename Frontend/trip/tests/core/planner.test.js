// 일정 편집기 사이드바: 날짜 고르기, 빈 화면, 최적화 또는 현재 순서 유지, 결과 확인, 저장.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import process from 'node:process';
import { dragInList, ids, savedRoute, searched, sentIds } from './editorHarness.js';
import { fakeWindow } from './fakeBrowser.js';
import { addFromMap, httpError, lostConnection, openScreen } from './screenHarness.js';

const REAL = { VITE_GOOGLE_MAPS_API_KEY: 'test-only' };
const DEMO = { DEV: true, MODE: 'docker', SSR: true, ROUTEPICK_LOCAL_API: true };
const nested = {
  RouteLegend: 'components/RouteLegend.jsx',
  TabButton: 'components/TabButton.jsx', ItineraryListNormal: 'components/ItineraryListNormal.jsx',
  ItineraryListOptimized: 'components/ItineraryListOptimized.jsx', TripInfoForm: 'components/TripInfoForm.jsx',
  PlanComparison: 'components/PlanComparison.jsx', MapPage: 'pages/MapPage.jsx',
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

test('담기는 실제로 추가될 때만 성공을 알려 중복 안내와 충돌하지 않는다', async t => {
  const ui = await open(t);
  assert.equal(addFromMap(ui, searched(1)), true);
  ui.refresh();
  await ui.settle();
  assert.equal(addFromMap(ui, searched(1)), false);
});

test('지도나 검색 핀을 누르면 정보 창만 열리고, 담기를 눌러야 일정에 들어간다', async (t) => {
  const state = { ...FIVE_DAYS, placeToAdd: searched(2) };
  const ui = await open(t, { state, window: { history: { replaceState() {} } } });
  assert.equal(ui.find('place-info').length, 0);
  only(ui, 'map-click').props.onPlaceSelect(searched(1));
  ui.refresh();
  assert.equal(only(ui, 'place-info').props.place.id, searched(1).id);
  await ui.press(only(ui, 'map-pin'));
  assert.equal(only(ui, 'place-info').props.place.id, searched(2).id, '창은 하나이고 내용만 바뀐다');
  assert.equal(only(ui, 'place-info').props.position, null);
  assert.match(ui.text, /나의 일정 \( 0 \)/);

  await ui.press(days(ui)[2]);
  assert.equal(only(ui, 'place-info').props.visitDate.label, '12/31 (목)');
  only(ui, 'place-info').props.onAdd(searched(2));
  ui.refresh();
  assert.match(ui.text, /나의 일정 \( 1 \)/);
  assert.equal(only(ui, 'place-info').props.position, '3일차 1번째');
  only(ui, 'place-info').props.onClose();
  ui.refresh();
  assert.equal(ui.find('place-info').length, 0);
});

test('빈 땅을 누르면 고른 자리가 지도에 표시되고, 담으면 일정 핀으로 바뀐다', async (t) => {
  const ui = await open(t, { state: FIVE_DAYS });
  const spot = { id: 'custom-1', isCustom: true, name: '', lat: 35.1, lng: 138.8, photos: [] };
  only(ui, 'map-click').props.onPlaceSelect(spot);
  ui.refresh();
  assert.deepEqual(only(ui, 'marker').props.position, { lat: 35.1, lng: 138.8 });
  only(ui, 'place-info').props.onAdd({ ...spot, name: '전망 좋은 곳' });
  ui.refresh();
  await showPlan(ui);
  assert.equal(ui.find('marker').length, 0);
  assert.equal(only(ui, 'map-pin').props.place.name, '전망 좋은 곳');
});

test('날짜를 정하지 않은 장소는 오늘 요일로 영업시간을 본다', async (t) => {
  const ui = await open(t, { state: FIVE_DAYS });
  await add(ui, searched(1));
  const { position, visitDate } = only(ui, 'place-info').props;
  assert.equal(position, '날짜 미지정 · 1번째');
  assert.equal(visitDate.weekday, '일월화수목금토'[new Date().getDay()]);
});

for (const [name, optimized] of [['경로를 그리기 전', false], ['경로를 그린 뒤', true]]) {
  test(`번호 핀을 눌러도 주변 검색은 나가지 않고, 주변 맛집을 누를 때만 그 자리에서 찾는다: ${name}`, async (t) => {
    const ui = await build(t);
    if (optimized) { await press(ui, '현재 순서 유지'); await press(ui, '경로 보기'); }
    await ui.press(ui.find('sidebar-toggle-btn')[0]);
    await ui.press(ui.find('map-pin')[3]);
    assert.equal(only(ui, 'place-info').props.place.id, searched(4).id);
    assert.equal(only(ui, 'place-info').props.position, '4일차 1번째');
    assert.equal(ui.find('food-search').length, 0);
    assert.equal(ui.find('food-panel').length, 0);

    const { actions, place } = only(ui, 'place-info').props;
    const near = [actions(place)].flat(9).flatMap((node) => (node?.type === 'button' ? node : node?.props?.children ?? []))
      .find((node) => labelOf(node) === '주변 맛집');
    await ui.press(near);
    assert.equal(only(ui, 'food-search').props.selectedPlace.id, searched(4).id);
    assert.equal(only(ui, 'sidebar-container').props.inert, false, '접어 둔 목록 안에 결과가 숨지 않는다');
    only(ui, 'food-panel').props.onAddRestaurant({ ...searched(8), placeId: searched(8).id });
    ui.refresh();
    assert.deepEqual(planOf(ui)[3], [4, 8, 5]);
  });
}

test('일정에 없는 장소의 정보 창에는 주변 맛집이 없다', async (t) => {
  const ui = await open(t);
  only(ui, 'map-click').props.onPlaceSelect(searched(1));
  ui.refresh();
  assert.doesNotMatch(JSON.stringify(only(ui, 'place-info').props.actions?.(searched(1)) ?? null), /주변 맛집/);
});

async function add(ui, place) {
  if (ui.find('map-click').length) addFromMap(ui, place);
  else ui.find('place-card')[0].props.onAdd(place);
  ui.refresh();
  await ui.settle();
}
async function drag(ui, move) {
  ui.find('drag-context')[0].props.onDragEnd(move);
  ui.refresh();
  await ui.settle();
}
async function build(t, { keepPins, ...options } = {}, plan = PLAN) {
  const ui = await open(t, { state: FIVE_DAYS, ...options });
  for (const [i, day] of plan.entries()) {
    if (days(ui).length) await ui.press(days(ui)[i]);
    for (const n of day) await add(ui, searched(n));
  }
  await showPlan(ui);
  // 날짜를 고르고 담은 장소는 그 날짜에 고정된다. 나누기를 보는 검사는 고정을 푼 상태에서 시작한다.
  if (!keepPins) for (const [i, pin] of ui.find('rp-pin').entries()) if (pin.props['aria-pressed']) await ui.press(ui.find('rp-pin')[i]);
  return ui;
}
const NO_REVIEW = [/전체 순서/, /다시 최적화/];
const SAVE = /^(다시 )?저장$/;
/** 확인 단계가 아니다. 저장은 언제나 주 동작이고, 장소가 없으면 저장도 없다. */
function assertEditing(ui) {
  if (!ui.find('place-card').length) assert.equal(has(ui, SAVE), false);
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
    assert.deepEqual(days(ui).map((node) => node.props.children.slice(0, 2).map(labelOf)), [
      ['1일차', '12/29 (화)'], ['2일차', '12/30 (수)'], ['3일차', '12/31 (목)'], ['4일차', '1/1 (금)'], ['5일차', '1/2 (토)'],
    ]);
    assert.deepEqual(pressed(days(ui)), [false, false, false, false, false]);
  });
}

test('loose places before optimization', async (t) => {
  let request;
  const ui = await open(t, { state: FIVE_DAYS, ai: { optimize: body => {
    request = body;
    return spread(body);
  } } });
  for (const n of [1, 2, 3]) await add(ui, searched(n));
  await showPlan(ui);
  assert.deepEqual(planOf(ui), [[], [], [], [], []], 'default assignment must be empty');
  assert.match(ui.text, /미지정/);
  assert.equal(cards(ui), '123');
  assert.equal(has(ui, '현재 순서 유지'), false);
  assertEditing(ui);
  await drag(ui, { type: 'PLACE', source: { droppableId: 'day0', index: 1 }, destination: { droppableId: 'day3', index: 0 } });
  assert.deepEqual(planOf(ui), [[], [], [2], [], []]);
  await drag(ui, { type: 'DAY', source: { droppableId: 'all-days', index: 2 }, destination: { droppableId: 'all-days', index: 0 } });
  assert.deepEqual(planOf(ui), [[2], [], [], [], []]);
  assert.equal(cards(ui), '132');
  await press(ui, '5일 코스로 최적화하기');
  assert.equal(request.days, 5);
  assert.equal(request.places.length, 3);
  assert.deepEqual(planOf(ui), [[2], [3], [1], [], []]); // 직접 옮긴 장소 2는 그 날짜에 남는다
  assert.equal(ui.find('rp-unassigned').length, 0);
  assert.equal(labelOf(primary(ui)), '저장');
});

test('미지정 장소를 모두 직접 배치하면 현재 순서로 저장 가능하다', async (t) => {
  const ui = await open(t, { state: FIVE_DAYS });
  await add(ui, searched(1));
  await showPlan(ui);
  await drag(ui, { type: 'PLACE', source: { droppableId: 'day0', index: 0 }, destination: { droppableId: 'day5', index: 0 } });
  assert.deepEqual(planOf(ui), [[], [], [], [], [1]]);
  await press(ui, '현재 순서 유지');
  assert.equal(labelOf(primary(ui)), '저장');
  assert.deepEqual(ui.ai, []);
});

test('미지정 행에서 번호 키로도 날짜를 지정할 수 있다', async (t) => {
  const ui = await open(t, { state: FIVE_DAYS });
  await add(ui, searched(1));
  await showPlan(ui);
  const row = only(ui, 'place-item');
  const key = value => row.props.onKeyDown?.({ key: value, target: row, currentTarget: row, preventDefault() {} });
  key('6');
  ui.refresh();
  assert.deepEqual(planOf(ui), [[], [], [], [], []]);
  key('4');
  ui.refresh();
  assert.deepEqual(planOf(ui), [[], [], [], [1], []], 'keyboard assignment missing');
});

test('desktop period and timeline', async (t) => {
  const ui = await build(t, { state: trip('2026-12-30', '2027-01-03', 4) });
  assert.equal(ui.find('rp-period').map(labelOf).join(''), '12.30 - 01.03', 'year boundary');
  assert.deepEqual(ui.find('rp-calendar-number').map(labelOf), ['30', '31', '1', '2', '3']);
  assert.deepEqual(ui.find('rp-weekday').map(labelOf), ['수', '목', '금', '토', '일']);
  assert.deepEqual(ui.find('rp-stop-date').map(labelOf), ['12.30 수', '12.31 목', '01.01 금', '01.02 토', '01.03 일']);
  await ui.press(days(ui)[2]);
  assert.equal(labelOf(only(ui, 'rp-period')), '12.30 - 01.03');
  assert.deepEqual(planOf(ui), PLAN);
  await press(ui, '현재 순서 유지');
  assert.equal(labelOf(only(ui, 'rp-period')), '12.30 - 01.03');
  assert.deepEqual(ui.ai, []);
});

test('desktop photo switch: 사진이 기본이고 간결한 목록을 선택해도 일정과 저장 순서는 그대로다', async (t) => {
  const ui = await build(t, { api: { post: () => 55 } });
  const toggle = () => only(ui, 'rp-photo-switch');
  assert.equal(ui.find('rp-photo-switch').length, 1, 'photo option missing');
  assert.equal(toggle().props.role, 'switch');
  assert.equal(toggle().props['aria-checked'], true);
  assert.equal(ui.find('rp-compact').length, 0);
  await ui.press(toggle());
  assert.equal(toggle().props['aria-checked'], false);
  assert.equal(ui.find('rp-compact').length, 1);
  assert.deepEqual(planOf(ui), PLAN);
  await showSearch(ui);
  assert.equal(ui.find('rp-photo-switch').length, 0);
  await showPlan(ui);
  await press(ui, '현재 순서 유지');
  await press(ui, '전체 순서');
  assert.equal(ui.find('rp-compact').length, 1);
  assert.equal(cards(ui), '123456');
  await ui.press(toggle());
  assert.equal(toggle().props['aria-checked'], true);
  assert.equal(ui.find('rp-compact').length, 0);
  await press(ui, '저장');
  assert.deepEqual(sentIds(ui.log.post[0]), ids(PLAN));
  assert.deepEqual(ui.ai, []);
});

test('desktop active day: 새 장소가 들어갈 일차 하나만 표시하고 월 표시를 덧붙이지 않는다', async (t) => {
  const ui = await build(t, { state: trip('2026-12-30', '2027-01-03', 4) });
  const selected = () => ui.find('day-box').map(day => day.props['data-add-target'] === true);
  assert.deepEqual(selected(), [false, false, false, false, true], 'day highlight missing');
  await ui.press(days(ui)[2]);
  assert.deepEqual(selected(), [false, false, true, false, false]);
  assert.equal(ui.find('rp-target-label').length, 1);
  assert.deepEqual(ui.find('rp-calendar-number').map(labelOf), ['30', '31', '1', '2', '3']);
  assert.doesNotMatch(labelOf(only(ui, 'rp-day-options')), /월\s*1일/);
  await ui.press(only(ui, 'rp-photo-switch'));
  assert.deepEqual(selected(), [false, false, true, false, false]);
  await add(ui, searched(7));
  assert.deepEqual(planOf(ui), [[1, 2], [3], [7], [4, 5], [6]]);
});

test('하루 일정에는 날짜 버튼이 없다', async (t) => {
  const ui = await open(t, { state: trip('2026-12-29', '2026-12-29', 0) });
  assert.equal(days(ui).length + ui.find('select').length, 0);
  assert.equal(labelOf(only(ui, 'rp-period')), '12.29');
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

test('장소가 있으면 저장이 주 동작이고 기간에 맞는 최적화는 더 보기 안에 있다', async (t) => {
  const ui = await build(t);
  assert.equal(labelOf(primary(ui)), '저장');
  assert.equal(primary(ui).props.disabled, false);
  assert.equal(only(ui, 'save-dropdown-menu').props.hidden, true);
  assert.deepEqual(ui.find('save-dropdown-item').map(labelOf), ['5일 코스로 최적화하기', '현재 순서 유지', '주변 맛집 찾기']);
  assertEditing(ui);
});

test('나누거나 순서를 확인하지 않아도 보이는 순서 그대로 저장한다', async (t) => {
  const ui = await build(t, { api: { post: () => 55 } });
  await press(ui, '저장');
  assert.deepEqual(sentIds(ui.log.post[0]), ids(PLAN));
  assert.deepEqual(ui.ai, []);
});

test('날짜를 정하지 않은 장소가 있으면 저장을 누른 자리에서 날짜를 고르고 이어서 저장한다', async (t) => {
  const ui = await open(t, { state: FIVE_DAYS, api: { post: () => 55 } });
  await add(ui, searched(1));
  await showPlan(ui);
  assert.equal(button(ui, '저장').props.disabled, false);
  assert.match(ui.text, /날짜를 정하지 않은 장소가 ?1 ?곳/);

  const asked = [];
  ui.log.choose = (question) => { asked.push(question); return null; };
  await press(ui, '저장'); // 취소하면 그대로 둔다
  assert.match(asked[0].title, /1곳/);
  assert.deepEqual(asked[0].choices.map(({ value }) => value), ['day1', 'day2', 'day3', 'day4', 'day5', 'split']);
  assert.deepEqual([ui.log.prompts, ui.log.post], [[], []]);
  assert.match(ui.text, /날짜를 정하지 않은 장소가 ?1 ?곳/);

  ui.log.choose = () => 'day2';
  await press(ui, '저장');
  assert.equal(ui.log.prompts.length, 1, '이어서 제목을 묻는다');
  assert.deepEqual(sentIds(ui.log.post[0]), ids([[], [1], [], [], []]));
  assert.deepEqual(ui.log.notices.map(({ text, tone }) => [text, tone]), [['일정이 저장되었습니다!', 'success']]);
  assert.match(ui.log.navigate[0], /^\/mapdetail\//);
});

test('저장하다가 자동으로 나누기를 고르면 나누기만 하고, 결과를 본 뒤 직접 저장한다', async (t) => {
  const ui = await open(t, { state: FIVE_DAYS, ai: { optimize: spread }, api: { post: () => 55 } });
  for (const n of [1, 2]) await add(ui, searched(n));
  await showPlan(ui);
  ui.log.choose = () => 'split';
  await press(ui, '저장');
  assert.equal(ui.log.post.length, 0);
  assert.doesNotMatch(ui.text, /날짜를 정하지 않은 장소가/);
  await press(ui, '저장');
  assert.equal(ui.log.post.length, 1);
});

test('저장하지 않은 내용이 있으면 홈으로 가기 전에 묻고, 나간다고 하면 옮긴다', async (t) => {
  let leave = false;
  const asked = [];
  const ui = await open(t, { state: FIVE_DAYS, window: fakeWindow({ confirm: (text) => { asked.push(text); return leave; } }) });
  const goHome = async () => {
    let stopped = false;
    ui.find('rp-brand')[0].props.onClick({ preventDefault() { stopped = true; } });
    await ui.settle();
    return stopped;
  };
  assert.equal(await goHome(), false, '바꾼 것이 없으면 링크 그대로 간다');
  await add(ui, searched(1));
  assert.equal(await goHome(), true);
  assert.deepEqual([asked.length, ui.log.navigate], [1, []]);
  leave = true;
  await goHome();
  assert.deepEqual(ui.log.navigate, ['/']);
});

test('저장된 일정을 고치면 확인하지 않아도 바로 수정할 수 있다', async (t) => {
  const ui = await open(t, { routeId: 'hash-55', api: { get: () => savedRoute(PLAN), put: () => 55 } });
  await showPlan(ui);
  await drag(ui, dragInList(0, 1, 'day4'));
  await press(ui, '저장');
  assert.deepEqual(sentIds(ui.log.put[0]), ids([[1, 2], [3], [], [5, 4], [6]]));
});

test('날짜를 고르고 담은 장소는 나눠도 그 날짜에 남고, 직접 옮기면 옮긴 날짜를 따른다', async (t) => {
  const ui = await build(t, { keepPins: true, ai: { optimize: spread } });
  assert.deepEqual(pressed(ui.find('rp-pin')), [true, true, true, true, true, true]);
  await drag(ui, { type: 'PLACE', source: { droppableId: 'day1', index: 1 }, destination: { droppableId: 'day3', index: 0 } });
  assert.deepEqual(planOf(ui), [[1], [3], [2], [4, 5], [6]]); // 직접 옮기는 것은 막지 않는다
  assert.deepEqual(ui.log.alerts, []);
  await press(ui, '5일 코스로 최적화하기');
  assert.deepEqual(planOf(ui).map((day) => day.toSorted()), [[1], [3], [2], [4, 5], [6]]);
});

test('미지정으로 담은 장소는 고정하지 않는다', async (t) => {
  const ui = await open(t, { state: FIVE_DAYS, ai: { optimize: spread } });
  for (const n of [1, 2]) await add(ui, searched(n));
  await showPlan(ui);
  await press(ui, '5일 코스로 최적화하기');
  assert.deepEqual(pressed(ui.find('rp-pin')), [false, false]);
});

const change = (ui, name, value) => {
  ui.nodes.find((node) => node.props.name === name).props.onChange({ target: { name, value } });
  ui.refresh();
};
const applyInfo = async (ui) => { only(ui, 'rp-trip-form').props.onSubmit({ preventDefault() {} }); ui.refresh(); await ui.settle(); };

test('저장된 일정의 제목과 날짜를 고쳐 저장한다', async (t) => {
  const ui = await open(t, { routeId: 'hash-55', api: { get: () => savedRoute([[1], [2]]), put: () => 55 } });
  await showPlan(ui);
  await press(ui, '제목·날짜 수정');
  assert.equal(ui.nodes.find((node) => node.props.name === 'title').props.value, '합성 일정');
  change(ui, 'title', '새 제목');
  change(ui, 'startDate', '2027-02-27');
  change(ui, 'endDate', '2027-03-01');
  await applyInfo(ui);
  assert.equal(ui.find('rp-trip-form').length, 0);
  assert.equal(labelOf(only(ui, 'rp-period')), '02.27 - 03.01');
  assert.deepEqual(planOf(ui), [[1], [2], []]);
  await press(ui, '저장');
  const { title, startDate, endDate } = ui.log.put[0].body;
  assert.deepEqual([title, startDate, endDate], ['새 제목', '2027-02-27', '2027-03-01']);
  assert.deepEqual(sentIds(ui.log.put[0]), ids([[1], [2], []]));
});

test('새 일정에서 정한 제목과 날짜로 묻지 않고 저장한다', async (t) => {
  const ui = await build(t, { api: { post: () => 55 } }, [[1], [2]]);
  await press(ui, '제목·날짜 수정');
  change(ui, 'title', '봄 여행');
  change(ui, 'startDate', '2027-04-01');
  change(ui, 'endDate', '2027-04-02');
  await applyInfo(ui);
  assert.deepEqual(planOf(ui), [[1], [2]]); // 뒤쪽의 빈 날은 뺀다
  await press(ui, '저장');
  assert.deepEqual(ui.log.prompts, []);
  const { title, startDate, endDate } = ui.log.post[0].body;
  assert.deepEqual([title, startDate, endDate], ['봄 여행', '2027-04-01', '2027-04-02']);
});

for (const [name, dates, message] of [
  ['돌아오는 날이 더 빠름', ['2026-12-05', '2026-12-04'], /빠를 수 없/],
  ['장소가 있는 날보다 짧음', ['2026-12-01', '2026-12-01'], /2일차에 장소가 있/],
  ['너무 긺', ['2026-12-01', '2027-12-01'], /최대 5일/],
  ['날짜 없음', ['', '2026-12-02'], /날짜를 모두/],
]) {
  test(`적용할 수 없는 날짜는 이유를 알리고 일정을 바꾸지 않는다: ${name}`, async (t) => {
    const ui = await open(t, { routeId: 'hash-55', api: { get: () => savedRoute([[1], [2]]) } });
    await showPlan(ui);
    await press(ui, '제목·날짜 수정');
    change(ui, 'startDate', dates[0]);
    change(ui, 'endDate', dates[1]);
    await applyInfo(ui);
    assert.match(ui.text, message);
    await press(ui, '취소');
    assert.deepEqual(planOf(ui), [[1], [2]]);
    assert.equal(labelOf(only(ui, 'rp-period')), '12.01 - 12.02');
  });
}

test('비로그인으로 짜는 동안 저장하려면 로그인이 필요하다고 미리 알리고 새 탭에서 연다', async (t) => {
  for (const isLoggedIn of [false, true]) {
    const ui = await build(t, { session: { isLoggedIn } });
    const links = ui.nodes.filter(({ props }) => props.href === '/login');
    assert.equal(links.length, isLoggedIn ? 0 : 1);
    if (!isLoggedIn) {
      assert.match(ui.text, /이 탭은 열어 두세요/);
      assert.match(links[0].props.rel, /noopener/);
      assert.match(links[0].props.rel, /noreferrer/);
    }
    if (!isLoggedIn) assert.equal(links[0].props.target, '_blank'); // 담은 장소가 있는 이 화면을 떠나지 않는다
  }
});

test('현재 순서 유지는 요청 없이 확인 단계로만 넘어가고, 저장하면 직접 정한 순서를 보낸다', async (t) => {
  const ui = await build(t, { api: { post: () => 55 } });
  await press(ui, '현재 순서 유지');
  assert.deepEqual([ui.ai, ui.log.post, ui.log.put, ui.log.place, ui.log.alerts], [[], [], [], [], []]);
  assert.equal(ui.find('directions').length, 0); // 경로 표시도 Google에 요청한다
  assert.match(ui.text, /직접 정한 순서/);
  assert.doesNotMatch(ui.text, /최적화한 결과|최적화 완료/);
  assert.equal(labelOf(primary(ui)), '저장');
  assert.equal(has(ui, '다시 최적화'), true);
  await press(ui, '저장');
  assert.deepEqual(sentIds(ui.log.post[0]), ids(PLAN));
  assert.deepEqual([ui.log.post[0].body.startDate, ui.log.post[0].body.endDate], ['2026-12-29', '2027-01-02']);
  assert.deepEqual(ui.ai, []);
});

test('현재 순서를 유지한 다음 경로 보기를 누른 경우에만 같은 날의 인접 장소를 잇는다', async t => {
  const ui = await build(t);
  await press(ui, '현재 순서 유지');
  assert.equal(ui.find('directions').length, 0);
  await press(ui, '경로 보기');
  assert.equal(ui.find('directions').length, 2);
  assert.deepEqual(ui.ai, []);
  assert.deepEqual(planOf(ui), PLAN);
});

test('장소가 하나여도 현재 순서를 유지해 저장할 수 있다', async (t) => {
  const ui = await build(t, { state: trip('2026-12-29', '2026-12-29', 0), api: { post: () => 55 } }, [[1]]);
  await press(ui, '현재 순서 유지');
  await press(ui, '저장');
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
  await press(ui, '저장');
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
  const locked = ui.find('rp-pin').map(({ props }) => props['aria-pressed']);
  assert.deepEqual(locked, [false, false, false, false, true, false, false], '넣은 음식점은 고른 날짜에 남는다');
});

test('lock date during optimization', async (t) => {
  const ui = await build(t, { ai: { optimize: spread }, api: { post: () => 55 } });
  assert.equal(ui.find('rp-pin').length, 6, 'date lock missing');
  await ui.press(ui.find('rp-pin')[1]); // 장소 2, 1일차
  assert.equal(ui.find('rp-pin')[1].props['aria-pressed'], true);
  await drag(ui, { type: 'PLACE', source: { droppableId: 'day1', index: 1 }, destination: { droppableId: 'calendar-day3', index: 0 } });
  await drag(ui, { type: 'DAY', source: { droppableId: 'all-days', index: 0 }, destination: { droppableId: 'all-days', index: 2 } });
  assert.deepEqual(planOf(ui), PLAN);
  await press(ui, '5일 코스로 최적화하기');
  const after = planOf(ui);
  assert.ok(after[0].includes(2));
  assert.deepEqual(after.flat().sort(), [1, 2, 3, 4, 5, 6]);
  assert.equal(ui.find('rp-pin').filter(x => x.props['aria-pressed']).length, 1);
  await press(ui, '전후 비교');
  await press(ui, '결과 유지');
  await press(ui, '저장');
  assert.deepEqual(sentIds(ui.log.post[0]), ids(after));
  assert.deepEqual(ui.ai, ['optimize']);
});

test('고정한 장소의 날짜를 서버에 보내고, 일정에는 남기지 않는다', async (t) => {
  const sent = [];
  const ui = await build(t, { ai: { optimize: (body) => { sent.push(body); return spread(body); } }, api: { post: () => 55 } });
  const pin = ui.find('rp-pin')[1]; // 장소 2, 1일차
  await ui.press(pin);
  await press(ui, '5일 코스로 최적화하기');
  assert.deepEqual(sent[0].places.map((place) => place.fixed_day), [undefined, 1, undefined, undefined, undefined, undefined]);
  // 고정을 풀면 받은 결과에 섞인 값을 다시 보내지 않는다
  await ui.press(ui.find('rp-pin').find((node) => node.props['aria-pressed']));
  await press(ui, '다시 최적화');
  assert.deepEqual(sent[1].places.filter((place) => 'fixed_day' in place), []);
});

test('compare and restore draft', async (t) => {
  const ui = await open(t, { state: FIVE_DAYS, ai: { optimize: spread } });
  for (const n of [1, 2, 3]) await add(ui, searched(n));
  await showPlan(ui);
  await drag(ui, { type: 'PLACE', source: { droppableId: 'day0', index: 1 }, destination: { droppableId: 'day4', index: 0 } });
  assert.equal(has(ui, '전후 비교'), false);
  await press(ui, '5일 코스로 최적화하기');
  assert.ok(has(ui, '전후 비교'), 'comparison missing');
  await press(ui, '전후 비교');
  assert.match(labelOf(only(ui, 'dialog')), /미지정/);
  assert.match(labelOf(only(ui, 'dialog')), /장소 2/);
  await press(ui, '이전 일정으로 복원');
  assert.equal(cards(ui), '132');
  assert.deepEqual(planOf(ui), [[], [], [], [2], []]);
  assertEditing(ui);
  assert.equal(has(ui, '전후 비교'), false);
  assert.deepEqual(ui.ai, ['optimize']);
  assert.equal(ui.log.post.length, 0);
});

test('고정을 풀면 날짜 이동을 허용하고, 최적화 뒤 편집하면 오래된 복원을 숨긴다', async (t) => {
  const ui = await build(t, { ai: { optimize: spread } });
  for (let i = 0; i < 2; i++) await ui.press(ui.find('rp-pin')[1]);
  await press(ui, '5일 코스로 최적화하기');
  assert.deepEqual(planOf(ui), SPREAD);
  await drag(ui, dragInList(0, 1, 'day1'));
  assert.equal(has(ui, '전후 비교'), false);
  assertEditing(ui);
});

test('최적화에 성공하면 결과 확인 단계로 넘어가고 다시 최적화할 수 있다', async (t) => {
  const ui = await build(t, { ai: { optimize: spread }, api: { post: () => 55 } });
  await press(ui, '5일 코스로 최적화하기');
  assert.deepEqual(planOf(ui), SPREAD);
  assert.match(ui.text, /최적화한 결과/);
  await press(ui, '다시 최적화');
  assert.deepEqual(ui.ai, ['optimize', 'optimize']);
  await press(ui, '저장');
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
  await press(ui, '저장');
  assert.deepEqual(sentIds(ui.log.post[0]), ids(PLAN));
});

test('최적화를 기다리는 동안 다시 눌러도 요청은 한 번이고 저장과 현재 순서 유지를 막는다', async (t) => {
  let finish;
  const ui = await build(t, { ai: { optimize: (body) => new Promise((resolve) => { finish = () => resolve(spread(body)); }) } });
  const start = button(ui, '5일 코스로 최적화하기'); // 다시 그려지기 전의 같은 버튼
  start.props.onClick({});
  await ui.press(start);
  assert.deepEqual(ui.ai, ['optimize']);
  assert.match(labelOf(primary(ui)), /최적화하는 중/);
  assert.deepEqual([primary(ui), button(ui, '5일 코스로 최적화하기'), button(ui, '현재 순서 유지')].map((node) => node.props.disabled), [true, true, true]);
  assertEditing(ui);
  finish();
  await ui.settle();
  assert.deepEqual(planOf(ui), SPREAD);
  assert.equal(has(ui, '저장'), true);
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
  await ui.press(button(ui, '다시 최적화'), { detail: 2 });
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
    await press(ui, '저장');
    assert.deepEqual(sentIds(ui.log.post[0]), ids(expected));
    assert.deepEqual(ui.ai, ['optimize']);
  });
}

test('저장이 실패해도 확인 단계와 초안이 남아 다시 저장할 수 있다', async (t) => {
  let respond = () => { throw lostConnection(); };
  const ui = await build(t, { api: { post: () => respond() } });
  await press(ui, '현재 순서 유지');
  await press(ui, '저장');
  assert.match(ui.log.alerts[0], /확인하지 못했습니다/);
  assert.deepEqual(planOf(ui), PLAN);
  respond = () => 55;
  await press(ui, '다시 저장');
  assert.deepEqual(ui.log.post.map(sentIds), [ids(PLAN), ids(PLAN)]);
});

test('저장하는 동안에는 저장과 다시 최적화를 막는다', async (t) => {
  let finish;
  const ui = await build(t, { api: { post: () => new Promise((resolve) => { finish = () => resolve(55); }) } });
  await press(ui, '현재 순서 유지');
  await press(ui, '저장');
  assert.deepEqual([primary(ui), button(ui, '다시 최적화')].map((node) => node.props.disabled), [true, true]);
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
  assert.equal(ui.find('rp-period').length, 0);
  assertEditing(ui);
  finish();
  await ui.settle();
  assert.deepEqual(planOf(ui), PLAN);
  assert.equal(labelOf(only(ui, 'rp-period')), '12.01 - 12.05');
  assert.equal(days(ui)[0].props['aria-label'], '1일차 12/1 (화)');
  assert.match(ui.text, /저장된 일정/);
  assert.equal(labelOf(primary(ui)), '저장');
  await press(ui, '저장');
  assert.deepEqual(sentIds(ui.log.put[0]), ids(PLAN));
  assert.deepEqual(ui.ai, []);
});

test('저장된 일정의 순서를 바꾸면 다시 확인한 뒤 수정한다', async (t) => {
  const ui = await open(t, { routeId: 'hash-55', api: { get: () => savedRoute(PLAN), put: () => 55 } });
  await showPlan(ui);
  await drag(ui, dragInList(0, 1, 'day4'));
  assertEditing(ui);
  await press(ui, '현재 순서 유지');
  await press(ui, '저장');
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
  await press(ui, '저장');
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
  assert.deepEqual(planOf(ui), [[], [], [], [], []]);
  assert.equal(cards(ui), '9');
  assertEditing(ui);
  assert.match(ui.log.alerts.join(), /적용하지 않았습니다/);
});

test('예제 모드는 나누기만 했음을 알리고 실제 최적화라고 하지 않는다', async (t) => {
  const ui = await open(t, { demo: true, state: { ...FIVE_DAYS, placeToAdd: demoPlace(1) }, ai: { optimize: spread } });
  await add(ui, demoPlace(1));
  await showPlan(ui);
  assert.equal(labelOf(only(ui, 'rp-secondary')), '5일 예제로 나누기');
  assert.match(ui.text, /실제 경로 계산이 아닙니다/);
  await press(ui, '5일 예제로 나누기');
  assert.match(ui.text, /실제 이동 경로는 계산하지 않았습니다/);
  assert.doesNotMatch(ui.text, /최적화/);
  assert.deepEqual(ui.find('save-dropdown-item').map(labelOf), ['예제로 다시 나누기'], '주변 맛집은 지도가 있어야 찾는다');
  assert.equal(ui.find('google-provider').length, 0);
});

test('주변 맛집은 최적화한 뒤에도 현재 순서를 유지한 뒤에도 찾을 수 있다', async (t) => {
  for (const label of ['5일 코스로 최적화하기', '현재 순서 유지']) {
    const ui = await build(t, { ai: { optimize: spread, nearby: () => ({ recommendations: [searched(8)] }) } });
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

test('경로가 있는 날짜는 달력과 범례에서 실제 선과 같은 색을 쓴다', async t => {
  const ui = await build(t);
  await press(ui, '현재 순서 유지');
  assert.equal(ui.find('rp-legend-day').length, 0);
  await press(ui, '경로 보기');
  const colors = ui.find('directions').map(n => n.props.color);
  assert.notEqual(colors[0], colors[1]);
  const swatches = ui.find('rp-legend-day');
  assert.deepEqual(swatches.map(labelOf), ['1일차', '2일차', '4일차', '5일차']);
  for (const [i, j, k] of [[0, 0, 0], [3, 2, 1]]) {
    assert.equal(days(ui)[i].props.style?.['--day-color'], colors[k]);
    assert.equal(swatches[j].props.style?.['--day-color'], colors[k]);
  }
});

const PINS = { PlacePin: { default: 'pin' } };
const pinsOf = (ui) => ui.find('pin').map(({ props }) => [props.place.name.replace('장소 ', ''), props.kind, props.day, props.order, props.color]);

test('담자마자 핀, 날짜 단추, 목록이 같은 날짜 색을 쓰고 경로는 아직 조회하지 않는다', async (t) => {
  const ui = await build(t, { modules: PINS }, [[1, 2], [3], [], [4], [5]]);
  const color = (i) => days(ui)[i].props.style?.['--day-color'];
  assert.equal(new Set([0, 1, 3, 4].map(color)).size, 4);
  assert.deepEqual(pinsOf(ui), [
    ['1', 'stop', 1, 1, color(0)], ['2', 'stop', 1, 2, color(0)], ['3', 'stop', 2, 1, color(1)],
    ['4', 'stop', 4, 1, color(3)], ['5', 'stop', 5, 1, color(4)],
  ]);
  const boxes = () => ui.find('day-box').map((box) => box.props.style['--day-color']);
  assert.deepEqual(boxes(), [0, 1, 2, 3, 4].map(color));
  assert.equal(ui.find('directions').length, 0);

  const before = pinsOf(ui);
  await press(ui, '현재 순서 유지');
  assert.equal(ui.find('directions').length, 0, '경로 보기를 누르기 전에는 선이 없다');
  await press(ui, '전체 순서');
  assert.deepEqual(ui.find('place-item').map((row) => row.props.style['--day-color']), [0, 0, 1, 3, 4].map(color));
  await press(ui, '경로 보기');
  assert.deepEqual(pinsOf(ui), before);
  assert.deepEqual(ui.find('directions').map((n) => n.props.color), [color(0)]);
  assert.deepEqual(ui.find('rp-legend-day').map((n) => n.props.style['--day-color']), [0, 1, 3, 4].map(color));
});

test('날짜를 정하지 않은 장소는 번호 없는 미지정 핀이고 목록에도 날짜 색과 번호가 없다', async (t) => {
  const ui = await open(t, { state: FIVE_DAYS, modules: PINS });
  await add(ui, searched(1));
  await showPlan(ui);
  assert.deepEqual(pinsOf(ui), [['1', 'unassigned', undefined, undefined, undefined]]);
  assert.equal(only(ui, 'place-card').props.index, '');
  assert.ok(!days(ui).some((day) => day.props.style['--day-color'] === only(ui, 'rp-unassigned').props.style['--day-color']));
});

test('장소 찾기 화면에서도 담은 곳은 담은 핀으로 보이고 검색 핀과 겹치지 않는다', async (t) => {
  const ui = await open(t, { state: { ...FIVE_DAYS, placeToAdd: searched(1) }, modules: PINS });
  await ui.press(days(ui)[1]);
  addFromMap(ui, searched(2));
  ui.refresh();
  assert.deepEqual(pinsOf(ui).map((pin) => pin.slice(0, 4)), [['1', 'search', undefined, undefined], ['2', 'stop', 2, 1]]);
  addFromMap(ui, searched(1));
  ui.refresh();
  assert.deepEqual(pinsOf(ui).map((pin) => pin.slice(0, 4)), [['2', 'stop', 2, 1], ['1', 'stop', 2, 2]]);
  assert.equal(ui.find('directions').length, 0);
});

test('검색 결과와 근처 장소는 다른 종류의 핀이고 근처 음식점도 같은 체계를 쓴다', async (t) => {
  const ui = await open(t, { state: { ...FIVE_DAYS, placeToAdd: searched(1) }, modules: PINS });
  assert.deepEqual(pinsOf(ui).map((pin) => pin[1]), ['search']);
  await add(ui, searched(2));
  await showPlan(ui);
  await ui.press(only(ui, 'place-item'));
  only(ui, 'food-search').props.onResults([{ ...searched(7), type: 'restaurant' }]);
  ui.refresh();
  await ui.settle();
  assert.equal(ui.find('marker').length, 0);
  assert.deepEqual(pinsOf(ui).map((pin) => pin.slice(0, 2)), [['2', 'unassigned'], ['7', 'nearby']]);
  addFromMap(ui, searched(7));
  ui.refresh();
  assert.deepEqual(pinsOf(ui).map((pin) => pin.slice(0, 2)), [['2', 'unassigned'], ['7', 'unassigned']], '담은 음식점은 핀이 하나다');
});
