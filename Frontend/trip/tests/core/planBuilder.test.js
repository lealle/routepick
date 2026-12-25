// 필수·선택 장소로 만드는 안: 시간에 드는 조합과 순서를 모든 경우를 직접 비교한 결과와 맞춰 봅니다. 외부 요청은 없습니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayTime } from '../../src/lib/dayTime.js';
import { toPayload } from '../../src/lib/dayInfo.js';
import { buildPlans, fillTimes, planTime } from '../../src/lib/planBuilder.js';
import { forgetTimes, rememberTime } from '../../src/lib/routeTimes.js';
import { savedRoute } from './editorHarness.js';
import { fakeWindow } from './fakeBrowser.js';
import { openScreen } from './screenHarness.js';

const at = (id, lng, more = {}) => ({ id, name: id, lat: 35, lng, stayMin: 30, ...more });
const maybe = (id, lng, more) => at(id, lng, { optional: true, ...more });
const manual = (min, mode = 'TRANSIT') => ({ mode, min, source: 'manual' });
const names = (places) => places.map(({ name }) => name).join('');
const NIGHT = { lodging: at('home', 139) };
/** 하루짜리 상태. 숙소는 둘째 날 아침에 출발하고 셋째 날 밤에 돌아오게 day2에 둔다. */
const stateOf = (places, info = {}, more = {}) => ({ itinerary: { day1: [], day2: places, day3: [] }, locks: new Map(),
  dayInfo: { day1: NIGHT, day2: { ...NIGHT, startTime: '09:00', endTime: '18:00', plan: 'A', otherPlans: [], spare: [], ...info } }, ...more });
const none = () => null;
const build = (state, timeBetween = none) => buildPlans(state, 'day2', 3, timeBetween);
const plansOf = ({ state }) => Object.fromEntries([{ plan: state.dayInfo.day2.plan, places: state.itinerary.day2 }, ...state.dayInfo.day2.otherPlans]
  .map(({ plan, places }) => [plan, names(places)]));

// 두 곳 사이의 시간을 표로 준다. 표에 없으면 10분이다.
const table = (minutes, usual = 10) => (from, to) => ({ mode: 'TRANSIT', min: minutes[from.name + to.name] ?? usual });

test('필수만, 시간에 드는 만큼, 모두의 세 안을 만들고 원본은 그대로 둔다', () => {
  const places = [at('b', 139.2), maybe('x', 139.3, { stayMin: 60 }), at('a', 139.1), maybe('y', 139.4, { stayMin: 400 }), maybe('z', 139.5, { stayMin: 60 })];
  const state = stateOf(places);
  const before = structuredClone(state);
  const made = build(state, table({}));
  assert.deepEqual(Object.values(plansOf(made)).map((name) => [...name].sort().join('')), ['ab', 'abxz', 'abxyz']);
  assert.deepEqual(state, before);
  assert.equal(made.state.dayInfo.day2.plan, 'A');
  assert.deepEqual(made.state.dayInfo.day2.spare, []);
  assert.equal(made.state.itinerary.day3, state.itinerary.day3);
});

test('선택 장소가 끼면 필수 장소의 순서도 다시 정한다', () => {
  const far = { homea: 10, ab: 10, bhome: 10, homeb: 30, ahome: 30, homex: 5, xb: 5, bx: 60, xa: 60, ax: 60, xhome: 60, ba: 10 };
  const made = build(stateOf([at('a', 139.1), at('b', 139.2), maybe('x', 139.3)]), table(far));
  assert.deepEqual(plansOf(made), { A: 'ab', B: 'xba' });
});

