// 하루에 여러 안: 더하기, 바꾸기, 지우기가 그날의 고른 안에만 적용되고 다른 안과 다른 날은 그대로입니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ids, savedRoute, searched, sentIds } from './editorHarness.js';
import { addFromMap, openScreen } from './screenHarness.js';

const load = () => import('../../src/lib/dayPlans.js');
const REAL = { VITE_GOOGLE_MAPS_API_KEY: 'test-only' };
const nested = {
  TabButton: 'components/TabButton.jsx', ItineraryListOptimized: 'components/ItineraryListOptimized.jsx', DayPlans: 'components/DayPlans.jsx',
  TripInfoForm: 'components/TripInfoForm.jsx', MapDetailPage: 'pages/MapDetailPage.jsx',
  PlanComparison: 'components/PlanComparison.jsx', MapPage: 'pages/MapPage.jsx',
};
const [a, b, c, d] = [1, 2, 3, 4].map(searched);
const names = (places) => places.map((place) => Number(place.name.replace('장소 ', '')));
const start = (itinerary = { day1: [a, b], day2: [c] }) => ({ itinerary, dayInfo: {}, locks: new Map() });

test('안 추가는 지금 안을 복사해 새 안을 고르고, 하루 3개까지만 만든다', async () => {
  const { addPlan } = await load();
  const before = start();
  const two = addPlan(before, 'day1');
  assert.equal(two.itinerary, before.itinerary, '장소가 같으므로 일정은 그대로다');
  assert.equal(two.dayInfo.day1.plan, 'B');
  assert.deepEqual(two.dayInfo.day1.otherPlans.map(({ plan, places }) => [plan, names(places)]), [['A', [1, 2]]]);
  assert.deepEqual(before, start(), '원본은 바꾸지 않는다');
  const three = addPlan(two, 'day1');
  assert.deepEqual([three.dayInfo.day1.plan, three.dayInfo.day1.otherPlans.map(({ plan }) => plan)], ['C', ['A', 'B']]);
  assert.equal(addPlan(three, 'day1'), three);
  assert.equal(three.dayInfo.day2, undefined);
});

test('안을 바꾸면 그날의 장소와 고정만 맞바꾸고, 돌아오면 처음과 같다', async () => {
  const { addPlan, switchPlan } = await load();
  const first = addPlan({ ...start(), locks: new Map([[a.id, 'pinned'], [c.id, 'chosen']]) }, 'day1');
  const edited = { ...first, itinerary: { ...first.itinerary, day1: [b, d] }, locks: new Map([[d.id, 'chosen'], [c.id, 'chosen']]) };
  const back = switchPlan(edited, 'day1', 'A');
  assert.deepEqual(names(back.itinerary.day1), [1, 2]);
  assert.equal(back.itinerary.day2, edited.itinerary.day2);
  assert.deepEqual([...back.locks].sort(), [[a.id, 'pinned'], [c.id, 'chosen']].sort());
  assert.deepEqual([back.dayInfo.day1.plan, names(back.dayInfo.day1.otherPlans[0].places)], ['A', [2, 4]]);
  const again = switchPlan(back, 'day1', 'B');
  assert.deepEqual(again.itinerary, edited.itinerary);
  assert.deepEqual([...again.locks].sort(), [...edited.locks].sort());
  assert.equal(switchPlan(again, 'day1', 'B'), again);
  assert.equal(switchPlan(again, 'day1', 'C'), again);
});

