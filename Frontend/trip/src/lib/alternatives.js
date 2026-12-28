// 못 가게 된 장소 대신 갈 근처 장소를 찾아 고르고, 같은 자리에 바꿔 넣는다. 받은 정보는 저장하지 않는다.
import { calcDistance } from '../utils/calcDistance.js';
import { dropStaleTravel } from './dayInfo.js';
import { diningRank } from './diningFirst.js';
import { findPlace, hasPlace, lockDay, unlockDay } from './itinerary.js';
import { nearbyOnce, receivedPlace } from './mapsPlaces.js';
import { hoursOn } from './openingHours.js';

const RADIUS = 700; // 주변 맛집의 처음 반경과 같아야 이미 받은 음식점을 다시 묻지 않는다
const TYPES = ['tourist_attraction', 'restaurant'];
const LIMIT = 3;

/** 위치 주변의 관광지와 음식점. 처음 찾는 자리면 종류마다 한 번씩, 많아야 두 번 묻는다. [{ place, openingPeriods, currentHours }] */
export async function findAround(lib, { lat, lng }) {
  const lists = await Promise.all(TYPES.map((type) => nearbyOnce(lib, { lat, lng }, RADIUS, type)));
  const found = new Map();
  lists.forEach((items, i) => items.forEach((item) => {
    if (found.has(item.place_id)) return;
    const { openingPeriods, currentHours } = receivedPlace(item.place_id) ?? {};
    found.set(item.place_id, {
      place: {
        id: item.place_id, name: item.name, lat: item.geometry.location.lat(), lng: item.geometry.location.lng(),
        formatted_address: item.formatted_address, rating: item.rating || 0, reviews: item.user_ratings_total || 0,
        photos: item.photos, types: item.types, type: TYPES[i],
      },
      openingPeriods, currentHours,
    });
  }));
  return [...found.values()];
}

// 리뷰가 적으면 평점을 3.5에 가깝게 보고(리뷰 50개를 더한 평균), 100m 멀어질 때마다 0.1점을 뺀다.
const scoreOf = ({ place, distance }) => {
  const reviews = place.rating ? place.reviews || 0 : 0;
  return ((place.rating || 0) * reviews + 3.5 * 50) / (reviews + 50) - distance / 1000;
};

const isDining = ({ place }) => diningRank(place.types) === 0;
const isVenue = ({ place }) => place.type === 'restaurant' && diningRank(place.types) === 2; // 음식점으로 찾았지만 호텔이나 쇼핑몰인 곳

/**
 * 대신 갈 곳을 세 곳까지 고른다. [{ place, distance(m), hours }]
 * 일정에 있는 곳과 방문할 날(요일 weekday, 날짜 date)에 쉬는 곳은 뺀다. 관광지와 음식점이 모두 있으면 적어도 한 곳씩 넣는다.
 * 남은 곳에 음식점이 본업인 곳이 있으면 음식점이 딸린 호텔이나 쇼핑몰은 맨 뒤로 보낸다.
 */
export function pickAlternatives(found, { center, itinerary, weekday, date }) {
  const ranked = found
    .filter(({ place }) => !hasPlace(itinerary, place))
    .map(({ place, openingPeriods, currentHours }) => ({
      place, distance: calcDistance(center.lat, center.lng, place.lat, place.lng),
      hours: weekday ? hoursOn(openingPeriods, weekday, { current: currentHours, date }) : null,
    }))
    .filter(({ hours }) => !hours?.closed)
    .sort((a, b) => scoreOf(b) - scoreOf(a));
  const hasDining = ranked.some(isDining);
  const ordered = hasDining ? [...ranked.filter((item) => !isVenue(item)), ...ranked.filter(isVenue)] : ranked;
  const picked = ordered.slice(0, LIMIT);
  const rest = ordered.slice(LIMIT);
  let other = rest.find(({ place }) => picked.every((item) => item.place.type !== place.type));
  // 음식점이 관광지로도 나와 관광지로 남아 있으면 음식점 자리를 호텔 대신 그곳으로 채운다
  if (hasDining && other && isVenue(other)) other = picked.some(isDining) ? null : rest.find(isDining);
  return other ? [...picked.slice(0, -1), other] : picked;
}

const replace = (itinerary, old, next) => {
  const at = findPlace(itinerary, old);
  return at ? { ...itinerary, [at.dayKey]: itinerary[at.dayKey].with(at.index, next) } : itinerary;
};

/** old가 있던 날짜와 순서에 next를 넣는다. 필수·선택은 물려받고 머무는 시간과 앞뒤 이동은 비운다. */
export const swapPlace = (itinerary, old, next) => dropStaleTravel(itinerary, replace(itinerary, old, {
  ...next, stayMin: null, optional: old.optional === true, travel: null, returnTravel: null,
}));

/**
 * 바꿔 넣기를 되돌린 일정. swap은 { before, after, from, to }이다. 되돌릴 수 없으면 null.
 * 그사이 일정을 고쳤으면 고친 내용은 두고 그 자리의 장소만 되돌린다.
 */
export function undoSwap(itinerary, { before, after, from, to }) {
  if (itinerary === after) return before;
  if (!hasPlace(itinerary, to) || hasPlace(itinerary, from)) return null;
  return dropStaleTravel(itinerary, replace(itinerary, to, { ...from, travel: null, returnTravel: null }));
}

/** 날짜 고정을 바꿔 넣은 장소로 옮긴다. */
export const moveLock = (locks, from, to) => (locks.has(from) ? lockDay(unlockDay(locks, from), to, locks.get(from)) : locks);
