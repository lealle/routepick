// 상세 조회 화면은 실패해도 로딩에 머물지 않고, 늦게 온 이전 응답이 최신 화면을 덮지 않아야 합니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { photoPlaceIdOf } from '../../src/lib/placePhoto.js';
import { openDetail, savedRoute, ids } from './editorHarness.js';

const shown = (ui) => Object.values(ui.itinerary).map((day) => day.map((p) => p.id));

test('빈 날이 있는 5일 일정을 모두 보여준다', async () => {
  const days = [[1, 2], [3], [], [4, 5], [6]];
  const ui = await openDetail({ id: 'hash-55', api: { get: () => savedRoute(days) } });
  assert.equal(ui.view, 'loading');
  await ui.settle();
  assert.equal(ui.view, 'ready');
  assert.deepEqual(shown(ui), ids(days));
});

for (const [name, first] of [
  ['조회 실패', () => { throw new Error('합성 실패'); }],
  ['불완전한 응답', () => ({ ...savedRoute([[1]]), places: null })],
]) {
  test(`로딩을 끝내고 다시 시도할 수 있다: ${name}`, async () => {
    let respond = first;
    const ui = await openDetail({ id: 'hash-55', api: { get: () => respond() } });
    await ui.settle();
    assert.equal(ui.view, 'failed');
    respond = () => savedRoute([[1], [2]]);
    await ui.act(() => ui.retry());
    assert.equal(ui.view, 'ready');
    assert.deepEqual(shown(ui), ids([[1], [2]]));
  });
}

test('다른 일정으로 바꾸면 이전 일정을 숨기고, 늦은 이전 실패가 최신 화면을 덮지 않는다', async () => {
  const waiting = {};
  const ui = await openDetail({
    id: 'hash-55', api: { get: (url) => new Promise((resolve, reject) => { waiting[url] = { resolve, reject }; }) },
  });
  ui.params.id = 'hash-56';
  ui.refresh();
  assert.equal(ui.view, 'loading');
  await ui.act(() => waiting['/hash-56'].resolve(savedRoute([[7]])));
  await ui.act(() => waiting['/hash-55'].reject(new Error('합성 실패')));
  assert.equal(ui.view, 'ready');
  assert.deepEqual(shown(ui), ids([[7]]));

  ui.params.id = 'hash-57';
  ui.refresh();
  await ui.settle();
  assert.equal(ui.view, 'loading');
});

test('제목이 같은 다른 일정으로 바꿔도 날짜와 지도 중심이 새 일정으로 바뀐다', async () => {
  const routes = { '/hash-55': savedRoute([[1], [2]]), '/hash-56': savedRoute([[3]], { startDate: '2026-12-10' }) };
  const ui = await openDetail({ id: 'hash-55', api: { get: (url) => routes[url] } });
  await ui.settle();
  assert.deepEqual(ui.center, { lat: 37.01, lng: 127.01 });
  ui.params.id = 'hash-56';
  await ui.settle();
  assert.deepEqual([ui.schedule.startDate, ui.schedule.endDate, ui.schedule.diffDays], ['2026-12-10', '2026-12-10', 0]);
  assert.deepEqual(ui.center, { lat: 37.03, lng: 127.03 });
});

test('기간보다 적은 일수로 저장된 일정도 기간 전체를 보여주고, 장소가 있는 날은 기간을 넘어도 남긴다', async () => {
  for (const [endDate, days] of [['2026-12-04', ['day1', 'day2', 'day3', 'day4']], ['2026-12-01', ['day1', 'day2']]]) {
    const ui = await openDetail({ id: 'hash-55', api: { get: () => savedRoute([[1], [2]], { endDate }) } });
    await ui.settle();
    assert.equal(ui.view, 'ready');
    assert.deepEqual(Object.keys(ui.itinerary), days);
  }
});

test('저장된 장소는 옛 사진 이름을 버리고 장소 ID로 사진을 새로 받게 넘긴다', async () => {
  const route = savedRoute([[1]]);
  route.places[0][0].photoReferences = ['places/test-place-01/photos/old'];
  const ui = await openDetail({ id: 'hash-55', api: { get: () => route } });
  await ui.settle();
  const [place] = ui.itinerary.day1;
  assert.ok(!JSON.stringify(place).includes('photos/old'));
  assert.equal(photoPlaceIdOf(place), 'test-place-01');
});
