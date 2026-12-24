import { getDetails, searchText } from './mapsPlaces.js';


/* 1) 계절 계산 */
export const getSeason = () => {
  const m = new Date().getMonth() + 1;
  if ([12, 1, 2].includes(m)) return "winter";
  if ([3, 4, 5].includes(m)) return "spring";
  if ([6, 7, 8].includes(m)) return "summer";
  return "autumn";
};

/* 2) 계절별 키워드 */
export const seasonKeywords = {
  winter: ["겨울 여행지", "눈 명소", "온천", "스키장"],
  spring: ["봄 여행지", "벚꽃 명소"],
  summer: ["여름 여행지", "바다 여행지"],
  autumn: ["가을 여행지", "단풍 명소"],
};

const textSearch = async keyword =>
  searchText(await window.google.maps.importLibrary('places'), keyword);

/* 4) 계절 기반 후보 수집 */
export const fetchSeasonCandidates = async () => {
  const season = getSeason();
  const keys = seasonKeywords[season];

  // 하나가 실패해도 나머지 결과로 순위를 만든다.
  const results = await Promise.allSettled(keys.map(textSearch));
  if (results.every(({ status }) => status === 'rejected')) throw results[0].reason;
  const all = results.flatMap(({ value }) => value ?? []);

  // 중복 제거
  const map = {};
  all.forEach((p) => (map[p.place_id] = p));

  return Object.values(map);
};

/* 5) 인기 점수 정렬 */
export const sortAndSelectTop10 = (places) => {
  const ranked = places.map((p) => {
    const rating = p.rating || 0;
    const count = p.user_ratings_total || 0;

    const score = rating * Math.log(1 + count);

    return { ...p, score };
  });

  return ranked.sort((a, b) => b.score - a.score).slice(0, 10);
};

export const fetchDetails = async placeId => {
  try {
    return await getDetails(await window.google.maps.importLibrary('places'), placeId, true);
  } catch {
    return null;
  }
};

/* 7) 사진 URL 변환 */
const makePhotoUrl = (photoObj) => {
  if (!photoObj) return null;

  return photoObj.getUrl({ maxWidth: 600 });
};

/* 8) 상세 정보 보강 */
export const enrichPlaces = async (places) => {
  return Promise.all(places.map(async (p) => {
    const detail = await fetchDetails(p.place_id);
    if (!detail) return p;

    return {
      ...p,
      formatted_address: detail.formatted_address,
      rating: detail.rating,
      user_ratings_total: detail.user_ratings_total,
      photoUrl: makePhotoUrl(detail.photos?.[0]),
      photos: detail.photos, // photoUrl과 같은 사진의 출처를 표시한다
      review: detail.reviews?.[0]?.text || "한줄평 없음",
      reviewSource: detail.reviews?.[0], // 위 리뷰의 작성자와 원본 링크
      // 좌표 데이터 저장 
      geometry: detail.geometry, 
      lat: detail.geometry?.location?.lat(),
      lng: detail.geometry?.location?.lng(),
    };
  }));
};

// 한 번 여는 데 검색과 상세 조회가 14번쯤 나가므로, 새로고침하기 전까지 받은 순위를 다시 쓴다.
const rankings = new WeakMap(); // google.maps -> Promise<순위>

export const loadRanking = () => {
  const { maps } = window.google;
  if (!rankings.has(maps)) {
    const loading = fetchSeasonCandidates().then(sortAndSelectTop10).then(enrichPlaces);
    loading.catch(() => rankings.delete(maps)); // 실패하면 다음에 다시 시도한다
    rankings.set(maps, loading);
  }
  return rankings.get(maps);
};