test('안을 지우면 가까운 안을 고르고, 마지막 하나는 지우지 않으며, 지운 글자를 다시 쓴다', async () => {
  const { addPlan, removePlan } = await load();
  const three = addPlan(addPlan(start(), 'day1'), 'day1');
  const two = removePlan(three, 'day1', 'C');
  assert.deepEqual([two.dayInfo.day1.plan, two.dayInfo.day1.otherPlans.map(({ plan }) => plan)], ['B', ['A']]);
  const other = removePlan(three, 'day1', 'A');
  assert.equal(other.itinerary, three.itinerary);
  assert.deepEqual([other.dayInfo.day1.plan, other.dayInfo.day1.otherPlans.map(({ plan }) => plan)], ['C', ['B']]);
  assert.equal(addPlan(other, 'day1').dayInfo.day1.plan, 'A');
  const one = removePlan(two, 'day1', 'B');
  assert.deepEqual([one.dayInfo.day1.plan, one.dayInfo.day1.otherPlans], ['A', []]);
  assert.equal(removePlan(one, 'day1', 'A'), one);
});

test('바꾼 안의 장소가 다른 날에도 있으면 서로 다른 항목으로 다루고 Google 장소 ID는 지킨다', async () => {
  const { addPlan, switchPlan } = await load();
  const { googlePlaceIdOf } = await import('../../src/lib/itinerary.js');
  const { toPayload } = await import('../../src/lib/dayInfo.js');
  const spot = { id: 'custom-1', isCustom: true, name: '전망', lat: 1, lng: 2 };
  const copied = addPlan(start({ day1: [a, spot], day2: [c] }), 'day1');
  const moved = { ...copied, itinerary: { day1: [], day2: [c, a, spot] } };
  const back = switchPlan(moved, 'day1', 'A');
  const all = Object.values(back.itinerary).flat();
  assert.equal(new Set(all.map(({ id }) => id)).size, 5);
  assert.equal(googlePlaceIdOf(back.itinerary.day1[0]), a.id);
  assert.deepEqual(toPayload(back.itinerary, back.dayInfo, 2).places.map((day) => day.map((p) => p.placeId ?? p.custom.name)),
    [[a.id, '전망'], [c.id, a.id, '전망']]);
});

test('복사한 장소를 통째로 다른 날에 옮긴 뒤 돌아와도 원래 안의 이동은 남는다', async () => {
  const { addPlan, switchPlan } = await load();
  const { dropStaleTravel } = await import('../../src/lib/dayInfo.js');
  const walk = { mode: 'WALK', min: 5, source: 'manual' };
  const copied = addPlan(start({ day1: [a, { ...b, travel: walk }], day2: [] }), 'day1');
  const moved = { ...copied, itinerary: { day1: [], day2: copied.itinerary.day1 } };
  const back = switchPlan(moved, 'day1', 'A');
  const shown = dropStaleTravel(moved.itinerary, back.itinerary);
  assert.deepEqual([shown.day1[1].travel, shown.day2[1].travel], [walk, walk]);
});

// ---------------------------------------------------------------- 화면

const labelOf = (node) => {
  const text = (child) => (Array.isArray(child) ? child.map(text).join('') : typeof child === 'object' ? text(child?.props?.children) : child ?? '');
  return String(text(node.props.children)).trim();
};
const buttons = (ui, label) => ui.find((node) => node.type === 'button' && (label instanceof RegExp ? label.test(labelOf(node)) : labelOf(node) === label));
const press = (ui, label, nth = 0) => {
  assert.ok(buttons(ui, label)[nth], `버튼이 있어야 함: ${label}`);
  return ui.press(buttons(ui, label)[nth]);
};
const planRows = (ui) => ui.find('day-plan').map((node, i) => [labelOf(ui.find('rp-plan-name')[i]), node.props['aria-pressed'], node]);
const tabs = (ui) => planRows(ui).map(([name, pressed]) => [name, pressed]);
const pick = (ui, name) => {
  const row = planRows(ui).find((plan) => plan[0] === name);
  assert.ok(row, `안이 있어야 함: ${name}`);
  return ui.press(row[2]);
};
const cards = (ui) => names(ui.find('place-card').map((node) => node.props.place));
const warns = (ui) => ui.browser.fire('beforeunload').defaultPrevented;
const other = (plan, places) => ({ plan, places: savedRoute([places]).places[0] });
const NONE = { startTime: null, endTime: null, lodging: null, plan: 'A', otherPlans: [], spare: [] };
const saved = (days, info = []) => ({ ...savedRoute(days), days: days.map((_, i) => ({ ...NONE, ...info[i] })) });

