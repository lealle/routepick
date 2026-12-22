// Places API (New) 사진 이름(places/{id}/photos/{photo})으로 화면에 그릴 주소와 작성자 표시를 만든다.
// AI 서버는 키가 든 URL 대신 photo_reference(사진 이름)만 내려주므로 브라우저 키로 여기서 조합한다.
// Google 정책: 작성자가 있는 사진은 보여줄 때마다 작성자를 함께 표시하고, 사진 이름과 작성자는 저장해 두고 쓰지 않는다.
// https://developers.google.com/maps/documentation/places/web-service/place-photos

const BASE = 'https://places.googleapis.com/v1';
const PHOTO_NAME = /^places\/([\w-]+)\/photos\//;

export function photoNameOf(place) {
  return place?.photoReferences?.[0] || place?.photo_reference || null;
}

export function placesPhotoUrl(name, apiKey, maxWidthPx = 400) {
  if (!name) return null;
  return `${BASE}/${name}/media?maxWidthPx=${maxWidthPx}&key=${apiKey}`;
}

function profileUrl(uri) {
  if (!uri) return null;
  try {
    const url = new URL(uri, 'https://maps.google.com'); // '//maps.google.com/...' 형태로도 온다
    return ['https:', 'http:'].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

/** 화면에 그리는 첫 사진의 작성자. 대부분의 사진에는 작성자가 없어 빈 배열이다. */
export function photoCreditsOf(place) {
  return (place?.photos?.[0]?.authorAttributions ?? [])
    .map(({ displayName, uri }) => ({ name: displayName || '작성자', url: profileUrl(uri) }));
}

/** 방금 조회한 장소의 사진 { url, credits }. DB에서 읽은 장소는 이름이 오래됐으므로 null이다. */
export function livePhotoOf(place, apiKey) {
  const credits = photoCreditsOf(place);
  const photo = place?.photos?.[0];
  if (typeof photo?.getUrl === 'function') {
    try {
      return { url: photo.getUrl({ maxWidth: 300, maxHeight: 300 }), credits };
    } catch { /* 아래의 다른 사진 정보로 그린다 */ }
  }
  if (place?.photoReferences?.length) return null;
  const url = placesPhotoUrl(photoNameOf(place), apiKey) || place?.photoUrl;
  return url ? { url, credits } : null;
}

/**
 * 저장된 사진 이름에서 장소 ID만 꺼내 지금 유효한 사진과 작성자를 새로 받는다. 받지 못하면 null.
 * photos 항목만 요청하면 무료 등급(Place Details Essentials IDs Only)이다. 항목을 늘리면 유료가 된다.
 */
export async function loadSavedPhoto(name, apiKey, fetchImpl = (...args) => globalThis.fetch(...args)) {
  const placeId = PHOTO_NAME.exec(name ?? '')?.[1];
  if (!placeId || !apiKey) return null;
  try {
    const response = await fetchImpl(`${BASE}/places/${placeId}`, {
      headers: { 'X-Goog-Api-Key': apiKey, 'X-Goog-FieldMask': 'photos' },
    });
    if (!response.ok) return null;
    const { photos } = await response.json();
    const url = placesPhotoUrl(photos?.[0]?.name, apiKey);
    return url && { url, credits: photoCreditsOf({ photos }) };
  } catch {
    return null;
  }
}
