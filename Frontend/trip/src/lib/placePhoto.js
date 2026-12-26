// Google 장소 사진의 주소와 출처(작성자, 원본 링크)를 만든다.
// Google 정책: 사진과 리뷰를 보여줄 때마다 작성자와 Google 지도의 원본 링크를 함께 표시한다.
// 사진 이름(places/{id}/photos/{photo})은 만료되고 저장할 수 없으므로, 저장된 장소는 장소 ID로 사진을 새로 받는다.
// https://developers.google.com/maps/documentation/places/web-service/policies

import { isDemoPlace } from './demoPlaces.js';
import { googlePlaceIdOf } from './itinerary.js';

const BASE = 'https://places.googleapis.com/v1';

// AI 서버는 키가 든 URL 대신 photo_reference(사진 이름)만 내려주므로 브라우저 키로 여기서 조합한다.
export function placesPhotoUrl(name, apiKey, maxWidthPx = 400) {
  if (!name) return null;
  return `${BASE}/${name}/media?maxWidthPx=${maxWidthPx}&key=${apiKey}`;
}

function webUrl(uri) {
  if (!uri) return null;
  try {
    const url = new URL(uri, 'https://maps.google.com'); // '//maps.google.com/...' 형태로도 온다
    return ['https:', 'http:'].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

/** 사진이나 리뷰 한 건의 출처 { credits: 작성자들, source: Google 지도의 원본 주소 }. 작성자가 없는 사진이 많다. */
export function creditOf(item) {
  return {
    credits: (item?.authorAttributions ?? [])
      .map(({ displayName, uri }) => ({ name: displayName || '작성자', url: webUrl(uri) })),
    source: webUrl(item?.googleMapsUri),
  };
}

/** 화면에 그리는 첫 사진의 출처. */
export const photoCreditOf = (place) => creditOf(place?.photos?.[0]);

/** 방금 조회한 장소의 사진 { url, credits, source }. 사진 정보가 없으면 null. */
export function livePhotoOf(place, apiKey) {
  const photo = place?.photos?.[0];
  if (typeof photo?.getUrl === 'function') {
    try {
      return { url: photo.getUrl({ maxWidth: 300, maxHeight: 300 }), ...creditOf(photo) };
    } catch { /* 아래의 다른 사진 정보로 그린다 */ }
  }
  const url = placesPhotoUrl(place?.photo_reference, apiKey) || place?.photoUrl;
  return url ? { url, ...creditOf(photo) } : null;
}

/**
 * 사진을 새로 받아야 하는 장소의 Google 장소 ID. DB를 거친 장소(저장된 일정, AI가 만든 일정)에는 사진 정보가 아예 없다.
 * 사진 항목이 있는데 비어 있으면 원래 사진이 없는 장소이므로 null.
 */
export function photoPlaceIdOf(place) {
  if (place.photos || place.photo_reference !== undefined || place.photoUrl || isDemoPlace(place)) return null;
  return googlePlaceIdOf(place);
}

/**
 * 장소 ID로 지금 유효한 첫 사진과 출처를 받는다. 받지 못하면 null.
 * photos 항목만 요청하면 무료 등급(Place Details Essentials IDs Only)이다. 항목을 늘리면 유료가 된다.
 */
export async function loadPlacePhoto(placeId, apiKey, fetchImpl = (...args) => globalThis.fetch(...args), maxWidthPx = 400) {
  if (!apiKey || !/^[\w-]+$/.test(placeId ?? '')) return null;
  try {
    const response = await fetchImpl(`${BASE}/places/${placeId}`, {
      headers: { 'X-Goog-Api-Key': apiKey, 'X-Goog-FieldMask': 'photos' },
    });
    if (!response.ok) return null;
    const { photos } = await response.json();
    const url = placesPhotoUrl(photos?.[0]?.name, apiKey, maxWidthPx);
    return url && { url, ...creditOf(photos[0]) };
  } catch {
    return null;
  }
}
