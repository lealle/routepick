import { calcDistance } from '../utils/calcDistance.js';
import { boxOf, mercator, radiusZoom, viewAt } from './mapView.js';

const ZOOM_DISTANCE_METRES = 2000;
// 정확히 2km인 좌표를 라디안으로 변환할 때 생기는 부동소수점 오차를 보정한다.
const DISTANCE_EPSILON_METRES = 1e-7;
const needsZoom = (start, end) =>
  calcDistance(start.lat, start.lng, end.lat, end.lng) >= ZOOM_DISTANCE_METRES - DISTANCE_EPSILON_METRES;

// Web Mercator의 줌 0은 한 바퀴가 256 CSS px이다. 화면의 1 CSS cm에 지상 100 m를 맞춘다.
const TILE = 256;
const RAD = Math.PI / 180;
const CLOSEST_ZOOM = 17;
const METRES_PER_PIXEL = 100 / (96 / 2.54);
const ease = t => (1 - Math.cos(Math.PI * t)) / 2;

export function stopZoom(lat) {
  return Math.log2(2 * Math.PI * 6378137 * Math.cos(lat * RAD) / (TILE * METRES_PER_PIXEL));
}

// 확대된 상태에서 먼 거리를 한 프레임에 건너뛰지 않도록, 같은 화면 속도에서도
// 축소 구간에 더 많은 지상 거리를 배분한다. 프레임 속도와 무관하게 도착한다.
function flightProgress(zoomAt) {
  const steps = 120;
  const distance = [0];
  for (let i = 0; i < steps; i++) {
    const t = (i + .5) / steps;
    distance.push(distance[i] + Math.sin(Math.PI * t) / 2 ** zoomAt(t));
  }
  return t => {
    const index = t * steps;
    const i = Math.min(Math.floor(index), steps - 1);
    return (distance[i] + (distance[i + 1] - distance[i]) * (index - i)) / distance[steps];
  };
}

/** wanted는 도착했을 때의 배율. 없으면 가까운 곳은 지금 배율을 지키고 먼 곳은 알아볼 만큼 다가간다. */
export function cameraPath(start, zoom, place, width, height, wanted) {
  const { lat, lng } = place;
  const deltaLng = ((lng - start.lng + 540) % 360) - 180;
  const y = mercator(start.lat);
  const deltaY = mercator(lat) - y;
  const centerAt = p => p >= 1 ? { lat, lng } : {
    lat: Math.atan(Math.sinh(y + deltaY * p)) / RAD,
    lng: start.lng + deltaLng * p,
  };
  // 가까운 곳은 현재 확대 수준을 유지한 채 중심만 이동한다.
  if (!needsZoom(start, place)) {
    if (wanted === undefined) return { duration: 1000, at: t => ({ center: centerAt(ease(t)) }) };
    return { duration: 700, at: t => ({ center: centerAt(ease(t)), zoom: t >= 1 ? wanted : zoom + (wanted - zoom) * ease(t) }) };
  }

  const distance = Math.hypot(deltaLng / 360, deltaY / (2 * Math.PI)) * TILE;
  const endZoom = wanted ?? stopZoom(lat);
  const span = Math.max(128, Math.min(width, height) * .7);
  const farZoom = Math.max(0, Math.min(zoom - .6, endZoom - .6, Math.log2(span / distance)));
  const zoomAt = t => farZoom + ((t < .5 ? zoom : endZoom) - farZoom) * Math.cos(Math.PI * t) ** 2;
  const progress = flightProgress(zoomAt);
  const duration = Math.min(1800, 950 + 145 * (endZoom - farZoom));

  return {
    duration,
    at(t) {
      return { center: centerAt(progress(t)), zoom: t >= 1 ? endZoom : zoomAt(t) };
    },
  };
}

/**
 * 장소들이 화면에 차도록 확대하는 길. 화면에서 한 점이 고정된 채 커지므로 옆으로 휘지 않는다.
 * 같은 자리의 장소도 나뉘도록 적어도 두 단계는 확대하고, 건물보다 가까이 가지 않는다.
 */
