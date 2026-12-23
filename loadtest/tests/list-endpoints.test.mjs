import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { reply, runK6 } from './k6Harness.mjs';

const SCRIPT = process.env.K6_LIST_SCRIPT || fileURLToPath(new URL('../k6/list-endpoints.js', import.meta.url));
// 가짜 값. 일정 API는 해시(Long 변환기), 좋아요 API는 숫자(Integer)만 받는다.
const ENV = { TOKEN: 'fake-token', MEMBER_ID: 'hashMember', USER_ID: '12', ROUTE_ID: 'hashRoute' };
const LISTS = {
  routes: [{ routeId: 1 }, { routeId: 2 }],
  reviews: [{ reviewId: 1 }],
  likes: [{ likeId: 1 }, { likeId: 2 }, { likeId: 3 }],
};
const kindOf = (url) => (url.includes('/api/route/member/') ? 'routes' : url.includes('/api/review/') ? 'reviews' : 'likes');

const listServer = (override) => (request) => {
  const kind = kindOf(request.url);
  const custom = override?.(kind, request);
  if (custom) return custom;
  const accepted = { routes: '/api/route/member/hashMember', reviews: '/api/review/hashRoute/1', likes: '/api/v1/users/12/likes' };
  if (!request.url.endsWith(accepted[kind])) return reply(kind === 'routes' ? 403 : 400);
  return reply(200, LISTS[kind]);
};
const run = (override, env = ENV) => runK6(SCRIPT, { env, server: listServer(override), maxVus: 4 });

test('두 API에 각자 맞는 ID를 넘기면 모두 성공한다', () => {
  const result = run();
  assert.deepEqual(result.requests.filter((r) => r.status !== 200), []);
  assert.equal(result.passed, true);
  assert.deepEqual(new Set(result.requests.map((r) => kindOf(r.url))), new Set(['routes', 'reviews', 'likes']));
});

for (const kind of Object.keys(LISTS)) {
  test(`${kind}: 처음부터 빈 목록이면 실패한다`, () => {
    assert.equal(run((k) => (k === kind ? reply(200, []) : null)).passed, false);
  });
  test(`${kind}: 도중에 건수가 달라지면 실패한다`, () => {
    let seen = 0;
    assert.equal(run((k) => (k === kind && ++seen > 1 ? reply(200, []) : null)).passed, false);
  });
  test(`${kind}: 200이어도 목록이 아닌 본문이면 실패한다`, () => {
    for (const body of ['<html>', null, { success: false }, [{ unexpected: 1 }]]) {
      assert.equal(run((k) => (k === kind ? reply(200, body) : null)).passed, false, JSON.stringify(body));
    }
  });
  test(`${kind}: 느리면 실패한다`, () => {
    assert.equal(run((k) => (k === kind ? reply(200, LISTS[kind], { ms: 900 }) : null)).passed, false);
  });
}

test('틀린 ID는 어느 것이든 실패한다', () => {
  for (const wrong of [{ MEMBER_ID: '12' }, { USER_ID: '99' }, { USER_ID: 'hashMember' }, { ROUTE_ID: 'none' }]) {
    assert.equal(run(null, { ...ENV, ...wrong }).passed, false, Object.keys(wrong)[0]);
  }
});

test('빠른 실패 응답이 느린 정상 응답을 가리지 못한다', () => {
  let n = 0;
  const result = run((k, r) => (r.scenario === 'setup' ? null : ++n % 2 ? reply(500, null, { ms: 1 }) : null));
  assert.equal(result.passed, false);
  assert.ok(result.samples.filter((s) => s.name === 'list_ms').every((s) => s.value === 20), '오류 응답 시간이 섞이면 안 된다');
});

test('예열 구간의 느린 응답은 측정값에 섞이지 않는다', () => {
  const result = run((k, r) => (r.scenario === 'warmup' ? reply(200, LISTS[k], { ms: 900 }) : null));
  assert.ok(result.requests.some((r) => r.scenario === 'warmup'), '예열 구간이 있어야 한다');
  assert.equal(result.passed, true);
});

test('필요한 값이 없으면 요청하지 않고, 기록에 ID와 토큰을 남기지 않는다', () => {
  for (const name of Object.keys(ENV)) {
    const result = run(null, { ...ENV, [name]: '' });
    assert.equal(result.passed, false, name);
    assert.equal(result.requests.length, 0, name);
  }
  const output = [run(), run(null, { ...ENV, USER_ID: '99' })].map((r) => r.logs.join() + (r.error?.message ?? '')).join();
  for (const value of ['fake-token', 'hashMember', 'hashRoute']) assert.ok(!output.includes(value));
});
