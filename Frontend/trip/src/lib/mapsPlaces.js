// Keep the itinerary's existing view model independent of the Maps JS SDK.
import { rememberHours } from './openingHours.js';

// 평점과 영업시간은 같은 요금 등급(Enterprise)이다. 항목을 바꾸면 요금 등급도 확인한다.
// https://developers.google.com/maps/documentation/javascript/place-class-data-fields
const fields = ['id', 'displayName', 'location', 'formattedAddress', 'rating',
  'userRatingCount', 'photos', 'types', 'regularOpeningHours'];

// 새로고침하기 전까지 받은 장소와 영업시간. 정보 창이 같은 장소를 다시 조회하지 않게 한다. 저장하지 않는다.
const received = new Map();
const loading = new Map();
const pointOf = ({ day, hour, minute }) => ({ day, hour, minute });

// SDK 객체는 화면 이동(history.state)이나 JSON을 거치면 값이 사라지므로 출처 표시에 쓰는 값만 옮겨 담는다.
const creditFields = (authors, googleMapsUri) => ({
  authorAttributions: (authors || []).map(({ displayName, uri }) => ({ displayName, uri })),
  googleMapsUri,
});

function normalize(place) {
  if (!place?.id || !place.location) return null;
  const result = {
    place_id: place.id,
    name: place.displayName,
    geometry: { location: place.location },
    formatted_address: place.formattedAddress,
    vicinity: place.formattedAddress,
    rating: place.rating,
    user_ratings_total: place.userRatingCount,
    types: place.types,
    photos: (place.photos || []).map(photo => ({
      getUrl: options => photo.getURI(options),
      ...creditFields(photo.authorAttributions, photo.googleMapsURI),
    })),
    reviews: place.reviews?.map(review => ({
      text: review.text,
      ...creditFields(review.authorAttribution && [review.authorAttribution], review.googleMapsURI),
    })),
  };
  const openingPeriods = place.regularOpeningHours?.periods?.map(({ open, close }) => ({
    open: pointOf(open), close: close && pointOf(close),
  }));
  received.set(place.id, { ...result, openingPeriods });
  rememberHours(place.id, openingPeriods);
  return result;
}

/** bounds는 보고 있는 지도의 범위다. 그 근처를 먼저 찾되 다른 곳도 나온다. 없으면 한국을 기준으로 찾는다. */
export async function searchText({ Place }, query, limit = 20, bounds = null) {
  if (!query?.trim()) return [];
  const { places } = await Place.searchByText({
    textQuery: query.trim(), fields: [...fields], maxResultCount: limit, language: 'ko',
    ...(bounds ? { locationBias: bounds } : { region: 'kr' }),
  });
  return places.map(normalize).filter(Boolean);
}

export async function nearby({ Place }, center, radius, type) {
  const { places } = await Place.searchNearby({
    fields: [...fields], locationRestriction: { center, radius: Number(radius) },
    includedTypes: [type], maxResultCount: 20, language: 'ko',
  });
  return places.map(normalize).filter(Boolean);
}

const around = new Map();
/** 같은 자리, 반경, 종류는 새로고침하기 전까지 한 번만 묻는다. 실패한 검색은 다시 물을 수 있다. */
export function nearbyOnce(lib, { lat, lng }, radius, type) {
  const key = [lat, lng, Number(radius), type].join();
  if (!around.has(key)) {
    const request = nearby(lib, { lat, lng }, radius, type);
    around.set(key, request);
    request.catch(() => around.delete(key));
  }
  return around.get(key);
}

async function details(place, includeReviews) {
  await place.fetchFields({ fields: includeReviews ? [...fields, 'reviews'] : [...fields] });
  return normalize(place);
}

export function getDetails({ Place }, id, includeReviews = false) {
  return details(new Place({ id, requestedLanguage: 'ko' }), includeReviews);
}

/** 이미 받은 장소. openingPeriods에 요일별 영업시간이 있다. 받은 적이 없으면 undefined. */
export const receivedPlace = (id) => received.get(id);

/** 받은 적이 없는 장소만 조회해 receivedPlace로 읽게 한다. 조회 중이면 그 요청을 함께 기다린다. */
export function loadPlaceInfo(lib, id) {
  if (received.has(id)) return Promise.resolve();
  if (!loading.has(id)) {
    loading.set(id, getDetails(lib, id).then((place) => {
      if (!place) throw new Error('장소 정보가 없습니다.');
      received.set(id, received.get(place.place_id)); // 옮긴 장소는 다른 ID로 답할 수 있다
    }).finally(() => loading.delete(id)));
  }
  return loading.get(id);
}

export function selectPrediction(prediction) {
  return details(prediction.toPlace(), false);
}
