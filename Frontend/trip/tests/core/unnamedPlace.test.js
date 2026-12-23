// 이름 없는 장소도 일정에 남고, 화면의 대체 문구가 요청에 섞이지 않는지 확인합니다.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openEditor } from './editorHarness.js';

const PLACEHOLDER = '이름 정보 없음';
const spot = (n, name) => ({
  id: `test-place-0${n}`, vicinity: `합성 주소 ${n}`, lat: 37 + n / 100, lng: 127, photo_reference: `places/p${n}/photos/a`, ...name,
});

for (const [label, name] of [['항목 없음', {}], ['null', { name: null }], ['빈 문자열', { name: '' }], ['공백', { name: '  ' }]]) {
  test(`이름 없는 장소를 최적화하고 저장해도 그대로 남는다: ${label}`, async () => {
    const places = [spot(1, { name: '장소 1' }), spot(2, name), spot(3, { name: '장소 3' })];
    const ui = await openEditor({
      state: { generateRequest: { days: 1 }, aiResult: { optimized_places: [places] } },
      optimize: (body) => ({ optimized_places: [body.places] }),
    });
    await ui.settle();
    await ui.act(() => ui.optimize());
    assert.deepEqual(ui.list.map(({ id, name: kept, photo_reference }) => ({ id, name: kept, photo_reference })),
      places.map(({ id, name: kept, photo_reference }) => ({ id, name: kept, photo_reference })));

    await ui.act(() => ui.save());
    assert.deepEqual(ui.log.post[0].body.places[0].map((place) => place.placeId), places.map((place) => place.id));
    assert.ok(!JSON.stringify([ui.log.optimize, ui.log.post, ui.list]).includes(PLACEHOLDER));
  });
}
