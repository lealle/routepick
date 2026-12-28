// 휴대폰의 뒤로 가기는 편집 화면을 나가기 전에 위에 뜬 것부터 닫습니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { closeOnBack } from '../../src/lib/backClose.js';
import { warnBeforeLeave, watchHistory } from '../../src/lib/leaveGuard.js';

/** 브라우저처럼 back과 go는 나중에 옮기고 popstate를 보낸다. */
function browser() {
  const view = new EventTarget();
  const entries = [{ idx: 0, page: 'home' }, { idx: 1, page: 'editor' }];
  let here = 1;
  const go = async (by) => {
    const target = here + by; // 뒤로 가기 요청 당시의 목적지로 나중에 이동한다
    await setImmediate();
    if (entries[target]) { here = target; view.dispatchEvent(new Event('popstate')); }
  };
  view.history = {
    get state() { return entries[here]; }, go, back: () => go(-1),
    pushState(state) { entries.splice(++here, Infinity, state); },
  };
  return { view, back: async () => { view.history.back(); await setImmediate(); await setImmediate(); }, page: () => entries[here].page, here: () => here };
}

test('뜬 것이 두 겹이면 뒤로 갈 때마다 하나씩 닫고, 다 닫은 뒤에야 화면을 나간다', async () => {
  const { view, back, page } = browser();
  const open = ['list', 'info'];
  const stop = closeOnBack(view, () => { open.pop(); return open.length > 0; });
  await back();
  assert.deepEqual([open, page()], [['list'], 'editor']);
  await back();
  assert.deepEqual([open, page()], [[], 'editor']);
  stop();
  await back();
  assert.equal(page(), 'home');
});

test('단추로 닫으면 뒤로 한 번에 화면을 나간다', async () => {
  const { view, back, page, here } = browser();
  const stop = closeOnBack(view, () => assert.fail('이미 닫혔다'));
  stop();
  await setImmediate(); await setImmediate();
  assert.equal(here(), 1);
  await back();
  assert.equal(page(), 'home');
});

test('비교 창을 즉시 다시 열어도 이전 닫기가 새 창의 뒤로 가기를 소비하지 않는다', async () => {
  const { view, back, here } = browser();
  let closed = 0;
  const open = () => closeOnBack(view, () => { closed++; return false; });
  open()();
  const stop = open();
  await setImmediate();
  assert.deepEqual([closed, here()], [0, 2], 'reopened comparison stays open with one back entry');
  await back();
  assert.deepEqual([closed, here()], [1, 1]);
  stop();
  await back();
  assert.equal(here(), 0);
});

test('즉시 다시 연 창까지 닫으면 대기 중인 기록이 남지 않는다', async () => {
  const { view, back, here } = browser();
  const open = () => closeOnBack(view, () => assert.fail('이미 닫혔다'));
  open()();
  open()();
  await setImmediate();
  assert.equal(here(), 1);
  await back();
  assert.equal(here(), 0);
});

test('앞으로 가기로 돌아온 자리에서 열어도 뒤로 한 번에 닫힌다', async () => {
  const { view, back, here } = browser();
  let closed = 0;
  const open = () => closeOnBack(view, () => { closed++; return false; });
  const stop = open();
  await back();
  stop();
  await view.history.go(1);
  const stopAgain = open();
  await back();
  assert.deepEqual([closed, here()], [2, 1]);
  stopAgain();
});

test('다른 화면으로 옮긴 뒤에 정리해도 그 화면에 남는다', async () => {
  const { view, page } = browser();
  const stop = closeOnBack(view, () => false);
  view.history.pushState({ idx: 2, page: 'detail' });
  stop();
  await setImmediate(); await setImmediate();
  assert.equal(page(), 'detail');
});

test('저장하지 않은 내용이 있어도 뜬 것을 닫을 때는 나갈지 묻지 않는다', async () => {
  const { view, back, page } = browser();
  watchHistory(view);
  const calm = warnBeforeLeave(view);
  let open = true;
  const stop = closeOnBack(view, () => { open = false; return false; });
  await back();
  assert.deepEqual([open, page()], [false, 'editor']);
  stop();
  calm();
});
