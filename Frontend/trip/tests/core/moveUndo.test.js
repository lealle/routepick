// 순서를 바꾸거나 플랜을 새로 짜서 적어 둔 이동 시간이 지워졌을 때 알리고 되돌린다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { savedRoute } from './editorHarness.js';
import { openScreen } from './screenHarness.js';

const nested = {
  TabButton: 'components/TabButton.jsx', ItineraryListOptimized: 'components/ItineraryListOptimized.jsx', DayPlans: 'components/DayPlans.jsx',
  UndoRemove: 'components/UndoRemove.jsx', MapPage: 'pages/MapPage.jsx',
};
const childText = (node) => [node?.props?.children ?? []].flat(9).map((child) => (child && typeof child === 'object' ? childText(child) : child ?? '')).join('');
const typed = (min, mode = 'TRANSIT') => ({ mode, min, source: 'manual' });

// 1일차 숙소 없음 [1, 2, 3], 2일차 [4, 5]. 1박 숙소 9에서 2일차를 시작한다. 이동 시간은 모두 직접 적었다.
const route = () => {
  const saved = savedRoute([[1, 2, 3], [4, 5]]);
  const day = { startTime: '09:00', endTime: '18:00', lodging: null, plan: 'A', otherPlans: [], spare: [] };
  const { googlePlaceId } = savedRoute([[9]]).places[0][0];
  const [[, second, third], [fourth, fifth]] = saved.places;
  second.travel = typed(70);
  third.travel = typed(25, 'BUS');
  third.returnTravel = typed(15, 'WALK');
  fourth.travel = typed(30);
  fifth.travel = typed(12, 'WALK');
  return { ...saved, days: [{ ...day, lodging: { googlePlaceId } }, day] };
};
async function open(t, options = {}) {
  const ui = await openScreen('map.jsx', {
    nested, viteEnv: { VITE_GOOGLE_MAPS_API_KEY: 'test-only' }, params: { routeId: 'hash-55' },
    api: { get: route, put: () => 55 }, ...options,
  });
  t.after(ui.close);
  await ui.settle();
  return ui;
}
const buttons = (ui, label) => ui.find((node) => node.type === 'button' && childText(node).trim() === label);
const press = async (ui, label) => { await ui.press(buttons(ui, label)[0]); await ui.settle(); };
const names = (ui) => ui.find('place-card').map((node) => Number(node.props.place.name.replace(/\D/g, '')));
const bar = (ui) => childText(ui.find('rp-undo')[0]);
const drag = async (ui, from, to, type = 'PLACE') => {
  ui.find('drag-context')[0].props.onDragEnd({ type, source: { droppableId: from[0], index: from[1] }, destination: { droppableId: to[0], index: to[1] } });
  await ui.settle();
};
/** 지금 화면을 저장할 때 보내는 내용. 되돌린 뒤 처음과 같은지 비교한다. */
const saved = async (ui) => {
  await press(ui, '저장');
  return ui.log.put.at(-1).body;
};

test('순서를 바꿔 적어 둔 이동 시간이 지워지면 몇 개인지 알리고 한 번에 되돌린다', async (t) => {
  const before = await saved(await open(t));
  const ui = await open(t);
  const pins = () => ui.find('rp-pin').map((node) => node.props['aria-pressed']);
  const locked = pins();
  assert.equal(bar(ui), '');
  await drag(ui, ['day1', 0], ['day1', 1]); // [2, 1, 3]: 2로 오는 70분, 3으로 오는 25분이 맞지 않는다
  assert.deepEqual(names(ui), [2, 1, 3, 4, 5]);
  assert.match(bar(ui), /이동 시간 2개가 지워졌어요/);
  await press(ui, '되돌리기');
  assert.deepEqual(names(ui), [1, 2, 3, 4, 5]);
  assert.equal(bar(ui), '');
  assert.deepEqual(pins(), locked);
  assert.deepEqual(await saved(ui), before);
});

test('다른 날로 잘못 옮긴 장소와 날짜째 옮긴 순서도 되돌린다', async (t) => {
  const before = await saved(await open(t));
  for (const [name, move] of [
    ['다른 날로', (ui) => drag(ui, ['day1', 1], ['day2', 0])],
    ['달력으로', (ui) => drag(ui, ['day1', 1], ['calendar-day2', 0])],
    ['날짜째', (ui) => drag(ui, ['all-days', 0], ['all-days', 1], 'DAY')],
  ]) {
    await t.test(name, async (inner) => {
      const ui = await open(inner);
      await move(ui);
      assert.match(bar(ui), /이동 시간 \d개가 지워졌어요/);
      await press(ui, '되돌리기');
      assert.equal(bar(ui), '');
      assert.deepEqual(await saved(ui), before);
    });
  }
});

