// 내 일정 화면은 불러오는 중, 일정 없음, 실패를 구분하고 실제 일정만 카드로 보여 줍니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AuthError } from '../../src/lib/authSession.js';
import { httpError, lostConnection, openScreen } from './screenHarness.js';

const PATH = 'pages/History/HistoryComponent.jsx';
const route = (n) => ({ routeId: n, title: `합성 일정 ${n}`, startDate: '2026-12-01', endDate: '2026-12-03', mainPlaceGoogleId: `test-place-0${n}` });
const open = (get, options) => openScreen(PATH, { ...options, api: { get, delete: () => null } });
const titles = (ui) => ui.find('history-date-title').map((node) => node.props.children);
const hearts = (ui) => ui.nodes.filter(({ type }) => type === 'heart-on' || type === 'heart-off').map(({ type }) => type);
const heartButtons = (ui) => ui.find((node) => node.props.onClick && /^heart-/.test(node.props.children?.type));
const button = (ui, label) => ui.find((node) => node.type === 'button' && node.props.children === label)[0];
const noCard = (ui) => {
  for (const name of ['history-card', 'btn-detail', 'btn-share', 'trash']) assert.equal(ui.find(name).length, 0, name);
};

test('불러오는 동안에는 안내만 보이고 카드가 없다', async () => {
  const ui = await open(() => new Promise(() => {}));
  await ui.settle();
  noCard(ui);
  assert.match(ui.text, /불러오는 중/);
  assert.doesNotMatch(ui.text, /아직|못했습니다/);
});

test('일정이 없으면 없다고 알리고, 새 일정 만들기는 그대로 쓸 수 있다', async () => {
  const ui = await open(() => []);
  await ui.settle();
  noCard(ui);
  assert.match(ui.text, /아직 저장한 일정이 없습니다/);
  assert.doesNotMatch(ui.text, /불러오는 중|못했습니다/);
  assert.equal(ui.find((node) => node.props.role === 'alert').length, 0);
  await ui.press(ui.find('history-card2')[0]);
  assert.match(ui.text, /새로운 일정 생성/);
});

for (const [name, error, message, retry] of [
  ['로그인 끊김(401)', () => httpError(401, ''), /로그인/, false],
  ['로그인 갱신 거절', () => new AuthError('AUTH_REQUIRED'), /로그인/, false],
  ['권한 없음(403)', () => httpError(403, ''), /권한/, false],
  ['없는 주소(404)', () => httpError(404), /찾을 수 없/, false],
  ['연결 끊김', () => lostConnection(), /연결/, true],
  ['개발 서버 프록시가 API에 연결하지 못함(본문 없는 500)', () => httpError(500, ''), /연결/, true],
  ['서버 오류(500)', () => httpError(500), /서버/, true],
  ['갱신 서버 중단', () => new AuthError('AUTH_UNAVAILABLE'), /잠시/, true],
]) {
  test(`목록 조회 실패를 빈 목록과 구분한다: ${name}`, async () => {
    let respond = () => { throw error(); };
    const ui = await open(() => respond());
    await ui.settle();
    noCard(ui);
    const [alert] = ui.find((node) => node.props.role === 'alert');
    assert.ok(alert, '실패 안내가 있어야 한다');
    assert.match(ui.text, message);
    assert.doesNotMatch(ui.text, /불러오는 중|아직 저장한/);
    assert.equal(Boolean(button(ui, '다시 시도')), retry);
    if (!retry) return;
    respond = () => [route(1)];
    await ui.press(button(ui, '다시 시도'));
    assert.deepEqual(titles(ui), ['합성 일정 1']);
    assert.equal(ui.find((node) => node.props.role === 'alert').length, 0);
  });
}

test('실패 원인마다 안내가 다르다', async () => {
  const seen = new Set();
  for (const error of [httpError(401, ''), httpError(403, ''), httpError(404), lostConnection(), httpError(500)]) {
    const ui = await open(() => { throw error; });
    await ui.settle();
    seen.add(ui.text);
  }
  assert.equal(seen.size, 5);
});

test('목록이 아닌 응답은 빈 목록이 아니라 실패다', async () => {
  const ui = await open(() => '<!doctype html>');
  await ui.settle();
  noCard(ui);
  assert.doesNotMatch(ui.text, /아직 저장한/);
  assert.equal(ui.find((node) => node.props.role === 'alert').length, 1);
});

