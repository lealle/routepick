// 저장된 일정의 장소 정보를 볼 때마다 Google에서 새로 받는다.
// Google 정책: 장소 ID만 기한 없이 저장할 수 있고, 이름·주소·평점은 저장하거나 캐시할 수 없다.
// https://developers.google.com/maps/documentation/places/web-service/policies
import { findDemoPlace, isDemoPlace } from './demoPlaces.js';
import { datedHours, rememberHours } from './openingHours.js';

const URL_BASE = 'https://places.googleapis.com/v1/places';
// 평점과 영업시간 항목이 있어 요금은 Place Details Enterprise 등급이다. 항목을 바꾸면 요금 등급도 확인한다.
const FIELDS = 'displayName,formattedAddress,location,rating,userRatingCount,types,regularOpeningHours,currentOpeningHours,utcOffsetMinutes';
const TIMEOUT_MS = 10_000;

async function loadOne(placeId, apiKey, fetchImpl, fields = FIELDS) {
  if (isDemoPlace({ id: placeId })) {
    const place = findDemoPlace(placeId);
    return place ? { status: 'found', name: place.name, address: place.formatted_address, lat: place.lat, lng: place.lng,
      rating: place.rating, reviews: place.reviews, types: [] } : { status: 'missing' };
  }
  if (!apiKey || !/^[\w-]+$/.test(placeId ?? '')) return { status: 'missing' };
  try {
    const response = await fetchImpl(`${URL_BASE}/${placeId}?languageCode=ko`, {
      headers: { 'X-Goog-Api-Key': apiKey, 'X-Goog-FieldMask': fields },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // 문을 닫거나 옮긴 장소의 ID는 404, 쓸 수 없는 ID는 400이다. 나머지는 다시 시도해 볼 만한 오류다.
    if ([400, 404].includes(response.status)) return { status: 'missing' };
    if (!response.ok) return { status: 'failed' };
    const place = await response.json();
    if (fields === FIELDS) rememberHours(placeId, place.regularOpeningHours?.periods, datedHours(place.currentOpeningHours, place.utcOffsetMinutes));
    return { status: 'found', name: place.displayName?.text, address: place.formattedAddress,
      lat: place.location?.latitude, lng: place.location?.longitude,
      rating: place.rating, reviews: place.userRatingCount, types: place.types ?? [] };
  } catch {
    return { status: 'failed' };
  }
}

/** 장소 ID마다 { status: 'found' | 'missing' | 'failed', name, address, lat, lng, rating, reviews, types }를 담은 Map. */
export async function loadPlaceDetails(placeIds, apiKey, fetchImpl = (...args) => globalThis.fetch(...args)) {
  const unique = [...new Set(placeIds)];
  return new Map(await Promise.all(unique.map(async (id) => [id, await loadOne(id, apiKey, fetchImpl)])));
}

/** 장소의 종류만 받는다. 요금은 Place Details Essentials 등급이다. 없어진 장소는 빈 목록이고, 받지 못했으면 null이다. */
export async function loadPlaceTypes(placeId, apiKey, fetchImpl = (...args) => globalThis.fetch(...args)) {
  const { status, types } = await loadOne(placeId, apiKey, fetchImpl, 'types');
  return status === 'failed' ? null : types ?? [];
}

/** 장소 정보를 하나도 받지 못했다. 이름 없는 일정 대신 다시 시도할 수 있는 오류를 보여 준다. */
export class PlaceDetailsError extends Error {}

/** 위치를 아는 장소인지. 없어진 장소는 위치 없이 일정에 남는다. */
export const hasPosition = (place) => Number.isFinite(place?.lat) && Number.isFinite(place?.lng);
