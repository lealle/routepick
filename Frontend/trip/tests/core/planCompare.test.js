// 최적화 전후 비교: 날짜별 결과와 장소마다 어디서 어디로 옮겼는지. 화면의 모양은 확인하지 않는다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calendarDay } from '../../src/lib/itinerary.js';
import { watchHistory } from '../../src/lib/leaveGuard.js';
import { savedRoute } from './editorHarness.js';
import { fakeWindow } from './fakeBrowser.js';
import { openScreen } from './screenHarness.js';

const load = () => import('../../src/lib/planCompare.js');
const place = (name) => ({ id: name, name });
const itinerary = (days) => Object.fromEntries(Object.entries(days).map(([key, names]) => [key, names.map(place)]));
const calendar = [0, 1, 2, 3, 4].map((i) => calendarDay('2026-12-27', i));

// 12월 27일 오사카 점검의 12곳: 미지정 10곳, 3일차 테마파크와 5일차 공항은 날짜 고정
const OSAKA = {
  before: {
    itinerary: itinerary({
      day0: ['글리코사인', '이치란', '오사카성', '구로몬 시장', '우메다', '해유관', '대관람차', '쓰텐카쿠', '하루카스 300', '아지노야'],
      day1: [], day2: [], day3: ['유니버설'], day4: [], day5: ['공항'],
    }),
    lockedIds: new Map([['유니버설', 'chosen'], ['공항', 'pinned']]),
  },
  after: itinerary({
    day1: ['오사카성'], day2: ['글리코사인', '아지노야', '이치란', '구로몬 시장', '쓰텐카쿠', '하루카스 300'],
    day3: ['유니버설', '대관람차', '해유관'], day4: ['우메다'], day5: ['공항'],
  }),
  dayInfo: {}, calendar,
};
const trip = (before, after, more = {}) => ({
  before: { itinerary: itinerary(before), lockedIds: new Map() }, after: itinerary(after), dayInfo: {}, calendar: calendar.slice(0, Object.keys(after).length), ...more,
});
const moves = (days) => days.flatMap(({ places }) => places).map(({ name, from, to }) => [name, from, to]);

test('결과는 일차마다 날짜와 장소를 순서대로 담고, 이전 일정에만 미지정이 있다', async () => {
  const { comparePlans } = await load();
  const { result, original } = comparePlans(OSAKA);
  assert.deepEqual(result.map(({ title, date, places }) => [title, date, places.map(({ name }) => name)]), [
    ['1일차', '12.27 일', ['오사카성']],
    ['2일차', '12.28 월', ['글리코사인', '아지노야', '이치란', '구로몬 시장', '쓰텐카쿠', '하루카스 300']],
    ['3일차', '12.29 화', ['유니버설', '대관람차', '해유관']],
    ['4일차', '12.30 수', ['우메다']],
    ['5일차', '12.31 목', ['공항']],
  ]);
  assert.deepEqual(original.map(({ title, date, places }) => [title, date, places.length]), [
    ['미지정', '', 10], ['1일차', '12.27 일', 0], ['2일차', '12.28 월', 0], ['3일차', '12.29 화', 1], ['4일차', '12.30 수', 0], ['5일차', '12.31 목', 1],
  ]);
  assert.equal(original[0].places[9].name, '아지노야', '담은 순서를 지킨다');
});

test('장소마다 이전 자리와 새 자리를 일차와 순서로 알리고, 그대로인 곳은 비워 둔다', async () => {
  const { comparePlans } = await load();
  const from = Object.fromEntries(moves(comparePlans(OSAKA).result).map(([name, ...rest]) => [name, rest]));
  assert.deepEqual(from['글리코사인'], ['미지정', '2일차 1번째']);
  assert.deepEqual(from['하루카스 300'], ['미지정', '2일차 6번째']);
  assert.deepEqual(from['대관람차'], ['미지정', '3일차 2번째']);
  assert.deepEqual([from['유니버설'], from['공항']], [[null, null], [null, null]], '날짜와 순서가 그대로다');
  // 날짜가 있던 장소: 가는 날짜로 옮긴 것, 온 것, 같은 날에서 순서만 바뀐 것
  const { result } = comparePlans(trip({ day1: ['가', '나', '다'], day2: ['라'] }, { day1: ['나', '가'], day2: ['라', '다'] }));
  assert.deepEqual(moves(result), [['나', '2번째', '1번째'], ['가', '1번째', '2번째'], ['라', null, null], ['다', '1일차 3번째', '2일차 2번째']]);
});

