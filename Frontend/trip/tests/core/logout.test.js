// 로그아웃은 서버의 로그인을 끝내 달라고 요청한 뒤, 서버의 답과 관계없이 이 브라우저의 로그인을 지웁니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const LOGOUT = '/sts/api/v1/auth/logout';
const source = readFileSync(new URL('../../src/pages/Login/AuthContext.jsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const body = source.slice(source.indexOf('const logout ='), source.indexOf('return (', source.indexOf('const logout =')));

/** 로그인된 화면에서 로그아웃을 누릅니다. respond는 서버의 답입니다. */
function pressLogout(respond, session = { access_token: 'fixture', refresh_token: 'fixture-refresh', user: '{"memberId":7}' }) {
  const store = new Map(Object.entries(session));
  const page = { store, sent: [], logs: [], location: { href: '/map' }, user: 7, active: true };
  const log = (...args) => page.logs.push(args);
  page.done = vm.runInNewContext(`${body}\nlogout()`, {
    console: { log, warn: log, error: log }, window: { location: page.location },
    localStorage: { getItem: (key) => store.get(key) ?? null, removeItem: (key) => store.delete(key) },
    dropAllDrafts: () => { page.draftsDropped = true; },
    setUser: (user) => { page.user = user; }, setIsLoggedIn: (active) => { page.active = active; },
    // 실제 제한 시간을 기다리지 않도록 짧게 줄이고, 정한 값만 기록합니다.
    AbortSignal: { timeout: (ms) => {
      page.limit = ms;
      const stop = new AbortController();
      setTimeout(() => stop.abort(new DOMException('합성 시간 초과', 'TimeoutError')), 20);
      return stop.signal;
    } },
    fetch: (url, options) => {
      page.sent.push({ url, method: options.method, token: options.headers.Authorization, stored: store.size });
      return respond(options);
    },
  });
  return page;
}

function assertLoggedOut(page) {
  assert.equal(page.store.size, 0);
  assert.equal(page.draftsDropped, true, '저장하지 않은 일정도 지운다');
  assert.equal(page.user, null);
  assert.equal(page.active, false);
  assert.equal(page.location.href, '/');
  assert.equal(JSON.stringify(page.logs).includes('fixture'), false);
}

test('저장소를 지우기 전에 접근 토큰으로 서버 로그아웃을 한 번 부른다', async () => {
  const page = pressLogout(async () => new Response(null, { status: 200 }));
  await page.done;
  assert.deepEqual(page.sent, [{ url: LOGOUT, method: 'POST', token: 'Bearer fixture', stored: 3 }]);
  assertLoggedOut(page);
});

for (const [name, respond] of [
  ['500으로 답해도', async () => new Response(null, { status: 500 })],
  ['연결되지 않아도', () => Promise.reject(new TypeError('합성 연결 실패'))],
  ['답하지 않아도', ({ signal }) => new Promise((resolve, reject) => { signal.addEventListener('abort', () => reject(signal.reason)); })],
]) {
  test(`서버가 ${name} 로그아웃은 끝난다`, { timeout: 2000 }, async () => {
    const page = pressLogout(respond);
    assert.equal(page.store.size, 0, '답을 기다리는 동안 토큰이 남아 있다');
    await page.done;
    assertLoggedOut(page);
    assert.ok(page.limit > 0 && page.limit <= 5000);
  });
}

test('답을 기다리는 동안 다른 탭에서 다시 로그인하면 새 로그인을 지우지 않는다', async () => {
  let answer;
  const page = pressLogout(() => new Promise((resolve) => { answer = resolve; }));
  page.store.set('access_token', 'next').set('refresh_token', 'next-refresh');
  answer(new Response(null, { status: 200 }));
  await page.done;
  assert.deepEqual([...page.store.keys()], ['access_token', 'refresh_token']);
});

test('접근 토큰이 없으면 서버를 부르지 않고 저장소만 지운다', async () => {
  const page = pressLogout(() => assert.fail('요청하면 안 된다'), { user: '{"memberId":7}' });
  await page.done;
  assertLoggedOut(page);
});

test('새 탭에서 로그인하면 비로그인이던 탭도 로그인되고, 이미 로그인한 탭의 계정은 바꾸지 않는다', () => {
  const effect = source.slice(source.indexOf('  useEffect(() => {\n    const adopt'), source.indexOf('  // 성공 여부를 돌려준다'));
  for (const [before, after] of [[null, 9], [{ memberId: 7 }, 7]]) {
    const tab = { user: before, active: Boolean(before) };
    vm.runInNewContext(effect, {
      useEffect: (run) => run(), localStorage: { getItem: () => '{"memberId":9}' },
      window: { addEventListener: (type, run) => { tab[type] = run; }, removeEventListener() {} },
      setUser: (next) => { tab.user = next(tab.user); }, setIsLoggedIn: (active) => { tab.active = active; },
    });
    tab.storage({ key: 'access_token', newValue: null });
    assert.equal(tab.active, Boolean(before)); // 다른 탭의 로그아웃은 여기서 다루지 않는다
    tab.storage({ key: 'access_token', newValue: 'fixture' });
    assert.deepEqual([tab.user.memberId, tab.active], [after, true]);
  }
});
