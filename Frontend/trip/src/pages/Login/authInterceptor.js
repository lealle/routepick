import { AuthError, endSession, isAuthRequest } from '../../lib/authSession.js';
import { loginPath } from '../../lib/loginReturn.js';

/**
 * 로그인이 끝났을 때 화면을 어떻게 할지 정합니다 (axiosConfig.js 의 api, useRouteLogic.jsx 의 simpleAxios 가 함께 쓴다).
 * 토큰 갱신과 재시도는 lib/authSession.js 가 이미 마쳤고, 여기서는 다시 갱신하지 않습니다.
 *
 * 서버 규칙(SecurityConfiguration):
 *  - 401: 토큰 없음·만료·위조. 갱신이 거절됐거나 새 토큰도 401 이면 로그인 화면으로 보낸다.
 *  - 403: 로그인은 됐지만 권한 없음. 에러를 그대로 넘긴다.
 */

// AppRouter.jsx 의 로그인 라우트.
export const LOGIN_PATH = '/login';

let drafts = 0;

/** 저장하지 않은 일정이 있는 화면을 엽니다. 돌려받은 함수를 부를 때까지 로그인 화면으로 옮기지 않습니다. */
export function protectDraft() {
  let open = true;
  drafts += 1;
  return () => {
    if (open) drafts -= 1;
    open = false;
  };
}

export const isEditing = () => drafts > 0;

/** axios 인스턴스에 인증 응답 인터셉터를 붙인다. */
export function attachAuthInterceptor(instance, {
  navigate = (path) => window.location.assign(path),
  onForbidden = (error) => console.warn('권한이 없습니다:', error?.config?.url),
} = {}) {
  instance.interceptors.response.use((response) => response, (error) => {
    const { config } = error;
    const status = error.response?.status;
    if (status === 403) onForbidden(error);

    // 갱신 서버가 잠시 멈췄거나 그사이 계정이 바뀐 경우는 로그인이 끝난 것이 아니다.
    const ended = error instanceof AuthError ? error.code === 'AUTH_REQUIRED' : status === 401 && !isAuthRequest(config);
    if (ended && !isEditing()) {
      const usedToken = error instanceof AuthError ? null : config.headers?.Authorization?.replace('Bearer ', '');
      // 비로그인도 여는 화면(공유 링크)은 _skipLoginRedirect 로 이동을 막고 직접 안내한다.
      if (endSession(usedToken) && !config?._skipLoginRedirect) navigate(loginPath(globalThis.window?.location));
    }
    // 공유 링크 화면은 서버가 준 원래 401 을 보고 안내한다.
    return Promise.reject(ended && config?._skipLoginRedirect ? error.cause ?? error : error);
  });
  return instance;
}
