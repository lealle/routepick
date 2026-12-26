import { calcDistance } from '../utils/calcDistance.js';

const TILE = 256; // Web Mercator의 줌 0은 한 바퀴가 256 CSS px이다
const EARTH = 6378137;
const RAD = Math.PI / 180;
const SEARCH_BOX = 72; // px. 좁은 지도에서 검색창이 덮는 위쪽
export const mercator = lat => Math.asinh(Math.tan(Math.max(-85.051129, Math.min(85.051129, lat)) * RAD));
const latitude = y => Math.atan(Math.sinh(y)) / RAD;
const turn = degrees => ((degrees + 540) % 360) - 180;

/** 지도의 크기(px). 휴대폰에서는 검색창이 위를 다 덮으므로 그 높이를 top에 적는다. 지도가 낮으면 아래에 목록이 열려 검색창이 숨은 때다. */
export function boxOf(map) {
  const { clientWidth: width, clientHeight: height } = map.getDiv();
  return { width, height, top: width <= 480 && height > 480 ? SEARCH_BOX : 0 };
}

/**
 * 지도 가운데와 배율로 구한, 화면에 보이는 사각형. width와 height는 m이고 radius는 사각형을 다 덮는 원의 반지름(m)이다.
 * 지도가 움직이거나 크기가 바뀌는 중에도 쓸 수 있게 getBounds를 기다리지 않는다.
 */
export function viewAt(center, zoom, { width, height, top = 0 }) {
  const world = TILE * 2 ** zoom;
  const latAt = px => latitude(mercator(center.lat) - px * 2 * Math.PI / world);
  const [north, south] = [latAt(top - height / 2), latAt(height / 2)];
  const half = width / world * 180;
  const lat = latAt(top / 2);
  const [wide, high] = [calcDistance(lat, center.lng - half, lat, center.lng + half), calcDistance(north, center.lng, south, center.lng)];
  return { north, south, west: center.lng - half, east: center.lng + half, lat, lng: center.lng, width: wide, height: high, radius: Math.hypot(wide, high) / 2 };
}

export const inView = ({ north, south, east, lng }, place) =>
  place.lat <= north && place.lat >= south && Math.abs(turn(place.lng - lng)) <= east - lng;

/** 반경(m)이 지도의 짧은 쪽에 꼭 차는 배율. 가운데를 옮기지 않으므로 검색창 자리는 위아래에서 같이 뺀다. */
export function radiusZoom(lat, radius, { width, height, top = 0 }) {
  const side = Math.min(width, height - 2 * top) * .92;
  return Math.log2(2 * Math.PI * EARTH * Math.cos(lat * RAD) * side / (TILE * 2 * radius));
}

/**
 * 주변을 찾을 범위. 보이는 화면이 view다. 찾기에 너무 넓으면(widest) 가장 가까운 일정 장소로, 없으면 지도 가운데로
 * 다가간 뒤의 화면이 view이고 지도를 옮길 곳이 focus다.
 */
export function searchArea(map, stops, { most, widest }) {
  const at = map.getCenter().toJSON();
  const box = boxOf(map);
  const view = viewAt(at, map.getZoom(), box);
  if (Math.min(view.width, view.height) <= widest) return { view };
  const far = ({ lat, lng }) => calcDistance(at.lat, at.lng, lat, lng);
  const place = stops.reduce((best, stop) => (!best || far(stop) < far(best) ? stop : best), null) ?? at;
  return { view: viewAt(place, radiusZoom(place.lat, most, box), box), focus: { place, radius: most } };
}
