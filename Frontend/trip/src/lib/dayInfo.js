// 서버의 저장 형식과 화면 데이터를 서로 바꾼다. 원본은 바꾸지 않는다.
// dayInfo는 { day1: { startTime, endTime, lodging, plan, otherPlans: [{ plan, places }], spare }, ... }이다.
// 값이 없는 날은 emptyDayInfo()와 같다. 숙소와 장소는 일정과 같은 장소 객체다.
import { distinctDays, fromDays, googlePlaceIdOf, toDays } from './itinerary.js';
import { hasPosition } from './placeDetails.js';

/** 하루의 기본값: A안 하나, 나머지 빈 값. */
export const emptyDayInfo = () => ({ startTime: null, endTime: null, lodging: null, plan: 'A', otherPlans: [], spare: [] });

/** 지도에서 직접 찍어 이름과 좌표를 우리가 저장하는 장소인지. */
export const isCustomPlace = (place) => !googlePlaceIdOf(place)
  && (place.isCustom === true || String(place.id).startsWith('custom-'));

const infoOf = (dayInfo, day) => ({ ...emptyDayInfo(), ...dayInfo?.[day] });
const placesIn = ({ lodging, otherPlans, spare }) => [lodging, ...otherPlans.flatMap(({ places }) => places), ...spare].filter(Boolean);

/** 고른 안 말고 숙소, 다른 안, 남은 장소에 있는 모든 장소. */
export const dayInfoPlaces = (dayInfo) => Object.keys(dayInfo ?? {}).flatMap((day) => placesIn(infoOf(dayInfo, day)));

/** 숙소, 다른 안, 남은 장소를 모두 change로 바꾼다. */
export const mapDayInfo = (dayInfo, change) => Object.fromEntries(Object.keys(dayInfo).map((day) => {
  const info = infoOf(dayInfo, day);
  return [day, { ...info, lodging: info.lodging && change(info.lodging), spare: info.spare.map(change),
    otherPlans: info.otherPlans.map(({ plan, places }) => ({ plan, places: places.map(change) })) }];
}));

/** 저장할 수 없는 장소. Google 장소 ID가 없고, 이름과 위치가 있는 직접 찍은 장소도 아니다. */
export const unsavablePlaces = (itinerary, dayInfo) => [...Object.values(itinerary).flat(), ...dayInfoPlaces(dayInfo)]
  .filter((place) => !googlePlaceIdOf(place) && !(isCustomPlace(place) && place.name?.trim() && hasPosition(place)));

const spotOf = (place) => (isCustomPlace(place)
  ? { placeId: null, custom: { name: place.name, lat: place.lat, lng: place.lng } }
  : { placeId: googlePlaceIdOf(place), custom: null });

// 분과 출처는 함께만 보낸다. 출처를 모르는 시간은 Google에서 받은 값일 수 있어 저장하지 않는다.
const travelOf = (travel) => {
  if (!travel?.mode) return null;
  const known = Number.isFinite(travel.min) && Boolean(travel.source);
  return { mode: travel.mode, min: known ? travel.min : null, source: known ? travel.source : null };
};

const itemOf = (place, index, places) => ({
  ...spotOf(place),
  stayMin: place.stayMin ?? null,
  optional: place.optional === true,
  travel: travelOf(place.travel),
  returnTravel: index === places.length - 1 ? travelOf(place.returnTravel) : null,
});

const daysOf = (dayInfo, count) => Array.from({ length: count }, (_, i) => {
  const { startTime, endTime, lodging, plan, otherPlans, spare } = infoOf(dayInfo, `day${i + 1}`);
  return {
    startTime: startTime || null, endTime: endTime || null, plan,
    lodging: lodging && i < count - 1 ? spotOf(lodging) : null, // 마지막 날 밤에는 묵지 않는다
    otherPlans: otherPlans.map(({ plan: name, places }) => ({ plan: name, places: places.map(itemOf) })),
    spare: spare.map(itemOf),
  };
});

/** 저장 요청의 places와 days. count는 저장할 일수다. */
export function toPayload(itineraryByDay, dayInfo, count) {
  const places = toDays(itineraryByDay, count).map((day) => day.map((place, index) => {
    const item = itemOf(place, index, day);
    if (item.custom) return { ...item, orderIndex: index };
    return {
      ...item,
      placeName: place.name || place.placeName, // name이 없으면 placeName 확인
      // 주소도 formatted_address, vicinity, address 등 다양할 수 있음
      formattedAddress: place.formatted_address || place.vicinity || place.address || '주소 정보 없음',
      lat: typeof place.lat === 'function' ? place.lat() : (place.geometry?.location?.lat ? place.geometry.location.lat() : place.lat),
      lng: typeof place.lng === 'function' ? place.lng() : (place.geometry?.location?.lng ? place.geometry.location.lng() : place.lng),
      reviews: place.rating || 0,
      orderIndex: index,
    };
  }));
  return { places, days: daysOf(dayInfo, count) };
}

/** 저장되는 값만 담은 문자열. 저장하지 않은 변경이 있는지 비교할 때 쓴다. */
export const savedValues = (itinerary, dayInfo, count) => JSON.stringify([
  toDays(itinerary, count).map((places) => places.map((place, i) => [googlePlaceIdOf(place) ?? place.id, itemOf(place, i, places)])),
  daysOf(dayInfo, count),
]);

