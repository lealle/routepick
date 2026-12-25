// 필수와 선택 장소. 장소의 optional이 참이면 선택이고, 없으면 필수다. 원본은 바꾸지 않는다.
import { emptyDayInfo } from './dayInfo.js';
import { setPlaceTime } from './dayTime.js';
import { googlePlaceIdOf } from './itinerary.js';
import { hasPosition } from './placeDetails.js';

export const NEED_NAMES = { must: '필수', optional: '선택' };

/** 16×16 안에 그리는 별과 세모. 지도 핀과 목록이 함께 쓴다. */
export const NEED_SHAPES = {
  must: 'M8 .8l2.2 4.6 5 .7-3.6 3.5.9 5L8 12.2l-4.5 2.4.9-5L.8 6.1l5-.7Z',
  optional: 'M8 1.5 15.2 14.2H.8Z',
};

/** 안마다 id가 달라도 같은 장소인지 비교하는 값. 직접 찍은 장소는 다시 열 때마다 id가 바뀌므로 위치로 본다. */
export const placeKey = (place) => googlePlaceIdOf(place) ?? (hasPosition(place) ? `${place.lat},${place.lng}` : String(place.id));

const hiddenOn = (info) => [...(info.otherPlans ?? []).flatMap(({ places }) => places), ...(info.spare ?? [])];

/** 선택 장소가 하나라도 있는지. 없으면 모두 필수라 구분해서 보일 것이 없다. */
export const hasOptional = (itinerary, dayInfo) => [...Object.values(itinerary ?? {}).flat(), ...Object.values(dayInfo ?? {}).flatMap(hiddenOn)]
  .some((place) => place.optional === true);

/** 그 자리의 장소를 선택이나 필수로 바꾼다. 그날의 다른 안과 남겨 둔 목록에 있는 같은 장소에도 적용한다. */
export function setOptional({ itinerary, dayInfo, review }, day, index, optional) {
  const key = placeKey(itinerary[day][index]);
  const next = { dayInfo, ...setPlaceTime({ itinerary, review }, day, index, { optional }) };
  if (!dayInfo[day]) return next;
  const info = { ...emptyDayInfo(), ...dayInfo[day] };
  const change = (place) => (placeKey(place) === key ? { ...place, optional } : place);
  next.dayInfo = { ...dayInfo, [day]: { ...info,
    otherPlans: info.otherPlans.map((plan) => ({ ...plan, places: plan.places.map(change) })),
    spare: info.spare.map(change).filter((place) => place.optional) } };
  return next;
}
