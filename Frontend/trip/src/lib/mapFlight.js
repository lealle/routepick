import { calcDistance } from '../utils/calcDistance.js';

const ZOOM_DISTANCE_METRES = 2000;
// 정확히 2km인 좌표를 라디안으로 변환할 때 생기는 부동소수점 오차를 보정한다.
const DISTANCE_EPSILON_METRES = 1e-7;
const needsZoom = (start, end) =>
  calcDistance(start.lat, start.lng, end.lat, end.lng) >= ZOOM_DISTANCE_METRES - DISTANCE_EPSILON_METRES;

// Web Mercator의 줌 0은 한 바퀴가 256 CSS px이다. 화면의 1 CSS cm에 지상 100 m를 맞춘다.
const TILE = 256;
const RAD = Math.PI / 180;
const METRES_PER_PIXEL = 100 / (96 / 2.54);
const mercator = lat => Math.asinh(Math.tan(Math.max(-85.051129, Math.min(85.051129, lat)) * RAD));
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

export function cameraPath(start, zoom, place, width, height) {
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
    return { duration: 1000, at: t => ({ center: centerAt(ease(t)) }) };
  }

  const distance = Math.hypot(deltaLng / 360, deltaY / (2 * Math.PI)) * TILE;
  const endZoom = stopZoom(lat);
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

export function flyToPlace(map, { place }) {
  const start = map.getCenter()?.toJSON();
  const zoom = map.getZoom();
  const div = map.getDiv();
  if (!start || !Number.isFinite(zoom) || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    const center = { lat: place.lat, lng: place.lng };
    map.moveCamera(start && needsZoom(start, place) ? { center, zoom: stopZoom(place.lat) } : { center });
    return;
  }
  const path = cameraPath(start, zoom, place, div.clientWidth, div.clientHeight);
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
