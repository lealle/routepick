// Google은 음식점이 딸린 호텔이나 쇼핑몰에도 음식점 유형을 붙인다. 맛집을 찾을 때는 음식점이 본업인 곳을 먼저 보인다.
// 유형 이름은 https://developers.google.com/maps/documentation/places/web-service/place-types 의 값이다.

// 음식점이 딸려 있어도 본업이 따로 있는 시설. 음식점에도 흔히 붙는 store, food_store, tourist_attraction, event_venue는 넣지 않는다.
const VENUES = new Set([
  'lodging', 'hotel', 'resort_hotel', 'extended_stay_hotel', 'motel', 'hostel', 'inn', 'japanese_inn', 'budget_japanese_inn', 'guest_house',
  'private_guest_room', 'bed_and_breakfast', 'farmstay', 'cottage', 'campground', 'camping_cabin', 'rv_park',
  'shopping_mall', 'department_store', 'supermarket', 'discount_supermarket', 'hypermarket', 'warehouse_store', 'convenience_store', 'market',
  'movie_theater', 'amusement_center', 'amusement_park', 'water_park', 'aquarium', 'zoo', 'casino', 'karaoke', 'bowling_alley',
  'museum', 'art_museum', 'history_museum', 'concert_hall', 'performing_arts_theater', 'convention_center', 'stadium', 'arena',
  'spa', 'sauna', 'public_bath', 'golf_course', 'ski_resort',
  'airport', 'international_airport', 'train_station', 'bus_station', 'ferry_terminal', 'gas_station', 'rest_stop',
]);
const DINING = /(^|_)(restaurant|steak_house|noodle_shop|food_court|bistro|diner|cafe|pub|bar)$/;

/** 0은 음식점, 1은 알 수 없는 곳, 2는 음식점이 딸린 시설. 음식 유형이 시설 유형보다 앞에 있으면 어느 쪽이 본업인지 몰라 1로 본다. */
export function diningRank(types) {
  const list = types ?? [];
  const dining = list.findIndex((type) => DINING.test(type));
  const venue = list.findIndex((type) => VENUES.has(type));
  if (venue < 0) return dining < 0 ? 1 : 0;
  return dining >= 0 && dining < venue ? 1 : 2;
}

/** 맛집(type이 restaurant)이면 음식점을 앞으로 옮긴다. 빼는 곳은 없고 같은 무리의 순서와 다른 종류의 결과는 그대로다. */
export const diningFirst = (places, type) => (type === 'restaurant'
  ? places.map((place) => ({ place, rank: diningRank(place.types) })).sort((a, b) => a.rank - b.rank).map(({ place }) => place)
  : places);
