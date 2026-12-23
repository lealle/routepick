// 토큰이 만료돼도 저장은 한 번만 되고, 갱신할 수 없으면 실패를 알리고 편집 내용과 세션 경계를 지켜야 합니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inspect } from 'node:util';
import { assertSameAccount } from '../../src/lib/authSession.js';
import { registerDemoPlaces, searchDemoPlaces } from '../../src/lib/demoPlaces.js';
import { DRAFT, jwt, openTab } from './authHarness.js';

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };
// 반환값과 별개로 요청이 모두 끝난 뒤의 상태를 봅니다.
const finish = async (saving) => { const ok = await saving; await tick(); return ok; };
const SAVED = /저장되었습니다|수정되었습니다/;

for (const [name, save, request] of [
  ['저장', (tab) => tab.route.handleCreateRoute(DRAFT), 'POST /sts/api/route'],
  ['수정', (tab) => tab.route.handleUpdateRoute('hash-55', DRAFT), 'PUT /sts/api/route/hash-55'],
]) {
  test(`만료된 토큰으로 ${name}하면 한 번 갱신하고 한 번만 반영한 뒤 true로 끝난다`, async () => {
    const tab = openTab();
    const ok = await finish(save(tab));
    assert.equal(tab.refreshes, 1);
    assert.deepEqual(tab.sent, [request, request]);
    assert.equal(tab.saved.length, 1);
    assert.equal(tab.saved[0].places[0][0].placeId, 'test-place-01');
    assert.match(tab.alerts.join(), SAVED);
    assert.equal(tab.navigate.length, 1);
    assert.equal(ok, true);
  });

  test(`${name}의 Promise는 갱신과 재시도가 끝날 때까지 기다린다`, async () => {
    const tab = openTab();
    const gate = deferred();
    tab.refresh = async () => { await gate.promise; return tab.issue(); };
    let settled = false;
    const saving = Promise.resolve(save(tab)).then((ok) => { settled = true; return ok; });
    await tick();
    assert.equal(settled, false);
    gate.resolve();
    assert.equal(await saving, true);
  });

  test(`${name} 권한이 거부되면 갱신·재시도 없이 false로 끝나고 토큰을 기록하지 않는다`, async () => {
    const tab = openTab({ access: jwt(3600) });
    tab.deny = 403;
    const access = tab.store.get('access_token');
    const ok = await finish(save(tab));
    assert.equal(tab.refreshes, 0);
    assert.deepEqual(tab.sent, [request]);
    assert.equal(tab.store.get('access_token'), access);
    assert.equal(tab.location.href, '/map');
    assert.equal(tab.alerts.length, 1);
    assert.doesNotMatch(tab.alerts[0], SAVED);
    assert.equal(inspect(tab.logs, { depth: 9 }).includes(access), false);
    assert.equal(ok, false);
  });
}

test('동시에 만료된 저장·AI·공용 요청은 갱신 한 번을 함께 쓴다', async () => {
  const tab = openTab();
  tab.refresh = async () => { await tick(); return tab.issue(); };
  await Promise.all([
    finish(tab.route.handleUpdateRoute('hash-55', DRAFT)), tab.aiClient.optimize({}), tab.aiClient.nearby({}),
    tab.api.get('/sts/api/user/me'), tab.api.get('/sts/api/user/me'),
  ]);
  assert.equal(tab.refreshes, 1);
  assert.equal(tab.sent.length, 10);
  assert.equal(tab.saved.length, 1);
});

// 401은 만료이므로 한 번 갱신하고, 403은 권한 부족이므로 토큰이 만료돼 보여도 갱신하지 않습니다.
for (const [status, refreshes, sent] of [[401, 2, 4], [403, 0, 2]]) {
  test(`계속 ${status}로 거절되면 요청마다 갱신 ${refreshes / 2}번에서 멈춘다`, async () => {
    const tab = openTab();
    tab.deny = status;
    await finish(tab.route.handleCreateRoute(DRAFT));
    await assert.rejects(tab.aiClient.optimize({}), { status });
    assert.equal(tab.refreshes, refreshes);
    assert.equal(tab.sent.length, sent);
  });
}

