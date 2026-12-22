// 조회 중·실패·불완전한 응답이나 잘못된 최적화 결과가 기존 일정을 덮어쓰지 않아야 합니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openEditor, savedRoute, searched, ids, sentIds, dragInList } from './editorHarness.js';

const DAYS = [[1, 2], [3], [], [4, 5], [6]];
const placeIds = (ui) => Object.values(ui.itinerary).map((day) => day.map((p) => p.place_id ?? p.id));
const named = (places, days) => days.map((day) => day.map((n) => places.find((p) => p.name === `장소 ${n}`)));

test('조회가 끝나기 전에는 수정 요청을 보내지 않고 장소도 추가하지 않는다', async () => {
  let respond;
  const ui = await openEditor({ routeId: 'hash-55', api: { get: () => new Promise((r) => { respond = r; }) } });
  await ui.act(() => ui.update());
  await ui.act(() => ui.add(searched(7)));
  assert.equal(ui.log.put.length, 0);
  assert.deepEqual(placeIds(ui).flat(), []);
  assert.equal(ui.log.alerts.length, 2);

  await ui.act(() => respond(savedRoute(DAYS)));
  await ui.act(() => ui.update());
  assert.deepEqual(sentIds(ui.log.put[0]), ids(DAYS));
});

const broken = (change) => () => ({ ...savedRoute(DAYS), ...change });
for (const [name, get] of [
  ['조회 실패', () => Promise.reject(new Error('합성 실패'))],
  ['빈 응답', () => null],
  ['장소 목록이 없는 응답', broken({ places: undefined })],
  ['일부 날짜가 빠진 응답', broken({ places: [[], null, []] })],
  ['기간이 없는 응답', broken({ endDate: null })],
]) {
  test(`${name} 뒤에는 장소를 추가하거나 최적화해도 수정 요청을 보내지 않는다`, async () => {
    const ui = await openEditor({ routeId: 'hash-55', api: { get }, optimize: ({ places }) => ({ optimized_places: [places] }) });
    await ui.settle();
    await ui.act(() => ui.add(searched(7)));
    await ui.act(() => ui.optimize());
    await ui.act(() => ui.update());
    assert.equal(ui.log.put.length, 0);
  });
}

test('다른 일정으로 바꾼 뒤 늦게 온 이전 일정 응답을 새 일정에 저장하지 않는다', async () => {
  const waiting = {};
  const ui = await openEditor({
    routeId: 'hash-55', api: { get: (url) => new Promise((r) => { waiting[url] = r; }) },
  });
  ui.params.routeId = 'hash-56';
  ui.refresh();
  await ui.act(() => waiting['/hash-56'](savedRoute([[7], [8]])));
  await ui.act(() => waiting['/hash-55'](savedRoute(DAYS)));
  await ui.act(() => ui.update());
  assert.equal(ui.log.put[0].url, '/hash-56');
  assert.deepEqual(sentIds(ui.log.put[0]), ids([[7], [8]]));
});

for (const [name, optimize] of [
  ['오류 본문', () => ({ error: '합성 오류' })],
  ['장소가 빠진 결과', ({ places }) => ({ optimized_places: named(places, [[1, 2], [3], [], [4], [6]]) })],
  ['장소가 겹친 결과', ({ places }) => ({ optimized_places: named(places, [[1, 1], [3], [], [4, 5], [6]]) })],
  ['요청보다 날이 많은 결과', ({ places }) => ({ optimized_places: named(places, [[1], [2], [3], [4], [5], [6]]) })],
]) {
  test(`최적화가 ${name}이면 원래 일정을 유지한다`, async () => {
    const ui = await openEditor({ routeId: 'hash-55', api: { get: () => savedRoute(DAYS) }, optimize });
    await ui.settle();
    await ui.act(() => ui.optimize());
    assert.deepEqual(placeIds(ui), ids(DAYS));
    assert.doesNotMatch(ui.log.alerts.join(), /완료/);
    await ui.act(() => ui.update());
    assert.deepEqual(sentIds(ui.log.put[0]), ids(DAYS));
  });
}

test('최적화를 기다리는 동안 고친 일정을 이전 결과로 덮지 않는다', async () => {
  let finish;
  const ui = await openEditor({
    routeId: 'hash-55', api: { get: () => savedRoute(DAYS) },
    optimize: ({ places }) => new Promise((r) => { finish = () => r({ optimized_places: named(places, DAYS) }); }),
  });
  await ui.settle();
  await ui.act(() => { ui.optimize(); });
  await ui.act(() => ui.drag(dragInList(0, 1, 'day1')));
  await ui.act(() => finish());
  assert.deepEqual(placeIds(ui), ids([[2, 1], [3], [], [4, 5], [6]]));
});
