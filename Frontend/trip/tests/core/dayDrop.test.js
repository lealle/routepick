// 장소를 다른 날짜로 옮긴다: 손가락으로 날짜 탭에 놓거나, ⋯ 편집에서 날짜를 고른다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { savedRoute } from './editorHarness.js';
import { fakeWindow } from './fakeBrowser.js';
import { openScreen } from './screenHarness.js';

const nested = {
  TabButton: 'components/TabButton.jsx', ItineraryListNormal: 'components/ItineraryListNormal.jsx',
  ItineraryListOptimized: 'components/ItineraryListOptimized.jsx', UndoRemove: 'components/UndoRemove.jsx', MapPage: 'pages/MapPage.jsx',
};
const provided = { innerRef: null, draggableProps: { style: {} }, dragHandleProps: {}, droppableProps: {}, placeholder: null };
const inside = ({ children }) => children(provided, { isDragging: false });
const textOf = (node) => (Array.isArray(node) ? node.map(textOf).join('') : node && typeof node === 'object' ? textOf(node.props?.children) : typeof node === 'boolean' ? '' : String(node ?? ''));

/** 1일차 1·2, 2일차 3, 3일차 4·5·6, 4일차 7이 든 저장된 일정을 엽니다. 날짜 탭은 가로 100씩이고 세로 0~50에 있습니다. */
async function open(t, { phone = true, plan = [[1, 2], [3], [4, 5, 6], [7]], put = () => 55, get = () => savedRoute(plan), state } = {}) {
  const view = fakeWindow({ entries: [{ url: '/map/55', state: { idx: 0 } }] });
  const dragContext = ({ children, ...props }) => ({ type: 'drag-context', props: { ...props, children } });
  const document = { elementFromPoint: (x, y) => ({
    closest: (selector) => (y < 50 && x >= 0 && x < plan.length * 100 && selector === '[data-drop-day]' ? { dataset: { dropDay: `day${Math.floor(x / 100) + 1}` } } : null),
  }) };
  const ui = await openScreen('map.jsx', {
    params: { routeId: 'hash-55' }, state, session: { isLoggedIn: true }, nested, viteEnv: { VITE_GOOGLE_MAPS_API_KEY: 'test-only' }, window: view, document,
    api: { get, put },
    modules: {
      dnd: { DragDropContext: dragContext, Droppable: inside, Draggable: inside },
      phoneLayout: { phoneSize: () => phone, watchSize: () => () => {} },
    },
  });
  t.after(ui.close);
  await ui.settle();
  return Object.assign(ui, { view });
}
const button = (ui, label) => ui.find((node) => node.type === 'button' && (textOf(node).trim() === label || node.props['aria-label'] === label))[0];
const press = (ui, label) => { assert.ok(button(ui, label), `버튼이 있어야 함: ${label}`); return ui.press(button(ui, label)); };
const context = (ui) => ui.find('drag-context')[0].props;
const names = (ui) => ui.find('map-pin').filter(({ props }) => props.kind === 'stop').map(({ props }) => `${props.day}-${props.order} ${props.place.name.replace('장소 ', '')}`);
const tabs = (ui) => ui.find('rp-day').map((node) => node.props['aria-pressed']);
const target = (ui) => ui.find('rp-day').findIndex((node) => node.props['data-drop-target']) + 1;
const chosenTab = (ui) => tabs(ui).indexOf(true) + 1;
const idOf = (ui, n) => ui.find('place-card').find(({ props }) => props.place.name === `장소 ${n}`).props.place.id;
const lastScroll = (ui) => ui.log.scrolls?.at(-1)?.node.props['data-stop-id'];
const at = (x, y) => ({ touches: [{ clientX: x, clientY: y }], changedTouches: [{ clientX: x, clientY: y }] });
const FROM = { droppableId: 'day3', index: 2 };

