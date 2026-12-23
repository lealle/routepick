// 로그인 문제로 실패하면 재로그인 방법을 한 번만 알리고 초안을 유지합니다. 다른 오류는 기존 문구 그대로입니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AuthError } from '../../src/lib/authSession.js';
import { openEditor, searched } from './editorHarness.js';

const demoPlace = { id: 'demo-place-01', name: '[예제] 장소', formatted_address: '예제 주소', lat: 37, lng: 127 };
const expired = () => new AuthError('AUTH_REQUIRED');

for (const [name, place, options, press, usual] of [
  ['최적화', searched(1), (fail) => ({ optimize: fail }), (ui) => ui.optimize(), '백엔드 오류'],
  ['주변 맛집', searched(1), (fail) => ({ nearby: fail }), (ui) => ui.nearby(), '맛집 추천 기능을 수행하는 중 오류가 발생했습니다.'],
  ['예제 장소 등록', demoPlace, (fail) => ({ demo: true, api: { place: fail } }), (ui) => ui.save(),
    '예제 장소를 등록하지 못해 일정을 저장하지 않았습니다. 다시 시도해주세요.'],
]) {
  test(`${name} 실패 안내는 한 번이고 초안이 남는다`, async () => {
    let error;
    const ui = await openEditor(options(() => { throw error; }));
    await ui.act(() => ui.chooseDay('day1'));
    await ui.act(() => ui.add(place));
    for (const [cause, message] of [[expired(), expired().message], [new Error('합성 실패'), usual]]) {
      error = cause;
      ui.log.alerts.length = 0;
      await ui.act(() => press(ui));
      assert.deepEqual(ui.log.alerts, [message]);
      assert.deepEqual(ui.list.map((p) => p.id), [place.id]);
      assert.equal(ui.log.post.length, 0);
    }
  });
}

test('AI 코스 생성이 로그인 문제로 실패하면 재로그인 방법을 알린다', async () => {
  const ui = await openEditor({ state: { generateRequest: { days: 2 } }, generate: () => { throw expired(); } });
  await ui.settle();
  assert.deepEqual(ui.log.alerts, [expired().message]);
});
