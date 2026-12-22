import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  createAiClient,
  createSingleFlight,
  itineraryFromResult,
  resolveInitialCourse,
  aiErrorMessage,
  AiRequestError,
} from '../src/lib/aiClient.js';

const jsonResponse = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

// 호출 기록 + 순서대로 응답을 돌려주는 가짜 fetch
function fakeFetch(responses) {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url, init });
    const next = responses.shift();
    if (!next) throw new Error('unexpected fetch call: ' + url);
    return typeof next === 'function' ? next(url, init) : next;
  };
  fn.calls = calls;
  return fn;
}

const noSleep = () => {
  const waits = [];
  const fn = async (ms) => { waits.push(ms); };
  fn.waits = waits;
  return fn;
};

const RESULT = { optimized_places: [[{ id: 'a' }], [{ id: 'b' }]] };

test('generate: POST /sts/api/ai/generations with token, polls until DONE, returns result', async () => {
  const fetchImpl = fakeFetch([
    jsonResponse(202, { jobId: 'j1', status: 'PENDING', pollAfterMs: 1000 }),
    jsonResponse(200, { jobId: 'j1', status: 'RUNNING', pollAfterMs: 1000 }),
    jsonResponse(200, { jobId: 'j1', status: 'DONE', result: RESULT }),
  ]);
  const sleep = noSleep();
  const client = createAiClient({ fetchImpl, getToken: () => 'tok', sleep });
  const req = { destination: ['부산'], days: 2, tags: ['☕ 카페 투어'] };

  const result = await client.generate(req);

  assert.deepEqual(result, RESULT);
  assert.equal(fetchImpl.calls.length, 3);
  const [submit, poll1, poll2] = fetchImpl.calls;
  assert.equal(submit.url, '/sts/api/ai/generations');
  assert.equal(submit.init.method, 'POST');
  assert.equal(submit.init.headers.Authorization, 'Bearer tok');
  assert.equal(submit.init.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(submit.init.body), req);
  assert.equal(poll1.url, '/sts/api/ai/generations/j1');
  assert.equal(poll1.init.method, 'GET');
  assert.equal(poll1.init.headers.Authorization, 'Bearer tok');
  assert.equal(poll2.url, '/sts/api/ai/generations/j1');
  assert.deepEqual(sleep.waits, [1000, 1000]);
});

test('generate: DONE on submit (deduplicated job) returns without polling', async () => {
  const fetchImpl = fakeFetch([
    jsonResponse(202, { jobId: 'j2', status: 'DONE', deduplicated: true, result: RESULT }),
  ]);
  const client = createAiClient({ fetchImpl, getToken: () => 'tok', sleep: noSleep() });
  assert.deepEqual(await client.generate({ destination: ['x'], days: 1, tags: [] }), RESULT);
  assert.equal(fetchImpl.calls.length, 1);
});

test('generate: FAILED throws AiRequestError with job error code', async () => {
  const fetchImpl = fakeFetch([
    jsonResponse(202, { jobId: 'j3', status: 'PENDING', pollAfterMs: 10 }),
    jsonResponse(200, { jobId: 'j3', status: 'FAILED', error: { code: 'AI_SERVER_TIMEOUT', message: 'm' } }),
  ]);
  const client = createAiClient({ fetchImpl, getToken: () => 'tok', sleep: noSleep() });
  await assert.rejects(client.generate({ destination: ['x'], days: 1, tags: [] }), (e) => {
    assert.ok(e instanceof AiRequestError);
    assert.equal(e.code, 'AI_SERVER_TIMEOUT');
    return true;
  });
  assert.equal(fetchImpl.calls.length, 2);
});

test('generate: polling is bounded by maxPolls and pollAfterMs is clamped', async () => {
  const pending = () => jsonResponse(200, { jobId: 'j4', status: 'RUNNING', pollAfterMs: 999999 });
  const fetchImpl = fakeFetch([
    jsonResponse(202, { jobId: 'j4', status: 'PENDING', pollAfterMs: 1 }),
    pending, pending, pending, pending, pending,
  ]);
  const sleep = noSleep();
  const client = createAiClient({
    fetchImpl, getToken: () => 'tok', sleep,
    maxPolls: 3, minPollMs: 500, maxPollMs: 5000,
  });
  await assert.rejects(client.generate({ destination: ['x'], days: 1, tags: [] }), (e) => {
    assert.equal(e.code, 'AI_POLL_TIMEOUT');
    return true;
  });
  assert.equal(fetchImpl.calls.length, 1 + 3);
  assert.deepEqual(sleep.waits, [500, 5000, 5000]);
});