/** 장소 n을 길게 눌러 path의 자리들을 지나 놓습니다. destination은 끌기 라이브러리가 행의 자리로 고른 곳입니다. */
async function touchDrag(ui, n, path, { source = FROM, destination = null, reason = 'DROP', mode = 'FLUID' } = {}) {
  const draggableId = String(idOf(ui, n));
  context(ui).onDragStart?.({ type: 'PLACE', mode, draggableId, source });
  ui.refresh();
  for (const [x, y] of path) { ui.view.fire('touchmove', at(x, y)); ui.refresh(); }
  const over = target(ui);
  ui.view.fire('touchend', { touches: [], changedTouches: at(...path.at(-1)).changedTouches });
  context(ui).onDragEnd({ type: 'PLACE', mode, draggableId, source, destination, reason });
  await ui.settle();
  return over;
}

test('번호를 길게 눌러 날짜 탭에 놓으면 그날 끝으로 옮기고, 탭과 목록이 옮긴 날을 함께 보인다', async (t) => {
  const ui = await open(t);
  await ui.press(ui.find('rp-day')[2]);
  assert.equal(chosenTab(ui), 3);
  const over = await touchDrag(ui, 6, [[30, 400], [350, 25]]); // 행은 탭보다 넓어 라이브러리가 놓을 곳을 고르지 못한다
  assert.equal(over, 4, '손가락 아래의 날짜를 표시한다');
  assert.deepEqual(names(ui), ['1-1 1', '1-2 2', '2-1 3', '3-1 4', '3-2 5', '4-1 7', '4-2 6']);
  assert.equal(chosenTab(ui), 4);
  assert.equal(lastScroll(ui), String(idOf(ui, 6)));
  assert.equal(target(ui), 0, '놓은 뒤에는 표시를 지운다');
});

const START = ['1-1 1', '1-2 2', '2-1 3', '3-1 4', '3-2 5', '3-3 6', '4-1 7'];
const TO_DAY4 = [[30, 400], [350, 25]];

test('취소하거나, 같은 날 탭에 놓거나, 탭을 벗어나 놓으면 일정과 고른 탭이 그대로다', async (t) => {
  for (const [name, path, options] of [
    ['취소', TO_DAY4, { reason: 'CANCEL' }],
    ['같은 날 탭', [[30, 400], [250, 25]], {}],
    ['탭을 지나 빈 곳', [[30, 400], [350, 25], [350, 200]], {}],
    ['탭을 지나 빈 곳, 라이브러리는 아직 탭', [[30, 400], [350, 25], [350, 200]], { destination: { droppableId: 'calendar-day4', index: 0 } }],
  ]) {
    await t.test(name, async (inner) => {
      const ui = await open(inner);
      await ui.press(ui.find('rp-day')[2]);
      const undo = ui.find('rp-undo').length;
      await touchDrag(ui, 6, path, options);
      assert.deepEqual(names(ui), START);
      assert.equal(chosenTab(ui), 3);
      assert.equal(target(ui), 0);
      assert.equal(ui.find('rp-undo').length, undo);
      assert.equal(ui.log.put.length, 0);
    });
  }
});

test('놓은 뒤 행이 움직이는 동안 마우스가 다른 탭을 지나도 놓은 날짜로 옮긴다', async (t) => {
  const ui = await open(t, { phone: false });
  const draggableId = String(idOf(ui, 6));
  context(ui).onDragStart({ type: 'PLACE', mode: 'FLUID', draggableId, source: FROM });
  ui.view.fire('mousemove', { clientX: 150, clientY: 25, buttons: 1 });
  ui.refresh();
  assert.equal(target(ui), 2);
  ui.view.fire('mouseup', { clientX: 150, clientY: 25, buttons: 0 });
  ui.view.fire('mousemove', { clientX: 350, clientY: 25, buttons: 0 });
  ui.refresh();
  assert.equal(target(ui), 2);
  context(ui).onDragEnd({ type: 'PLACE', draggableId, source: FROM, destination: { droppableId: 'calendar-day2', index: 0 }, reason: 'DROP' });
  await ui.settle();
  assert.deepEqual(names(ui), ['1-1 1', '1-2 2', '2-1 3', '2-2 6', '3-1 4', '3-2 5', '4-1 7']);
  assert.equal(chosenTab(ui), 0, '넓은 화면의 탭은 새로 담을 날짜라 옮겨도 바뀌지 않는다');
  assert.equal(ui.log.scrolls, undefined);
});