test('잘못 옮긴 장소를 손으로 제자리에 돌려놓아도 지워졌던 시간이 돌아온다', async (t) => {
  const before = await saved(await open(t));
  const ui = await open(t);
  await drag(ui, ['day1', 1], ['day2', 0]);
  await drag(ui, ['day2', 0], ['day2', 2]); // 한 번 더 헤맨다
  assert.match(bar(ui), /지워졌어요/);
  await drag(ui, ['day2', 2], ['day1', 1]);
  assert.deepEqual(names(ui), [1, 2, 3, 4, 5]);
  assert.equal(bar(ui), '');
  assert.deepEqual(await saved(ui), before);
});

test('여러 번 옮겼으면 마지막에 옮긴 것부터 하나씩 되돌린다', async (t) => {
  const ui = await open(t);
  await drag(ui, ['day1', 0], ['day1', 1]);
  await drag(ui, ['day2', 0], ['day2', 1]);
  assert.match(bar(ui), /이동 시간 4개가 지워졌어요/);
  await press(ui, '되돌리기');
  assert.deepEqual(names(ui), [2, 1, 3, 4, 5]);
  assert.match(bar(ui), /이동 시간 2개가 지워졌어요/);
  await press(ui, '되돌리기');
  assert.deepEqual(names(ui), [1, 2, 3, 4, 5]);
  assert.equal(bar(ui), '');
});

test('지워진 시간이 없거나 다른 것을 고치거나 저장하면 되돌리기 줄이 없다', async (t) => {
  const plain = await open(t, { api: { get: () => savedRoute([[1, 2, 3], [4, 5]]), put: () => 55 } });
  await drag(plain, ['day1', 0], ['day1', 1]);
  assert.equal(bar(plain), '');

  const edited = await open(t);
  await drag(edited, ['day1', 0], ['day1', 1]);
  const card = edited.find('place-card')[0].props;
  card.onDelete(card.place.id);
  await edited.settle();
  assert.match(bar(edited), /장소 2를 지웠어요/, '마지막에 한 일만 되돌린다');

  const kept = await open(t);
  await drag(kept, ['day1', 0], ['day1', 1]);
  await press(kept, '저장');
  assert.equal(bar(kept), '');
});

test('플랜을 새로 짠 뒤에는 다른 플랜을 비교해 본 다음에도 짜기 전으로 되돌릴 수 있다', async (t) => {
  // 필수만 도는 플랜과 선택까지 도는 플랜이 나오도록 1일차 장소 2를 선택으로 둔다. 순서는 돌아가는 길이다.
  const winding = () => {
    const data = route();
    const [first, second, third] = data.places[0];
    data.places[0] = [second, third, first].map((place) => ({ ...place, returnTravel: null }));
    data.places[0][0].optional = true;
    data.places[0][2].returnTravel = typed(15, 'WALK');
    return data;
  };
  const api = { get: winding, put: () => 55 };
  const window = { confirm: () => true, addEventListener() {}, removeEventListener() {} };
  const before = await saved(await open(t, { api }));
  const ui = await open(t, { api, window });
  const note = ui.find('rp-note').map(childText);
  await press(ui, '자동으로 플랜 짜기');
  assert.match(bar(ui), /1일차를 새로 짰어요/);
  assert.match(bar(ui), /이동 시간 \d개가 지워졌어요/);
  const other = ui.find('day-plan').find((node) => node.props['aria-pressed'] === false);
  assert.ok(other, '플랜이 둘 이상이어야 한다');
  await ui.press(other);
  await ui.settle();
  assert.match(bar(ui), /1일차를 새로 짰어요/);
  await press(ui, '되돌리기');
  assert.equal(bar(ui), '');
  assert.deepEqual(names(ui), [2, 3, 1, 4, 5]);
  assert.deepEqual(ui.find('rp-note').map(childText), note, '저장된 일정이라는 안내도 돌아온다');
  assert.deepEqual(await saved(ui), before);
});

test('최적화로 지워진 이동 시간도 알리고, 결과에 손대지 않았으면 바로 되돌린다', async (t) => {
  const before = await saved(await open(t));
  const { fetch } = globalThis;
  t.after(() => { globalThis.fetch = fetch; });
  globalThis.fetch = async (url, { body }) => {
    const { places } = JSON.parse(body);
    return Response.json({ optimized_places: [[places[1], places[0], places[2]], [places[4], places[3]]] });
  };
  const ui = await open(t);
  await press(ui, '날짜 고정 모두 풀기'); // 저장한 일정은 날짜와 첫 장소를 지킨다
  await press(ui, '다시 최적화');
  assert.notDeepEqual(names(ui), [1, 2, 3, 4, 5]);
  assert.match(bar(ui), /이동 시간 \d개가 지워졌어요/);
  await press(ui, '되돌리기');
  assert.deepEqual(names(ui), [1, 2, 3, 4, 5]);
  assert.equal(bar(ui), '');
  assert.deepEqual(await saved(ui), before);
});
