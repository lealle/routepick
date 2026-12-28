// Keep the itinerary's existing view model independent of the Maps JS SDK.
import { diningFirst } from './diningFirst.js';
import { datedHours, rememberHours } from './openingHours.js';

// 평점과 두 영업시간은 같은 요금 등급(Enterprise)이고 시차는 그보다 낮다. 항목을 바꾸면 요금 등급도 확인한다.
// https://developers.google.com/maps/documentation/javascript/place-class-data-fields
// https://developers.google.com/maps/billing-and-pricing/sku-details/places
const fields = ['id', 'displayName', 'location', 'formattedAddress', 'rating',
  'userRatingCount', 'photos', 'types', 'regularOpeningHours', 'currentOpeningHours', 'utcOffsetMinutes'];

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
  const currentHours = datedHours(place.currentOpeningHours, place.utcOffsetMinutes);
  received.set(place.id, { ...result, openingPeriods, currentHours });
  rememberHours(place.id, openingPeriods, currentHours);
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

/** 맛집은 음식점이 본업인 곳부터, 나머지는 Google이 준 순서로 준다. */
export async function nearby({ Place }, center, radius, type) {
  const { places } = await Place.searchNearby({
    fields: [...fields], locationRestriction: { center, radius: Number(radius) },
    includedTypes: [type], maxResultCount: 20, language: 'ko',
  });
  return diningFirst(places.map(normalize).filter(Boolean), type);
}

/** 새로고침하기 전까지 같은 key는 한 번만 묻는다. 실패한 요청은 다시 물을 수 있다. */
function once(asked, key, ask) {
  if (!asked.has(key)) {
    const request = ask();
    asked.set(key, request);
    request.catch(() => asked.delete(key));
  }
  return asked.get(key);
}

const around = new Map();
/** 같은 자리, 반경, 종류는 새로고침하기 전까지 한 번만 묻는다. */
export function nearbyOnce(lib, { lat, lng }, radius, type) {
  return once(around, [lat, lng, Number(radius), type].join(), () => nearby(lib, { lat, lng }, radius, type));
}

const reviewOf = (review) => ({
  text: review.text,
  rating: review.rating,
  when: review.relativePublishTimeDescription,
  // 프랑스 장소의 리뷰는 방문한 달을 꼭 보여야 한다. visitDateMonth는 0부터 센다.
  visited: review.visitDateYear && review.visitDateMonth != null ? `${review.visitDateYear}년 ${review.visitDateMonth + 1}월` : null,
  translated: Boolean(review.originalTextLanguageCode && review.textLanguageCode
    && review.originalTextLanguageCode !== review.textLanguageCode),
  photo: review.authorAttribution?.photoURI,
  ...creditFields(review.authorAttribution && [review.authorAttribution], review.googleMapsURI),
});

const reviews = new Map();
/**
 * 장소의 리뷰. Google이 관련성 순으로 최대 5개를 준다. 개수와 순서는 고를 수 없다.
 * 장소 정보보다 비싼 등급(Enterprise + Atmosphere)이라 사용자가 보려고 할 때만 부르고, 다른 항목을 함께 받지 않는다.
 * 새로고침하기 전까지만 갖고 있고 저장하지 않는다.
 */
export function getReviews({ Place }, id) {
  return once(reviews, id, async () => {
    const place = new Place({ id, requestedLanguage: 'ko' });
    await place.fetchFields({ fields: ['reviews'] });
    return (place.reviews ?? []).map(reviewOf);
  });
}

async function details(place, includeReviews) {
  await place.fetchFields({ fields: includeReviews ? [...fields, 'reviews'] : [...fields] });
  return normalize(place);
}

export function getDetails({ Place }, id, includeReviews = false) {
  return details(new Place({ id, requestedLanguage: 'ko' }), includeReviews);
}

/** 이미 받은 장소. openingPeriods에 요일별, currentHours에 날짜별 영업시간이 있다. 받은 적이 없으면 undefined. */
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
