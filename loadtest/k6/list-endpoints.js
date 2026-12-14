// 목록 API 부하 테스트 (k6, 로컬·스테이징 전용 — 운영 서버에 돌리지 마세요)
//
//   BASE_URL=http://localhost:8080 TOKEN=<액세스 토큰> MEMBER_ID=<회원 ID(해시값)> ROUTE_ID=<일정 ID(해시값)> \
//     k6 run loadtest/k6/list-endpoints.js
//
// 이번 변경 전후로 같은 데이터에서 돌려 p95를 비교합니다.
// 서버 쪽 쿼리 수는 spring.jpa.properties.hibernate.generate_statistics=true 로 로그에서 확인할 수 있습니다.
import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8080';
const TOKEN = __ENV.TOKEN;
const MEMBER_ID = __ENV.MEMBER_ID;
const ROUTE_ID = __ENV.ROUTE_ID;

if (!TOKEN || !MEMBER_ID || !ROUTE_ID) {
  throw new Error('TOKEN, MEMBER_ID, ROUTE_ID를 설정하세요');
}

export const options = {
  stages: [
    { duration: '30s', target: 20 },
    { duration: '1m', target: 20 },
    { duration: '10s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{name:my-routes}': ['p(95)<500'],
    'http_req_duration{name:reviews}': ['p(95)<300'],
    'http_req_duration{name:likes}': ['p(95)<300'],
  },
};

const headers = { Authorization: `Bearer ${TOKEN}` };

export default function () {
  const routes = http.get(`${BASE_URL}/api/route/member/${MEMBER_ID}`, { headers, tags: { name: 'my-routes' } });
  const reviews = http.get(`${BASE_URL}/api/review/${ROUTE_ID}/1`, { headers, tags: { name: 'reviews' } });
  const likes = http.get(`${BASE_URL}/api/v1/users/${MEMBER_ID}/likes`, { headers, tags: { name: 'likes' } });
  check(routes, { 'my-routes 200': (r) => r.status === 200 });
  check(reviews, { 'reviews 200': (r) => r.status === 200 });
  check(likes, { 'likes 200': (r) => r.status === 200 });
  sleep(1);
}