test('로그인하지 않았으면 요청을 보내지 않고 로그인을 안내한다', async () => {
  const urls = [];
  const ui = await open((url) => { urls.push(url); return []; }, { user: null });
  await ui.settle();
  assert.deepEqual(urls, []);
  noCard(ui);
  assert.ok(ui.find((node) => node.props.to === '/login').length > 0);
});

test('실제 일정만 순서대로 그리고, 요청은 한 번이며 상세로 이동한다', async () => {
  const urls = [];
  const ui = await open((url) => { urls.push(url); return [route(3), route(1), route(2)]; });
  await ui.settle();
  assert.deepEqual(urls, ['/member/hash-7']);
  assert.deepEqual(titles(ui), ['합성 일정 3', '합성 일정 1', '합성 일정 2']);
  assert.match(ui.text, /2026-12-01 ~ 2026-12-03/);
  await ui.press(ui.find('btn-detail')[1]);
  assert.deepEqual(ui.log.navigate, ['/mapdetail/hash-1']);
});

test('다시 조회하는 동안 기존 카드를 유지하고, 늦게 온 이전 응답은 버린다', async () => {
  const waiting = [];
  const ui = await open(() => new Promise((resolve) => { waiting.push(resolve); }));
  waiting[0]([route(1), route(2)]);
  await ui.settle();
  await ui.press(ui.find('trash')[0]); // 삭제하면 목록을 다시 조회한다
  assert.equal(waiting.length, 2);
  assert.deepEqual(titles(ui), ['합성 일정 1', '합성 일정 2']);
  assert.doesNotMatch(ui.text, /불러오는 중/);
  await ui.press(ui.find('trash')[0]);
  waiting[2]([route(2)]);
  await ui.settle();
  waiting[1]([route(1), route(2)]);
  await ui.settle();
  assert.deepEqual(titles(ui), ['합성 일정 2']);
});

test('공유하기는 공개로 바꾼 일정의 링크를 보여 준다', async () => {
  const patched = [];
  const ui = await openScreen(PATH, {
    api: { get: () => [route(1), route(2)], patch: (url, body) => { patched.push([url, body]); return { isPublic: true }; } },
    window: { location: { origin: 'http://localhost' } },
  });
  await ui.settle();
  await ui.press(ui.find('btn-share')[1]);
  assert.deepEqual(patched, [['/hash-2/visibility', { isPublic: true }]]);
  assert.equal(ui.find('input')[0].props.value, 'http://localhost/mapdetail/hash-2');
});

test('새 일정 창을 다시 열면 전에 고른 날짜가 남지 않는다', async () => {
  const dates = { startDate: '2026-12-10', endDate: '2026-12-12' };
  const ui = await open(() => []);
  await ui.settle();
  const choose = () => { ui.find('calendar')[0].props.onDateSelectComplete(dates); ui.refresh(); };
  const usable = () => button(ui, '확인하기').props.style.pointerEvents === 'auto';
  await ui.press(ui.find('history-card2')[0]);
  choose();
  assert.equal(usable(), true);
  await ui.press(button(ui, '취소하기'));
  await ui.press(ui.find('history-card2')[0]);
  assert.equal(usable(), false);
  await ui.press(button(ui, '확인하기'));
  assert.deepEqual(ui.log.navigate, []);
  choose();
  await ui.press(button(ui, '확인하기'));
  assert.deepEqual(ui.log.navigate, ['/map']);
  assert.deepEqual(ui.log.navigateOptions, [{ state: { schedule: dates } }]);
});

test('하트를 누르면 그 일정만 켜지고 다시 누르면 꺼진다', async () => {
  const ui = await open(() => [route(1), route(2), route(3)]);
  await ui.settle();
  await assert.doesNotReject(ui.press(heartButtons(ui)[0]));
  assert.equal(hearts(ui)[0], 'heart-on');
  await ui.press(heartButtons(ui)[2]);
  assert.deepEqual(hearts(ui), ['heart-on', 'heart-off', 'heart-on']);
  await ui.press(heartButtons(ui)[0]);
  assert.deepEqual(hearts(ui), ['heart-off', 'heart-off', 'heart-on']);
});

test('누르지 않은 일정의 하트는 꺼져 있다', async () => {
  const ui = await open(() => [route(1), route(2)]);
  await ui.settle();
  assert.deepEqual(hearts(ui), ['heart-off', 'heart-off']);
});
