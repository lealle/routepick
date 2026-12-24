// 키 없는 로컬 예제 모드에서만 쓰는 합성 장소. 실제 장소가 아니며 좌표도 화면 확인용입니다.

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
// 내 PC 주소(포트 무관)와 compose.yaml의 api 서비스만. 주소 해석 차이를 노린 값이 통과하지 못하도록 전체 문자열을 비교합니다.
const LOCAL_API = /^http:\/\/(?:(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?|api:8080)\/?$/;
const DEMO_ID = /^demo-[a-z0-9-]+$/;

/** 명시한 /sts 프록시 대상이 로컬 개발 API 주소인지. 지정하지 않았으면 거짓입니다. 그 뒤에 연결된 DB의 종류까지 확인하지는 못합니다. */
export const isLocalApi = (target) => LOCAL_API.test(target);

const isKeylessDocker = (env) => Boolean(env.DEV && env.MODE === 'docker' && !env.VITE_GOOGLE_MAPS_API_KEY);

/**
 * Vite 개발 서버를 docker 모드로 띄우고, 브라우저 지도 키가 없고, 내 PC 주소로 열었으며,
 * vite.config.js가 프록시 대상도 로컬 개발 API라고 확인한 경우에만 참. 하나라도 모르면 거짓입니다.
 */
export function isDemoMode(env, host = globalThis.location?.hostname) {
  const local = env.SSR || LOCAL_HOSTS.has(host); // SSR은 dev/check-preview.mjs의 화면 확인용
  return isKeylessDocker(env) && env.ROUTEPICK_LOCAL_API === true && local;
}

/** 예제 모드로 띄웠지만 ROUTEPICK_API가 없거나 로컬 개발 API가 아니라서, 어느 DB에 저장될지 확인할 수 없는지. */
export const isApiTargetUnconfirmed = (env) => isKeylessDocker(env) && env.ROUTEPICK_LOCAL_API !== true;

const DEMO_PLACES = [
  ['demo-place-01', '한강 산책로', '서울', 37.52, 126.93],
  ['demo-place-02', '도심 궁궐', '서울', 37.58, 126.98],
  ['demo-place-03', '언덕 전망대', '서울', 37.55, 126.99],
  ['demo-place-04', '골목 시장', '서울', 37.57, 127.0],
  ['demo-place-05', '바닷가 공원', '부산', 35.16, 129.16],
  ['demo-place-06', '항구 식당', '부산', 35.1, 129.03],
  ['demo-place-07', '계단 마을', '부산', 35.09, 129.01],
  ['demo-place-08', '오름 산책길', '제주', 33.46, 126.94],
  ['demo-place-09', '해안 카페', '제주', 33.25, 126.56],
  ['demo-place-10', '한옥 골목', '전주', 35.81, 127.15],
].map(([id, name, region, lat, lng]) => ({
  id, name: `[예제] ${region} ${name}`, formatted_address: `${region} (합성 주소)`, lat, lng, rating: 0, reviews: 0, photos: [],
}));

/** 이름이나 지역에 검색어가 들어간 예제 장소. 검색어가 비면 전부. */
export function searchDemoPlaces(query = '') {
  const words = query.trim().split(/\s+/);
  return DEMO_PLACES.filter((place) => words.every((word) => place.name.includes(word)));
}

/** 예제 장소 ID의 정보. 'demo-3' 꼴은 dev/fixture.py가 만든 AI 예제 장소이며 이름과 좌표가 그 파일과 같아야 합니다. */
export function findDemoPlace(id) {
  const n = Number(/^demo-(\d+)$/.exec(id)?.[1]);
  if (n) return { id, name: `Demo ${n}`, formatted_address: '합성 주소', lat: 37.56 + n / 1000, lng: 126.98, rating: 0, reviews: 0 };
  return DEMO_PLACES.find((place) => place.id === id) ?? null;
}

export const isDemoPlace = (place) => DEMO_ID.test(place.place_id ?? place.id);

/**
 * 일정 저장 전에 예제 장소를 DB에 등록합니다. 서버는 DB에 없는 장소를 Google에서 찾기 때문입니다.
 * 같은 googlePlaceId는 서버가 기존 줄을 돌려주므로 다시 불러도 늘어나지 않습니다. 하나라도 실패하면 예외를 던집니다.
 * checkAccount는 등록 요청 직전마다 부르며, 그사이 계정이 바뀌었으면 예외를 던져 남은 등록을 멈춥니다.
 * stored는 서버 응답으로 저장을 확인한 googlePlaceId의 Set입니다. 여기 있으면 건너뛰고, 등록에 성공하면 더합니다.
 */
export async function registerDemoPlaces(client, places, stored = new Set(), checkAccount = () => {}) {
  for (const place of places) {
    const googlePlaceId = place.place_id ?? place.id;
    if (stored.has(googlePlaceId)) continue;
    checkAccount();
    const { data } = await client.post('/sts/api/place', { googlePlaceId });
    if (data?.googlePlaceId !== googlePlaceId) throw new Error('예제 장소 등록 응답이 올바르지 않습니다.');
    stored.add(googlePlaceId);
  }
}
