// 실행: node --test "loadtest/tests/*.test.mjs" (저장소 루트, Node 22 이상, k6와 네트워크 불필요)
import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { reply, runK6, total } from './k6Harness.mjs';

const SCRIPT = process.env.K6_AI_SCRIPT || fileURLToPath(new URL('../k6/ai-generation.js', import.meta.url));
const JOBS = '/api/ai/generations';

/** AiGenerationJobService와 AiRateLimiter의 약속: 진행 중인 같은 조건은 재사용, 새 작업은 사용자당 1분 3번. */
function aiServer({ perMinute = 3, jobSeconds = 10, onSubmit, onPoll } = {}) {
  const jobs = new Map();
  let tokens = perMinute;
  let refilledAt = 0;
  return (request) => {
    if (request.method === 'POST') {
      const custom = onSubmit?.(request);
      if (custom) return custom;
      const same = [...jobs.values()].find((j) => j.payload === request.payload && request.now < j.doneAt);
      if (same) return reply(202, { jobId: same.id, status: 'RUNNING', deduplicated: true });
      tokens = Math.min(perMinute, tokens + (Math.max(0, request.now - refilledAt) * perMinute) / 60);
      refilledAt = Math.max(refilledAt, request.now);
      if (tokens < 1) return reply(429, { code: 'AI_RATE_LIMITED' }, { headers: { 'Retry-After': '20' }, ms: 2 });
      tokens -= 1;
      const job = { id: `job-${jobs.size + 1}`, payload: request.payload, doneAt: request.now + jobSeconds };
      jobs.set(job.id, job);
      return reply(202, { jobId: job.id, status: 'PENDING', deduplicated: false });
    }
    const job = jobs.get(request.url.split('/').pop());
    if (!job) return reply(404, { code: 'AI_JOB_NOT_FOUND' });
    const custom = onPoll?.(request, job);
    if (custom) return custom;
    if (request.now < job.doneAt) return reply(200, { jobId: job.id, status: 'RUNNING' });
    const { days } = JSON.parse(job.payload);
    return reply(200, { jobId: job.id, status: 'DONE', result: { optimized_places: Array.from({ length: days }, (_, i) => [{ name: `Demo ${i + 1}` }]) } });
  };
}
const run = (options) => runK6(SCRIPT, { env: { TOKEN: 'fake' }, server: aiServer(options) });
const polls = (result) => result.requests.filter((r) => r.method === 'GET');

test('정상 서버에서는 통과하고, 한도로 거절된 요청은 조회하지 않는다', () => {
  const result = run();
  assert.equal(polls(result).filter((r) => r.status === 404).length, 0, '없는 작업을 조회하면 안 된다');
  assert.deepEqual(result.failedThresholds, []);
  const rejected = result.requests.filter((r) => r.status === 429).length;
  assert.ok(rejected >= 45);
  assert.equal(total(result, 'limited_429'), rejected);
});

test('한도 안의 요청과 한도를 넘긴 요청은 다른 시나리오다', () => {
  const result = run();
  const submits = (name) => result.requests.filter((r) => r.method === 'POST' && r.scenario === name).map((r) => r.status);
  assert.deepEqual(submits('normal'), [202, 202, 202]);
  assert.ok(submits('burst').includes(429));
});