test('만료 전에 취소된 토큰도 서버가 401로 알려 주면 갱신한다', async () => {
  const tab = openTab({ access: jwt(3600) });
  tab.deny = 401;
  tab.refresh = () => { tab.deny = undefined; return tab.issue(); };
  await finish(tab.route.handleCreateRoute(DRAFT));
  assert.equal(tab.saved.length, 1);
});

for (const [name, refused] of [
  ['400', () => Response.json({ code: 'RUNTIME_EXCEPTION' }, { status: 400 })],
  ['본문 없는 200', () => new Response('')],
]) {
  test(`갱신이 ${name}으로 거절되면 화면을 떠나지 않고 알리며, 재로그인 뒤 같은 초안을 한 번 저장한다`, async () => {
    const tab = openTab();
    tab.refresh = refused;
    await finish(tab.route.handleCreateRoute(DRAFT));
    assert.match(tab.alerts.join(), /다시 로그인/);
    assert.equal(tab.location.href, '/map');
    assert.deepEqual([tab.navigate, tab.saved, [...tab.store]], [[], [], []]);

    tab.login(jwt(3600)); // 다른 탭에서 같은 계정으로 다시 로그인
    await finish(tab.route.handleCreateRoute(DRAFT));
    assert.equal(tab.saved.length, 1);
  });
}

for (const [name, refresh] of [
  ['503', () => new Response(null, { status: 503 })],
  ['연결 실패', () => Promise.reject(new TypeError('합성 연결 실패'))],
]) {
  test(`갱신이 ${name}이면 로그인 정보를 지우지 않고 다음 시도에서 이어 간다`, async () => {
    const tab = openTab();
    tab.refresh = refresh;
    await finish(tab.route.handleCreateRoute(DRAFT));
    assert.equal(tab.location.href, '/map');
    assert.equal(tab.store.size, 3);
    tab.refresh = tab.issue;
    await finish(tab.route.handleCreateRoute(DRAFT));
    assert.equal(tab.saved.length, 1);
  });
}

for (const [name, leave] of [
  ['로그아웃하면', (tab) => tab.store.clear()],
  ['다른 계정으로 로그인하면', (tab) => tab.login(jwt(3600), 8)],
]) {
  test(`갱신을 기다리는 동안 ${name} 늦은 응답이 세션을 바꾸거나 초안을 보내지 않는다`, async () => {
    const tab = openTab();
    const gate = deferred();
    tab.refresh = async () => { await gate.promise; return tab.issue(); };
    const saving = tab.route.handleCreateRoute(DRAFT);
    await tick();
    leave(tab);
    const after = [...tab.store];
    gate.resolve();
    await finish(saving);
    assert.deepEqual([...tab.store], after);
    assert.equal(tab.sent.length, 1);
    assert.equal(tab.saved.length, 0);
  });
}

test('다른 탭에서 다른 계정으로 로그인했으면 이 탭의 초안을 보내지 않는다', async () => {
  const tab = openTab();
  tab.login(jwt(3600), 8);
  await finish(tab.route.handleCreateRoute(DRAFT));
  await finish(tab.route.handleUpdateRoute('hash-55', DRAFT));
  assert.deepEqual(tab.sent, []);
  assert.match(tab.alerts[0], /다른 계정/);
});

test('AI 생성은 만료 시 다시 등록하고, 폴링 중 만료되면 등록을 반복하지 않는다', async () => {
  const tab = openTab();
  tab.ai = (url) => {
    if (!url.endsWith('/j1')) { tab.valid.clear(); tab.store.set('access_token', jwt(-60)); }
    return url.endsWith('/j1') ? { status: 'DONE', result: { ok: 1 } } : { jobId: 'j1', status: 'PENDING' };
  };
  assert.deepEqual(await tab.aiClient.generate({}), { ok: 1 });
  const [submit, poll] = ['POST /sts/api/ai/generations', 'GET /sts/api/ai/generations/j1'];
  assert.deepEqual(tab.sent, [submit, submit, poll, poll]);
  assert.equal(tab.refreshes, 2);
});

