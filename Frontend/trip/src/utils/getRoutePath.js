const MODES = ["TRANSIT", "WALKING"]; // 조회 순서. 앞의 결과가 없을 때만 다음을 부른다
const TRAVEL_MODES = { TRANSIT: "TRANSIT", WALKING: "WALK" }; // 저장 형식의 수단 이름
const pending = new Map(); // 진행 중인 구간 조회. 응답이 오면 지우므로 결과를 보관하지 않는다

// Google은 일본의 대중교통 경로를 주지 않는다. 부산, 제주, 울릉도, 독도는 들어가지 않게 나눈 [남, 북, 서, 동]이다.
const JAPAN = [[24, 45.7, 139.3, 146], [24, 41, 132, 139.3], [24, 34.8, 129.1, 132], [31, 33.4, 128, 129.1], [24, 29, 122.9, 129.1]];
const isInJapan = ({ lat, lng }) => JAPAN.some(([south, north, west, east]) => lat >= south && lat <= north && lng >= west && lng <= east);

const isPoint = ({ lat, lng }) => Number.isFinite(lat) && Number.isFinite(lng);

/**
 * 그릴 좌표와 이동 시간(분)을 돌려줍니다. 정상 응답에 경로가 없을 때만 null입니다.
 * 권한, 네트워크, 깨진 응답은 경로 없음과 섞이지 않게 예외로 알립니다.
 */
export async function getRoutePath(origin, destination, mode = "WALKING") {
  if (!MODES.includes(mode)) throw new RangeError(`지원하지 않는 이동 수단: ${mode}`);
  const { Route } = await window.google.maps.importLibrary("routes");
  const { routes } = await Route.computeRoutes({
    origin, destination, travelMode: mode, fields: ["path", "durationMillis"],
  });
  if (!routes?.length) return null;

  const { path: points, durationMillis } = routes[0];
  const path = (points ?? []).map(point => ({
    lat: typeof point.lat === "function" ? point.lat() : point.lat,
    lng: typeof point.lng === "function" ? point.lng() : point.lng,
  }));
  if (!path.length || !path.every(isPoint)) throw new TypeError("경로 응답에 좌표가 없습니다.");
  return { path, durationMin: Number.isFinite(durationMillis) ? Math.round(durationMillis / 60000) : null };
}

/**
 * 대중교통, 도보 순서로(일본 안에서는 도보만) 구간을 조회해 { path, mode, durationMin } 또는 { failed: true }를 한 번 알려 줍니다. 둘 다 없으면 path가 null입니다.
 * 같은 구간을 조회하는 동안에는 요청을 함께 쓰고, 기다리는 곳이 없으면 도보 조회로 넘어가지 않습니다.
 * 돌려준 함수를 부르면 더 알리지 않습니다.
 */
export function watchRoute(origin, destination, onResult) {
  const key = [origin.lat, origin.lng, destination.lat, destination.lng].join();
  const watcher = { onResult };
  const running = pending.get(key);
  const watchers = running ?? new Set();
  watchers.add(watcher);
  if (!running) {
    pending.set(key, watchers);
    load(key, watchers, origin, destination);
  }
  return () => { watchers.delete(watcher); };
}

async function load(key, watchers, origin, destination) {
  let result = { path: null };
  const modes = isInJapan(origin) && isInJapan(destination) ? ["WALKING"] : MODES;
  try {
    for (const mode of modes) {
      if (!watchers.size) break;
      const route = await getRoutePath(origin, destination, mode);
      if (route) {
        result = { ...route, mode: TRAVEL_MODES[mode] };
        break;
      }
    }
  } catch {
    result = { failed: true }; // 원문에는 요청 주소나 키가 섞일 수 있어 넘기지 않는다
  }
  pending.delete(key);
  watchers.forEach(({ onResult }) => onResult(result));
}
