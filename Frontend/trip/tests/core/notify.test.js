// 앱 알림 보관함(src/lib/notify.js)과 화면(src/components/Feedback.jsx)의 동작을 확인합니다. 시간은 가짜 시계로 흐릅니다.
import { beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers';
import { readdirSync, readFileSync } from 'node:fs';
import * as store from '../../src/lib/notify.js';
import { createStage, openEditor, searched } from './editorHarness.js';
import { openScreen } from './screenHarness.js';

const { carryNotices, dismiss, getNotices, hold, notify, restoreNotices, subscribe } = store;
const texts = () => getNotices().map((notice) => notice.message);
const later = (ms) => mock.timers.tick(ms);
let stop = () => {};

beforeEach(() => {
  stop();
  for (const { id } of getNotices()) dismiss(id);
  for (const reason of ['hover', 'focus', 'hidden']) hold(reason, false);
  mock.timers.reset();
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  stop = subscribe(() => {});
});

test('알림은 부른 코드를 막지 않고, 오류는 다른 알림보다 오래 남았다가 스스로 사라진다', () => {
  assert.equal(notify('저장됨', 'success'), undefined);
  notify('저장 실패', 'error');
  notify('모르는 종류', '"><b>');
  assert.deepEqual(getNotices().map((n) => n.tone), ['success', 'error', 'info']);
  later(6_000);
  assert.deepEqual(texts(), ['저장 실패']);
  later(3_000);
  assert.deepEqual(texts(), ['저장 실패']);
  later(3_000);
  assert.deepEqual(texts(), []);
});

test('긴 오류는 읽을 시간을 더 준다', () => {
  notify('짧음', 'error');
  notify('가'.repeat(100), 'error');
  later(15_000);
  assert.deepEqual(texts(), ['가'.repeat(100)]);
});

test('같은 알림은 쌓지 않고 다시 알리며 시간을 새로 잰다', () => {
  notify('같은 말', 'warning');
  const [first] = getNotices();
  later(5_000);
  notify('같은 말', 'warning');
  const [again] = getNotices();
  assert.equal(getNotices().length, 1);
  assert.equal(again.id, first.id);
  assert.notEqual(again.count, first.count);
  later(5_000);
  assert.deepEqual(texts(), ['같은 말']);
});

test('한 번에 세 개까지만 두고, 밀어낼 때는 오류를 먼저 남긴다', () => {
  notify('오류 1', 'error');
  notify('안내 1');
  notify('안내 2');
  notify('안내 3');
  assert.deepEqual(texts(), ['오류 1', '안내 2', '안내 3']);
  for (const n of [2, 3, 4]) notify(`오류 ${n}`, 'error');
  assert.deepEqual(texts(), ['오류 2', '오류 3', '오류 4']);
  notify('저장됨', 'success');
  assert.deepEqual(texts(), ['오류 3', '오류 4', '저장됨']);
});

test('빈 알림은 무시하고 지나치게 긴 서버 문구는 자른다', () => {
  notify('  ');
  notify(undefined, 'error');
  assert.deepEqual(texts(), []);
  notify('가'.repeat(5_000), 'error');
  assert.equal(getNotices()[0].message.length, 300);
});

test('멈춘 동안에는 사라지지 않고, 모든 이유가 풀리면 남은 시간만큼 더 보인다', () => {
  notify('안내'); // 4,200ms
  later(3_000);
  hold('hover', true);
  hold('focus', true);
  later(60_000);
  hold('hover', false);
  later(60_000);
  assert.deepEqual(texts(), ['안내']);
  hold('focus', false);
  later(1_000);
  assert.deepEqual(texts(), ['안내']);
  later(300);
  assert.deepEqual(texts(), []);
});

test('알림 화면이 아직 없으면 시간을 재지 않고 기다린다', () => {
  stop();
  notify('먼저 온 알림');
  later(60_000);
  assert.deepEqual(texts(), ['먼저 온 알림']);
  stop = subscribe(() => {});
  later(10_000);
  assert.deepEqual(texts(), []);
});

function fakeStorage() {
  const store = new Map();
  return { store, getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value), removeItem: (key) => store.delete(key) };
}

