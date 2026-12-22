import axios from 'axios';

/**
 * 인증 응답 인터셉터 (axiosConfig.js 의 api, useRouteLogic.jsx 의 simpleAxios 가 함께 쓴다).
 *
 * 서버 규칙(SecurityConfiguration):
 *  - 401: 토큰 없음·만료·위조 → 리프레시 토큰으로 1회 갱신 후 원래 요청 재시도. 갱신 실패면 로그인 화면.
 *  - 403: 로그인은 됐지만 권한 없음 → 갱신·재시도 하지 않고 에러를 그대로 넘긴다.
 */

// vite 프록시가 /sts 를 백엔드로 넘긴다(vite.config.js).
export const REFRESH_URL = '/sts/api/v1/auth/refresh-token';
// AppRouter.jsx 의 로그인 라우트.
export const LOGIN_PATH = '/login';

const AUTH_KEYS = ['access_token', 'refresh_token', 'user'];

/** 리프레시 토큰으로 새 토큰을 받는다. 인터셉터가 없는 기본 axios 를 써서 재귀를 막는다. */
export async function requestTokenRefresh(refreshToken) {
  const response = await axios.post(REFRESH_URL, {}, {
    headers: { Authorization: `Bearer ${refreshToken}` },
  });
  return response.data;
}

/** 저장된 리프레시 토큰으로 갱신해 저장하고 새 access token 을 돌려준다. 갱신하지 못하면 예외. */
export async function refreshStoredTokens({
  refresh = requestTokenRefresh,
  storage = globalThis.localStorage,
} = {}) {
  const refreshToken = storage.getItem('refresh_token');
  if (!refreshToken) throw new Error('리프레시 토큰 없음');
  const data = await refresh(refreshToken);
  // 서버는 리프레시 토큰이 무효하면 빈 본문 200 을 줄 수 있어 토큰이 없으면 실패로 본다.
  if (!data?.access_token) throw new Error('갱신 응답에 access_token 없음');
  storage.setItem('access_token', data.access_token);
  if (data.refresh_token) storage.setItem('refresh_token', data.refresh_token);
  return data.access_token;
}

/**
 * axios 응답 에러 처리 함수를 만든다. 외부 동작은 모두 주입받아 테스트할 수 있다.
 * @param {object} deps
 * @param {(config) => Promise} deps.retry          원래 요청 재전송(보통 instance(config))
 * @param {(refreshToken) => Promise<object>} deps.refresh  갱신 요청. { access_token, refresh_token } 반환
 * @param {() => void} deps.onAuthFailure           갱신 실패 시(로그인 화면 이동)
 * @param {(error) => void} [deps.onForbidden]      403 일 때
 * @param {Storage} [deps.storage]                  토큰 저장소(기본 localStorage)
 */
export function createAuthErrorHandler({
  retry,
  refresh,
  onAuthFailure,
  onForbidden = () => {},
  storage = globalThis.localStorage,
}) {
  const clearTokens = () => AUTH_KEYS.forEach((k) => storage.removeItem(k));
  // 비로그인도 여는 화면(공유 링크)은 _skipLoginRedirect 로 이동을 막고, 원래 401 을 받아 직접 안내한다.
  const fail = (original, error, reason) => {
    clearTokens();
    if (original._skipLoginRedirect) return Promise.reject(error);
    onAuthFailure();
    return Promise.reject(reason);
  };

  return async function handleAuthError(error) {
    const original = error?.config;
    const status = error?.response?.status;

    // 응답 없는 네트워크 오류, 로그인 요청 자체의 실패는 그대로 넘긴다.
    if (!original || !status || (original.url && original.url.includes('/auth/authenticate'))) {
      return Promise.reject(error);
    }

    if (status === 401) {
      // 이미 한 번 갱신해서 재시도한 요청이 또 401 이면 더 갱신하지 않는다(무한 루프 방지).
      if (original._retry) {
        return fail(original, error, error);
      }
      original._retry = true;

      let accessToken;
      try {
        accessToken = await refreshStoredTokens({ refresh, storage });
      } catch (refreshError) {
        return fail(original, error, refreshError);
      }

      original.headers = original.headers || {};
      original.headers.Authorization = `Bearer ${accessToken}`;
      return retry(original);
    }

    if (status === 403) {
      onForbidden(error);
    }
    return Promise.reject(error);
  };
}

/** axios 인스턴스에 인증 응답 인터셉터를 붙인다. */
export function attachAuthInterceptor(instance, {
  refresh = requestTokenRefresh,
  navigate = (path) => window.location.assign(path),
  onForbidden = (error) => console.warn('권한이 없습니다:', error?.config?.url),
} = {}) {
  const handler = createAuthErrorHandler({
    retry: (config) => instance(config),
    refresh,
    onAuthFailure: () => navigate(LOGIN_PATH),
    onForbidden,
  });
  instance.interceptors.response.use((response) => response, handler);
  return instance;
}
