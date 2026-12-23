// AI 일정 생성 작업 API의 중복 방지, 한도, 등록 시간 확인 (격리된 로컬에서 예제 AI 서버로만 실행)
//   k6 run -e BASE_URL=http://localhost:8080 -e TOKEN=<테스트 계정 토큰> loadtest/k6/ai-generation.js
//
// 시나리오 (서버의 한도는 바꾸지 않는다. 기본 한도: 사용자당 1분 3번, 하루 20번)
//   same   같은 조건 30개를 동시에 보낸다. 모두 202이고 새 작업은 1개여야 한다.
//          AI 응답이 30개를 받는 시간보다 짧으면 작업이 먼저 끝나 새 작업이 더 생길 수 있다.
//   normal 한도가 다시 찬 뒤 서로 다른 조건 3개를 보낸다. 모두 202이고 결과까지 나와야 한다.
//   burst  바로 이어서 50개를 보내 한도를 넘긴다. 90% 이상이 429 + Retry-After여야 한다.
// 503(대기열 가득)은 한 사용자의 한도로는 만들 수 없다. 나오면 busy_503으로 세고 실패로 본다.
import http from 'k6/http';
import { sleep } from 'k6';
import { Counter, Rate, Trend } from 'k6/metrics';

const BASE = __ENV.BASE_URL || 'http://localhost:8080';
if (!__ENV.TOKEN) throw new Error('TOKEN을 설정하세요');
const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${__ENV.TOKEN}` };
const MAX_POLLS = 60;

const iterationOk = new Rate('iteration_ok'); // 반복마다 한 번. 예외가 나도 false로 남는다
const limitRejected = new Rate('limit_rejected');
const newJobs = new Counter('new_jobs');
// 거절은 빨리 끝나므로 등록 시간은 유효한 202만 잰다. 새 작업과 재사용도 나눈다
const acceptedMs = new Trend('submit_accepted_ms', true);

const outcomes = {};
for (const name of ['done', 'reused', 'limited_429', 'busy_503', 'http_error', 'bad_body',
  'job_failed', 'job_timeout', 'empty_result']) outcomes[name] = new Counter(name);

export const options = {
  scenarios: {
    same: { executor: 'per-vu-iterations', vus: 30, iterations: 1, exec: 'same' },
    normal: { executor: 'per-vu-iterations', vus: 3, iterations: 1, exec: 'normal', startTime: '70s' },
    burst: { executor: 'per-vu-iterations', vus: 50, iterations: 1, exec: 'burst', startTime: '75s' },
  },
  thresholds: {
    'iteration_ok{scenario:same}': ['rate==1'],
    'iteration_ok{scenario:normal}': ['rate==1'],
    'iteration_ok{scenario:burst}': ['rate==1'],
    // 시간이 모자라 중단된 반복은 iteration_ok에 남지 않으므로 개수도 본다
    'iterations{scenario:same}': ['count==30'],
    'iterations{scenario:normal}': ['count==3'],
    'iterations{scenario:burst}': ['count==50'],
    'new_jobs{scenario:same}': ['count==1'],
    'limit_rejected{scenario:burst}': ['rate>=0.9'],
    'submit_accepted_ms{kind:new}': ['p(95)<500'],
    'submit_accepted_ms{kind:reused}': ['p(95)<500'],
  },
};

function bodyOf(res) {
  try {
    return res.json() || {};
  } catch (e) {
    return {};
  }
}

/** 등록 응답을 한 가지 결과로 나눈다. jobId가 있는 202만 job을 갖는다. */
function submit(body) {
  const res = http.post(`${BASE}/api/ai/generations`, JSON.stringify(body), { headers, timeout: '10s', tags: { name: 'submit' } });
  const data = bodyOf(res);
  if (res.status === 429 || res.status === 503) {
    const code = res.status === 429 ? 'AI_RATE_LIMITED' : 'AI_GENERATION_BUSY';
    if (data.code !== code || !(Number(res.headers['Retry-After']) > 0)) return { outcome: 'bad_body' };
    return { outcome: res.status === 429 ? 'limited_429' : 'busy_503' };
  }
  if (res.status !== 202) return { outcome: 'http_error' };
  if (typeof data.jobId !== 'string' || !data.jobId || typeof data.deduplicated !== 'boolean') return { outcome: 'bad_body' };

  acceptedMs.add(res.timings.duration, { kind: data.deduplicated ? 'reused' : 'new' });
  if (!data.deduplicated) newJobs.add(1);
  return { job: { id: data.jobId, days: body.days, reused: data.deduplicated } };
}

function waitFor(job) {
  for (let i = 0; i < MAX_POLLS; i++) {
    sleep(2);
    const res = http.get(`${BASE}/api/ai/generations/${job.id}`, { headers, timeout: '10s', tags: { name: 'poll' } });
    if (res.status !== 200) return 'http_error';
    const data = bodyOf(res);
    if (data.jobId !== job.id) return 'bad_body';
    if (data.status === 'FAILED') return 'job_failed';
    if (data.status === 'DONE') {
      const days = data.result && data.result.optimized_places;
      const complete = Array.isArray(days) && days.length === job.days && days.every((d) => Array.isArray(d) && d.length > 0);
      return complete ? 'done' : 'empty_result';
    }
    if (data.status !== 'PENDING' && data.status !== 'RUNNING') return 'bad_body';
  }
  return 'job_timeout';
}

/** 결과를 하나씩 세고, 시나리오가 허용한 결과일 때만 성공으로 남긴다. */
function record(allowed, attempt) {
  let ok = false;
  try {
    const outcome = attempt();
    outcomes[outcome].add(1);
    ok = allowed.includes(outcome);
  } finally {
    iterationOk.add(ok);
  }
}

export function same() {
  record(['done', 'reused'], () => {
    const { job, outcome } = submit({ destination: ['서울'], days: 2, tags: ['맛집'] });
    if (!job) return outcome;
    return job.reused ? 'reused' : waitFor(job); // 재사용된 작업은 만든 쪽이 끝까지 확인한다
  });
}

export function normal() {
  record(['done'], () => {
    const { job, outcome } = submit({ destination: ['대구'], days: 1 + (__VU % 10), tags: [`n${__VU}`] });
    return job ? waitFor(job) : outcome;
  });
}

export function burst() {
  record(['done', 'limited_429'], () => {
    const { job, outcome } = submit({ destination: ['부산'], days: 1 + (__VU % 10), tags: [`t${__VU}`] });
    limitRejected.add(outcome === 'limited_429');
    return job ? waitFor(job) : outcome;
  });
}