export function zoomPath(start, zoom, places, width, height) {
  const xs = places.map(({ lng }) => start.lng + ((lng - start.lng + 540) % 360) - 180);
  const ys = places.map(({ lat }) => mercator(lat));
  const [left, right, bottom, top] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const fit = Math.log2(Math.min(width * .6 / (TILE * (right - left) / 360), height * .5 / (TILE * (top - bottom) / (2 * Math.PI))));
  const endZoom = Math.max(zoom, Math.min(CLOSEST_ZOOM, Math.max(zoom + 2, fit)));
  const [toLng, toY, fromY] = [(left + right) / 2, (bottom + top) / 2, mercator(start.lat)];
  const whole = 2 ** (endZoom - zoom) - 1;
  return {
    duration: Math.min(1100, 450 + 90 * (endZoom - zoom)),
    at(t) {
      const now = t >= 1 ? endZoom : zoom + (endZoom - zoom) * ease(t);
      // 남은 거리는 배율이 커지는 만큼 줄어든다
      const rest = whole ? (2 ** (endZoom - now) - 1) / whole : 1 - ease(t);
      return { center: { lat: Math.atan(Math.sinh(toY + (fromY - toY) * rest)) / RAD, lng: toLng + (start.lng - toLng) * rest }, zoom: now };
    },
  };
}

const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function flyToPlaces(map, places) {
  const start = map.getCenter()?.toJSON();
  const zoom = map.getZoom();
  if (!start || !Number.isFinite(zoom)) return undefined;
  const { clientWidth, clientHeight } = map.getDiv();
  const path = zoomPath(start, zoom, places, clientWidth, clientHeight);
  if (!calm()) return play(map, path);
  map.moveCamera(path.at(1));
  return undefined;
}

/**
 * 장소로 옮긴다. radius(m)가 있으면 그 반경이 화면에 차는 배율로 끝난다.
 * lift는 지도 높이에서 장소를 가운데보다 얼마나 위에 둘지다. 휴대폰의 정보 창이 지도 아래쪽을 덮을 때 쓴다.
 */
export function flyToPlace(map, { place: goal, radius, lift = 0 }) {
  let place = goal;
  const start = map.getCenter()?.toJSON();
  const zoom = map.getZoom();
  const div = map.getDiv();
  const wanted = radius && radiusZoom(place.lat, radius, boxOf(map));
  if (lift) {
    const arrival = wanted ?? (start && !needsZoom(start, place) && Number.isFinite(zoom) ? zoom : stopZoom(place.lat));
    place = { lat: viewAt(goal, arrival, { width: div.clientWidth, height: 2 * lift * div.clientHeight }).south, lng: goal.lng };
  }
  if (!start || !Number.isFinite(zoom) || calm()) {
    const center = { lat: place.lat, lng: place.lng };
    const arrival = wanted ?? (start && needsZoom(start, place) ? stopZoom(place.lat) : undefined);
    map.moveCamera(arrival === undefined ? { center } : { center, zoom: arrival });
    return;
  }
  return play(map, cameraPath(start, zoom, place, div.clientWidth, div.clientHeight, wanted));
}

/** 길을 따라 지도를 옮긴다. 사용자가 지도를 만지면 멈춘다. 되돌려 주는 함수를 부르면 바로 멈춘다. */
function play(map, path) {
  const div = map.getDiv();
  const begin = performance.now();
  let frame;
  const stop = () => {
    cancelAnimationFrame(frame);
    drag.remove();
    div.removeEventListener('wheel', stop);
    div.removeEventListener('keydown', stop);
  };
  const drag = map.addListener('dragstart', stop);
  div.addEventListener('wheel', stop, { passive: true });
  div.addEventListener('keydown', stop);
  const draw = now => {
    const t = Math.max(0, Math.min(1, (now - begin) / path.duration));
    map.moveCamera(path.at(t));
    if (t < 1) frame = requestAnimationFrame(draw);
    else stop();
  };
  frame = requestAnimationFrame(draw);
  return stop;
}
