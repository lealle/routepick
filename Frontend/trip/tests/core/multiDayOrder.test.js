// H4: 여러 날로 최적화한 뒤 장소를 추가해 전체 목록에서 순서를 바꿔도 장소와 날짜가 유지되어야 합니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openEditor, savedRoute, ids, sentIds, searched, dragInList } from './editorHarness.js';

const flat = (ui) => ui.list.map((place) => place?.id);
const byDay = (ui) => Object.keys(ui.itinerary).sort().map((day) => ui.itinerary[day].map((p) => p?.id));

// 3일 일정(2일차는 빈 날)을 최적화한 상태에서 장소 6을 추가합니다. 화면 목록은 1, 2, 6, 3, 4, 5입니다.
async function addedAfterOptimize() {
  const ui = await openEditor({
    state: { schedule: { startDate: '2026-12-01', endDate: '2026-12-04', diffDays: 3 } },
    optimize: ({ places }) => ({ optimized_places: [places.slice(0, 2), [], places.slice(2, 4), places.slice(4)] }),
  });
  for (const n of [1, 2, 3, 4, 5]) await ui.act(() => ui.add(searched(n)));
  await ui.act(() => ui.optimize());
  assert.equal(ui.isOptimized, true);
  await ui.act(() => ui.chooseDay('day1'));
  await ui.act(() => ui.add(searched(6)));
  assert.equal(ui.isOptimized, false);
  assert.deepEqual(flat(ui), ids([[1, 2, 6, 3, 4, 5]])[0]);
  return ui;
}

test('뒤 날짜 장소를 같은 날 안에서 옮기면 그 날의 순서만 바뀐다', async () => {
  const ui = await addedAfterOptimize();
  await ui.act(() => ui.drag(dragInList(4, 3)));
  assert.deepEqual(byDay(ui), ids([[1, 2, 6], [], [4, 3], [5]]));
});

test('뒤 날짜 장소를 첫날 자리로 올리면 첫날로 옮겨지고 빠지거나 겹치지 않는다', async () => {
  const ui = await addedAfterOptimize();
  await ui.act(() => ui.drag(dragInList(5, 1)));
  assert.deepEqual(byDay(ui), ids([[1, 5, 2, 6], [], [3, 4], []]));
});

test('첫날 장소를 뒤 날짜 자리로 내리면 그 날로 옮겨진다', async () => {
  const ui = await addedAfterOptimize();
  await ui.act(() => ui.drag(dragInList(0, 4)));
  assert.deepEqual(byDay(ui), ids([[2, 6], [], [3, 4, 1], [5]]));
});

test('어느 자리로 옮겨도 화면에서 놓은 순서와 6장소, 4일이 유지된다', async () => {
  for (let from = 0; from < 6; from++) {
    for (let to = 0; to < 6; to++) {
      const ui = await addedAfterOptimize();
      const expected = flat(ui);
      expected.splice(to, 0, ...expected.splice(from, 1));
      await ui.act(() => ui.drag(dragInList(from, to)));
      assert.deepEqual(flat(ui), expected, `${from} -> ${to}`);
      assert.equal(Object.keys(ui.itinerary).length, 4);
    }
  }
});

test('저장된 일정에 장소를 추가하고 뒤 날짜를 정렬해도 수정 요청에 모두 담긴다', async () => {
  const ui = await openEditor({
    routeId: 'hash-55', api: { get: () => savedRoute([[1, 2], [], [3], [4], [5]]) },
    optimize: ({ places }) => ({ optimized_places: places.map((place) => [place]) }),
  });
  await ui.settle();
  await ui.act(() => ui.chooseDay('day1'));
  await ui.act(() => ui.add(searched(6)));
  await ui.act(() => ui.drag(dragInList(5, 3)));
  await ui.act(() => ui.update());
  assert.deepEqual(sentIds(ui.log.put[0]), ids([[1, 2, 6], [], [5, 3], [4], []]));
});

test('범위를 벗어난 끌기는 일정을 바꾸지 않는다', async () => {
  const ui = await addedAfterOptimize();
  const before = byDay(ui);
  await ui.act(() => ui.drag(dragInList(6, 0)));
  await ui.act(() => ui.drag(dragInList(9, 0, 'day1')));
  await ui.act(() => ui.drag({ source: { droppableId: 'normal-list', index: 0 }, destination: null }));
  assert.deepEqual(byDay(ui), before);
});

test('지도 조회가 늦게 끝나 연달아 추가돼도 먼저 추가한 장소가 남는다', async () => {
  const ui = await openEditor();
  const add = ui.add; // 두 클릭이 같은 화면 상태에서 시작한 경우
  await ui.act(() => { add(searched(1)); add(searched(2)); add(searched(1)); });
  assert.deepEqual(byDay(ui)[0], ids([[1, 2]])[0]);
});