test('끄는 동안에만 손가락을 따라가고 끝나면 듣던 것을 모두 치운다', async (t) => {
  const ui = await open(t);
  await touchDrag(ui, 6, TO_DAY4);
  assert.deepEqual(ui.view.listeners.filter(({ type }) => /^(touch|mouse)/.test(type)), []);
  ui.view.fire('touchmove', at(150, 25));
  ui.refresh();
  assert.equal(target(ui), 0);
});

test('키보드로 옮기거나 날짜째 옮길 때는 탭 위에 있는 마우스를 보지 않는다', async (t) => {
  for (const [name, start, end] of [
    ['키보드', { type: 'PLACE', mode: 'SNAP' }, { type: 'PLACE', destination: { droppableId: 'day3', index: 0 } }],
    ['날짜째', { type: 'DAY', mode: 'FLUID' }, { type: 'DAY', destination: { droppableId: 'all-days', index: 2 } }],
  ]) {
    await t.test(name, async (inner) => {
      const ui = await open(inner, { phone: false });
      const source = start.type === 'DAY' ? { droppableId: 'all-days', index: 2 } : FROM;
      const draggableId = start.type === 'DAY' ? 'day3' : String(idOf(ui, 6));
      context(ui).onDragStart({ ...start, draggableId, source });
      ui.view.fire('mousemove', { clientX: 350, clientY: 25, buttons: 1 });
      ui.refresh();
      assert.equal(target(ui), 0);
      context(ui).onDragEnd({ ...end, draggableId, source, reason: 'DROP' });
      await ui.settle();
      assert.deepEqual(names(ui).filter((name) => name.startsWith('4')), ['4-1 7']);
    });
  }
});

test('날짜를 고정한 장소는 탭에 놓아도 옮기지 않고 이유를 알리며 보던 날에 남는다', async (t) => {
  const ui = await open(t);
  await ui.press(ui.find('rp-day')[2]);
  await press(ui, '날짜 고정 모두 풀기'); // 저장한 일정은 날짜를 고른 것으로 다룬다. 직접 누른 핀만 끌기를 막는다
  await press(ui, '장소 6 3일차 고정');
  await touchDrag(ui, 6, TO_DAY4);
  assert.deepEqual(names(ui), START);
  assert.equal(chosenTab(ui), 3);
  assert.match(ui.log.alerts.at(-1), /날짜가 고정된 장소/);
});

test('전체 순서에서 끌어도 손가락 아래의 날짜로 옮긴다', async (t) => {
  const ui = await open(t);
  await press(ui, '전체 순서');
  await touchDrag(ui, 6, TO_DAY4, { source: { droppableId: 'normal-list', index: 5 } });
  assert.deepEqual(names(ui), ['1-1 1', '1-2 2', '2-1 3', '3-1 4', '3-2 5', '4-1 7', '4-2 6']);
});

test('목록 안에서 다른 날 자리에 놓으면 놓은 자리를 지키고 탭만 그날로 바꾼다', async (t) => {
  const ui = await open(t);
  await ui.press(ui.find('rp-day')[2]);
  const scrolls = ui.log.scrolls?.length;
  await touchDrag(ui, 6, [[30, 400], [30, 500]], { destination: { droppableId: 'day4', index: 0 } });
  assert.deepEqual(names(ui), ['1-1 1', '1-2 2', '2-1 3', '3-1 4', '3-2 5', '4-1 6', '4-2 7']);
  assert.equal(chosenTab(ui), 4);
  assert.equal(ui.log.scrolls?.length, scrolls, '이미 보이는 자리라 목록을 옮기지 않는다');
  await touchDrag(ui, 6, [[30, 400], [30, 500]], { source: { droppableId: 'day4', index: 0 }, destination: { droppableId: 'day4', index: 1 } });
  assert.deepEqual(names(ui), ['1-1 1', '1-2 2', '2-1 3', '3-1 4', '3-2 5', '4-1 7', '4-2 6']);
});