test('페이지를 통째로 옮길 때는 표시해 둔 알림만 한 번 이어 보여 준다', () => {
  const storage = fakeStorage();
  notify('개인 장소 이름을 추가했습니다', 'success');
  notify('삭제되었습니다.', 'success', { carry: true });
  assert.equal(storage.store.size, 0);
  carryNotices(storage);
  assert.doesNotMatch([...storage.store.values()].join(), /개인 장소/);
  for (const { id } of getNotices()) dismiss(id);

  restoreNotices(storage);
  assert.deepEqual(getNotices().map(({ message, tone }) => [message, tone]), [['삭제되었습니다.', 'success']]);
  assert.equal(storage.store.size, 0);
  dismiss(getNotices()[0].id);
  restoreNotices(storage);
  assert.deepEqual(texts(), []);
});

test('오래되거나 깨졌거나 막힌 저장소는 조용히 넘어간다', () => {
  const storage = fakeStorage();
  notify('삭제되었습니다.', 'success', { carry: true });
  carryNotices(storage);
  dismiss(getNotices()[0].id);
  later(60_000);
  restoreNotices(storage);
  assert.deepEqual([texts(), storage.store.size], [[], 0]);
  for (const value of ['{', 'null', '{"at":1}', `{"at":${Date.now()},"notices":[null,3]}`]) {
    const broken = { ...fakeStorage(), getItem: () => value };
    assert.doesNotThrow(() => restoreNotices(broken));
  }
  const denied = () => { throw new Error('차단'); };
  notify('다시', 'info', { carry: true });
  assert.doesNotThrow(() => carryNotices({ setItem: denied }));
  assert.doesNotThrow(() => restoreNotices({ getItem: denied, removeItem: denied }));
  assert.deepEqual(texts(), ['다시']);
});

/** 알림 화면을 엽니다. fire는 document나 window에 온 이벤트를 흉내 냅니다. */
async function openFeedback() {
  stop();
  const listeners = [];
  const target = {
    addEventListener: (type, run) => listeners.push({ type, run }),
    removeEventListener: (type, run) => listeners.splice(listeners.findIndex((item) => item.type === type && item.run === run), 1),
  };
  const ui = await openScreen('components/Feedback.jsx', { modules: { notify: store }, document: { ...target, body: {}, hidden: false }, window: { ...target, sessionStorage: fakeStorage() } });
  stop = ui.close;
  const fire = (type, event = {}) => { for (const { run } of listeners.filter((item) => item.type === type)) run(event); ui.refresh(); };
  return { ui, page: ui.page, fire, listeners, box: () => ui.find('rp-notices')[0] };
}

test('알림 영역은 비어 있어도 있고, 문구를 글자로만 넣으며 닫을 수 있다', async () => {
  const { ui, box } = await openFeedback();
  assert.equal(box().props['aria-live'], 'polite');
  assert.equal(ui.find('rp-notice').length, 0);

  const attack = '<img src=x onerror=alert(1)>';
  notify(attack, 'error');
  notify('저장됨', 'success');
  ui.refresh();
  assert.deepEqual(ui.find('rp-notice').map((node) => node.props['data-tone']), ['error', 'success']);
  assert.deepEqual(ui.find('rp-notice-text').map((node) => [node.props.role, node.props.children]), [['alert', attack], [undefined, '저장됨']]);
  assert.equal(ui.find('img').length, 0);
  assert.ok(ui.nodes.every((node) => !('dangerouslySetInnerHTML' in node.props)));
  assert.equal(ui.find('rp-notice-icon').length, 2);
  const [close] = ui.find('rp-notice-close');
  assert.deepEqual([close.type, close.props.type], ['button', 'button']);
  assert.match(close.props['aria-label'], /닫기/);
  await ui.press(close);
  assert.deepEqual(texts(), ['저장됨']);
});

