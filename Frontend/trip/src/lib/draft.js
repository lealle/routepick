// 저장하지 않은 일정을 이 브라우저에 보관했다가 다시 열 때 돌려준다. 휴대폰은 묻지 않고 탭을 닫기도 한다.
// 장소는 ID와 직접 적은 값만 둔다. 이름과 위치는 이어서 할 때 Google에서 새로 받는다(lib/placeDetails.js의 정책).
// 저장소를 쓸 수 없는 브라우저에서는 조용히 아무것도 하지 않는다. 화면의 나가기 확인은 그대로 남는다.
import { draftValues, fromResponse, placeIdsOf } from './dayInfo.js';

const PREFIX = 'rp-draft:';
const VERSION = 1;
const KEEP_MS = 14 * 24 * 60 * 60 * 1000; // 로그인이 유지되는 기간과 같다

// ponytail: 새 일정은 계정마다 하나다. 두 탭에서 함께 새로 짜면 나중에 고친 탭의 것이 남는다.
const keyOf = (memberId, routeId) => `${PREFIX}${memberId ?? 'guest'}:${routeId ?? 'new'}`;

const attempt = (run) => { try { return run(globalThis.localStorage); } catch { return null; } };

/**
 * 지금 내용을 보관한다. info는 { content, trip, reviewed, editVersion }이고 의미는 pages/MapPage.jsx에 있다.
 * itinerary의 day0(날짜를 정하지 않은 장소)도 함께 보관한다. 보관한 것 { key, text, at }을 돌려주고, 쓰지 못했으면 null이고 앞서 보관한 것은 그대로다.
 */
export function keepDraft(memberId, routeId, { itinerary, dayInfo, count, ...info }, now = Date.now()) {
  const text = JSON.stringify({ ...info, ...draftValues(itinerary, dayInfo, count), version: VERSION, at: now });
  const key = keyOf(memberId, routeId);
  return attempt((storage) => {
    storage.setItem(key, text);
    return { key, text, at: now };
  });
}

/** 보관한 내용. 없거나 오래됐거나 읽을 수 없으면 null이고 지운다. 로그인하기 전에 짜던 것도 있으면 나중에 고친 쪽이다. key와 text는 dropFound가 쓴다. */
export function findDraft(memberId, routeId, now = Date.now()) {
  let latest = null;
  for (const key of new Set([keyOf(memberId, routeId), keyOf(null, routeId)])) {
    const text = attempt((storage) => storage?.getItem(key));
    const draft = attempt(() => JSON.parse(text ?? 'null'));
    const isUsable = draft?.version === VERSION && now - draft.at < KEEP_MS && Array.isArray(draft.places) && Array.isArray(draft.days);
    if (!isUsable) attempt((storage) => storage?.removeItem(key));
    else if (!latest || draft.at > latest.at) latest = { ...draft, key, text };
  }
  return latest;
}

/** findDraft나 keepDraft가 돌려준 그것만 지운다. 그 뒤 다른 탭에서 고쳤으면 그대로 둔다. */
export const dropFound = (draft) => attempt((storage) => {
  if (draft && storage.getItem(draft.key) === draft.text) storage.removeItem(draft.key);
});

/** 로그인한 회원에게 남아 있는, 로그인하기 전의 사본인지. */
export const isGuestCopy = (draft, memberId, routeId) => (memberId ?? null) !== null && draft?.key === keyOf(null, routeId);

/** 로그아웃하면 이 브라우저에 보관한 일정을 모두 지운다. */
export const dropAllDrafts = () => attempt((storage) => Object.keys(storage ?? {})
  .filter((key) => key.startsWith(PREFIX)).forEach((key) => storage.removeItem(key)));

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