test('결과가 같은 안은 하나만 만든다', () => {
  assert.deepEqual(Object.keys(plansOf(build(stateOf([at('a', 139.1), at('b', 139.2)])))), ['A']);
  assert.deepEqual(Object.keys(plansOf(build(stateOf([at('a', 139.1), maybe('x', 139.2)])))), ['A', 'B'], '모두 시간 안에 든다');
  const long = maybe('x', 139.2, { stayMin: 900 });
  assert.deepEqual(plansOf(build(stateOf([at('a', 139.1), long]))).B?.length, 2, '하나도 시간에 들지 않아도 모두 담은 안은 보인다');
  assert.deepEqual(Object.keys(plansOf(build(stateOf([maybe('x', 139.2)])))), ['A'], '필수가 없으면 빈 안을 만들지 않는다');
});

test('시간에 넘쳐도 안을 숨기지 않고 초과한 시간을 알린다', () => {
  const { state } = build(stateOf([at('a', 139.1, { stayMin: 560 }), maybe('x', 139.2, { stayMin: 60 })]), table({}));
  const left = [state.itinerary.day2, state.dayInfo.day2.otherPlans[0].places].map((places) => planTime(state, 'day2', places, 3, table({})).leftMin);
  assert.deepEqual(left, [540 - 580, 540 - 650]);
});

test('모든 조합과 순서를 직접 비교한 결과와 같다', () => {
  let seed = 11;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const permutations = (list) => (list.length < 2 ? [list] : list.flatMap((item, i) => permutations(list.toSpliced(i, 1)).map((rest) => [item, ...rest])));
  for (let round = 0; round < 25; round++) {
    const minutes = {};
    const all = ['home', 'a', 'b', 'c', 'd', 'e'];
    for (const from of all) for (const to of all) minutes[from + to] = Math.floor(random() * 90);
    const places = all.slice(1).map((name, i) => at(name, 139 + random(), { optional: i > 1, stayMin: Math.floor(random() * 150) }));
    const state = stateOf(places, { endTime: '15:00' });
    if (round % 3 === 1) state.dayInfo.day1 = {}; // 시작이 자유로운 날
    if (round % 3 === 2) state.dayInfo.day2.lodging = null; // 끝이 자유로운 날
    const total = (order) => dayTime({ places: order, start: state.dayInfo.day1.lodging ?? null, end: state.dayInfo.day2.lodging, startTime: '09:00', endTime: '15:00' }, table(minutes));
    const best = (chosen) => Math.min(...permutations(chosen).map((order) => total(order).travelMin));
    const options = Array.from({ length: 8 }, (_, mask) => [...places.slice(0, 2), ...places.slice(2).filter((__, i) => mask & (1 << i))])
      .map((chosen) => ({ size: chosen.length, travel: best(chosen), stay: chosen.reduce((sum, { stayMin }) => sum + stayMin, 0) }));
    const [fit] = options.filter(({ travel, stay }) => travel + stay <= 360).sort((p, q) => q.size - p.size || p.travel - q.travel);
    const expected = [options[0], ...(fit && fit.size > 2 && fit.size < 5 ? [fit] : []), options[7]];

    const { state: made } = build(state, table(minutes));
    const found = [{ places: made.itinerary.day2 }, ...made.dayInfo.day2.otherPlans].map((plan) => total(plan.places));
    assert.deepEqual(found.map(({ stops, travelMin }) => [stops.length, travelMin]), expected.map(({ size, travel }) => [size, travel]), `${round}번째`);
  }
});

test('하루 12곳은 200ms 안에 끝나고, 13곳부터는 계산하지 않고 알린다', () => {
  const many = (count) => Array.from({ length: count }, (_, i) => at(`p${i}`, 139 + ((i * 7) % 13) / 10, { optional: i > 1 }));
  const started = performance.now();
  assert.ok(build(stateOf(many(12))).state);
  const took = performance.now() - started;
  assert.ok(took < 200, `${took}ms`);
  const refused = build(stateOf(many(13)));
  assert.equal(refused.state, undefined);
  assert.match(refused.problem, /12곳/);
});

