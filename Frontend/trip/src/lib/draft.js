// 저장하지 않은 일정을 이 브라우저에 보관했다가 다시 열 때 돌려준다. 휴대폰은 묻지 않고 탭을 닫기도 한다.
// 장소는 ID와 직접 적은 값만 둔다. 이름과 위치는 이어서 할 때 Google에서 새로 받는다(lib/placeDetails.js의 정책).
// 저장소를 쓸 수 없는 브라우저에서는 조용히 아무것도 하지 않는다. 화면의 나가기 확인은 그대로 남는다.
import { newSaveKey } from './saveKey.js';
import { draftValues, fromResponse, placeIdsOf } from './dayInfo.js';

const PREFIX = 'rp-draft:';
const VERSION = 1;
const KEEP_MS = 14 * 24 * 60 * 60 * 1000; // 로그인이 유지되는 기간과 같다

const LOGINS = 'rp-logins'; // 이 브라우저에서 로그인한 횟수

// ponytail: 새 일정은 계정마다 하나다. 두 탭에서 함께 새로 짜면 나중에 고치는 탭이 덮기 전에 묻는다(findOther).
const keyOf = (memberId, routeId) => `${PREFIX}${memberId ?? 'guest'}:${routeId ?? 'new'}`;

const attempt = (run) => { try { return run(globalThis.localStorage); } catch { return null; } };

// 로그인하기 전의 초안은 그것을 쓴 탭에서, 쓴 뒤 처음 로그인한 회원만 이어서 할 수 있다. 다른 탭과 회원에게는 있다는 것도 알리지 않는다.
// 쓴 탭은 sessionStorage에 초안과 같은 이름으로 표시 { at, login, member }를 둔다. at은 초안을 쓴 때, login은 그때까지의 로그인 횟수,
// member는 처음 로그인한 회원이다. 표시가 없으면 회원에게 보이지 않고, 로그인하지 않은 채 열면 그대로 있다.
const attemptTab = (run) => { try { return run(globalThis.sessionStorage); } catch { return null; } };
const setMark = (key, mark) => attemptTab((tab) => tab.setItem(key, JSON.stringify(mark)));

const RESET = 'rp-draft-reset';
export const draftReset = () => Number(attempt((storage) => storage.getItem(RESET))) || 0;

export const loginCount = () => Number(attempt((storage) => storage.getItem(LOGINS)));

/** 새로 로그인할 때 토큰보다 먼저 부른다. 쓰지 못하면 토큰을 쓰지 못한 때처럼 예외를 던진다. */
export const countLogin = () => globalThis.localStorage.setItem(LOGINS, loginCount() + 1);

/** mark를 남긴 뒤 처음 로그인한 회원인지. 처음 확인할 때 mark에 회원을 적어, 다시 로그인해도 그 회원만 맞다. */
export function isFirstLogin(mark, memberId) {
  if (mark.member === undefined && loginCount() === mark.login + 1) mark.member = memberId;
  return mark.member === memberId;
}

function isWrittenHere(draft, memberId) {
  const mark = attemptTab((tab) => JSON.parse(tab.getItem(draft.key)));
  if (mark?.at !== draft.at || mark.writeId !== draft.writeId || !isFirstLogin(mark, memberId)) return false;
  setMark(draft.key, mark);
  return true;
}

// viewer는 이 초안을 찾은 사람이다. 화면을 연 채 로그인하면 앞서 찾은 것을 그대로 보이지 않게 한다.
function parseDraft(key, text, viewer, now) {
  const draft = attempt(() => JSON.parse(text ?? 'null'));
  const isUsable = draft?.version === VERSION && now - draft.at < KEEP_MS && Array.isArray(draft.places) && Array.isArray(draft.days);
  return isUsable ? { ...draft, key, text, viewer: viewer ?? null } : null;
}

/**
 * 지금 내용을 보관할 모양 { key, text, at }으로 만든다. info는 { content, trip, reviewed, editVersion }이고 의미는 pages/MapPage.jsx에 있다.
 * itinerary의 day0(날짜를 정하지 않은 장소)도 함께 보관한다.
 */
function pack(memberId, routeId, { itinerary, dayInfo, count, ...info }, now) {
  // 서로 다른 탭에서 같은 밀리초에 쓴 게스트 초안도 구분한다. 기존 초안은 양쪽에 writeId가 없다.
  const writeId = memberId == null ? newSaveKey() : undefined;
  const text = JSON.stringify({ ...info, ...draftValues(itinerary, dayInfo, count), version: VERSION, at: now, writeId });
  return { key: keyOf(memberId, routeId), text, at: now, writeId };
}

