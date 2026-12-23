// 일정 요청이 실패한 이유를 화면에 보여 줄 문장으로 바꿉니다. 저장 실패의 로그인 안내는 authSession.js의 authMessage가 맡습니다.
import { AuthError } from './authSession.js';

const LOST_CODES = ['ERR_NETWORK', 'ECONNABORTED', 'ETIMEDOUT'];

/**
 * 요청이 서버에서 처리됐는지 알 수 없는 연결 오류인지. 저장 요청이면 이미 저장됐을 수도 있습니다.
 * API 서버와 연결이 끊기면 Vite 프록시는 본문 없는 500, 게이트웨이는 502·504를 줍니다. Spring의 5xx에는 항상 code가 있습니다.
 */
export function isResponseLost(error) {
  const { response, code } = error ?? {};
  return response ? response.status >= 500 && !response.data?.code : LOST_CODES.includes(code);
}

const MESSAGES = {
  network: '서버에 연결하지 못했습니다. 연결 상태를 확인해주세요.',
  session: '로그인 상태를 확인하지 못했습니다. 잠시 뒤 다시 시도해주세요.',
  server: '서버에서 요청을 처리하지 못했습니다. 잠시 뒤 다시 시도해주세요.',
};
const LIST = {
  ...MESSAGES,
  login: '로그인이 필요하거나 만료되었습니다.',
  forbidden: '이 일정 목록을 볼 권한이 없습니다. 로그인한 계정을 확인해주세요.',
  missing: '일정 목록을 찾을 수 없습니다.',
};
const DETAIL = {
  ...MESSAGES,
  login: '비공개 일정입니다. 로그인 후 다시 열어주세요.',
  forbidden: '비공개 일정이라 작성자만 볼 수 있습니다.',
  missing: '일정을 찾을 수 없습니다. 삭제되었거나 주소가 올바르지 않습니다.',
};

function kindOf(error) {
  if (error instanceof AuthError) return error.code === 'AUTH_REQUIRED' ? 'login' : 'session';
  if (isResponseLost(error)) return 'network';
  return { 401: 'login', 403: 'forbidden', 404: 'missing' }[error?.response?.status] ?? 'server';
}

// canRetry: 같은 요청을 그대로 다시 보내 볼 만한지
const failure = (kind, messages) => ({ kind, message: messages[kind], canRetry: Object.hasOwn(MESSAGES, kind) });

export const LOGIN_REQUIRED = failure('login', LIST);
export const listFailure = (error) => failure(kindOf(error), LIST);

/** 현재 서버는 없는 일정이나 잘못된 일정 주소에 404 대신 400을 줍니다. */
export const detailFailure = (error) =>
  failure(error?.response?.status === 400 ? 'missing' : kindOf(error), DETAIL);
