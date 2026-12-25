// 밤마다 묵는 숙소. 값은 dayInfo[day].lodging에 있고, 하루는 전날 밤 숙소에서 시작해 그날 밤 숙소로 끝난다.
// count는 여행 일수다. 마지막 날에는 밤이 없다. 원본은 바꾸지 않는다.
import { orderDay } from './dayOrder.js';
import { emptyDayInfo } from './dayInfo.js';
import { sameItinerary } from './dayPlans.js';
import { googlePlaceIdOf } from './itinerary.js';
import { hasPosition } from './placeDetails.js';

// 직접 찍은 숙소는 다시 열 때마다 밤마다 다른 id를 받으므로 위치로 비교한다.
const keyOf = (place) => googlePlaceIdOf(place) ?? `${place.lat},${place.lng}`;
const nightNumbers = (count) => Array.from({ length: Math.max(count - 1, 0) }, (_, i) => i + 1);

// 기간을 줄이면 마지막 날이 된 날의 숙소가 남아 있을 수 있다. 다시 늘리면 돌아오도록 지우지 않고 여기서 가린다.
const lodgingOn = (dayInfo, night, count) => (night >= 1 && night < count && dayInfo?.[`day${night}`]?.lodging) || null;

/** 그날 출발하는 숙소와 돌아갈 숙소. 없으면 null. day는 1부터다. */
export const dayEnds = (dayInfo, day, count) => ({ start: lodgingOn(dayInfo, day - 1, count), end: lodgingOn(dayInfo, day, count) });

/** 서로 다른 숙소와 묵는 밤 [{ place, nights }]. */
export function lodgingsOf(dayInfo, count) {
  const found = new Map();
  for (const night of nightNumbers(count)) {
    const place = lodgingOn(dayInfo, night, count);
    if (!place) continue;
    if (!found.has(keyOf(place))) found.set(keyOf(place), { place, nights: [] });
    found.get(keyOf(place)).nights.push(night);
  }
  return [...found.values()];
}

/** 이 장소가 숙소이면 { place, nights }, 아니면 null. */
export const findLodging = (dayInfo, place, count) => lodgingsOf(dayInfo, count).find((lodging) => keyOf(lodging.place) === keyOf(place)) ?? null;

/** [1, 2, 4] → '1~2, 4일차 밤 숙소' */
export function nightsText(nights) {
  const ranges = [];
  for (const night of nights) {
    if (ranges.at(-1)?.[1] === night - 1) ranges.at(-1)[1] = night;
    else ranges.push([night, night]);
  }
  return `${ranges.map(([from, to]) => (from === to ? from : `${from}~${to}`)).join(', ')}일차 밤 숙소`;
}

const withoutReturn = (places) => (places?.at(-1)?.returnTravel ? places.with(-1, { ...places.at(-1), returnTravel: null }) : places);
const withoutStart = (places) => (places?.[0]?.travel ? places.with(0, { ...places[0], travel: null }) : places);

/** 그 밤의 숙소와 이어진 이동(그날 마지막 장소의 returnTravel, 다음 날 첫 장소의 travel)을 비운다. 비울 것이 없으면 그대로 돌려준다. */
export function clearNightTravel(itinerary, nights) {
  let result = itinerary;
  const change = (day, clear) => {
    const places = clear(result[day]);
    if (places !== result[day]) result = { ...result, [day]: places };
  };
  for (const night of nights) {
    change(`day${night}`, withoutReturn);
    change(`day${night + 1}`, withoutStart);
  }
  return result;
}

/**
 * night일차 밤의 숙소를 place로 바꾸고(null이면 지우고) 이어진 이동 값을 비운다.
 * 정한 숙소가 하나도 없을 때는 모든 밤을 place로 채운다. review는 map.jsx의 확인 상태다.
 */
export function changeLodging({ dayInfo, itinerary, review }, night, place, count) {
  const first = place && !lodgingsOf(dayInfo, count).length;
  const nights = first ? nightNumbers(count) : [night];
  const same = (n) => { const now = lodgingOn(dayInfo, n, count); return now && place ? keyOf(now) === keyOf(place) : now === place; };
  const moved = nights.filter((n) => !same(n));

  const nextInfo = { ...dayInfo };
  const infoOf = (day) => ({ ...emptyDayInfo(), ...nextInfo[day] });
  const changePlans = (day, clear) => {
    if (!nextInfo[day]?.otherPlans?.length) return;
    nextInfo[day] = { ...nextInfo[day], otherPlans: nextInfo[day].otherPlans.map((plan) => ({ ...plan, places: clear(plan.places) })) };
  };
  for (const n of nights) nextInfo[`day${n}`] = { ...infoOf(`day${n}`), lodging: place };
  for (const n of moved) {
    changePlans(`day${n}`, withoutReturn);
    changePlans(`day${n + 1}`, withoutStart);
  }

  const next = clearNightTravel(itinerary, moved);
  // 순서는 그대로이므로 확인한 일정은 확인한 상태로 둔다. 복원할 일정에도 옛 숙소의 이동을 남기지 않는다.
  const nextReview = !sameItinerary(review?.itinerary, itinerary) ? review : { ...review, itinerary: next,
    ...(review.before && { before: { ...review.before, itinerary: clearNightTravel(review.before.itinerary, moved) } }) };
  return { dayInfo: nextInfo, itinerary: next, review: nextReview };
}

/**
 * 숙소가 있는 날만 숙소를 시작과 끝으로 고정해 순서를 다시 정한다. 숙소가 없는 날은 그대로 둔다.
 * ends는 자리를 지킬 장소다(lib/itinerary.js의 tripEnds). 첫날은 ends.first에서 시작하고 마지막 날은 ends.last에서 끝난다.
 */
export function orderByLodging(itinerary, dayInfo, count, ends = {}) {
  const located = (place) => (place && hasPosition(place) ? place : null);
  let result = itinerary;
  for (let day = 1; day <= count; day++) {
    const places = itinerary[`day${day}`] ?? [];
    const { start, end } = dayEnds(dayInfo, day, count);
    const first = (day === 1 && ends.first !== null && places.find(({ id }) => id === ends.first)) || null;
    const last = (day === count && ends.last !== null && places.find(({ id }) => id === ends.last)) || null;
    const middle = places.filter((place) => place !== first && place !== last);
    const ordered = [first, ...orderDay(middle, { start: first ?? located(start), end: last ?? located(end) }), last].filter(Boolean);
    if (ordered.every((place, i) => place === places[i])) continue;
    result = { ...result, [`day${day}`]: ordered.map((place, i) => {
      const moved = { ...place, visit_order: i + 1 };
      delete moved.dist_from_prev_km; // 앞 장소가 달라졌을 수 있다
      return moved;
    }) };
  }
  return result;
}
