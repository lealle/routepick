// R3: AI 일정 생성 작업 API 부하·중복 확인 (실행 전 서버·AI 서버·토큰 필요)
//   k6 run -e BASE_URL=http://localhost:8080 -e TOKEN=<로그인 토큰> loadtest/k6/ai-generation.js
// 확인할 것
//   1) same: 같은 사용자가 같은 조건을 30번 동시에 보내도 jobId가 하나뿐인지 (dedup_rate가 거의 1)
//   2) burst: 조건이 다른 요청 50개를 보냈을 때 202와 503의 비율, 503에 Retry-After가 있는지
//   3) 등록 응답 p95가 AI 생성 시간과 상관없이 짧은지 (http_req_duration{name:submit})
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Rate } from 'k6/metrics';

const BASE = __ENV.BASE_URL || 'http://localhost:8080';
const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${__ENV.TOKEN}` };
const dedup = new Rate('dedup_rate');
const busy = new Counter('busy_503');
const done = new Counter('jobs_done');

export const options = {
  scenarios: {
    same: { executor: 'per-vu-iterations', vus: 30, iterations: 1, exec: 'same' },
    burst: { executor: 'per-vu-iterations', vus: 50, iterations: 1, exec: 'burst', startTime: '5s' },
  },
  thresholds: {
    'http_req_duration{name:submit}': ['p(95)<500'],
  },
};

function submit(body) {
  return http.post(`${BASE}/api/ai/generations`, JSON.stringify(body), { headers, tags: { name: 'submit' } });
}

export function same() {
  const res = submit({ destination: ['서울'], days: 2, tags: ['맛집'] });
  check(res, { '202': (r) => r.status === 202 });
  if (res.status === 202) dedup.add(res.json('deduplicated') === true);
}

export function burst() {
  const res = submit({ destination: ['부산'], days: 1 + (__VU % 10), tags: [`t${__VU}`] });
  if (res.status === 503) {
    busy.add(1);
    check(res, { 'Retry-After 있음': (r) => !!r.headers['Retry-After'] });
    return;
  }
  check(res, { '202': (r) => r.status === 202 });
  const id = res.json('jobId');
  for (let i = 0; i < 60; i++) {
    sleep(2);
    const s = http.get(`${BASE}/api/ai/generations/${id}`, { headers, tags: { name: 'poll' } }).json('status');
    if (s === 'DONE' || s === 'FAILED') {
      if (s === 'DONE') done.add(1);
      break;
    }
  }
}