test('고정한 장소를 양쪽에 표시하고, 바뀐 곳의 수를 종류별로 센다', async () => {
  const { comparePlans } = await load();
  const { result, original, counts } = comparePlans(OSAKA);
  const fixed = (days) => days.flatMap(({ places }) => places).filter((item) => item.fixed).map(({ name }) => name);
  assert.deepEqual([fixed(result), fixed(original)], [['유니버설', '공항'], ['유니버설', '공항']]);
  assert.deepEqual(counts, { total: 12, assigned: 10, moved: 0, reordered: 0, fixed: 2 });
  const { counts: other } = comparePlans(trip({ day1: ['가', '나', '다'], day2: ['라'] }, { day1: ['나', '가'], day2: ['라', '다'] }));
  assert.deepEqual(other, { total: 4, assigned: 0, moved: 1, reordered: 2, fixed: 0 });
});

test('미지정이 없던 일정에는 그 칸을 만들지 않고, 날짜를 모르거나 이름이 없어도 보인다', async () => {
  const { comparePlans } = await load();
  const plan = trip({ day1: ['가'] }, { day1: ['가'] }, { calendar: [null] });
  plan.before.itinerary.day1[0] = { id: '가', name: ' ' };
  plan.after.day1[0] = { id: '가', placeName: '저장된 이름' };
  const { result, original } = comparePlans(plan);
  assert.deepEqual([original.length, original[0].date, original[0].places[0].name], [1, '', '이름 없는 장소']);
  assert.equal(result[0].places[0].name, '저장된 이름');
});

test('플랜이 여럿인 날만 최적화한 플랜의 이름을 붙인다', async () => {
  const { comparePlans } = await load();
  const plan = trip({ day1: ['가', '나'], day2: ['다'] }, { day1: ['나', '가'], day2: ['다'] });
  plan.dayInfo = { day1: { plan: 'B', otherPlans: [{ plan: 'A', places: [place('라')] }] } };
  const { result, original } = comparePlans(plan);
  assert.deepEqual(result.map((day) => day.plan), ['나', undefined], '다른 플랜에 없는 첫 장소로 부른다');
  assert.deepEqual(original.map((day) => day.plan), [undefined, undefined]);
});

// 비교 창
const labelOf = (node) => {
  const text = (child) => (Array.isArray(child) ? child.map(text).join('') : typeof child === 'object' ? text(child?.props?.children)
    : typeof child === 'boolean' ? '' : child ?? '');
  return String(text(node.props.children)).replace(/\s+/g, ' ').trim();
};
const openDialog = async (props = {}) => {
  const calls = [];
  const ui = await openScreen('components/PlanComparison.jsx', { props: {
    ...OSAKA, period: '12.27 - 12.31', demo: false, onRestore: () => calls.push('restore'), onClose: () => calls.push('close'), ...props,
  } });
  const button = (name) => ui.find((node) => node.type === 'button' && [labelOf(node), node.props['aria-label']].includes(name))[0];
  return { ui, calls, button, dialog: () => ui.find('dialog')[0], view: () => ui.find('rp-compare-body')[0].props['data-view'] };
};
const rows = (ui, view) => {
  const list = ui.find((node) => node.props['data-plan'] === view)[0];
  const found = [];
  const walk = (node) => {
    if (Array.isArray(node)) node.forEach(walk);
    else if (node?.type === 'li') found.push(labelOf(node));
    else if (node?.props) walk(node.props.children);
  };
  walk(list);
  return found;
};

test('결과를 먼저 보이고, 단추로 이전 일정을 오가도 두 일정은 모두 남아 있다', async () => {
  const { ui, button, view } = await openDialog();
  const pressed = () => ['최적화 결과', '이전 일정'].map((name) => button(name)?.props['aria-pressed']);
  assert.deepEqual([view(), pressed()], ['result', [true, false]]);
  assert.deepEqual([rows(ui, 'result').length, rows(ui, 'original').length], [12, 12]);
  await ui.press(button('이전 일정'));
  assert.deepEqual([view(), pressed()], ['original', [false, true]]);
  await ui.press(button('최적화 결과'));
  assert.deepEqual([view(), pressed()], ['result', [true, false]]);
});

test('결과의 장소마다 순서, 이름, 이전 자리와 새 자리, 고정을 글로 읽을 수 있다', async () => {
  const { ui } = await openDialog();
  const result = rows(ui, 'result');
  assert.equal(result[1], '1 글리코사인 미지정에서 2일차 1번째로');
  assert.equal(result[7], '1 유니버설 날짜 고정 자리 그대로');
  assert.equal(rows(ui, 'original')[9], '10 아지노야');
  assert.equal(rows(ui, 'original')[10], '1 유니버설 날짜 고정');
  assert.match(ui.text, /12\.27 - 12\.31 · 12곳/);
  assert.match(ui.text, /새 배치 10곳 · 날짜 고정 2곳/);
});

