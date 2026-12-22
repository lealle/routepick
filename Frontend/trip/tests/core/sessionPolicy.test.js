// 로그인이 끝났을 때 편집 화면은 초안을 지키고, 다른 화면은 로그인 화면으로 갑니다. 공개·비공개와 공유 규칙도 지킵니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inspect } from 'node:util';
import { AuthError } from '../../src/lib/authSession.js';
import { aiErrorMessage } from '../../src/lib/aiClient.js';
import { isEditing } from '../../src/pages/Login/authInterceptor.js';
import { openEditor } from './editorHarness.js';
import { DRAFT, jwt, openTab } from './authHarness.js';

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
const denied = (status) => () => new Response(null, { status });
const DETAIL = { title: '합성', startDate: '2026-12-01', endDate: '2026-12-02', places: [[], []] };

test('편집 화면이 열려 있는 동안만 편집 중으로 본다', async () => {
  assert.equal(isEditing(), false);
  const ui = await openEditor();
  assert.equal(isEditing(), true);
  ui.close();
  assert.equal(isEditing(), false);
});

test('목록 화면에서 갱신이 거절되면 토큰을 지우고 로그인 화면으로 간다', async () => {
  const tab = openTab({ editing: false });
  tab.detail = denied(401);
  tab.refresh = denied(400);
  tab.route.handleGetMyRoutes();
  await tick();
  assert.equal(tab.refreshes, 1);
  assert.equal(tab.location.href, '/login');
  assert.equal(tab.store.size, 0);
});

test('목록 화면에서 갱신 서버가 잠시 멈추면 로그아웃시키지 않는다', async () => {
  const tab = openTab({ editing: false });
  tab.detail = denied(401);
  tab.refresh = denied(503);
  tab.route.handleGetMyRoutes();
  await tick();
  assert.equal(tab.location.href, '/map');
  assert.equal(tab.store.size, 3);
});

test('이전 로그인의 늦은 401은 새 로그인을 지우지 않는다', async () => {
  const tab = openTab({ editing: false });
  tab.detail = async () => { tab.login(jwt(3600)); return new Response(null, { status: 401 }); };
  tab.route.handleGetMyRoutes();
  await tick();
  assert.equal(tab.store.size, 3);
  assert.equal(tab.location.href, '/map');
});

test('갱신 뒤 다시 보낸 요청이 거절되는 사이 다시 로그인했으면 새 로그인을 지우지 않는다', async () => {
  const tab = openTab({ editing: false });
  tab.detail = async () => {
    if (tab.sent.length === 2) tab.login(jwt(3600));
    return new Response(null, { status: 401 });
  };
  tab.route.handleGetMyRoutes();
  await tick();
  assert.equal(tab.sent.length, 2);
  assert.equal(tab.store.size, 3);
  assert.equal(tab.location.href, '/map');
});

for (const [name, setup, status, message] of [
  ['비로그인', (tab) => tab.store.clear(), 401, /비공개 일정입니다. 로그인/],
  ['다른 회원', () => {}, 403, /작성자만/],
]) {
  test(`${name}이 비공개 일정을 열면 이유를 한 번 알리고 화면을 옮기지 않는다`, async () => {
    const tab = openTab({ access: jwt(3600), editing: false });
    setup(tab);
    tab.detail = denied(status);
    assert.equal(await tab.route.handleGetRouteDetail('hash-55'), false);
    assert.equal(tab.alerts.length, 1);
    assert.match(tab.alerts[0], message);
    assert.equal(tab.refreshes, 0);
    assert.equal(tab.location.href, '/map');
  });
}

test('작성자는 토큰이 만료돼도 한 번 갱신해 자기 비공개 일정을 연다', async () => {
  const tab = openTab({ editing: false });
  tab.detail = (url, loggedIn) => (loggedIn ? DETAIL : new Response(null, { status: 401 }));
  assert.equal(await tab.route.handleGetRouteDetail('hash-55'), true);
  assert.equal(tab.refreshes, 1);
  assert.deepEqual(tab.alerts, []);
});

test('다른 일정으로 바꾼 뒤 늦게 온 비공개 거절은 알리지 않는다', async () => {
  const tab = openTab({ access: jwt(3600), editing: false });
  tab.detail = async (url) => {
    if (url.endsWith('hash-56')) return DETAIL;
    await tick();
    return new Response(null, { status: 403 });
  };
  const first = tab.route.handleGetRouteDetail('hash-55');
  assert.equal(await tab.route.handleGetRouteDetail('hash-56'), true);
  assert.equal(await first, false);
  assert.deepEqual(tab.alerts, []);
});

test('공유하기는 만료된 토큰을 한 번 갱신해 공개로 바꾼 뒤에만 true다', async () => {
  const tab = openTab({ editing: false });
  assert.equal(await tab.route.handleShareRoute('hash-55'), true);
  assert.equal(tab.refreshes, 1);
  assert.deepEqual(tab.shared, ['/sts/api/route/hash-55/visibility', { isPublic: true }]);
  assert.deepEqual(tab.alerts, []);
});

test('공개로 바꾸지 못하면 한 번 알리고 false이며 토큰을 기록하지 않는다', async () => {
  const tab = openTab({ access: jwt(3600), editing: false });
  tab.deny = 403;
  assert.equal(await tab.route.handleShareRoute('hash-55'), false);
  assert.equal(await tab.route.handleShareRoute(undefined), false);
  assert.equal(tab.alerts.length, 2);
  assert.equal(inspect(tab.logs, { depth: 9 }).includes(tab.store.get('access_token')), false);
});

test('AI 요청은 로그인이 끝나도 화면을 옮기지 않고 재로그인 방법을 알린다', async () => {
  const tab = openTab({ editing: false });
  tab.refresh = denied(400);
  const error = await tab.aiClient.optimize({}).catch((e) => e);
  assert.equal(error instanceof AuthError, true);
  assert.match(aiErrorMessage(error, '기본'), /다시 로그인/);
  assert.equal(aiErrorMessage({ status: 403 }, '기본'), '기본');
  assert.equal(tab.location.href, '/map');
});

test('편집 중 로그인이 끝나면 초안을 두고, 같은 계정으로 다시 로그인하면 새 비공개 일정을 한 번 저장한다', async () => {
  const tab = openTab();
  tab.refresh = denied(401);
  assert.equal(await tab.route.handleCreateRoute(DRAFT), false);
  assert.equal(tab.location.href, '/map');
  tab.login(jwt(3600));
  assert.equal(await tab.route.handleCreateRoute(DRAFT), true);
  assert.equal(tab.saved.length, 1);
  assert.equal('isPublic' in tab.saved[0], false);
});