async function open(t, { route, ai = {}, confirm = () => true, ...options } = {}) {
  const before = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const data = await ai[url.split('/').at(-1)](JSON.parse(init.body));
    return { ok: true, status: 200, json: async () => data };
  };
  t.after(() => { globalThis.fetch = before; });
  const { fakeWindow } = await import('./fakeBrowser.js');
  const browser = fakeWindow({ confirm: (text) => confirm(text) });
  const ui = await openScreen('map.jsx', { nested, viteEnv: REAL, window: browser, ...(route && { params: { routeId: 'hash-55' } }),
    ...options, api: { get: () => route, put: () => 55, post: () => 55, ...options.api } });
  ui.browser = browser;
  await ui.settle();
  await press(ui, /나의 일정/);
  return ui;
}
async function drag(ui, from, to) {
  ui.find('drag-context')[0].props.onDragEnd({ type: 'PLACE', source: { droppableId: from[0], index: from[1] }, destination: { droppableId: to[0], index: to[1] } });
  ui.refresh();
  await ui.settle();
}
const removeCard = async (ui, nth) => {
  const { place, onDelete } = ui.find('place-card')[nth].props;
  onDelete(place.id);
  ui.refresh();
  await ui.settle();
};

test('안이 하나면 안 추가만 보이고, 추가하면 안마다 이름이 붙은 줄이 생겨 새 안을 고친다', async (t) => {
  const ui = await open(t, { route: saved([[1, 2], [3]]) });
  assert.deepEqual(tabs(ui), []);
  assert.equal(buttons(ui, '플랜 추가').length, 2);
  assert.equal(buttons(ui, /지우기/).length, 0);
  await press(ui, '플랜 추가');
  assert.deepEqual(tabs(ui), [['처음 플랜', false], ['복사한 플랜', true]]);
  assert.deepEqual(cards(ui), [1, 2, 3]);
  await removeCard(ui, 0);
  assert.deepEqual(cards(ui), [2, 3]);
  assert.deepEqual(tabs(ui), [['모두 들르기', false], ['장소 1 빼고', true]], '고치면 이름도 바뀐다');
  await pick(ui, '모두 들르기');
  assert.deepEqual([tabs(ui), cards(ui)], [[['모두 들르기', true], ['장소 1 빼고', false]], [1, 2, 3]]);
  await press(ui, '플랜 추가');
  assert.deepEqual(tabs(ui).map(([name]) => name), ['모두 들르기', '장소 1 빼고', '모두 들르기 2']);
  assert.equal(buttons(ui, '플랜 추가').length, 1, '1일차에는 더 만들 수 없다');
});

test('안을 바꾸면 지도와 저장 요청에 고른 안이 담기고, 되돌아오면 저장하지 않은 변경이 없다', async (t) => {
  const ui = await open(t, { route: saved([[1, 2], [3]], [{ otherPlans: [other('B', [4])] }]) });
  assert.equal(warns(ui), false);
  await pick(ui, '장소 4');
  assert.deepEqual(names(ui.find('map-pin').map((node) => node.props.place)), [4, 3]);
  assert.match(ui.text, /저장된 일정입니다/);
  assert.equal(warns(ui), true);
  await pick(ui, '장소 1');
  assert.equal(warns(ui), false);
  await pick(ui, '장소 4');
  await press(ui, '저장');
  const { body } = ui.log.put[0];
  assert.deepEqual(sentIds(ui.log.put[0]), ids([[4], [3]]));
  assert.equal(body.days[0].plan, 'B');
  assert.deepEqual(body.days[0].otherPlans.map(({ plan, places }) => [plan, places.map((p) => p.placeId)]), [['A', ids([[1, 2]])[0]]]);
});