test('시각이 없거나 위치를 모르는 장소가 있으면 만들지 않고 이유를 알린다', () => {
  for (const missing of ['startTime', 'endTime']) {
    const { state, problem } = build(stateOf([at('a', 139.1)], { [missing]: null }));
    assert.equal(state, undefined);
    assert.match(problem, /시작 시각과 돌아갈 시각/);
  }
  assert.match(build(stateOf([at('a', 139.1, { lat: null, lng: null })])).problem, /위치/);
});

test('모르는 구간만 어림하고, 어림한 구간 수를 알리며, 저장할 값에는 넣지 않는다', () => {
  const state = stateOf([at('a', 139.1, { travel: manual(17) }), at('b', 139.2)]);
  const known = (from, to) => (from.name === 'b' && to.name === 'home' ? { mode: 'WALK', min: 9 } : null);
  const { state: made } = build(state, known);
  const time = planTime(made, 'day2', made.itinerary.day2, 3, known);
  assert.equal(names(made.itinerary.day2), 'ab');
  assert.equal(time.guessed, 1);
  assert.ok(time.travelMin > 26);
  assert.equal(time.leftMin, 540 - 60 - time.travelMin);
  assert.deepEqual(time.parts, [{ kind: 'move', min: 17 }, { kind: 'stay', min: 30 }, { kind: 'move', min: time.travelMin - 26 }, { kind: 'stay', min: 30 }, { kind: 'move', min: 9 }],
    '막대에는 이동과 머무는 시간이 들르는 순서로 나온다');
  assert.deepEqual(made.itinerary.day2.map(({ travel }) => travel ?? null), [manual(17), null]);
  assert.deepEqual(toPayload(made.itinerary, made.dayInfo, 3).places[1].map(({ travel, returnTravel }) => [travel, returnTravel]), [[manual(17), null], [null, null]]);
});

test('어림한 시간은 걷는 거리와 먼 전철 거리에서 실제와 크게 다르지 않다', () => {
  // 직선거리와 실제 시간. 도쿄–시부야 21분, 신주쿠–아사쿠사 31분, 나리타–도쿄 62분, 도쿄–누마즈 59분, 신주쿠–가와구치코 118분
  const legs = [[35.681, 139.767, 35.658, 139.701, 21], [35.690, 139.700, 35.711, 139.798, 31], [35.765, 140.386, 35.681, 139.767, 62],
    [35.681, 139.767, 35.103, 138.860, 59], [35.690, 139.700, 35.498, 138.769, 118]];
  for (const [lat, lng, toLat, toLng, actual] of legs) {
    const state = stateOf([{ ...at('a', 0), lat: toLat, lng: toLng }]);
    state.dayInfo.day1 = { lodging: { ...at('home', 0), lat, lng } };
    state.dayInfo.day2.lodging = null;
    const { travelMin } = planTime(state, 'day2', state.itinerary.day2, 3, none);
    assert.ok(travelMin > actual * 0.6 && travelMin < actual * 1.6, `${actual}분을 ${travelMin}분으로 어림했다`);
  }
});

test('적은 시간이 어림보다 길어도 거꾸로 가는 순서로 피하지 않는다', () => {
  const state = stateOf([at('a', 139.1, { travel: manual(200) }), at('b', 139.2, { travel: manual(200) })]);
  const { state: made } = build(state);
  const back = { ...made, itinerary: { ...made.itinerary, day2: [...made.itinerary.day2].reverse().map((p) => ({ ...p, travel: null })) },
    dayInfo: { ...made.dayInfo, day2: { ...made.dayInfo.day2, otherPlans: [{ plan: 'B', places: made.itinerary.day2 }] } } };
  assert.ok(planTime(back, 'day2', back.itinerary.day2, 3, none).travelMin >= 400, '돌아가는 길은 적은 시간으로 어림한다');
});

