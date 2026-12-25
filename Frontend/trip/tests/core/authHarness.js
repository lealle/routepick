// 실제 요청 코드(useRouteLogic.jsx, axiosConfig.js, aiClient.js)를 가짜 서버와 저장소에 연결합니다.
// 가짜 서버의 규칙은 Spring과 같습니다. 인증되지 않은 요청은 본문 없는 401이고 저장되지 않습니다. 403은 권한 부족입니다.
import { Buffer } from 'node:buffer';
import { readFileSync } from 'node:fs';
import axios from './fakeAxios.js';
import * as dayInfo from '../../src/lib/dayInfo.js';
import * as itinerary from '../../src/lib/itinerary.js';
import * as placeDetails from '../../src/lib/placeDetails.js';
import * as routeError from '../../src/lib/routeError.js';
import * as saveKey from '../../src/lib/saveKey.js';
import { createAiClient } from '../../src/lib/aiClient.js';

const auth = await import('../../src/lib/authSession.js').catch(() => ({}));
const policy = await import('../../src/pages/Login/authInterceptor.js');
let release = () => {};

let serial = 0;
/** 서명 없는 합성 토큰. seconds는 지금부터 만료까지 남은 시간입니다. */
export const jwt = (seconds) => ['h', { jti: ++serial, exp: Math.floor(Date.now() / 1000) + seconds }, 's']
  .map((part) => (typeof part === 'string' ? part : Buffer.from(JSON.stringify(part)).toString('base64url'))).join('.');

function load(path, scope, result) {
  const source = readFileSync(new URL(`../../src/${path}`, import.meta.url), 'utf8')
    .replace(/^import .*$/gm, '').replace(/^export default .*$/m, '').replaceAll('import.meta.env', '({})');
  return new Function(...Object.keys(scope), `${source}\nreturn ${result};`)(...Object.values(scope));
}

export const DRAFT = {
  title: '합성 일정', startDate: '2026-12-01', endDate: '2026-12-02',
  schedule: [[{ place_id: 'test-place-01', name: '장소 1', lat: 37, lng: 127 }], []],
};

/** 로그인한 탭 하나를 엽니다. access는 저장된 접근 토큰, memberId는 이 탭의 사용자, editing은 일정 편집 화면인지입니다. */
export function openTab({ access = jwt(-60), memberId = 7, editing = true } = {}) {
  release();
  release = editing ? policy.protectDraft() : () => {};
  const store = new Map();
  const tab = {
    store, sent: [], keys: [], saved: [], refreshes: 0, alerts: [], logs: [], navigate: [], state: [],
    location: { href: '/map', assign(path) { this.href = path; } }, valid: new Set(), detail: () => ({}),
    login(token, id = 7) {
      tab.valid.add(token);
      Object.entries({ access_token: token, refresh_token: jwt(86400), user: JSON.stringify({ memberId: id }) })
        .forEach(([key, value]) => store.set(key, value));
    },
    issue() {
      const token = jwt(3600);
      tab.valid.add(token);
      return Response.json({ access_token: token, refresh_token: store.get('refresh_token') });
    },
  };
  tab.refresh = tab.issue;
  tab.login(access, memberId);
  tab.valid.delete(access);

  const localStorage = {
    getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
  };
  Object.defineProperty(globalThis, 'localStorage', { value: localStorage, configurable: true });
  globalThis.window = { location: tab.location };
  globalThis.fetch = async (url, { method = 'GET', headers = {}, body } = {}) => {
    const token = new Headers(headers).get('Authorization')?.replace('Bearer ', '');
    if (url === '/sts/api/v1/auth/refresh-token') { tab.refreshes++; return tab.refresh(token); }
    tab.sent.push(`${method} ${url}`);
    if (url.startsWith('/sts/api/route')) tab.keys.push(new Headers(headers).get('Idempotency-Key'));
    if (url.includes('/api/v1/auth/')) return Response.json({ code: 'RUNTIME_EXCEPTION' }, { status: tab.deny ?? 400 });
    if (method === 'GET' && url.startsWith('/sts/api/route/')) {
      const found = await tab.detail(url, tab.valid.has(token));
      return found instanceof Response ? found : Response.json(found);
    }
    if (tab.deny || !tab.valid.has(token)) return new Response(null, { status: tab.deny ?? 401 });
    if (method === 'PATCH') { tab.shared = [url, JSON.parse(body)]; return Response.json(tab.shared[1]); }
    if (url.startsWith('/sts/api/route')) { tab.saved.push(JSON.parse(body)); return Response.json(91); }
    return Response.json(tab.ai?.(url) ?? { optimized_places: [] });
  };

  const log = (...args) => tab.logs.push(...args);
  const env = {
    axios, ...auth, ...policy, localStorage, window: { location: tab.location },
    console: { log, warn: log, error: log }, notify: (text) => tab.alerts.push(text),
  };
  const openRoute = load('pages/Route/useRouteLogic.jsx', {
    ...env, ...dayInfo, ...itinerary, ...placeDetails, ...routeError, ...saveKey, useNavigate: () => (to) => tab.navigate.push(to), useAuth: () => ({ user: { memberId } }),
    useState: (value) => [value, (next) => tab.state.push(next)], useRef: (value) => ({ current: value }), useMemo: (create) => create(),
    Hashids: class { encode(id) { return `hash-${id}`; } },
  }, 'useRouteLogic');
  tab.route = openRoute();
  tab.api = load('pages/Login/axiosConfig.js', env, 'api');
  tab.aiClient = createAiClient({ sleep: async () => {} });
  return tab;
}
