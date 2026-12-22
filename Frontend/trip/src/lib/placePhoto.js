// Places API (New) 사진 이름(places/{id}/photos/{photo})으로 화면에 그릴 주소를 만든다.
// AI 서버는 키가 든 URL 대신 photo_reference(사진 이름)만 내려주므로 브라우저 키로 여기서 조합한다.

export function photoNameOf(place) {
  return place?.photoReferences?.[0] || place?.photo_reference || null;
}

export function placesPhotoUrl(name, apiKey, maxWidthPx = 400) {
  if (!name) return null;
  return `https://places.googleapis.com/v1/${name}/media?maxWidthPx=${maxWidthPx}&key=${apiKey}`;
}