/**
 * 브라우저에 보관할 { places, unassigned, days }. 모양은 서버 응답과 같아 fromResponse로 다시 연다.
 * Google에서 받은 이름, 주소, 위치는 넣지 않는다. ID도 직접 찍은 위치도 없는 장소는 다시 찾을 수 없어 뺀다.
 */
export function draftValues(itinerary, dayInfo, count) {
  const reopen = ({ placeId, ...item }) => ({ ...item, googlePlaceId: placeId });
  const listOf = (places) => places.map(itemOf).filter(({ placeId, custom }) => placeId || custom).map(reopen);
  return {
    places: toDays(itinerary, count).map(listOf),
    unassigned: listOf(itinerary.day0 ?? []),
    days: daysOf(dayInfo, count).map((day, i) => {
      const { otherPlans, spare } = infoOf(dayInfo, `day${i + 1}`);
      return { ...day, lodging: day.lodging && reopen(day.lodging), spare: listOf(spare),
        otherPlans: otherPlans.map(({ plan, places }) => ({ plan, places: listOf(places) })) };
    }),
  };
}

/** 응답에 있는 모든 Google 장소 ID. 숙소와 다른 안도 포함한다. */
export const placeIdsOf = ({ places, days }) => [
  ...places.flat(),
  ...(days ?? []).flatMap((day) => placesIn({ ...emptyDayInfo(), ...day })),
].map((place) => place.googlePlaceId).filter(Boolean);

/** 서버 응답을 화면 데이터로 바꾼다. details는 loadPlaceDetails(placeIdsOf(data))의 결과다. */
export function fromResponse(data, details) {
  let customs = 0;
  const toPlace = (dto) => {
    const values = { stayMin: dto.stayMin ?? null, optional: dto.optional === true, travel: dto.travel ?? null,
      returnTravel: dto.returnTravel ?? null, orderIndex: dto.orderIndex };
    if (dto.custom) {
      const { name, lat, lng } = dto.custom;
      return { ...values, id: `custom-saved-${++customs}`, isCustom: true, name, lat, lng,
        formatted_address: '지도에서 선택된 위치', rating: 0, user_ratings_total: 0, photos: [] };
    }
    const { name, address, lat, lng, rating, reviews, types } = details.get(dto.googlePlaceId);
    return {
      ...values,
      place_id: dto.googlePlaceId,       // Google ID
      id: dto.id ?? dto.googlePlaceId,   // DB ID. 숙소에는 없다
      name,
      formatted_address: address,
      lat,
      lng,
      rating,
      user_ratings_total: reviews,
      reviews, // 장소 목록은 이 이름으로 리뷰 수를 읽는다
      types,
      // 사진도 DB에 저장하지 않는다. PlacePhoto가 place_id로 새로 받는다.
    };
  };
  return {
    schedule: distinctDays(data.places.map((day) => day.map(toPlace))),
    dayInfo: mapDayInfo(fromDays(data.days ?? data.places.map(emptyDayInfo)), toPlace),
  };
}

/** before에서 직접 적은 이동 시간 중 after에서 비게 된 것의 수. after에 없는 장소는 세지 않는다. */
export function clearedTravels(before, after) {
  const now = new Map(Object.values(after).flat().map((place) => [place.id, place]));
  return Object.values(before).flat().flatMap((place) => ['travel', 'returnTravel']
    .filter((key) => place[key]?.source === 'manual' && now.has(place.id) && !now.get(place.id)[key])).length;
}

/**
 * 장소의 순서나 날짜가 바뀐 뒤, 앞 장소가 달라진 travel과 더는 마지막이 아닌 장소의 returnTravel을 버린다.
 * 이동 값 객체가 before에서 어느 구간의 것이었는지로 판단하므로, 새로 넣은 값과 되돌린 일정의 값은 남는다.
 * 버릴 것이 없으면 after를 그대로 돌려준다.
 */
export function dropStaleTravel(before, after) {
  // 그날 첫 장소는 전날 숙소에서 온다. 날짜가 다르면 숙소도 다를 수 있다.
  const legs = (day, places, i) => ({
    travel: i > 0 ? `from ${places[i - 1].id}` : `start ${day}`,
    returnTravel: i === places.length - 1 ? `end ${day}` : null,
  });
  const known = new Map();
  for (const [day, places] of Object.entries(before)) {
    places.forEach((place, i) => {
      const leg = legs(day, places, i);
      if (place.travel) known.set(place.travel, leg.travel);
      if (place.returnTravel) known.set(place.returnTravel, leg.returnTravel);
    });
  }
  let dropped = false;
  const next = Object.fromEntries(Object.entries(after).map(([day, places]) => {
    let changed = false;
    const kept = places.map((place, i) => {
      const leg = legs(day, places, i);
      const isStale = (key) => Boolean(place[key])
        && (day === 'day0' || !leg[key] || (known.has(place[key]) && known.get(place[key]) !== leg[key]));
      const stale = ['travel', 'returnTravel'].filter(isStale);
      if (!stale.length) return place;
      changed = true;
      return { ...place, ...Object.fromEntries(stale.map((key) => [key, null])) };
    });
    dropped ||= changed;
    return [day, changed ? kept : places];
  }));
  return dropped ? next : after;
}
