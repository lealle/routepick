// 목록 API 부하 테스트 (k6, 격리된 로컬 전용 — 운영 서버에 돌리지 마세요)
//
//   k6 run -e BASE_URL=http://localhost:8080 -e TOKEN=<액세스 토큰> -e MEMBER_ID=<회원 ID 해시값> \
//     -e USER_ID=<같은 회원의 숫자 ID> -e ROUTE_ID=<리뷰가 있는 일정 ID 해시값> loadtest/k6/list-endpoints.js
//
// 회원 ID가 두 개인 이유: 일정 API는 해시값만, 좋아요 API는 로그인 응답의 user_id(숫자)만 받는다.
// 세 목록 모두 1건 이상 있어야 한다. 변경 전후를 비교할 때는 시작할 때 찍히는 건수가 같은지 먼저 본다.
// 서버 쪽 쿼리 수는 spring.jpa.properties.hibernate.generate_statistics=true 로 로그에서 확인할 수 있습니다.
import http from 'k6/http';
import { sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8080';
const { TOKEN, MEMBER_ID, USER_ID, ROUTE_ID } = __ENV;

if (!TOKEN || !MEMBER_ID || !USER_ID || !ROUTE_ID) {
  throw new Error('TOKEN, MEMBER_ID(해시값), USER_ID(숫자), ROUTE_ID를 설정하세요');
}

const LISTS = [
  { name: 'my-routes', path: `/api/route/member/${MEMBER_ID}`, key: 'routeId' },
  { name: 'reviews', path: `/api/review/${ROUTE_ID}/1`, key: 'reviewId' },
  { name: 'likes', path: `/api/v1/users/${USER_ID}/likes`, key: 'likeId' },
];

const validList = new Rate('valid_list');
const listMs = new Trend('list_ms', true); // 측정 구간의 올바른 응답만. 빠른 오류가 p95를 낮추지 못한다

export const options = {
  scenarios: {
    warmup: { executor: 'ramping-vus', startVUs: 0, stages: [{ duration: '30s', target: 20 }], exec: 'warmup' },
    measure: { executor: 'constant-vus', vus: 20, duration: '1m', startTime: '35s', exec: 'measure' },
  },
  thresholds: {
    'iterations{scenario:measure}': ['count>0'],
    'valid_list{name:my-routes}': ['rate>0.99'],
    'valid_list{name:reviews}': ['rate>0.99'],
    'valid_list{name:likes}': ['rate>0.99'],
    'list_ms{name:my-routes}': ['p(95)<500'],
    'list_ms{name:reviews}': ['p(95)<300'],
    'list_ms{name:likes}': ['p(95)<300'],
  },
};

const headers = { Authorization: `Bearer ${TOKEN}` };

/** 올바른 목록이면 건수, 아니면 0. */
function countOf(res, key) {
  if (res.status !== 200) return 0;
  try {
    const items = res.json();
    return Array.isArray(items) && items.every((item) => item && item[key] !== undefined) ? items.length : 0;
  } catch (e) {
    return 0;
  }
}

/** 부하를 걸기 전에 한 번씩 불러 ID가 맞고 데이터가 있는지 본다. 기준 건수를 돌려준다. */
export function setup() {
  const counts = {};
  for (const { name, path, key } of LISTS) {
    const res = http.get(BASE_URL + path, { headers, timeout: '10s', tags: { name: `setup-${name}` } });
    counts[name] = countOf(res, key);
    if (counts[name] === 0) throw new Error(`${name}: 상태 ${res.status}, 올바른 목록이 아니거나 비어 있습니다. ID 형식과 데이터를 확인하세요`);
  }
  console.log(`기준 건수 ${JSON.stringify(counts)}`);
  return counts;
}

function visit(counts, record) {
  for (const { name, path, key } of LISTS) {
    const res = http.get(BASE_URL + path, { headers, timeout: '10s', tags: { name } });
    const ok = countOf(res, key) === counts[name];
    validList.add(ok, { name });
    if (ok && record) listMs.add(res.timings.duration, { name });
  }
  sleep(1);
}

export function warmup(counts) {
  visit(counts, false);
}

export function measure(counts) {
  visit(counts, true);
}
