// 로그인 토큰을 붙여 요청하고, 만료되면 한 번만 갱신해 한 번만 다시 보냅니다. axios와 fetch가 함께 씁니다.
// 서버 규칙(Spring)
// - 토큰이 없거나 만료·취소되면 401입니다. 저장되지 않았으므로 다시 보내도 중복되지 않습니다. 403은 권한 부족이라 갱신하지 않습니다.
// - 갱신을 거절하면 400 또는 본문 없는 200입니다. 갱신하면 그 사용자의 이전 접근 토큰은 모두 취소됩니다.
// 토큰은 로그에 남기지 않습니다. 여기서는 화면을 옮기지 않습니다. 옮길지는 pages/Login/authInterceptor.js가 정합니다.

const AUTH_PATH = '/sts/api/v1/auth/';
const REFRESH_TIMEOUT_MS = 15_000;
const CLOCK_SKEW_MS = 60_000;

const RELOGIN = '화면의 내용은 그대로 있습니다. 새 탭에서 다시 로그인한 뒤 이 화면에서 다시 시도해주세요.';
const MESSAGES = {
  AUTH_REQUIRED: `로그인이 필요하거나 만료되었습니다. ${RELOGIN}`,
  AUTH_CHANGED: '요청하는 동안 로그인 정보가 바뀌어 중단했습니다. 화면의 내용은 그대로 있으니 계정을 확인하고 다시 시도해주세요.',
  AUTH_UNAVAILABLE: '로그인을 연장하지 못했습니다. 화면의 내용은 그대로 있으니 잠시 뒤 다시 시도해주세요.',
  ACCOUNT_MISMATCH: '다른 계정으로 로그인되어 있어 보내지 않았습니다. 이 화면을 연 계정으로 다시 로그인한 뒤 시도해주세요.',
};

export class AuthError extends Error {
  constructor(code, options) {
    super(MESSAGES[code], options);
    this.name = 'AuthError';
    this.code = code;
  }
}

const statusOf = (error) => error?.response?.status ?? error?.status;

/** 인증·권한 문제일 때 화면에 보여 줄 문장. 다른 오류면 null. */
export function authMessage(error) {
  if (error instanceof AuthError) return error.message;
  return [401, 403].includes(statusOf(error)) ? `권한이 없거나 로그인이 끊겼습니다. ${RELOGIN}` : null;
}

/** 다시 로그인해야 풀리는 오류인지. 화면에 로그인하는 길을 함께 보일 때 쓴다. */
export const needsLogin = (error) => (error instanceof AuthError
  ? ['AUTH_REQUIRED', 'ACCOUNT_MISMATCH'].includes(error.code) : [401, 403].includes(statusOf(error)));

function read(key) {
  const value = globalThis.localStorage?.getItem(key);
  return value && value !== 'null' && value !== 'undefined' ? value : null;
}

function parse(text) {
  try { return JSON.parse(text); } catch { return null; }
}

/** 다른 탭이 저장한 토큰을 그대로 쓸 수 있는지 봅니다. 읽을 수 없는 토큰은 만료로 봅니다. */
function isExpired(token) {
  let claims = null;
  try { claims = parse(atob(token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/'))); } catch { /* JWT가 아님 */ }
  return !claims || claims.exp * 1000 <= Date.now() + CLOCK_SKEW_MS;
}

/** 다른 탭에서 다른 계정으로 로그인했으면 이 화면의 내용을 그 계정으로 보내지 않도록 예외를 던집니다. */
export function assertSameAccount(memberId) {
  const current = parse(read('user'))?.memberId;
  if (memberId && current && String(current) !== String(memberId)) throw new AuthError('ACCOUNT_MISMATCH');
}

function assertSession(session) {
  const current = read('refresh_token');
  if (!current) throw new AuthError('AUTH_REQUIRED');
  if (current !== session) throw new AuthError('AUTH_CHANGED');
}

async function refresh(session) {
  let response;
  let data;
  try {
    response = await fetch(`${AUTH_PATH}refresh-token`, {
      method: 'POST', headers: { Authorization: `Bearer ${session}` }, signal: AbortSignal.timeout(REFRESH_TIMEOUT_MS),
    });
    data = parse(await response.text());
  } catch {
    throw new AuthError('AUTH_UNAVAILABLE');
  }
  assertSession(session); // 기다리는 동안 로그아웃하거나 다시 로그인했으면 늦은 응답을 버립니다.
  if (response.ok && data?.access_token) {
    localStorage.setItem('access_token', data.access_token);
    if (data.refresh_token) localStorage.setItem('refresh_token', data.refresh_token);
    return data.access_token;
  }
  if (!response.ok && response.status !== 400 && response.status !== 401) throw new AuthError('AUTH_UNAVAILABLE');
  clearSession();
  throw new AuthError('AUTH_REQUIRED');
}

const clearSession = () => ['access_token', 'refresh_token', 'user'].forEach((key) => localStorage.removeItem(key));

/** 더 쓸 수 없는 로그인을 지웁니다. 그사이 다시 로그인했으면 새 로그인을 그대로 두고 false를 돌려줍니다. */
export function endSession(usedToken) {
  if (read('refresh_token') && read('access_token') !== usedToken) return false;
  clearSession();
  return true;
}

let inFlight = null; // 같은 세션의 동시 요청이 함께 기다리는 갱신

function renew(session, usedToken) {
  assertSession(session);
  const current = read('access_token');
  if (current !== usedToken && !isExpired(current)) return current; // 다른 요청이나 탭이 이미 갱신함
  if (inFlight?.session !== session) {
    const entry = { session };
    entry.token = refresh(session).finally(() => { if (inFlight === entry) inFlight = null; });
    inFlight = entry;
  }
  return inFlight.token;
}

function storedSession() {
  const session = read('refresh_token');
  const token = read('access_token');
  return { token, renew: () => renew(session, token) };
}

/** send(접근 토큰)을 실행합니다. 401이면 토큰을 갱신한 뒤 한 번만 다시 실행합니다. */
export async function withAuth(send, session = storedSession()) {
  try {
    return await send(session.token);
  } catch (error) {
    if (statusOf(error) !== 401) throw error;
    let token;
    try {
      token = await session.renew(error);
    } catch (reason) {
      throw reason instanceof AuthError ? new AuthError(reason.code, { cause: error }) : reason;
    }
    return send(token);
  }
}

/** 로그인·가입·갱신 요청인지. 토큰을 붙이거나 갱신하지 않습니다. */
export const isAuthRequest = (config) => Boolean(config?.url?.startsWith(AUTH_PATH));

/** axios.create({ adapter: authAdapter(axios) })로 씁니다. */
export const authAdapter = (axios) => async (config) => {
  const send = (token) => {
    if (token) config.headers.Authorization = `Bearer ${token}`;
    return axios.getAdapter(axios.defaults.adapter, config)(config);
  };
  try {
    return await (isAuthRequest(config) ? send(null) : withAuth(send));
  } catch (error) {
    // 인터셉터가 요청 설정을 볼 수 있게 합니다. 토큰이 들어 있어 로그에 찍히지 않도록 숨깁니다.
    if (error instanceof AuthError) Object.defineProperty(error, 'config', { value: config });
    throw error;
  }
};