test('마우스나 초점이 알림에 있거나 탭이 가려지면 멈추고, 벗어나면 다시 센다', async () => {
  const { ui, page, fire, box } = await openFeedback();
  const inside = { contains: () => true };
  const outside = { contains: () => false };
  const cases = [
    [() => box().props.onPointerOver(), () => box().props.onPointerLeave()],
    [() => box().props.onFocus({ currentTarget: outside, relatedTarget: null }), () => box().props.onBlur({ currentTarget: outside, relatedTarget: null })],
    [() => { page.hidden = true; fire('visibilitychange'); }, () => { page.hidden = false; fire('visibilitychange'); }],
  ];
  for (const [enter, leave] of cases) {
    notify('안내');
    ui.refresh();
    enter();
    later(60_000);
    assert.deepEqual(texts(), ['안내']);
    leave();
    later(10_000);
    assert.deepEqual(texts(), []);
  }
  notify('안내');
  ui.refresh();
  box().props.onFocus({ currentTarget: outside, relatedTarget: null });
  box().props.onBlur({ currentTarget: inside, relatedTarget: {} }); // 알림 안에서 초점만 옮김
  later(60_000);
  assert.deepEqual(texts(), ['안내']);
});

test('멈춘 알림을 닫아도 남은 알림이 영영 멈추지 않는다', async () => {
  const { ui, box } = await openFeedback();
  notify('첫째');
  notify('둘째');
  ui.refresh();
  box().props.onPointerOver();
  box().props.onFocus({ currentTarget: { contains: () => false }, relatedTarget: null });
  await ui.press(ui.find('rp-notice-close')[0]); // 지워진 단추에서는 leave와 blur가 오지 않는다
  later(10_000);
  assert.deepEqual(texts(), []);
});

test('알림 화면을 닫으면 걸어 둔 이벤트가 남지 않는다', async () => {
  const { ui, listeners } = await openFeedback();
  assert.ok(listeners.length > 0);
  ui.close();
  stop = () => {};
  assert.equal(listeners.length, 0);
});

test('저장에 성공하면 완료, 실패하면 오류로 알린다', async () => {
  let fail = true;
  const ui = await openEditor({ api: { post: () => { if (fail) throw new Error('합성 실패'); return 91; } } });
  await ui.act(() => ui.chooseDay('day1'));
  await ui.act(() => ui.add(searched(1)));
  await ui.act(() => ui.save());
  fail = false;
  await ui.act(() => ui.save());
  assert.deepEqual(ui.log.notices.map((notice) => notice.tone), ['error', 'success']);
  assert.deepEqual(ui.log.navigate, ['/mapdetail/hash-91']);
});

test('일정을 지우면 새로고침 뒤에도 보일 알림을 남기고 나서 새로고침한다', async () => {
  for (const [remove, expected] of [
    [() => 1, { text: '삭제되었습니다.', tone: 'success', carry: true }],
    [() => { throw new Error('합성 실패'); }, { text: '삭제 실패', tone: 'error', carry: true }],
  ]) {
    const order = [];
    const window = { confirm: () => true, location: { reload: () => order.push('reload') } };
    const { hooks, fakes, log } = await createStage({ params: {}, window, api: { delete: remove } });
    const open = hooks.instance();
    hooks.flush(() => open(fakes.useRouteLogic.default)).handleDeleteRoute(55);
    await new Promise(setImmediate);
    assert.deepEqual(log.notices, [expected]);
    assert.deepEqual(order, expected.tone === 'success' ? ['reload'] : []);
  }
});

test('지역을 두 곳 고른 뒤 더 고르면 한 번 알리고 선택은 그대로 둔다', async () => {
  const ui = await openScreen('pages/survey/SurveyTwoPage.jsx', { nested: { useSurveyGuard: 'pages/survey/useSurveyGuard.jsx' } });
  const active = () => ui.find('active').map((node) => node.props.children);
  const tags = () => ui.find('survey4-tag');
  for (const i of [0, 1, 2]) await ui.press(tags()[i]);
  assert.equal(active().length, 2);
  assert.deepEqual(ui.log.notices, [{ text: '최대 2개 까지만 선택 가능해요', tone: 'warning' }]);
  await ui.press(tags()[0]);
  await ui.press(tags()[2]);
  assert.equal(active().length, 2);
  assert.equal(ui.log.notices.length, 1);
});

test('소스에 브라우저 알림창을 띄우는 코드가 없다', () => {
  const root = new URL('../../src/', import.meta.url);
  const found = readdirSync(root, { recursive: true }).map((file) => file.replaceAll('\\', '/'))
    .filter((file) => /\.(jsx?|tsx?)$/.test(file) && !/\.test\./.test(file))
    .filter((file) => /(?<![\w'"-])alert\s*(\(|[,;)])/.test(readFileSync(new URL(file, root), 'utf8')));
  assert.deepEqual(found, []);
});