/**
 * 지금 내용(pack의 info)을 보관한다. 보관한 것 { key, text, at }을 돌려주고, 쓰지 못했으면 null이고 앞서 보관한 것은 그대로다.
 * mark는 로그인하기 전의 것을 보관할 때 이 탭에 남길 { login, member }다.
 */
export function keepDraft(memberId, routeId, info, now = Date.now(), mark = { login: loginCount() }) {
  const draft = pack(memberId, routeId, info, now);
  const done = attempt((storage) => { storage.setItem(draft.key, draft.text); return draft; });
  if (done && (memberId ?? null) === null) setMark(draft.key, { ...mark, at: now, writeId: draft.writeId });
  return done;
}

/** 이 화면에 열려 있는 로그인 전의 내용을 memberId에게 물어볼 초안으로 만든다. 보관하지는 않는다. */
export function offerDraft(memberId, routeId, info, now = Date.now()) {
  const { key, text } = pack(null, routeId, info, now);
  return parseDraft(key, text, memberId, now);
}

/**
 * 보관한 내용. 없거나 오래됐거나 읽을 수 없으면 null이고 지운다. 이 탭에서 로그인하기 전에 짜던 것도 있으면 나중에 고친 쪽이다.
 * key와 text는 dropFound가 쓴다.
 */
export function findDraft(memberId, routeId, now = Date.now()) {
  let latest = null;
  for (const key of new Set([keyOf(memberId, routeId), keyOf(null, routeId)])) {
    const draft = parseDraft(key, attempt((storage) => storage?.getItem(key)), memberId, now);
    if (!draft) attempt((storage) => storage?.removeItem(key));
    else if ((!isGuestCopy(draft, memberId, routeId) || isWrittenHere(draft, memberId)) && (!latest || draft.at > latest.at)) latest = draft;
  }
  return latest;
}

/** 보관할 자리에 있는, 이 화면이 보관하거나 연 것(mine)이 아닌 초안. 덮기 전에 묻는다. */
export function findOther(memberId, routeId, mine, now = Date.now()) {
  const key = keyOf(memberId, routeId);
  const text = attempt((storage) => storage.getItem(key));
  return text === null || mine.some((draft) => draft?.text === text) ? null : parseDraft(key, text, memberId, now);
}

/** findDraft나 keepDraft가 돌려준 그것만 지운다. 그 뒤 다른 탭에서 고쳤으면 그대로 둔다. */
export const dropFound = (draft) => attempt((storage) => {
  if (draft && storage.getItem(draft.key) === draft.text) storage.removeItem(draft.key);
});

/** 로그인한 회원에게 남아 있는, 로그인하기 전의 사본인지. */
export const isGuestCopy = (draft, memberId, routeId) => (memberId ?? null) !== null && draft?.key === keyOf(null, routeId);

/** 로그아웃하면 이 브라우저에 보관한 일정과 이 탭의 표시를 모두 지운다. */
export function dropAllDrafts() {
  [attempt, attemptTab].forEach((use) => use((storage) => Object.keys(storage ?? {})
    .filter((key) => key.startsWith(PREFIX)).forEach((key) => storage.removeItem(key))));
  // 다른 탭의 자동 보관을 중단한다. 로그인 만료는 명시적 로그아웃과 구분한다.
  attempt((storage) => storage.setItem(RESET, draftReset() + 1));
}

/** 이어서 할 때 조회할 Google 장소 ID. */
export const draftPlaceIds = (draft) => placeIdsOf({ places: [...draft.places, draft.unassigned], days: draft.days });

/** 보관한 장소 수. 숙소와 다른 플랜은 세지 않는다. */
export const draftSize = (draft) => draft.places.flat().length + draft.unassigned.length;

/** 보관한 내용을 화면 데이터 { itinerary, dayInfo }로 바꾼다. details는 loadPlaceDetails(draftPlaceIds(draft))의 결과다. */
export function openDraft(draft, details) {
  const { schedule, dayInfo } = fromResponse({ places: [...draft.places, draft.unassigned], days: draft.days }, details);
  const unassigned = schedule.pop();
  return {
    itinerary: { ...(unassigned.length && { day0: unassigned }), ...Object.fromEntries(schedule.map((places, i) => [`day${i + 1}`, places])) },
    dayInfo,
  };
}
