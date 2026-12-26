// 서버는 장소 ID만 저장하므로, 저장된 일정을 열 때마다 이름과 위치를 Google에서 새로 받습니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPlaceDetails } from '../../src/lib/placeDetails.js';
import { openDetail, openEditor, savedRoute, googlePlace, ids } from './editorHarness.js';

const reply = (status, body) => ({ ok: status < 400, status, json: async () => body });
const shown = (ui) => Object.values(ui.itinerary).map((day) => day.map((place) => place.name));

test('같은 장소는 한 번만 묻고, 키는 주소가 아닌 헤더로 보낸다', async () => {
  const calls = [];
  const found = await loadPlaceDetails(['a', 'b', 'a'], 'test-only', async (url, options) => {
    calls.push({ url, headers: options.headers });
    return reply(200, { id: 'moved', displayName: { text: '이름' }, formattedAddress: '주소', types: ['park'],
      location: { latitude: 37.5, longitude: 127 }, rating: 4.5, userRatingCount: 12 });
  });
  assert.equal(calls.length, 2);
  assert.ok(calls.every(({ url, headers }) => !url.includes('test-only') && headers['X-Goog-Api-Key'] === 'test-only'));
  assert.equal(calls[0].headers['X-Goog-FieldMask'], 'displayName,formattedAddress,location,rating,userRatingCount,types,regularOpeningHours,currentOpeningHours,utcOffsetMinutes');
  assert.deepEqual(found.get('a'), { status: 'found', name: '이름', address: '주소', lat: 37.5, lng: 127, rating: 4.5, reviews: 12, types: ['park'] });
});

test('없는 장소와 잠깐의 오류를 구분한다', async () => {
  const answers = { gone: () => reply(404), bad: () => reply(400), busy: () => reply(429), denied: () => reply(403),
    down: () => reply(500), cut: () => { throw new TypeError('합성 실패'); }, broken: () => ({ ok: true, json: async () => { throw new Error('합성'); } }) };
  const found = await loadPlaceDetails(Object.keys(answers), 'test-only', async (url) => answers[url.match(/places\/(\w+)/)[1]]());
  assert.deepEqual([...found].map(([id, { status }]) => [id, status]), [
    ['gone', 'missing'], ['bad', 'missing'], ['busy', 'failed'], ['denied', 'failed'], ['down', 'failed'], ['cut', 'failed'], ['broken', 'failed'],
  ]);
});

test('예제 장소와 형식이 잘못된 ID, 키가 없을 때는 Google에 묻지 않는다', async () => {
  const never = () => { throw new Error('요청하면 안 됩니다.'); };
  const demo = await loadPlaceDetails(['demo-place-01', 'demo-3', 'demo-unknown', '../x', null], 'test-only', never);
  assert.deepEqual([demo.get('demo-place-01').name, demo.get('demo-place-01').lat], ['[예제] 서울 한강 산책로', 37.52]);
  assert.deepEqual([demo.get('demo-3').name, demo.get('demo-3').lat, demo.get('demo-3').lng], ['Demo 3', 37.563, 126.98]);
  for (const id of ['demo-unknown', '../x', null]) assert.equal(demo.get(id).status, 'missing');
  assert.equal((await loadPlaceDetails(['a'], undefined, never)).get('a').status, 'missing');
});

test('서버가 장소 ID만 줘도 상세와 편집 화면에 이름과 위치가 보인다', async () => {
  const get = () => savedRoute([[1, 2], [3]]);
  assert.deepEqual(Object.keys(get().places[0][0]).sort(), ['googlePlaceId', 'id', 'orderIndex']);
  const detail = await openDetail({ id: 'hash-55', api: { get } });
  await detail.settle();
  assert.deepEqual(shown(detail), [['장소 1', '장소 2'], ['장소 3']]);
  assert.deepEqual(detail.center, { lat: 37.01, lng: 127.01 });
  const editor = await openEditor({ routeId: 'hash-55', api: { get } });
  await editor.settle();
  assert.deepEqual(shown(editor), [['장소 1', '장소 2'], ['장소 3']]);
});

test('없어진 장소는 이름 없이 남기고 알리며, 지도는 위치를 아는 장소에서 시작한다', async () => {
  const google = (id) => (id === 'test-place-01' ? reply(404) : googlePlace(id));
  const get = () => savedRoute([[1, 2]]);
  const detail = await openDetail({ id: 'hash-55', api: { get, google } });
  await detail.settle();
  assert.equal(detail.view, 'ready');
  assert.deepEqual(shown(detail), [[undefined, '장소 2']]);
  assert.deepEqual(detail.center, { lat: 37.02, lng: 127.02 });
  assert.equal(detail.log.alerts.length, 1);
  assert.match(detail.log.alerts[0], /1곳/);

  const editor = await openEditor({ routeId: 'hash-55', api: { get, google } });
  await editor.settle();
  await editor.act(() => editor.optimize());
  assert.equal(editor.log.optimize.length, 0, '위치를 모르는 장소가 있으면 최적화를 보내지 않는다');
  assert.match(editor.log.alerts.at(-1), /위치/);
  await editor.act(() => editor.update());
  assert.deepEqual(editor.log.put[0].body.places.map((day) => day.map((place) => place.placeId)), ids([[1, 2]]));
});

test('장소 정보를 하나도 받지 못하면 빈 일정 대신 다시 시도할 수 있는 오류를 보여준다', async () => {
  let google = () => reply(503);
  const detail = await openDetail({ id: 'hash-55', api: { get: () => savedRoute([[1], [2]]), google: (id) => google(id) } });
  await detail.settle();
  assert.equal(detail.view, 'failed');
  google = googlePlace;
  await detail.act(() => detail.retry());
  assert.deepEqual(shown(detail), [['장소 1'], ['장소 2']]);
});

test('장소 정보를 기다리는 동안 다른 일정으로 바꾸면 늦은 정보가 새 일정을 덮지 않는다', async () => {
  const waiting = [];
  const detail = await openDetail({ id: 'hash-55', api: {
    get: (url) => savedRoute(url === '/hash-55' ? [[1]] : [[2]]),
    google: (id) => (id === 'test-place-01' ? new Promise((resolve) => { waiting.push(() => resolve(googlePlace(id))); }) : googlePlace(id)),
  } });
  await detail.settle();
  detail.params.id = 'hash-56';
  await detail.settle();
  await detail.act(() => waiting.forEach((answer) => answer()));
  assert.deepEqual(shown(detail), [['장소 2']]);
});

test('장소가 없는 일정은 Google에 묻지 않고 연다', async () => {
  const detail = await openDetail({ id: 'hash-55', api: { get: () => savedRoute([[], []]) } });
  await detail.settle();
  assert.equal(detail.view, 'ready');
  assert.equal(detail.log.google.length, 0);
});
