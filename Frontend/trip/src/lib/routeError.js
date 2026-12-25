// 일정 요청이 실패한 이유를 화면에 보여 줄 문장으로 바꿉니다. 저장 실패의 로그인 안내는 authSession.js의 authMessage가 맡습니다.
import { AuthError } from './authSession.js';
import { PlaceDetailsError } from './placeDetails.js';

const LOST_CODES = ['ERR_NETWORK', 'ECONNABORTED', 'ETIMEDOUT'];

/**
 * 요청이 서버에서 처리됐는지 알 수 없는 연결 오류인지. 저장 요청이면 이미 저장됐을 수도 있습니다.
 * API 서버와 연결이 끊기면 Vite 프록시는 본문 없는 500, 게이트웨이는 502·504를 줍니다. Spring의 5xx에는 항상 code가 있습니다.
 */
export function isResponseLost(error) {
  const { response, code } = error ?? {};
  return response ? response.status >= 500 && !response.data?.code : LOST_CODES.includes(code);
}

/** 이미 일정을 만든 저장 키로 다른 내용을 보내 거절됐는지. 앞서 응답을 받지 못한 저장이 사실은 성공했다는 뜻입니다. */
export const isSaveKeyReused = (error) => error?.response?.data?.code === 'SAVE_KEY_REUSED';

/** 일정을 연 뒤 다른 창이나 기기에서 먼저 고쳐 수정이 거절됐는지. */
export const isEditConflict = (error) => error?.response?.data?.code === 'ROUTE_EDIT_CONFLICT';

/** 저장된 일정을 고치지 못한 이유. unsure는 바로 앞의 수정 요청이 응답을 받지 못했는지다. 그 요청이 처리됐으면 다시 보낸 수정이 충돌한다. */
export function updateFailure(error, unsure = false) {
  if (isEditConflict(error)) {
    return unsure
      ? '앞서 보낸 저장이 이미 반영됐거나, 다른 곳에서 먼저 고쳤을 수 있습니다. 고친 내용은 이 화면에 그대로 있습니다.'
      : '이 일정을 다른 곳에서 먼저 고쳤습니다. 지금 고친 내용은 저장하지 않았고 이 화면에 그대로 있습니다.';
  }
  if (isResponseLost(error)) {
    return '응답을 받지 못해 일정이 저장됐는지 확인하지 못했습니다. 고친 내용은 이 화면에 그대로 있으니 연결을 확인하고 다시 저장해주세요.';
  }
  return '저장하지 못했습니다. 고친 내용은 이 화면에 그대로 있습니다. 잠시 뒤 다시 저장해주세요.';
}

const CHECK_MY_ROUTES = "새 탭에서 '나의 여행지'(내 일정)를 열어 먼저 확인해주세요.";

/** 새 일정을 저장하지 못한 이유. */
export function createFailure(error) {
  if (isSaveKeyReused(error)) {
    return `앞서 보낸 저장으로 만든 일정이 이미 있을 수 있어 저장하지 않았습니다. 작성한 내용은 이 화면에 그대로 있습니다. ${CHECK_MY_ROUTES} `
      + "일정이 있으면 그 일정을 열어 고치고, 하나 더 만들려면 '새 일정으로 저장'을 눌러주세요.";
  }
  if (isResponseLost(error)) {
    return '응답을 받지 못해 일정이 저장됐는지 확인하지 못했습니다. 작성한 내용은 이 화면에 그대로 있습니다. '
      + `이 화면에서 제목과 일정을 바꾸지 않고 다시 저장하면 일정이 두 개가 되지 않습니다. 내용을 바꾸거나 새로고침했다면 ${CHECK_MY_ROUTES}`;
  }
  return '저장 실패: 서버 에러가 발생했습니다.';
}

const MESSAGES = {
  network: '서버에 연결하지 못했습니다. 연결 상태를 확인해주세요.',
  session: '로그인 상태를 확인하지 못했습니다. 잠시 뒤 다시 시도해주세요.',
  server: '서버에서 요청을 처리하지 못했습니다. 잠시 뒤 다시 시도해주세요.',
  places: 'Google 지도에서 장소 정보를 받지 못했습니다. 잠시 뒤 다시 시도해주세요.',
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
  if (error instanceof PlaceDetailsError) return 'places';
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