test('다른 안과 남겨 둔 선택 장소도 함께 쓰고, 다른 날로 옮긴 장소는 빼고, 고정은 지킨다', () => {
  const a = at('a', 139.1);
  const x = maybe('x', 139.2);
  const moved = maybe('m', 139.3);
  const state = stateOf([a], { plan: 'B', otherPlans: [{ plan: 'A', places: [{ ...a, id: 'a2', place_id: 'a' }, moved] }], spare: [x] }, { locks: new Map([['a', 'pinned']]) });
  state.itinerary.day3 = [moved];
  const made = build(state);
  assert.deepEqual(plansOf(made), { A: 'a', B: plansOf(made).B });
  assert.equal([...plansOf(made).B].sort().join(''), 'ax');
  assert.equal(made.state.locks.get('a'), 'pinned');
  assert.equal(made.state.dayInfo.day2.otherPlans[0].locks.filter(Boolean).length, 1);
});

test('손으로 고친 안이 없어질 때만 묻고, 만든 그대로면 묻지 않는다', () => {
  const places = [at('a', 139.1), at('b', 139.2), maybe('x', 139.3)];
  assert.equal(build(stateOf(places)).question, null, '담은 순서가 만든 안 하나에 그대로 남는다');
  const first = build(stateOf([places[2], places[0], places[1]]));
  assert.match(first.question, /2일차의 장소와 순서/, '담은 순서는 사라진다');
  const again = build(first.state);
  assert.equal(again.question, null);
  assert.deepEqual(plansOf(again), plansOf(first), '다시 눌러도 같다');
  const day2 = first.state.itinerary.day2;
  const edited = { ...first.state, itinerary: { ...first.state.itinerary, day2: [day2[1], day2[0]] } };
  assert.match(build(edited, table({ homea: 1, ab: 1, bhome: 1 })).question, /‘필수만’의 장소와 순서/, '안이 여럿이면 바뀌는 안의 이름을 적는다');
  const timed = { ...first.state, itinerary: { ...first.state.itinerary, day2: day2.map((p, i) => (i ? p : { ...p, travel: manual(300) })) } };
  assert.equal(build(timed).question, null, '시간만 적은 안은 고친 안이 아니다');
});

test('적은 구간 시간은 비어 있는 다른 안에만 채우고, 따로 적은 값은 그대로 둔다', () => {
  const [a, b, x] = [at('a', 139.1), at('b', 139.2), maybe('x', 139.3)];
  const other = (plan, places) => ({ plan, places, locks: ['pinned'] });
  const state = stateOf([a, { ...b, travel: manual(25) }], { plan: 'A',
    otherPlans: [other('B', [a, b, x]), other('C', [a, { ...b, travel: manual(5, 'CAR') }])] });
  const next = fillTimes(state, 'day2', 3).day2;
  assert.deepEqual(next.otherPlans.map(({ places }) => places[1].travel), [manual(25), manual(5, 'CAR')]);
  assert.deepEqual(next.otherPlans[0].locks, ['pinned']);
  assert.notEqual(next.otherPlans[0].places[1].travel, state.itinerary.day2[1].travel, '안마다 따로 고칠 수 있다');
  const filled = { ...state.dayInfo, day2: next };
  assert.equal(fillTimes({ ...state, dayInfo: filled }, 'day2', 3), filled, '채울 것이 없으면 그대로다');
});

// ---- 화면 ----
const nested = { TabButton: 'components/TabButton.jsx', DayPlans: 'components/DayPlans.jsx', DayTotal: 'components/DayTotal.jsx',
  ItineraryListOptimized: 'components/ItineraryListOptimized.jsx', MapPage: 'pages/MapPage.jsx', MapDetailPage: 'pages/MapDetailPage.jsx' };