test('장소를 다른 날로 옮기면 고른 안에서만 옮겨지고, 다시 옮기거나 지워도 한 곳만 바뀐다', async (t) => {
  const ui = await open(t, { route: saved([[1, 2], [3]]) });
  await press(ui, '플랜 추가');
  await drag(ui, ['day1', 0], ['day2', 1]);
  assert.deepEqual(cards(ui), [2, 3, 1]);
  await pick(ui, '모두 들르기');
  assert.deepEqual(cards(ui), [1, 2, 3, 1]);
  assert.match(ui.log.alerts.at(-1), /다른 날에도.*장소 1\./);
  await removeCard(ui, 0);
  assert.deepEqual(cards(ui), [2, 3, 1]);
  await press(ui, '저장');
  assert.deepEqual(sentIds(ui.log.put[0]), ids([[2], [3, 1]]));
});

test('같은 장소가 두 날에 저장된 일정도 한 곳만 지운다', async (t) => {
  const ui = await open(t, { route: saved([[1, 2], [1]]) });
  await removeCard(ui, 2);
  assert.deepEqual(cards(ui), [1, 2]);
  await press(ui, '저장');
  assert.deepEqual(sentIds(ui.log.put[0]), ids([[1, 2], []]));
});

test('지우기 전에 묻고, 취소하면 그대로 두고, 하나가 남으면 안 목록을 숨긴다', async (t) => {
  const asked = [];
  let answer = false;
  const ui = await open(t, { route: saved([[1], [3]], [{ plan: 'B', otherPlans: [other('A', [2, 4])] }]), confirm: (text) => { asked.push(text); return answer; } });
  await press(ui, '이 플랜 지우기');
  assert.match(asked[0], /1일차 ‘장소 1’.*1곳/);
  assert.deepEqual([tabs(ui).length, cards(ui)], [2, [1, 3]]);
  answer = true;
  await press(ui, '이 플랜 지우기');
  assert.deepEqual([tabs(ui), cards(ui)], [[], [2, 4, 3]]);
  assert.equal(buttons(ui, /지우기/).length, 0);
});

test('고른 안을 모두 비워도 다른 안으로 돌아갈 수 있고, 빈 안도 저장한다', async (t) => {
  const ui = await open(t, { route: saved([[1]]) });
  await press(ui, '플랜 추가');
  await removeCard(ui, 0);
  assert.deepEqual([tabs(ui), cards(ui)], [[['장소 1', false], ['빈 플랜', true]], []]);
  assert.match(ui.text, /이 플랜에는 장소가 없습니다/);
  assert.deepEqual([buttons(ui, '저장').length, buttons(ui, /최적화/).length], [1, 0], '최적화할 장소가 없어 저장만 할 수 있다');
  await pick(ui, '장소 1');
  assert.deepEqual(cards(ui), [1]);
  await press(ui, '저장');
  assert.deepEqual(ui.log.put[0].body.days[0].otherPlans, [{ plan: 'B', places: [] }]);
});

