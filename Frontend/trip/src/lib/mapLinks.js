// Google 지도 앱이나 사이트를 여는 링크. 키가 필요 없고 요금이 들지 않는다.
// https://developers.google.com/maps/documentation/urls/get-started
import { googlePlaceIdOf } from './itinerary.js';
import { hasPosition } from './placeDetails.js';

const TRAVEL_MODES = { WALK: 'walking', TRANSIT: 'transit', BUS: 'transit', CAR: 'driving' };

/** 장소 ID가 있어도 글자가 함께 있어야 한다. Google이 ID를 못 찾을 때만 글자로 찾는다. */
function spotOf(place) {
  const id = googlePlaceIdOf(place);
  const point = hasPosition(place) ? `${place.lat},${place.lng}` : null;
  return id ? { id, text: place.name?.trim() || point || id } : { id: null, text: point };
}

function linkOf(action, values) {
  const url = new URL(`https://www.google.com/maps/${action}/?api=1`);
  for (const [name, value] of Object.entries(values)) if (value) url.searchParams.set(name, value);
  return url.href;
}

/** 장소를 여는 링크. 장소 ID도 위치도 없으면 null. */
export function placeLink(place) {
  const { id, text } = spotOf(place);
  return text && linkOf('search', { query: text, query_place_id: id });
}

/** 구간 { from, to, mode }의 길찾기 링크. from을 주지 않으면 Google이 지금 있는 곳에서 찾는다. 어디인지 모르는 곳이 있으면 null. mode는 저장 형식의 수단이다. */
export function directionsLink({ from, to, mode }) {
  const [start, end] = [from && spotOf(from), spotOf(to)];
  if ((start && !start.text) || !end.text) return null;
  return linkOf('dir', {
    origin: start?.text, origin_place_id: start?.id, destination: end.text, destination_place_id: end.id, travelmode: TRAVEL_MODES[mode],
  });
}
