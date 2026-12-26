// 저장하지 않은 변경이 있을 때만 새로고침·닫기와 브라우저 뒤로 가기를 되묻습니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers';
import { UNSAFE_createBrowserHistory as createBrowserHistory } from 'react-router';
import { warnBeforeLeave, watchHistory } from '../../src/lib/leaveGuard.js';
import { AuthError } from '../../src/lib/authSession.js';
import { dragInList, openEditor, savedRoute, searched } from './editorHarness.js';
import { answerWith } from './askHarness.js';
import { fakeWindow } from './fakeBrowser.js';
import { lostConnection } from './screenHarness.js';

const warns = (ui) => ui.window.fire('beforeunload').defaultPrevented;
const tick = () => new Promise(setImmediate);

async function draft(options) {
  const ui = await openEditor(options);
  await ui.act(() => ui.chooseDay('day1'));
  await ui.act(() => ui.add(searched(1)));
  return ui;
}
async function saved(api, days = [[1, 2], [3]]) {
  const ui = await openEditor({ routeId: 'hash-55', api: { get: () => savedRoute(days), put: () => 55, ...api } });
  await ui.settle();
  return ui;
}

test('새 일정은 장소를 담은 동안에만 새로고침을 되묻는다', async () => {
  const ui = await openEditor();
  assert.equal(warns(ui), false);
  await ui.act(() => ui.add(searched(1))); // 날짜를 정하지 않은 장소도 사라지면 안 된다
  assert.equal(warns(ui), true);
  await ui.act(() => ui.remove(searched(1).id));
  assert.equal(warns(ui), false);
});

test('AI가 만든 새 일정도 저장하기 전에는 되묻는다', async () => {
  const ui = await openEditor({ state: { generateRequest: { days: 1 }, aiResult: { optimized_places: [[searched(1)]] } } });
  await ui.settle();
  assert.equal(ui.list.length, 1);
  assert.equal(warns(ui), true);
});

test('새 일정을 저장하면 되묻지 않고, 저장하지 못했으면 계속 되묻는다', async () => {
  let respond = () => { throw lostConnection(); };
  const ui = await draft({ api: { post: () => respond() } });
  await ui.act(() => ui.save());
  assert.equal(warns(ui), true);
  respond = () => { throw new AuthError('AUTH_REQUIRED'); }; // 새 탭에서 다시 로그인하는 동안에도 초안이 남아 있다
  await ui.act(() => ui.save());
  assert.equal(ui.list.length, 1);
  assert.equal(warns(ui), true);
  respond = () => 55;
  await ui.act(() => ui.save());
  assert.equal(ui.log.navigate.length, 1);
  assert.equal(warns(ui), false);
});

test('저장된 일정은 불러오는 중이거나 바꾼 것이 없으면 되묻지 않는다', async () => {
  const ui = await openEditor({ routeId: 'hash-55', api: { get: () => new Promise(() => {}) } });
  assert.equal(warns(ui), false);
  assert.equal(warns(await saved()), false);
});

test('저장된 일정의 순서를 바꾸면 되묻고, 되돌리거나 수정을 마치면 되묻지 않는다', async () => {
  let respond = () => { throw lostConnection(); };
  const ui = await saved({ put: () => respond() });
  const swap = () => ui.act(() => ui.drag(dragInList(0, 1, 'day1')));
  await swap();
  assert.equal(warns(ui), true);
  await swap();
  assert.equal(warns(ui), false);
  await swap();
  await ui.act(() => ui.update());
  assert.equal(warns(ui), true);
  respond = () => 55;
  await ui.act(() => ui.update());
  assert.equal(warns(ui), false);
});

test('저장된 일정에 장소를 더하거나 빼면 되묻고, 같은 자리에 다시 담으면 되묻지 않는다', async () => {
  const ui = await saved({}, [[1], [2]]);
  await ui.act(() => ui.add(searched(3)));
  assert.equal(warns(ui), true);
  await ui.act(() => ui.remove(searched(3).id));
  assert.equal(warns(ui), false);
  await ui.act(() => ui.remove(ui.itinerary.day2[0].id));
  assert.equal(warns(ui), true);
  await ui.act(() => ui.chooseDay('day2'));
  await ui.act(() => ui.add(searched(2)));
  assert.equal(warns(ui), false);
});