test('다른 날로 옮기면 어디로 옮겼는지 알리고, 되돌리면 원래 날의 탭과 자리로 돌아온다', async (t) => {
  const ui = await open(t);
  await ui.press(ui.find('rp-day')[2]);
  assert.equal(ui.find('rp-undo').length, 0);
  await touchDrag(ui, 5, TO_DAY4, { source: { droppableId: 'day3', index: 1 } });
  assert.equal(textOf(ui.find('rp-undo')[0]), '장소 5를 4일차로 옮겼어요되돌리기');
  await press(ui, '되돌리기');
  assert.deepEqual(names(ui), START);
  assert.equal(chosenTab(ui), 3);
  assert.equal(lastScroll(ui), String(idOf(ui, 5)));
  assert.equal(ui.find('rp-undo').length, 0);
});

test('옮기면 앞뒤가 달라진 이동 시간을 지우고, 몇 개인지 함께 알린다', async (t) => {
  const get = () => {
    const route = savedRoute([[1, 2], [3], [4, 5, 6], [7]]);
    route.places[2][1].travel = { mode: 'TRANSIT', min: 20, source: 'manual' };
    route.places[2][2].travel = { mode: 'TRANSIT', min: 30, source: 'manual' };
    return route;
  };
  const ui = await open(t, { get });
  await touchDrag(ui, 5, TO_DAY4, { source: { droppableId: 'day3', index: 1 } });
  assert.equal(textOf(ui.find('rp-undo')[0]), '장소 5를 4일차로 옮겼어요. 이동 시간 2개가 지워졌어요되돌리기');
  await press(ui, '저장');
  assert.deepEqual(ui.log.put.at(-1).body.places.map((day) => day.map(({ travel }) => travel?.min ?? null)), [[null, null], [null], [null, null], [null, null]]);
});

const MOVE = '장소 6 다른 날짜로 이동';
const openMenu = (ui) => press(ui, '장소 6 편집');

test('⋯ 편집에서 끌지 않고 날짜를 골라 옮긴다', async (t) => {
  const ui = await open(t);
  await ui.press(ui.find('rp-day')[2]);
  assert.equal(button(ui, MOVE), undefined, '펼치기 전에는 단추를 늘어놓지 않는다');
  await openMenu(ui);
  const asked = [];
  ui.log.choose = (question) => { asked.push(question); return 'day4'; };
  await press(ui, MOVE);
  assert.equal(asked[0].title, '어느 날로 옮길까요?');
  assert.equal(asked[0].text, '장소 6 · 지금 3일차');
  assert.deepEqual(asked[0].choices, [
    { value: 'day1', label: '1일차', note: '12/1 (화) · 2곳' },
    { value: 'day2', label: '2일차', note: '12/2 (수) · 1곳' },
    { value: 'day4', label: '4일차', note: '12/4 (금) · 1곳' },
  ]);
  assert.deepEqual(names(ui), ['1-1 1', '1-2 2', '2-1 3', '3-1 4', '3-2 5', '4-1 7', '4-2 6']);
  assert.equal(chosenTab(ui), 4);
  assert.equal(lastScroll(ui), String(idOf(ui, 6)));
  assert.match(textOf(ui.find('rp-undo')[0]), /장소 6을 4일차로 옮겼어요/);
});

test('날짜 고르기를 취소하면 그대로이고, 고정한 장소는 골라도 옮기지 않는다', async (t) => {
  const ui = await open(t);
  await ui.press(ui.find('rp-day')[2]);
  await openMenu(ui);
  await press(ui, MOVE); // 고르지 않고 닫는다
  assert.deepEqual(names(ui), START);
  assert.equal(chosenTab(ui), 3);
  await press(ui, '날짜 고정 모두 풀기');
  await press(ui, '장소 6 3일차 고정');
  ui.log.choose = () => 'day4';
  await press(ui, MOVE);
  assert.deepEqual(names(ui), START);
  assert.equal(chosenTab(ui), 3);
  assert.match(ui.log.alerts.at(-1), /날짜가 고정된 장소/);
});

