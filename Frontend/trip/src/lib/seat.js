import { calcDistance } from '../utils/calcDistance.js';
import { hasPosition } from './placeDetails.js';

const CLOSE = 3000; // m. 이 안에 일정 장소가 있으면 그 장소를 들르는 길에 간다고 본다
const REACH = 30000; // m. 이 안에서는 하루만 그쪽에 있을 때 그날 간다고 본다

/**
 * 지도에서 찾은 곳을 담을 자리 { day, index, near }. 가장 가까운 일정 장소의 바로 뒤다.
 * days는 여행 날짜('day1'부터), picked는 담을 날짜로 고른 날, base는 그 주변을 찾은 일정 장소다.
 * near는 { stop, metres }이고 견줄 장소가 없으면 null이다. 가까운 장소가 없으면 고른 날의 끝, 고르지 않았으면
 * 다른 날보다 두 배 넘게 가까운 날, 그런 날도 없으면 미지정(day0)이다.
 */
export function seatFor(place, { itinerary, days, picked, base }) {
  const stops = days.flatMap((day) => (itinerary[day] ?? []).map((stop, i) => ({ day, stop, index: i + 1 })))
    .filter(({ stop }) => hasPosition(stop))
    .map((seat) => ({ ...seat, metres: calcDistance(place.lat, place.lng, seat.stop.lat, seat.stop.lng) }));
  const nearest = (list) => list.reduce((best, seat) => (!best || seat.metres < best.metres ? seat : best), null);
  const close = stops.filter(({ metres }) => metres <= CLOSE);
  const nearestOf = nearest(stops);
  const others = nearest(stops.filter(({ day }) => day !== nearestOf?.day));
  const lone = !days.includes(picked) && nearestOf?.metres <= REACH && (!others || others.metres > nearestOf.metres * 2) ? nearestOf : null;
  const seat = stops.find(({ stop }) => stop.id === base?.id) ?? nearest(close.filter(({ day }) => day === picked)) ?? nearest(close) ?? lone;
  const near = seat ?? nearestOf;
  const day = seat?.day ?? (days.includes(picked) ? picked : days.length === 1 ? days[0] : 'day0');
  const count = itinerary[day]?.length ?? 0;
  // 마지막 날의 끝 장소는 떠나는 곳이라 그 앞에 넣는다
  const leaving = seat && day === days.at(-1) && seat.index === count && count > 1;
  return { day, index: seat ? seat.index - (leaving ? 1 : 0) : count, near: near && { stop: near.stop, metres: near.metres } };
}

/** '450m', '1.2km' */
export const distanceText = (metres) => (metres < 995 ? `${Math.max(10, Math.round(metres / 10) * 10)}m` : `${(metres / 1000).toFixed(1)}km`);
