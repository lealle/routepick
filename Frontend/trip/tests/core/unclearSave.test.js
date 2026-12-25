// 새 일정을 보낸 뒤 응답을 받지 못하면 저장됐을 수도 있습니다. 초안을 두고 내 일정부터 확인하게 합니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AuthError } from '../../src/lib/authSession.js';
import { openEditor, savedRoute, searched, sentIds, ids } from './editorHarness.js';
import { httpError, lostConnection } from './screenHarness.js';

async function draft(post, options) {
  const ui = await openEditor({ api: { post }, ...options });
  await ui.act(() => ui.chooseDay('day2'));
  await ui.act(() => ui.add(searched(1)));
  await ui.act(() => ui.add(searched(2)));
  return ui;
}
const UNCLEAR = /저장됐는지/;

for (const [name, error] of [
  ['연결 끊김', () => lostConnection()],
  ['응답 시간 초과', () => lostConnection('ECONNABORTED')],
  ['개발 서버 프록시가 본문 없이 준 500', () => httpError(500, '')],
  ['게이트웨이 504', () => httpError(504, '<html></html>')],
]) {
  test(`저장됐는지 알 수 없으면 초안을 두고 내 일정 확인을 안내한다: ${name}`, async () => {
    let respond = () => { throw error(); };
    const ui = await draft(() => respond());
    await ui.act(() => ui.save());
    assert.equal(ui.log.alerts.length, 1);
    assert.match(ui.log.alerts[0], UNCLEAR);
    assert.match(ui.log.alerts[0], /나의 여행지/);
    assert.doesNotMatch(ui.log.alerts[0], /서버 에러/);
    assert.deepEqual(ui.log.navigate, []);
    assert.deepEqual(ui.list.map((place) => place.id), ['test-place-01', 'test-place-02']);
    assert.equal(ui.log.post.length, 1); // 자동으로 다시 보내지 않는다

    respond = () => 55; // 다시 누르는 것은 막지 않고 같은 내용을 보낸다
    await ui.act(() => ui.save());
    assert.deepEqual(ui.log.post[1], ui.log.post[0]);
    assert.deepEqual(sentIds(ui.log.post[1]), ids([[], [1, 2], []]));
    assert.deepEqual(ui.log.navigate, ['/mapdetail/hash-55']);
  });
}

for (const [name, error, message] of [
  ['서버가 거절(400)', () => httpError(400), /^저장 실패/],
  ['서버가 답한 500', () => httpError(500, { success: false, code: 'INTERNAL_SERVER_ERROR' }), /^저장 실패/],
  ['로그인 만료', () => new AuthError('AUTH_REQUIRED'), /^저장하지 못했습니다\. 로그인/],
  ['권한 없음(403)', () => httpError(403, ''), /^저장하지 못했습니다\. 권한/],
]) {
  test(`저장되지 않은 것이 분명하면 기존 안내를 유지한다: ${name}`, async () => {
    const ui = await draft(() => { throw error(); });
    await ui.act(() => ui.save());
    assert.equal(ui.log.alerts.length, 1);
    assert.match(ui.log.alerts[0], message);
    assert.doesNotMatch(ui.log.alerts[0], UNCLEAR);
    assert.equal(ui.list.length, 2);
  });
}

test('같은 일정을 고치는 요청은 다시 보내도 늘지 않으므로 목록 확인 없이 다시 저장하게 한다', async () => {
  const ui = await openEditor({ routeId: 'hash-55', api: { get: () => savedRoute([[1], [2]]), put: () => { throw lostConnection(); } } });
  await ui.settle();
  await ui.act(() => ui.update());
  assert.equal(ui.log.alerts.length, 1);
  assert.match(ui.log.alerts[0], UNCLEAR);
  assert.match(ui.log.alerts[0], /다시 저장해주세요/);
  assert.doesNotMatch(ui.log.alerts[0], /나의 여행지/);
  assert.deepEqual(ui.log.navigate, []);
});