test('닫기, 결과 유지, 취소 키, 바깥 누르기는 닫기만 하고 복원은 복원만 부른다', async () => {
  const { ui, calls, button, dialog } = await openDialog();
  await ui.press(button('비교 닫기'));
  await ui.press(button('결과 유지'));
  dialog().props.onCancel();
  assert.deepEqual(calls.splice(0), ['close', 'close', 'close']);
  const box = {};
  dialog().props.onClick?.({ target: {}, currentTarget: box });
  assert.deepEqual(calls, [], '창 안을 누르면 닫지 않는다');
  dialog().props.onClick?.({ target: box, currentTarget: box });
  assert.deepEqual(calls.splice(0), ['close']);
  await ui.press(button('이전 일정으로 복원'));
  assert.deepEqual(calls, ['restore']);
});

test('열면 닫기 단추가 아니라 제목에 초점을 둔다', async () => {
  const { ui } = await openDialog();
  assert.equal(ui.focused?.type, 'h2');
  assert.equal(ui.focused.props.tabIndex, -1);
});

test('예제 배치는 최적화라고 부르지 않고, 바뀐 것이 없으면 그대로라고 알린다', async () => {
  const same = { day1: ['가'], day2: ['나'] };
  const { ui, button } = await openDialog({ ...trip(same, same), demo: true });
  assert.match(ui.text, /예제 배치 전후 비교/);
  assert.match(ui.text, /날짜와 방문 순서가 그대로예요/);
  assert.ok(button('예제 배치 결과'));
  assert.doesNotMatch(ui.text, /최적화/);
});

// 뒤로 가기. 저장한 1, 3, 2 순서를 다시 최적화해 저장하지 않은 결과(1, 2, 3)가 있는 편집 화면. same이면 저장한 순서와 결과가 같다
const openEditor = async (t, { same = false, leftover = false, phone = false } = {}) => {
  const asked = [];
  const view = fakeWindow({ entries: [{ url: '/history', state: { idx: 0 } }, { url: '/map/55', state: { idx: 1, key: 'editor' } },
    ...(leftover ? [{ url: '/map/55', state: { idx: 1, key: 'editor', over: true } }] : [])],
    confirm: (text) => { asked.push(text); return false; } });
  watchHistory(view); // main.jsx처럼 화면보다 먼저
  const { fetch } = globalThis;
  t.after(() => { globalThis.fetch = fetch; });
  globalThis.fetch = async (_, { body }) => {
    const { places } = JSON.parse(body);
    return { ok: true, status: 200, json: async () => ({ optimized_places: [places.slice(0, 3), [places[3]]] }) };
  };
  const ui = await openScreen('map.jsx', {
    params: { routeId: 'hash-55' }, window: view, viteEnv: { VITE_GOOGLE_MAPS_API_KEY: 'test-only' }, api: { get: () => savedRoute([same ? [1, 2, 3] : [1, 3, 2], [4]]) },
    nested: { TabButton: 'components/TabButton.jsx', ItineraryListOptimized: 'components/ItineraryListOptimized.jsx',
      PlanComparison: 'components/PlanComparison.jsx', MapPage: 'pages/MapPage.jsx' },
    ...(phone && { modules: { phoneLayout: { phoneSize: () => true, watchSize: () => () => {} } } }),
  });
  t.after(ui.close);
  await ui.settle();
  const press = async (name) => {
    const button = ui.find((node) => node.type === 'button' && [labelOf(node), node.props['aria-label']].includes(name))[0];
    assert.ok(button, `버튼이 있어야 함: ${name}`);
    await ui.press(button);
  };
  await press('다시 최적화');
  return { ui, view, asked, press, back: async () => { view.history.back(); await ui.settle(); },
    isOpen: () => ui.find('dialog').length === 1, plan: () => ui.find('place-card').map(({ props }) => props.place.name.replace('장소 ', '')).join('') };
};