const SPREAD = ({ places }) => ({ optimized_places: [[places[1], places[0]], [places[2]]] });
test('최적화는 고른 안만 바꾸고, 전후 비교와 복원은 최적화한 안을 볼 때만 할 수 있다', async (t) => {
  const sent = [];
  const ui = await open(t, { route: saved([[1, 2], [3]], [{ otherPlans: [other('B', [4])] }]), ai: { optimize: (body) => { sent.push(body); return SPREAD(body); } } });
  await press(ui, '날짜 고정 모두 풀기'); // 저장한 일정은 날짜와 첫 장소를 지킨다
  await press(ui, '다시 최적화');
  assert.deepEqual(names(sent[0].places), [1, 2, 3]);
  assert.deepEqual(cards(ui), [2, 1, 3]);
  assert.equal(buttons(ui, '전후 비교').length, 1);
  await pick(ui, '장소 4');
  assert.deepEqual(cards(ui), [4, 3]);
  assert.equal(buttons(ui, '전후 비교').length, 0);
  assert.doesNotMatch(ui.text, /최적화한 결과입니다/);
  await pick(ui, '장소 2');
  assert.equal(buttons(ui, '전후 비교').length, 1);
  await press(ui, '플랜 추가'); // 장소는 같아도 최적화한 안이 아니다. 여기서 복원하면 처음 안에는 결과가 남는다
  assert.equal(buttons(ui, '전후 비교').length, 0);
  await pick(ui, '장소 2');
  await press(ui, '전후 비교');
  assert.match(labelOf(ui.find('dialog')[0]), /1일차 ?장소 2/);
  await press(ui, '이전 일정으로 복원');
  assert.deepEqual(cards(ui), [1, 2, 3]);
  await pick(ui, '장소 4');
  assert.deepEqual(cards(ui), [4, 3]);
});

test('고정은 안마다 따로다', async (t) => {
  const ui = await open(t, { route: saved([[1], [3]]) });
  const pins = () => ui.find('rp-pin').map((node) => node.props['aria-pressed']);
  assert.deepEqual(pins(), [true, true], '저장한 날짜는 고정돼 있다');
  await press(ui, '플랜 추가');
  await ui.press(ui.find('rp-pin')[0]);
  assert.deepEqual(pins(), [false, true]);
  await pick(ui, '처음 플랜');
  assert.deepEqual(pins(), [true, true]);
});

test('없어지는 날의 다른 안이나 남겨 둔 장소는 기간을 줄이기 전에 묻는다', async (t) => {
  for (const info of [{ otherPlans: [other('B', [4, 5])] }, { spare: savedRoute([[4, 5]]).places[0] }]) {
    const asked = [];
    let answer = false;
    const ui = await open(t, { route: saved([[1], []], [{}, info]), confirm: (text) => { asked.push(text); return answer; } });
    const shorten = async () => {
      const input = ui.nodes.find((node) => node.props.name === 'endDate').props;
      input.onChange({ target: { name: 'endDate', value: '2026-12-01' } });
      ui.refresh();
      ui.find('rp-trip-form')[0].props.onSubmit({ preventDefault() {} });
      ui.refresh();
      await ui.settle();
    };
    await press(ui, '제목·날짜 수정');
    await shorten();
    assert.match(asked[0], /2일차.*2곳/);
    assert.deepEqual([ui.find('day-box').length, ui.find('rp-trip-form').length], [2, 1], '취소하면 그대로다');
    answer = true;
    await shorten();
    assert.equal(ui.find('day-box').length, 1);
    await press(ui, '저장');
    assert.equal(ui.log.put[0].body.days.length, 1);
  }
});

test('새 일정에서도 안을 만들어 함께 저장한다', async (t) => {
  const ui = await open(t, { state: { schedule: { startDate: '2026-12-28', endDate: '2026-12-28', diffDays: 0 } } });
  addFromMap(ui, a);
  ui.refresh();
  await press(ui, '플랜 추가');
  addFromMap(ui, b);
  ui.refresh();
  await press(ui, '저장');
  const { places, days } = ui.log.post[0].body;
  assert.deepEqual([places[0].map((p) => p.placeId), days[0].plan, days[0].otherPlans[0].places.map((p) => p.placeId)], [[a.id, b.id], 'B', [a.id]]);
});