const viteEnv = { VITE_GOOGLE_MAPS_API_KEY: 'test-only' };
const textOf = (node) => (Array.isArray(node) ? node.map(textOf).join('') : typeof node === 'object' ? textOf(node?.props?.children) : typeof node === 'boolean' ? '' : String(node ?? ''));
const buttons = (ui, label) => ui.find((node) => node.type === 'button' && textOf(node) === label);
const press = async (ui, label) => { assert.ok(buttons(ui, label)[0], `버튼이 있어야 함: ${label}`); await ui.press(buttons(ui, label)[0]); };
const cards = (ui) => ui.find('place-card').map((node) => Number(node.props.place.name.replace('장소 ', '')));
const tabs = (ui) => ui.find('day-plan').map((node, i) => [textOf(ui.find('rp-plan-name')[i]), node.props['aria-pressed']]);
const pick = (ui, name) => ui.press(ui.find('day-plan')[tabs(ui).findIndex((plan) => plan[0] === name)]);
const rows = (ui) => ui.find('day-plan').map(textOf);
const bars = (ui) => ui.find('rp-plan-bar').map((bar) => bar.props.children.flat().filter(Boolean).map((part) => part.props['data-kind']).join(' '));
const google = (n, more) => ({ id: 100 + n, googlePlaceId: `test-place-0${n}`, custom: null, optional: false, stayMin: 60, travel: null, returnTravel: null, ...more });
/** 하루 일정. 1과 2는 필수, 3은 하루에 들지 않는 선택, 4는 드는 선택이다. */
const saved = (info) => ({ ...savedRoute([[1, 2, 3, 4]]), places: [[google(1), google(2), google(3, { optional: true, stayMin: 900 }), google(4, { optional: true })]],
  days: [{ startTime: '09:00', endTime: '18:00', lodging: null, plan: 'A', otherPlans: [], spare: [], ...info }] });
async function openEditor(t, { route = saved(), confirm = () => true } = {}) {
  forgetTimes();
  t.after(forgetTimes);
  const ui = await openScreen('map.jsx', { params: { routeId: 'hash-55' }, api: { get: () => route, put: () => 55 }, viteEnv, nested, window: fakeWindow({ confirm }) });
  await ui.settle();
  await ui.press(ui.find((node) => node.type === 'button' && /나의 일정/.test(textOf(node)))[0]);
  return ui;
}

test('자동으로 짜기를 누르면 묻고 세 안을 만들어 첫 안을 보이고, 바꿔 보고, 모두 저장한다', async (t) => {
  const asked = [];
  let answer = false;
  const ui = await openEditor(t, { confirm: (text) => { asked.push(text); return answer; } });
  assert.equal(rows(ui).length, 0);
  // 담은 순서 그대로면 모두 담은 안에 남아 묻지 않으므로 먼저 순서를 바꾼다.
  ui.find('drag-context')[0].props.onDragEnd({ type: 'PLACE', source: { droppableId: 'day1', index: 0 }, destination: { droppableId: 'day1', index: 2 } });
  await ui.settle();
  await press(ui, '자동으로 플랜 짜기');
  assert.match(asked[0], /1일차의 장소와 순서/);
  assert.deepEqual([tabs(ui), cards(ui)], [[], [2, 3, 1, 4]], '취소하면 그대로다');
  answer = true;
  await press(ui, '자동으로 플랜 짜기');
  assert.deepEqual(tabs(ui), [['필수만', true], ['장소 4', false], ['모두 들르기', false]]);
  assert.deepEqual(cards(ui).sort(), [1, 2]);
  assert.match(rows(ui)[0], /약 .*남음장소 \d · 장소 \d이동 1구간 어림/);
  assert.match(rows(ui)[1], /약 .*남음장소 \d · 장소 \d · 장소 \d이동 2구간 어림/);
  assert.match(rows(ui)[2], /약 .*초과.*장소 3.*이동 3구간 어림/);
  assert.deepEqual(bars(ui), ['stay move stay rest limit', 'stay move stay move stay rest limit', 'stay move stay move stay move stay limit'], '넘치는 안에는 남는 칸이 없다');
  assert.match(ui.text, /자동으로 짠 플랜/);
  assert.match(ui.text, /시간에 맞춰 만든 플랜/);
  await pick(ui, '장소 4');
  assert.deepEqual(cards(ui).sort(), [1, 2, 4]);
  assert.match(ui.text, /시간에 맞춰 만든 플랜/, '만든 안끼리 바꿔 볼 때는 다시 확인하지 않는다');
  await press(ui, '자동으로 플랜 짜기');
  assert.equal(asked.length, 2, '고치지 않은 안은 묻지 않는다');
  await press(ui, '수정하기');
  const [day] = ui.log.put[0].body.days;
  assert.deepEqual([day.plan, day.otherPlans.map(({ plan, places }) => [plan, places.length]), day.spare], ['A', [['B', 3], ['C', 4]], []]);
  assert.ok([ui.log.put[0].body.places[0], ...day.otherPlans.map(({ places }) => places)].flat().every(({ travel, returnTravel }) => !travel && !returnTravel), '어림한 시간은 저장하지 않는다');
  assert.equal(day.built, undefined);
});