test('비교 창을 연 채 뒤로 가면 묻지 않고 비교 창만 닫고, 다시 뒤로 갈 때 저장하지 않은 일정을 묻는다', async (t) => {
  const { view, asked, press, back, isOpen, plan } = await openEditor(t);
  const optimized = '1234';
  assert.equal(plan(), optimized);
  for (const time of ['처음', '다시 열어']) {
    await press('전후 비교');
    assert.equal(isOpen(), true, time);
    await back();
    assert.deepEqual([isOpen(), asked, plan(), view.url()], [false, [], optimized, '/map/55'], time);
    assert.deepEqual(view.history.state, { idx: 1, key: 'editor' }, `${time}: 들어온 자리로 돌아온다`);
  }
  await back();
  assert.deepEqual([asked.length, view.url(), plan()], [1, '/map/55', optimized]);
});

for (const [name, close] of [
  ['닫기', ({ press }) => press('비교 닫기')], ['결과 유지', ({ press }) => press('결과 유지')],
  ['Esc', async ({ ui }) => { ui.find('dialog')[0].props.onCancel(); ui.refresh(); await ui.settle(); }],
]) {
  test(`${name}로 닫으면 더한 방문 기록을 거두어, 뒤로 한 번에 저장하지 않은 일정을 묻는다`, async (t) => {
    const editor = await openEditor(t);
    await editor.press('전후 비교');
    assert.equal(editor.view.history.state.over, true, '뒤로 갈 자리를 하나 더한다');
    await close(editor);
    assert.deepEqual([editor.isOpen(), editor.asked, editor.view.history.state], [false, [], { idx: 1, key: 'editor' }]);
    await editor.back();
    assert.deepEqual([editor.asked.length, editor.view.url()], [1, '/map/55']);
  });
}

test('복원으로 닫아 저장한 내용과 같아지면, 뒤로 한 번에 묻지 않고 나간다', async (t) => {
  const { view, asked, press, back, isOpen, plan } = await openEditor(t);
  await press('전후 비교');
  await press('이전 일정으로 복원');
  assert.deepEqual([isOpen(), plan(), view.history.state], [false, '1324', { idx: 1, key: 'editor' }]);
  await back();
  assert.deepEqual([asked, view.url()], [[], '/history']);
});

test('다시 최적화해도 저장한 순서와 같으면, 비교 창을 닫은 뒤에야 묻지 않고 나간다', async (t) => {
  const { view, asked, press, back, isOpen } = await openEditor(t, { same: true });
  await press('전후 비교');
  await back();
  assert.deepEqual([isOpen(), view.url()], [false, '/map/55']);
  await back();
  assert.deepEqual([asked, view.url()], [[], '/history']);
});

test('비교 창을 연 채 새로고침해도, 뒤로 한 번에 저장하지 않은 일정을 묻는다', async (t) => {
  const { view, asked, back } = await openEditor(t, { leftover: true });
  assert.deepEqual(view.history.state, { idx: 1, key: 'editor' }, '창이 없으면 창의 자리도 없다');
  await back();
  assert.deepEqual([asked.length, view.url()], [1, '/map/55']);
});

const scrolledDays = (ui) => (ui.log.scrolls ?? []).map(({ node }) => node.props['data-day']).filter(Boolean);

test('휴대폰에서 최적화하거나 복원하면, 고른 날짜의 일정으로 목록을 맞춘다', async (t) => {
  const { ui, press } = await openEditor(t, { phone: true });
  assert.deepEqual(scrolledDays(ui), ['day1'], '고른 날이 없으면 탭에 표시한 1일차를 보인다');
  await ui.press(ui.find('rp-day')[1]);
  const before = scrolledDays(ui).length;
  await press('다시 최적화');
  assert.deepEqual(scrolledDays(ui).slice(before), ['day2']);
  assert.equal(ui.find('rp-day')[1].props['aria-pressed'], true, '고른 날짜는 그대로다');
  await press('전후 비교');
  await press('이전 일정으로 복원');
  assert.deepEqual(scrolledDays(ui).slice(before), ['day2', 'day2']);
});

test('최적화한 뒤 일정을 고치는 동안에는 보던 자리를 지킨다', async (t) => {
  const { ui } = await openEditor(t, { phone: true });
  const before = scrolledDays(ui).length;
  ui.find('drag-context')[0].props.onDragEnd({ type: 'PLACE', reason: 'DROP', draggableId: 'x',
    source: { droppableId: 'day1', index: 0 }, destination: { droppableId: 'day1', index: 1 } });
  ui.refresh();
  await ui.settle();
  assert.equal(scrolledDays(ui).length, before);
});

test('넓은 화면의 탭은 담을 날짜라, 최적화해도 목록을 옮기지 않는다', async (t) => {
  const { ui } = await openEditor(t);
  assert.deepEqual(scrolledDays(ui), []);
});