test('날짜를 고르는 사이 순서가 바뀌어도 고른 장소를 옮기고, 없어졌으면 아무것도 옮기지 않는다', async (t) => {
  for (const [name, change, expected] of [
    ['순서가 바뀜', (ui) => context(ui).onDragEnd({ type: 'PLACE', draggableId: String(idOf(ui, 6)), source: FROM, destination: { droppableId: 'day3', index: 0 } }),
      ['1-1 1', '1-2 2', '2-1 3', '3-1 4', '3-2 5', '4-1 7', '4-2 6']],
    ['지워짐', (ui) => { const { onDelete, place } = ui.find('place-card').find(({ props }) => props.place.name === '장소 6').props; onDelete(place.id); },
      ['1-1 1', '1-2 2', '2-1 3', '3-1 4', '3-2 5', '4-1 7']],
  ]) {
    await t.test(name, async (inner) => {
      const ui = await open(inner);
      await openMenu(ui);
      const answer = Promise.withResolvers();
      ui.log.choose = () => answer.promise;
      await press(ui, MOVE);
      change(ui);
      await ui.settle();
      answer.resolve('day4');
      await ui.settle();
      assert.deepEqual(names(ui), expected);
    });
  }
});

test('옮길 다른 날이 없거나 넓은 화면이면 날짜 이동 단추를 두지 않는다', async (t) => {
  const single = await open(t, { plan: [[6, 1]] });
  await openMenu(single);
  assert.equal(button(single, MOVE), undefined);
  const wide = await open(t, { phone: false });
  assert.equal(button(wide, '장소 6 편집'), undefined);
  assert.equal(button(wide, MOVE), undefined);
});

test('저장하거나 최적화하는 동안에는 날짜 이동 단추를 누를 수 없다', async (t) => {
  const saving = Promise.withResolvers();
  const ui = await open(t, { put: () => saving.promise });
  await openMenu(ui);
  assert.ok(!button(ui, MOVE).props.disabled);
  await press(ui, '저장');
  assert.equal(button(ui, MOVE).props.disabled, true);
  assert.equal(ui.find('mappage-container')[0].props.inert, true);
  saving.resolve(55);
  await ui.settle();
});

/** 가까운 일정 장소가 없는 먼 곳을 담아 날짜 미지정에 둔 화면을 엽니다. */
async function openUnassigned(t) {
  const far = { id: 'far-place', name: '먼 식당', lat: 38.5, lng: 128.5, formatted_address: '합성 주소' };
  const ui = await open(t, { state: { placeToAdd: far } });
  ui.find('place-card').find(({ props }) => props.onAdd).props.onAdd(far);
  await ui.settle();
  await press(ui, '나의 일정 (8)');
  return ui;
}
const PENDING = { droppableId: 'day0', index: 0 };

test('날짜 미지정 장소도 탭에 놓거나 편집에서 날짜를 정한다', async (t) => {
  for (const [name, assign] of [
    ['탭', async (ui) => {
      context(ui).onDragStart({ type: 'PLACE', mode: 'FLUID', draggableId: 'far-place', source: PENDING });
      ui.view.fire('touchmove', at(150, 25));
      ui.view.fire('touchend', at(150, 25));
      context(ui).onDragEnd({ type: 'PLACE', draggableId: 'far-place', source: PENDING, destination: null, reason: 'DROP' });
      await ui.settle();
    }],
    ['편집', async (ui) => {
      await press(ui, '먼 식당 편집');
      ui.log.choose = ({ title, text, choices }) => {
        assert.deepEqual([title, text, choices.length], ['어느 날에 넣을까요?', '먼 식당 · 지금 날짜 미지정', 4]);
        return 'day2';
      };
      await press(ui, '먼 식당 날짜 정하기');
    }],
  ]) {
    await t.test(name, async (inner) => {
      const ui = await openUnassigned(inner);
      assert.ok(button(ui, '담은 곳 1개'));
      await assign(ui);
      assert.equal(button(ui, '담은 곳 1개'), undefined);
      assert.deepEqual(names(ui), ['1-1 1', '1-2 2', '2-1 3', '2-2 먼 식당', '3-1 4', '3-2 5', '3-3 6', '4-1 7']);
      assert.equal(chosenTab(ui), 2);
      assert.equal(lastScroll(ui), 'far-place');
    });
  }
});