test('generate: non-2xx submit throws with status and server code, no polling', async () => {
  const fetchImpl = fakeFetch([
    jsonResponse(429, { success: false, code: 'AI_RATE_LIMITED', message: 'm' }),
  ]);
  const client = createAiClient({ fetchImpl, getToken: () => 'tok', sleep: noSleep() });
  await assert.rejects(client.generate({ destination: ['x'], days: 1, tags: [] }), (e) => {
    assert.equal(e.status, 429);
    assert.equal(e.code, 'AI_RATE_LIMITED');
    return true;
  });
  assert.equal(fetchImpl.calls.length, 1);
});

test('generate: missing jobId on active job throws instead of polling undefined', async () => {
  const fetchImpl = fakeFetch([jsonResponse(202, { status: 'PENDING' })]);
  const client = createAiClient({ fetchImpl, getToken: () => 'tok', sleep: noSleep() });
  await assert.rejects(client.generate({ destination: ['x'], days: 1, tags: [] }));
  assert.equal(fetchImpl.calls.length, 1);
});

test('no token: Authorization header omitted', async () => {
  const fetchImpl = fakeFetch([jsonResponse(200, { optimized_places: [] })]);
  const client = createAiClient({ fetchImpl, getToken: () => null, sleep: noSleep() });
  await client.optimize({ places: [], days: 1 });
  assert.equal('Authorization' in fetchImpl.calls[0].init.headers, false);
});

test('optimize: POST /sts/api/ai/optimize with unchanged payload, returns body', async () => {
  const body = { optimized_places: [[{ id: 'a' }]] };
  const fetchImpl = fakeFetch([jsonResponse(200, body)]);
  const client = createAiClient({ fetchImpl, getToken: () => 'tok', sleep: noSleep() });
  const payload = { places: [{ id: 'a', photoUrl: 'u' }], days: 1 };
  assert.deepEqual(await client.optimize(payload), body);
  assert.equal(fetchImpl.calls.length, 1);
  assert.equal(fetchImpl.calls[0].url, '/sts/api/ai/optimize');
  assert.equal(fetchImpl.calls[0].init.method, 'POST');
  assert.equal(fetchImpl.calls[0].init.headers.Authorization, 'Bearer tok');
  assert.deepEqual(JSON.parse(fetchImpl.calls[0].init.body), payload);
});

test('nearby: POST /sts/api/ai/nearby with unchanged payload, errors carry status', async () => {
  const fetchImpl = fakeFetch([
    jsonResponse(200, { recommendations: [{ name: 'r' }] }),
    jsonResponse(502, { success: false, code: 'AI_SERVER_ERROR' }),
  ]);
  const client = createAiClient({ fetchImpl, getToken: () => 'tok', sleep: noSleep() });
  const payload = { places: [[{ id: 'a' }], [{ id: 'b' }]] };
  assert.deepEqual(await client.nearby(payload), { recommendations: [{ name: 'r' }] });
  assert.equal(fetchImpl.calls[0].url, '/sts/api/ai/nearby');
  assert.deepEqual(JSON.parse(fetchImpl.calls[0].init.body), payload);
  await assert.rejects(client.nearby(payload), (e) => e.status === 502 && e.code === 'AI_SERVER_ERROR');
  assert.equal(fetchImpl.calls.length, 2);
});

test('createSingleFlight: concurrent calls share one run; next call after settle runs again', async () => {
  let runs = 0;
  let release;
  const once = createSingleFlight(() => { runs += 1; return new Promise((r) => { release = r; }); });
  const p1 = once();
  const p2 = once();
  assert.equal(runs, 1);
  release('ok');
  assert.equal(await p1, 'ok');
  assert.equal(await p2, 'ok');
  assert.equal(once.isRunning(), false);
  const p3 = once();
  assert.equal(runs, 2);
  release('again');
  assert.equal(await p3, 'again');
});

test('createSingleFlight: rejection clears in-flight state', async () => {
  let runs = 0;
  const once = createSingleFlight(async () => { runs += 1; throw new Error('x'); });
  await assert.rejects(once());
  await assert.rejects(once());
  assert.equal(runs, 2);
});

test('itineraryFromResult: maps optimized_places to dayN, fills missing days', () => {
  assert.deepEqual(itineraryFromResult(RESULT, 3), {
    day1: [{ id: 'a' }], day2: [{ id: 'b' }], day3: [],
  });
  assert.deepEqual(itineraryFromResult(null, 2), { day1: [], day2: [] });
});