// 각 결함에서 k6가 실패로 끝나야 하고, 해당 원인이 따로 세어져야 한다.
const onlyNew = (answer) => (r) => (r.scenario === 'same' ? null : answer);
const faults = {
  '모든 등록이 429': [{ onSubmit: () => reply(429, { code: 'AI_RATE_LIMITED' }, { headers: { 'Retry-After': '20' }, ms: 1 }) }, 'limited_429'],
  '429에 Retry-After 없음': [{ onSubmit: (r) => (r.scenario === 'burst' ? reply(429, { code: 'AI_RATE_LIMITED' }) : null) }, 'bad_body'],
  '503 대기열 가득': [{ onSubmit: onlyNew(reply(503, { code: 'AI_GENERATION_BUSY' }, { headers: { 'Retry-After': '10' } })) }, 'busy_503'],
  '401 만료된 토큰': [{ onSubmit: () => reply(401) }, 'http_error'],
  '연결 실패': [{ onSubmit: () => reply(0) }, 'http_error'],
  '202인데 jobId 없음': [{ onSubmit: () => reply(202, { status: 'PENDING', deduplicated: false }) }, 'bad_body'],
  '202인데 JSON 아님': [{ onSubmit: () => reply(202, '<html>') }, 'bad_body'],
  '202인데 본문이 null': [{ onSubmit: () => reply(202, null) }, 'bad_body'],
  '작업 FAILED': [{ onPoll: (r, job) => reply(200, { jobId: job.id, status: 'FAILED', error: { code: 'AI_SERVER_ERROR' } }) }, 'job_failed'],
  '작업이 끝나지 않음': [{ jobSeconds: 100000 }, 'job_timeout'],
  '조회가 404': [{ onPoll: () => reply(404) }, 'http_error'],
  '조회 본문이 JSON 아님': [{ onPoll: () => reply(200, 'oops') }, 'bad_body'],
  '다른 작업의 응답': [{ onPoll: () => reply(200, { jobId: 'other', status: 'DONE' }) }, 'bad_body'],
  '모르는 상태': [{ onPoll: (r, job) => reply(200, { jobId: job.id, status: 'WHAT' }) }, 'bad_body'],
  'DONE인데 결과 없음': [{ onPoll: (r, job) => reply(200, { jobId: job.id, status: 'DONE' }) }, 'empty_result'],
  'DONE인데 빈 일정': [{ onPoll: (r, job) => reply(200, { jobId: job.id, status: 'DONE', result: { optimized_places: [] } }) }, 'empty_result'],
  'DONE인데 빈 날이 있음': [{ onPoll: (r, job) => reply(200, { jobId: job.id, status: 'DONE', result: { optimized_places: [[{ name: 'Demo' }], []] } }) }, 'empty_result'],
};
for (const [name, [options, counter]] of Object.entries(faults)) {
  test(`실패로 판정: ${name}`, () => {
    const result = run(options);
    assert.equal(result.passed, false, '기준을 통과하면 안 된다');
    assert.ok(total(result, counter) > 0, `${counter}로 세어야 한다`);
  });
}

test('같은 조건에 작업이 둘 이상 생기면 실패한다', () => {
  let n = 0;
  const jobs = aiServer();
  const server = (r) => (r.method === 'POST' && r.scenario === 'same' ? jobs({ ...r, payload: r.payload.replace('서울', `서울${n++ % 2}`) }) : jobs(r));
  assert.deepEqual(runK6(SCRIPT, { env: { TOKEN: 'fake' }, server }).failedThresholds, ['new_jobs{scenario:same} count==1']);
});

// 나머지가 모두 정상이어도 한 건의 예외를 놓치지 않아야 한다.
const once = (scenario, act) => {
  let hit = false;
  return (r) => (r.scenario === scenario && !hit ? ((hit = true), act()) : null);
};
const oneFault = {
  '정상 시나리오의 429 한 건': ['normal', () => reply(429, { code: 'AI_RATE_LIMITED' }, { headers: { 'Retry-After': '20' } })],
  '한도 시나리오의 503 한 건': ['burst', () => reply(503, { code: 'AI_GENERATION_BUSY' }, { headers: { 'Retry-After': '10' } })],
  '스크립트 예외 한 건': ['burst', () => { throw new Error('boom'); }],
};
for (const [name, [scenario, act]] of Object.entries(oneFault)) {
  test(`실패로 판정: ${name}`, () => {
    assert.deepEqual(run({ onSubmit: once(scenario, act) }).failedThresholds, [`iteration_ok{scenario:${scenario}} rate==1`]);
  });
}

test('서버가 한도를 적용하지 않으면 실패한다', () => {
  assert.equal(run({ perMinute: 1000 }).passed, false);
});

test('빠른 거절과 재사용이 느린 새 작업 등록을 가리지 못한다', () => {
  const base = aiServer();
  const server = (r) => {
    const answer = base(r);
    return answer.status === 202 && answer.body.deduplicated === false ? { ...answer, ms: 900 } : answer;
  };
  assert.equal(runK6(SCRIPT, { env: { TOKEN: 'fake' }, server }).passed, false);
});

test('토큰이 없으면 요청을 보내지 않고 끝낸다', () => {
  const result = runK6(SCRIPT, { env: {}, server: aiServer() });
  assert.equal(result.passed, false);
  assert.equal(result.requests.length, 0);
});
