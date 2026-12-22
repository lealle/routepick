// Keep the itinerary's existing view model independent of the Maps JS SDK.
const fields = ['id', 'displayName', 'location', 'formattedAddress', 'rating',
  'userRatingCount', 'photos', 'types'];

function normalize(place) {
  if (!place?.id || !place.location) return null;
  return {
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
      // SDK 객체는 화면 이동(history.state)이나 JSON을 거치면 값이 사라지므로 이름과 링크만 옮겨 담는다.
      authorAttributions: (photo.authorAttributions || []).map(({ displayName, uri }) => ({ displayName, uri })),
    })),
    reviews: place.reviews,
  };
}

export async function searchText({ Place }, query, limit = 20) {
  if (!query?.trim()) return [];
  const { places } = await Place.searchByText({
    textQuery: query.trim(), fields: [...fields], maxResultCount: limit, language: 'ko', region: 'kr',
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

async function details(place, includeReviews) {
  await place.fetchFields({ fields: includeReviews ? [...fields, 'reviews'] : [...fields] });
  return normalize(place);
}

export function getDetails({ Place }, id, includeReviews = false) {
  return details(new Place({ id, requestedLanguage: 'ko' }), includeReviews);
}

export function selectPrediction(prediction) {
  return details(prediction.toPlace(), false);
}
