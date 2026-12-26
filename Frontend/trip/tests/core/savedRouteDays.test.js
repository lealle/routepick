// H1: 저장된 여러 날 일정을 고칠 때 빈 날과 뒤 날짜가 그대로 다시 전송되어야 합니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openEditor, savedRoute, ids, sentIds, dragInList } from './editorHarness.js';

for (const [name, days, edited] of [
  ['중간 날이 빈', [[1, 2], [3], [], [4, 5], [6]], [[2, 1], [3], [], [4, 5], [6]]],
  ['마지막 날이 빈', [[1, 2], [3], [4], [5, 6], []], [[2, 1], [3], [4], [5, 6], []]],
]) {
  test(`${name} 5일 일정에서 1일차만 고치면 5일과 6장소, 종료일을 모두 보낸다`, async () => {
    const ui = await openEditor({ routeId: 'hash-55', api: { get: () => savedRoute(days) } });
    await ui.settle();
    await ui.act(() => ui.drag(dragInList(0, 1, 'day1')));
    await ui.act(() => ui.update());
    assert.equal(ui.log.put.length, 1);
    assert.deepEqual(sentIds(ui.log.put[0]), ids(edited));
    assert.equal(ui.log.put[0].body.startDate, '2026-12-01');
    assert.equal(ui.log.put[0].body.endDate, '2026-12-05');
  });
}

test('1일 일정을 고쳐도 빈 날이 늘어나지 않는다', async () => {
  const ui = await openEditor({ routeId: 'hash-55', api: { get: () => savedRoute([[1, 2]]) } });
  await ui.settle();
  await ui.act(() => ui.update());
  assert.deepEqual(sentIds(ui.log.put[0]), ids([[1, 2]]));
});

test('기간이 장소 배열보다 짧게 저장된 일정도 장소가 있는 날을 버리지 않는다', async () => {
  const route = savedRoute([[1], [2], [3], [4]], { endDate: '2026-12-02' });
  const ui = await openEditor({ routeId: 'hash-55', api: { get: () => route } });
  await ui.settle();
  await ui.act(() => ui.update());
  assert.deepEqual(sentIds(ui.log.put[0]), ids([[1], [2], [3], [4]]));
});

test('저장된 5일 일정을 다시 최적화하면 5일을 요청하고, 날짜는 그대로 둔 채 5일을 모두 저장한다', async () => {
  const optimized = [[2], [1], [3, 4], [5], [6]]; // 고정한 날짜를 무시한 응답
  const ui = await openEditor({
    routeId: 'hash-55', api: { get: () => savedRoute([[1, 2], [3], [], [4, 5], [6]]) },
    optimize: ({ places }) => ({
      optimized_places: optimized.map((day) => day.map((n) => places.find((p) => p.name === `장소 ${n}`))),
    }),
  });
  await ui.settle();
  await ui.act(() => ui.optimize());
  assert.equal(ui.log.optimize[0].days, 5);
  await ui.act(() => ui.update());
  assert.deepEqual(sentIds(ui.log.put[0]).map((day) => day.toSorted()), ids([[1, 2], [3], [], [4, 5], [6]]));
  assert.equal(ui.log.put[0].body.endDate, '2026-12-05');
});

test('새 5일 일정은 비어 있는 뒤 날짜까지 저장한다', async () => {
  const schedule = { startDate: '2026-12-01', endDate: '2026-12-05', diffDays: 4 };
  const ui = await openEditor({ state: { schedule } });
  const { searched } = await import('./editorHarness.js');
  await ui.act(() => ui.chooseDay('day1'));
  await ui.act(() => ui.add(searched(1)));
  await ui.act(() => ui.save());
  assert.deepEqual(sentIds(ui.log.post[0]), ids([[1], [], [], [], []]));
  assert.equal(ui.log.post[0].body.endDate, '2026-12-05');
});
