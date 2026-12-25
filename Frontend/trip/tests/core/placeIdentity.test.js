// H2: 저장 요청의 placeId에는 Google 장소 ID만 들어가야 합니다(DB 번호, dining_ 합성 ID 금지).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openEditor, savedRoute, searched, ids, sentIds } from './editorHarness.js';

const at = { lat: 37.5, lng: 127 };
const optimized = (places) => ({ optimized_places: [places] });
// 1756f48의 FastAPI는 식별자 중 id만, 바뀐 FastAPI는 place_id·placeId·formatted_address도 돌려줍니다.
const RESPONSES = {
  '이전': ({ id, place_id, name, lat, lng }) => ({ id: id || place_id, name, lat, lng, vicinity: '', day: 1, visit_order: 1 }),
  '새': (place) => {
    const reply = { ...place, id: place.id || place.place_id, day: 1, visit_order: 1 };
    delete reply.photos;
    return reply;
  },
};

for (const [version, reply] of Object.entries(RESPONSES)) {
  test(`저장된 일정을 재최적화해 수정하면 DB 번호 대신 Google ID와 주소를 보낸다 (${version} 응답)`, async () => {
    const ui = await openEditor({
      routeId: 'hash-55', api: { get: () => savedRoute([[1, 2]]) }, optimize: ({ places }) => optimized(places.map(reply)),
    });
    await ui.settle();
    await ui.act(() => ui.optimize());
    assert.equal(ui.itinerary.day1[0].visit_order, 1);
    await ui.act(() => ui.update());
    assert.deepEqual(sentIds(ui.log.put[0]), ids([[1, 2]]));
    assert.deepEqual(ui.log.put[0].body.places[0].map((p) => p.formattedAddress), ['합성 주소 1', '합성 주소 2']);
  });

  test(`AI 식당은 dining_ ID가 아니라 place_id로 저장한다 (${version} 응답)`, async () => {
    const dining = { ...at, id: 'dining_test-place-01_점심', place_id: 'test-place-09', name: '합성 식당', vicinity: '합성 주소' };
    const ui = await openEditor({
      state: { generateRequest: { days: 1 }, aiResult: { optimized_places: [[searched(1), dining]] } },
      optimize: ({ places }) => optimized(places.map(reply)),
    });
    await ui.settle();
    await ui.act(() => ui.optimize());
    await ui.act(() => ui.save());
    assert.deepEqual(sentIds(ui.log.post[0]), ids([[1, 9]]));
  });
}

for (const [name, place] of [
  ['place_id가 없는 AI 식당', { ...at, id: 'dining_test-place-01_점심', place_id: null, name: '번호 없는 식당' }],
  ['내부 번호만 있는 장소', { ...at, id: 101, name: '번호 없는 식당' }],
  ['시각으로 만든 번호만 있는 장소', { ...at, id: '1766361600000', name: '번호 없는 식당' }],
]) {
  test(`Google ID가 없으면 보내지 않고 이름을 알린다: ${name}`, async () => {
    const ui = await openEditor({
      state: { generateRequest: { days: 1 }, aiResult: { optimized_places: [[searched(1), place]] } },
    });
    await ui.settle();
    await ui.act(() => ui.save());
    assert.equal(ui.log.post.length, 0);
    assert.match(ui.log.alerts.join(), /번호 없는 식당/);
  });
}

test('지도에서 직접 찍은 장소는 custom- 번호 대신 이름과 위치를 보낸다', async () => {
  const place = { ...at, id: 'custom-1766361600000', name: '직접 찍은 곳' };
  const ui = await openEditor({
    state: { generateRequest: { days: 1 }, aiResult: { optimized_places: [[searched(1), place]] } },
  });
  await ui.settle();
  await ui.act(() => ui.save());
  const [, sent] = ui.log.post[0].body.places[0];
  assert.equal(sent.placeId, null);
  assert.deepEqual(sent.custom, { name: '직접 찍은 곳', ...at });
});

test('저장된 일정에 같은 Google 장소를 다시 추가하지 않는다', async () => {
  const ui = await openEditor({ routeId: 'hash-55', api: { get: () => savedRoute([[1], [2]]) } });
  await ui.settle();
  await ui.act(() => ui.add(searched(2)));
  assert.equal(ui.list.length, 2);
});

test('id 없이 place_id만 있는 추천 맛집을 여러 곳 추가하고 하나만 지울 수 있다', async () => {
  const food = (n) => ({ ...at, place_id: `test-place-0${n}`, name: `맛집 ${n}`, vicinity: '합성 주소' });
  const ui = await openEditor({ state: { schedule: { startDate: '2026-12-01', endDate: '2026-12-01', diffDays: 0 } } });
  await ui.act(() => ui.add(food(7)));
  await ui.act(() => ui.add(food(8)));
  await ui.act(() => ui.remove(ui.list[0].id));
  await ui.act(() => ui.save());
  assert.deepEqual(sentIds(ui.log.post[0]), ids([[8]]));
});