test('안을 만들어도 경로를 조회하지 않고, 경로 보기로 받은 시간으로 남는 시간을 다시 계산한다', async (t) => {
  const ui = await openEditor(t);
  assert.ok(ui.find('directions').length, '저장된 일정은 경로를 그린다');
  await press(ui, '자동으로 플랜 짜기');
  assert.equal(ui.find('directions').length, 0);
  await press(ui, '경로 보기');
  const [leg] = ui.find('directions');
  assert.equal(ui.find('directions').length, 1, '고른 안의 이웃한 구간만 조회한다');
  rememberTime(leg.props.origin, leg.props.destination, { mode: 'WALK', durationMin: 15 });
  ui.refresh();
  assert.match(rows(ui)[0], /필수만6시간 45분 남음/, '모두 아는 시간이면 약을 붙이지 않는다');
  assert.doesNotMatch(rows(ui)[0], /어림/);
  assert.equal(ui.find('directions').length, 1, '다시 계산하면서 새로 조회하지 않는다');
});

test('시각이 없으면 안을 만들지 않고 먼저 넣으라고 알린다', async (t) => {
  const ui = await openEditor(t, { route: saved({ startTime: null }) });
  await press(ui, '자동으로 플랜 짜기');
  assert.match(ui.log.alerts.at(-1), /시작 시각과 돌아갈 시각/);
  assert.deepEqual([tabs(ui), cards(ui)], [[], [1, 2, 3, 4]]);
});

test('돌아갈 시각이 없으면 모두 걸리는 시간을 적고, 위치를 모르면 막대를 그리지 않는다', async (t) => {
  const [first, second] = [google(1), google(2, { travel: manual(20) })];
  const ui = await openEditor(t, { route: saved({ endTime: null, otherPlans: [{ plan: 'B', places: [first, second] }, { plan: 'C', places: [] }] }) });
  assert.match(rows(ui)[1], /모두 2시간 20분/);
  assert.equal(bars(ui)[1], 'stay move stay');
  assert.match(rows(ui)[2], /빈 플랜담은 장소 없음/);
  assert.equal(bars(ui).length, 2);
});

test('저장한 일정 화면에서도 안마다 남는 시간을 보이고, 만들기는 없다', async () => {
  const ui = await openScreen('mapdetail.jsx', { params: { id: 'hash-55' }, viteEnv, nested,
    api: { get: () => saved({ otherPlans: [{ plan: 'B', places: [google(1, { travel: null }), google(2, { travel: manual(20) })] }] }) } });
  await ui.settle();
  assert.equal(rows(ui).length, 2);
  assert.match(rows(ui)[1], /6시간 40분 남음장소 1 · 장소 2$/, '모두 아는 시간이면 약을 붙이지 않는다');
  assert.equal(buttons(ui, '자동으로 플랜 짜기').length, 0);
});