test('저장한 일정과 공유 화면에서도 안을 바꿔 보고, 저장 요청은 보내지 않는다', async () => {
  for (const user of [{ memberId: 7 }, null]) {
    const ui = await openScreen('mapdetail.jsx', { params: { id: 'hash-55' }, user, nested, viteEnv: REAL,
      api: { get: () => saved([[1, 2], [3]], [{ plan: 'B', otherPlans: [other('A', [4, 3]), other('C', [])] }]) } });
    await ui.settle();
    assert.deepEqual(tabs(ui), [['장소 4', false], ['장소 1', true], ['빈 플랜', false]]);
    assert.equal(buttons(ui, /플랜 추가|짜기|지우기/).length, 0);
    await pick(ui, '장소 4');
    assert.deepEqual(cards(ui), [4, 3, 3]);
    assert.deepEqual(names(ui.find('map-pin').map((node) => node.props.place)), [4, 3, 3]);
    assert.equal(ui.find('directions').length, 1);
    await pick(ui, '빈 플랜');
    assert.deepEqual(cards(ui), [3]);
    await pick(ui, '장소 1');
    assert.deepEqual(cards(ui), [1, 2, 3]);
    assert.deepEqual([ui.log.put, ui.log.post, ui.log.alerts], [[], [], []]);
  }
});

test('날짜 순서를 바꾸면 그날의 모든 안과 남겨 둔 장소가 함께 가고, 시각과 숙소는 날짜에 남는다', async () => {
  const { addPlan, moveDay } = await load();
  const [first, last] = [{ ...a, travel: { mode: 'BUS', min: 5, source: 'manual' } }, { ...b, travel: { mode: 'WALK', min: 9, source: 'manual' }, returnTravel: { mode: 'BUS', min: 7, source: 'manual' } }];
  const two = addPlan(start({ day0: [], day1: [first, last], day2: [c], day3: [] }), 'day1');
  const dayInfo = { day1: { ...two.dayInfo.day1, startTime: '09:30', endTime: '20:00', lodging: d, spare: [d] }, day2: { startTime: '11:00' } };
  const state = { itinerary: { ...two.itinerary, day1: [last] }, dayInfo };
  const copy = JSON.stringify(state);
  const moved = moveDay(state, ['day1', 'day2', 'day3'], 0, 2);
  assert.deepEqual(Object.entries(moved.itinerary).map(([day, places]) => [day, names(places)]), [['day0', []], ['day1', [3]], ['day2', []], ['day3', [2]]]);
  assert.deepEqual([moved.dayInfo.day3.plan, moved.dayInfo.day3.otherPlans.map(({ plan, places }) => [plan, names(places)]), names(moved.dayInfo.day3.spare)], ['B', [['A', [1, 2]]], [4]]);
  assert.deepEqual([moved.dayInfo.day1.plan, moved.dayInfo.day1.otherPlans, moved.dayInfo.day1.spare], ['A', [], []]);
  assert.deepEqual([moved.dayInfo.day1.startTime, moved.dayInfo.day1.endTime, moved.dayInfo.day1.lodging, moved.dayInfo.day2.startTime, moved.dayInfo.day3.startTime], ['09:30', '20:00', d, '11:00', null]);
  const [from, to] = moved.dayInfo.day3.otherPlans[0].places;
  assert.deepEqual([from.travel, to.travel?.min, to.returnTravel], [null, 9, null], '다른 날 숙소와 이어진 이동만 버린다');
  assert.equal(JSON.stringify(state), copy, '원본은 바꾸지 않는다');
});

test('날짜 묶음을 끌면 다른 안도 옮겨져 저장되고, 옮긴 날에서 안을 바꿀 수 있다', async (t) => {
  const ui = await open(t, { route: saved([[1, 2], [3]]) });
  await press(ui, '플랜 추가');
  await removeCard(ui, 0);
  assert.deepEqual(cards(ui), [2, 3]);
  ui.find('drag-context')[0].props.onDragEnd({ type: 'DAY', source: { droppableId: 'all-days', index: 0 }, destination: { droppableId: 'all-days', index: 1 } });
  ui.refresh();
  await ui.settle();
  assert.deepEqual(cards(ui), [3, 2]);
  assert.deepEqual(tabs(ui), [['모두 들르기', false], ['장소 1 빼고', true]]);
  await pick(ui, '모두 들르기');
  assert.deepEqual(cards(ui), [3, 1, 2]);
});
