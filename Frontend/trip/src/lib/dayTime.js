// 하루의 이동 시간, 머무는 시간, 도착과 출발 시각을 계산하고 직접 적은 값을 넣는다. 원본은 바꾸지 않는다.
// 모르는 시간은 다른 값으로 채우지 않고 미입력으로 센다. 분은 모두 정수다.
import { calcDistance } from '../utils/calcDistance.js';
import { emptyDayInfo } from './dayInfo.js';
import { sameItinerary } from './dayPlans.js';
import { hasPosition } from './placeDetails.js';

export const MODE_NAMES = { WALK: '도보', TRANSIT: '전철', BUS: '버스', CAR: '자동차' };
export const MAX_MINUTES = 1440;

const DAY = 1440;
const WALK_LIMIT_MIN = 20; // 걸어서 이보다 오래 걸리면 전철을 기본으로 고른다
const WALK_LIMIT_M = 1200; // 도보 시간을 모를 때 쓰는 직선거리

// 보통 관람 시간(분). 앞의 종류를 먼저 본다. 여유를 두어 1.5배를 기본값으로 쓴다.
const VISITS = [
  [160, ['amusement_park', 'theme_park', 'water_park']],
  [80, ['museum', 'art_gallery', 'aquarium', 'zoo', 'botanical_garden']],
  [60, ['shopping_mall', 'department_store', 'market', 'spa', 'public_bath']],
  [10, ['train_station', 'subway_station', 'transit_station', 'bus_station', 'convenience_store']],
  [30, ['shinto_shrine', 'buddhist_temple', 'place_of_worship', 'church', 'hindu_temple', 'mosque', 'synagogue']],
];
const USUAL_VISIT = 40; // 관광지, 공원, 음식점, 카페와 종류를 모르는 곳

/** 직접 적지 않은 장소에 머무는 시간. */
export function usualStay({ types, type }) {
  const kinds = [...(types ?? []), type];
  const [visit] = VISITS.find(([, names]) => names.some((name) => kinds.includes(name))) ?? [USUAL_VISIT];
  return visit * 1.5;
}

const minutesOf = (time) => {
  const [, hour, minute] = /^(\d{2}):(\d{2})/.exec(time ?? '') ?? [];
  return hour ? Number(hour) * 60 + Number(minute) : null;
};

/** 95 → '1시간 35분' */
export const durationText = (min) => [min >= 60 && `${Math.floor(min / 60)}시간`, (min % 60 || min === 0) && `${min % 60}분`].filter(Boolean).join(' ');

/** 남는 분 → '1시간 47분 남음', 음수면 '20분 초과' */
export const leftText = (min) => `${durationText(Math.abs(min))} ${min < 0 ? '초과' : '남음'}`;

/** 그날 0시부터 센 분 → '14:05'. 모르면 null. */
export function clockText(min) {
  if (min === null) return null;
  const pad = (n) => String(n).padStart(2, '0');
  return `${min >= DAY ? '다음 날 ' : ''}${pad(Math.floor(min / 60) % 24)}:${pad(min % 60)}`;
}

/** 한 장소에 머무는 시간. 직접 적지 않았으면 기본값이다. */
export const stayOf = (place) => (Number.isFinite(place.stayMin) ? place.stayMin : usualStay(place));

/** from에서 to로 가는 구간 { from, to, mode, min, source }. travel은 저장된 이동 값이고, 시간을 모르면 min이 null이다. */
export function legOf(from, to, travel, timeBetween) {
  const located = hasPosition(from) && hasPosition(to);
  const meters = located ? calcDistance(from.lat, from.lng, to.lat, to.lng) : Infinity;
  const found = located ? (meters === 0 ? { mode: 'WALK', min: 0 } : timeBetween(from, to)) : null;
  if (travel && Number.isFinite(travel.min)) {
    return { from, to, mode: travel.mode, min: travel.min, source: travel.source === 'manual' ? 'manual' : 'auto' };
  }
  const isWalk = found?.mode === 'WALK' ? found.min <= WALK_LIMIT_MIN : meters <= WALK_LIMIT_M;
  const mode = travel?.mode ?? (found && found.mode !== 'WALK' ? found.mode : isWalk ? 'WALK' : 'TRANSIT');
  const known = found?.mode === mode;
  return { from, to, mode, min: known ? found.min : null, source: known ? 'auto' : null };
}