test('resolveInitialCourse: uses aiResult from SurveyFourPage without any request', async () => {
  const client = { generate: async () => { throw new Error('must not call'); } };
  let calls = 0;
  const counting = { generate: async (...a) => { calls += 1; return client.generate(...a); } };
  const it = await resolveInitialCourse({
    aiResult: RESULT, generateRequest: { destination: ['x'], days: 2, tags: [] }, client: counting,
  });
  assert.equal(calls, 0);
  assert.deepEqual(it, { day1: [{ id: 'a' }], day2: [{ id: 'b' }] });
});

test('resolveInitialCourse: no aiResult -> exactly one generate; nothing -> null', async () => {
  let calls = 0;
  const client = { generate: async () => { calls += 1; return RESULT; } };
  const it = await resolveInitialCourse({
    aiResult: undefined, generateRequest: { destination: ['x'], days: 2, tags: [] }, client,
  });
  assert.equal(calls, 1);
  assert.deepEqual(it.day2, [{ id: 'b' }]);
  assert.equal(await resolveInitialCourse({ client }), null);
  assert.equal(calls, 1);
});

test('401: refreshes the token once and retries the same request with the new token', async () => {
  const fetchImpl = fakeFetch([
    jsonResponse(401, { code: 'UNAUTHORIZED' }),
    jsonResponse(200, { optimized_places: [] }),
  ]);
  let token = 'expired';
  let refreshes = 0;
  const client = createAiClient({
    fetchImpl, getToken: () => token, sleep: noSleep(),
    refreshToken: async () => { refreshes += 1; token = 'fresh'; return true; },
  });
  const payload = { places: [{ id: 'a' }], days: 1 };
  assert.deepEqual(await client.optimize(payload), { optimized_places: [] });
  assert.equal(refreshes, 1);
  assert.equal(fetchImpl.calls[0].init.headers.Authorization, 'Bearer expired');
  assert.equal(fetchImpl.calls[1].init.headers.Authorization, 'Bearer fresh');
  assert.deepEqual(JSON.parse(fetchImpl.calls[1].init.body), payload);
});

test('401 while polling keeps the same job after the refresh', async () => {
  const fetchImpl = fakeFetch([
    jsonResponse(202, { jobId: 'j5', status: 'PENDING', pollAfterMs: 500 }),
    jsonResponse(401, null),
    jsonResponse(200, { jobId: 'j5', status: 'DONE', result: RESULT }),
  ]);
  const client = createAiClient({
    fetchImpl, getToken: () => 'tok', sleep: noSleep(), refreshToken: async () => true,
  });
  assert.deepEqual(await client.generate({ destination: ['x'], days: 2, tags: [] }), RESULT);
  assert.deepEqual(fetchImpl.calls.map((c) => c.init.method), ['POST', 'GET', 'GET']);
});

test('401: no second refresh, and a failed refresh keeps the 401', async () => {
  for (const [refreshed, expectedCalls] of [[true, 2], [false, 1]]) {
    const fetchImpl = fakeFetch([jsonResponse(401, null), jsonResponse(401, null)]);
    let refreshes = 0;
    const client = createAiClient({
      fetchImpl, getToken: () => null, sleep: noSleep(),
      refreshToken: async () => { refreshes += 1; return refreshed; },
    });
    await assert.rejects(client.nearby({ places: [] }), (e) => e.status === 401);
    assert.equal(refreshes, 1);
    assert.equal(fetchImpl.calls.length, expectedCalls);
  }
});

test('403 does not refresh', async () => {
  const fetchImpl = fakeFetch([jsonResponse(403, null)]);
  const client = createAiClient({
    fetchImpl, getToken: () => 'tok', sleep: noSleep(),
    refreshToken: async () => { throw new Error('must not refresh'); },
  });
  await assert.rejects(client.nearby({ places: [] }), (e) => e.status === 403);
});

test('aiErrorMessage: 401 asks for login, anything else keeps the screen message', () => {
  assert.match(aiErrorMessage(new AiRequestError('x', { status: 401 }), '기본'), /로그인/);
  assert.equal(aiErrorMessage(new AiRequestError('x', { status: 502 }), '기본'), '기본');
  assert.equal(aiErrorMessage(undefined, '기본'), '기본');
});

// 화면 소스가 FastAPI(/py)를 직접 부르지 않고 aiClient를 쓰는지 확인
const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

test('SurveyFourPage and map no longer call /py directly and use aiClient', () => {
  for (const rel of ['../src/pages/survey/SurveyFourPage.jsx', '../src/map.jsx']) {
    const src = read(rel);
    assert.doesNotMatch(src, /['"`]\/py\//, rel + ' still calls /py');
    assert.match(src, /lib\/aiClient/, rel + ' does not use aiClient');
  }
});