test('저장된 일정을 불러오지 못했으면 되묻지 않는다', async () => {
  const ui = await saved({ get: () => { throw lostConnection(); } });
  assert.equal(warns(ui), false);
});

test('화면을 떠나면 처리기가 남지 않는다', async () => {
  const ui = await draft();
  assert.equal(warns(ui), true);
  ui.close();
  assert.equal(warns(ui), false);
  assert.equal(ui.window.listeners.length, 0);
});

const VISITED = [{ url: '/', state: { idx: 0 } }, { url: '/map', state: { idx: 1 } }];

test('편집 화면에서 뒤로 가면 저장하지 않은 변경이 있을 때만 묻고, 취소하면 그대로 있는다', async () => {
  const asked = [];
  let leave = false;
  const window = fakeWindow({ entries: VISITED, confirm: (text) => { asked.push(text); return leave; } });
  watchHistory(window); // main.jsx처럼 라우터보다 먼저
  const routed = [];
  window.addEventListener('popstate', () => routed.push(window.url()));
  const ui = await draft({ window });
  window.history.go(-1);
  await ui.settle();
  assert.equal(asked.length, 1);
  assert.match(asked[0], /저장하지 않은/);
  assert.deepEqual([window.url(), routed], ['/map', []]);
  assert.equal(ui.list.length, 1);

  leave = true;
  window.history.go(-1);
  await ui.settle();
  assert.deepEqual([asked.length, window.url(), routed], [2, '/', ['/']]);
});

test('바꾼 것이 없으면 뒤로 갈 때 묻지 않는다', async () => {
  const window = fakeWindow({ entries: VISITED, confirm: () => assert.fail('묻지 않아야 한다') });
  watchHistory(window);
  const ui = await openEditor({ window });
  window.history.go(-1);
  await ui.settle();
  assert.equal(window.url(), '/');
});

test('랭킹에서 넘겨받은 장소를 비워도 뒤로 가기를 되물을 수 있도록 방문 순서를 남긴다', async () => {
  const window = fakeWindow({ entries: [VISITED[0], { url: '/map', state: { idx: 1, usr: { placeToAdd: searched(1) } } }] });
  await openEditor({ window, state: { placeToAdd: searched(1) } });
  assert.equal(window.history.state.idx, 1);
  assert.equal(window.history.state.usr ?? null, null);
});

// 설치된 React Router의 방문 기록 코드에 연결해, 취소한 이동이 라우터에 전달되지 않는지 봅니다.
for (const [name, delta, from] of [['뒤로', -1, 1], ['두 번 뒤로', -2, 2], ['앞으로', 1, 1]]) {
  test(`React Router는 취소한 이동을 모르고, 허락한 이동만 따른다: ${name}`, async () => {
    let leave = false;
    const window = fakeWindow();
    answerWith(() => leave || null);
    watchHistory(window);
    const router = createBrowserHistory({ window, v5Compat: true });
    const moves = [];
    router.listen(({ location }) => moves.push(location.pathname));
    for (const path of ['/a', '/b', '/c']) router.push(path);
    window.history.go(from - 3);
    await tick();
    const start = window.url();
    moves.length = 0;
    const stop = warnBeforeLeave(window);
    for (let i = 0; i < 2; i++) { // 취소한 뒤 다시 눌러도 묻는다
      window.history.go(delta);
      await tick();
      assert.deepEqual([window.url(), moves], [start, []]);
    }
    leave = true;
    window.history.go(delta);
    await tick();
    assert.deepEqual(moves, [window.url()]);
    assert.notEqual(window.url(), start);
    stop();
    assert.equal(window.listeners.length, 2); // watchHistory와 라우터 것만 남는다
    answerWith(() => assert.fail('그만둔 뒤에는 묻지 않아야 한다'));
    window.history.go(-delta);
    await tick();
    assert.equal(window.url(), start);
  });
}