test('로그인 요청은 만료된 토큰이 남아 있어도 갱신하지 않는다', async () => {
  const tab = openTab();
  tab.deny = 403;
  await assert.rejects(tab.api.post('/sts/api/v1/auth/authenticate', {}));
  assert.equal(tab.refreshes, 0);
  assert.equal(tab.sent.length, 1);
});

const DETAIL = { title: '합성', startDate: '2026-12-01', endDate: '2026-12-02', places: [[], []] };
test('상세 조회는 현재 요청이 성공한 때만 true이고 실패·불완전 응답은 false다', async () => {
  const tab = openTab();
  const get = tab.route.handleGetRouteDetail;
  tab.detail = () => DETAIL;
  assert.equal(await get('hash-55'), true);
  tab.detail = () => ({ ...DETAIL, places: null });
  assert.equal(await get('hash-55'), false);
  tab.detail = () => { throw new TypeError('합성 연결 실패'); };
  assert.equal(await get('hash-55'), false);
  assert.equal(await get(undefined), false);
  assert.equal(tab.state.filter((value) => value === DETAIL.title).length, 1);
});

for (const next of ['hash-55', 'hash-56']) {
  test(`hash-55 조회가 끝나기 전에 ${next}를 다시 조회하면 늦은 첫 응답은 false이고 반영하지 않는다`, async () => {
    const tab = openTab();
    const answers = [deferred(), deferred()];
    let count = 0;
    tab.detail = () => answers[count++].promise;
    const first = tab.route.handleGetRouteDetail('hash-55');
    await tick();
    const second = tab.route.handleGetRouteDetail(next);
    await tick();
    answers[1].resolve(DETAIL);
    assert.equal(await second, true);
    const applied = tab.state.length;
    answers[0].resolve({ ...DETAIL, title: '늦은 응답' });
    assert.equal(await first, false);
    assert.equal(tab.state.length, applied);
  });
}

test('저장할 수 없는 입력은 요청 없이 false로 끝난다', async () => {
  const tab = openTab();
  assert.equal(await tab.route.handleCreateRoute(), false);
  assert.equal(await tab.route.handleUpdateRoute('hash-55', { ...DRAFT, schedule: [[{ id: 3, name: '번호만' }]] }), false);
  assert.deepEqual(tab.sent, []);
});

for (const status of [200, 401, 403]) {
  test(`예제 장소 등록 응답(${status})을 기다리는 동안 다른 계정으로 바뀌면 새 토큰으로는 아무것도 보내지 않는다`, async () => {
    const tab = openTab({ access: jwt(3600) });
    const [old, used] = [`Bearer ${tab.store.get('access_token')}`, []];
    globalThis.fetch = async (url, { headers, body } = {}) => {
      used.push(new Headers(headers).get('Authorization'));
      tab.login(jwt(3600), 8);
      return status === 200 ? Response.json({ googlePlaceId: JSON.parse(body).googlePlaceId }) : new Response(null, { status });
    };
    await assert.rejects(registerDemoPlaces(tab.api, searchDemoPlaces('서울'), new Set(), () => assertSameAccount(7)),
      status === 403 ? /HTTP 403/ : /로그인/); // 403은 갱신하지 않으므로 서버 응답 그대로 멈춘다
    assert.deepEqual(used, [old]);
  });
}

test('저장과 수정은 보내는 일정 내용을 콘솔에 남기지 않는다', async () => {
  const tab = openTab();
  await tab.route.handleCreateRoute(DRAFT);
  await tab.route.handleUpdateRoute('hash-55', DRAFT);
  assert.equal(tab.saved.length, 2);
  assert.doesNotMatch(JSON.stringify(tab.logs), /합성 일정|test-place-01/);
});
