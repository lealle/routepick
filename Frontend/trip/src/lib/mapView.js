import { calcDistance } from '../utils/calcDistance.js';

const TILE = 256; // Web Mercator의 줌 0은 한 바퀴가 256 CSS px이다
const EARTH = 6378137;
const RAD = Math.PI / 180;
const SEARCH_BOX = 72; // px. 좁은 지도에서 검색창이 덮는 위쪽
export const mercator = lat => Math.asinh(Math.tan(Math.max(-85.051129, Math.min(85.051129, lat)) * RAD));
const latitude = y => Math.atan(Math.sinh(y)) / RAD;
const turn = degrees => ((degrees + 540) % 360) - 180;

/** 지도의 크기(px). 휴대폰에서는 검색창이 위를 다 덮으므로 그 높이를 top에 적는다. */
export function boxOf(map) {
  const { clientWidth: width, clientHeight: height } = map.getDiv();
  return { width, height, top: width <= 480 ? SEARCH_BOX : 0 };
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
 * 주변을 찾을 범위. 보이는 화면이 view이고 그 가운데와 배율이 camera다. 찾기에 너무 넓으면(widest) 가장 가까운 일정 장소로,
 * 없으면 지도 가운데로 다가간 뒤의 화면이 view이고 지도를 옮길 곳이 focus다. base({ place, radius })가 있으면 늘 그곳으로 간다.
 */
export function searchArea(map, stops, { most, widest }, base) {
  const at = map.getCenter().toJSON();
  const box = boxOf(map);
  const zoom = map.getZoom();
  const view = viewAt(at, zoom, box);
  if (!base && Math.min(view.width, view.height) <= widest) return { view, camera: { ...at, zoom } };
  const far = ({ lat, lng }) => calcDistance(at.lat, at.lng, lat, lng);
  const focus = base ?? { place: stops.reduce((best, stop) => (!best || far(stop) < far(best) ? stop : best), null) ?? at, radius: most };
  const { lat, lng } = focus.place;
  const near = radiusZoom(lat, focus.radius, box);
  return { view: viewAt({ lat, lng }, near, box), camera: { lat, lng, zoom: near }, focus };
}

/** 장소가 지도 왼쪽 위에서 몇 px 떨어져 보이는지. */
export function pointOn(map, place) {
  const { lat, lng } = map.getCenter().toJSON();
  const { width, height } = boxOf(map);
  const world = TILE * 2 ** map.getZoom();
  return { x: width / 2 + turn(place.lng - lng) / 360 * world, y: height / 2 + (mercator(lat) - mercator(place.lat)) / (2 * Math.PI) * world };
}

/** camera를 보던 때보다 지도를 눈에 띄게 옮기거나 확대했는지. 핀이 가려져 조금 민 것은 옮긴 것으로 치지 않는다. */
export function hasMoved(map, camera) {
  const { width, height } = boxOf(map);
  const { x, y } = pointOn(map, camera);
  return Math.abs(map.getZoom() - camera.zoom) > .4 || Math.abs(x - width / 2) > width * .3 || Math.abs(y - height / 2) > height * .3;
}

/** 위에 뜬 것에 가린 장소가 보이도록 지도를 민다. 가리는 넓이는 지도 네 변에서 잰 px이다. */
export function panIntoSight(map, place, { top, right, bottom, left }) {
  const { width, height } = boxOf(map);
  const { x, y } = pointOn(map, place);
  const off = (at, from, to) => (at < from ? at - from : at > to ? at - to : 0);
  const [dx, dy] = [off(x, left, width - right), off(y, top, height - bottom)];
  if (dx || dy) map.panBy(Math.round(dx), Math.round(dy));
}

/** 장소가 다 보이는 자리 { place, radius }. 한곳에 모여 있어도 반경은 least(m)보다 작지 않다. */
export function areaOf(places, least = 500) {
  const mid = key => (Math.min(...places.map(p => p[key])) + Math.max(...places.map(p => p[key]))) / 2;
  const place = { lat: mid('lat'), lng: mid('lng') };
  return { place, radius: Math.max(least, ...places.map(p => calcDistance(place.lat, place.lng, p.lat, p.lng) * 1.15)) };
}