/**
 * 하루의 시간. start와 end는 출발하는 숙소와 돌아갈 숙소(lib/lodging.js의 dayEnds)이고, 없는 쪽의 이동은 세지 않는다.
 * timeBetween(from, to)는 받은 이동 시간 { mode, min } 또는 null이다(lib/routeTimes.js).
 *
 * stops: [{ place, leg, stayMin, isUsual, arrive, leave, rest }]. leg는 앞에서 오는 이동이고 그날 처음이면 null,
 *        rest는 그곳에 머무는 시간부터 하루가 끝날 때까지 { min, missing }이다.
 * leg, back: { from, to, mode, min, source }. source는 'manual', 'auto', 모르면 null(min도 null). back은 숙소로 돌아가는 이동이다.
 * missing: 시간을 모르는 구간 수. travelMin, stayMin, totalMin, leftMin에는 이 구간이 빠져 있다.
 * arrive, leave, finish: 그날 0시부터 센 분. 시작 시각이 없거나 앞에 모르는 구간이 있으면 null.
 * leftMin: 돌아갈 시각까지 남는 시간. 음수면 초과한 시간이고, 두 시각이 모두 있어야 한다.
 */
export function dayTime({ places, start = null, end = null, startTime = null, endTime = null }, timeBetween = () => null) {
  const legs = places.map((place, i) => {
    const from = i ? places[i - 1] : start;
    return from ? legOf(from, place, place.travel, timeBetween) : null;
  });
  const back = end && places.length ? legOf(places.at(-1), end, places.at(-1).returnTravel, timeBetween) : null;
  const begin = minutesOf(startTime);
  const after = (clock, leg) => (clock === null || leg?.min === null ? null : clock + (leg?.min ?? 0));

  let clock = begin;
  const stops = places.map((place, i) => {
    const isUsual = !Number.isFinite(place.stayMin);
    const stayMin = stayOf(place);
    const arrive = after(clock, legs[i]);
    clock = arrive === null ? null : arrive + stayMin;
    return { place, leg: legs[i], stayMin, isUsual, arrive, leave: clock };
  });
  const finish = places.length ? after(clock, back) : null;

  let rest = { min: back?.min ?? 0, missing: back?.min === null ? 1 : 0 };
  for (let i = stops.length - 1; i >= 0; i--) {
    stops[i].rest = { min: rest.min + stops[i].stayMin, missing: rest.missing };
    rest = { min: stops[i].rest.min + (legs[i]?.min ?? 0), missing: rest.missing + (legs[i]?.min === null ? 1 : 0) };
  }
  const stayMin = stops.reduce((sum, stop) => sum + stop.stayMin, 0);
  const until = minutesOf(endTime);
  const window = begin === null || until === null ? null : until - begin + (until < begin ? DAY : 0); // 자정을 넘겨 돌아온다
  return {
    stops, back, finish, stayMin, travelMin: rest.min - stayMin, totalMin: rest.min, missing: rest.missing,
    leftMin: window === null ? null : window - rest.min,
  };
}

/**
 * 직접 적은 값만으로 아는 하루의 끝(그날 0시부터 센 분). 모르면 null. 서버가 목록에 주는 lastDayEndMinute와 같은 규칙이다.
 * 이동과 머무는 시간을 모두 적었으면 그 합이고, 하나라도 비었으면 적어 둔 돌아갈 시각이다. 받은 시간과 기본값은 쓰지 않는다.
 */
export function writtenEnd({ places, start = null, startTime = null, endTime = null }) {
  const begin = minutesOf(startTime);
  if (begin === null || !places.length) return null;
  const isWritten = places.every(({ travel, stayMin }, i) => Number.isFinite(stayMin)
    && ((i === 0 && !start) || (travel?.source === 'manual' && Number.isFinite(travel.min))));
  if (isWritten) return dayTime({ places, start, startTime }).finish;
  const until = minutesOf(endTime);
  return until === null ? null : until + (until < begin ? DAY : 0);
}

/** 그 자리의 장소에 values(travel, returnTravel, stayMin)를 넣는다. 순서는 그대로이므로 확인한 일정은 확인한 상태로 둔다. */
export function setPlaceTime({ itinerary, review }, day, index, values) {
  const next = { ...itinerary, [day]: itinerary[day].with(index, { ...itinerary[day][index], ...values }) };
  return { itinerary: next, review: sameItinerary(review?.itinerary, itinerary) ? { ...review, itinerary: next } : review };
}

/** 그날의 시작 시각이나 돌아갈 시각을 바꾼다. */
export const setDayTime = (dayInfo, day, values) => ({ ...dayInfo, [day]: { ...emptyDayInfo(), ...dayInfo[day], ...values } });
