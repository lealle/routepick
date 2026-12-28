// 맛집 순서: 음식점이 본업인 곳이 먼저이고, 음식점이 딸린 숙박·쇼핑·관람 시설은 뒤로 간다. 빼지는 않는다.
// 장소는 모두 지어낸 것이고, 업종 코드는 Google 장소 유형 표(Table A·B)에 있는 값이다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nearby, searchText } from '../../src/lib/mapsPlaces.js';
import { openScreen } from './screenHarness.js';

const CENTER = { lat: 37, lng: 127 };
const TAIL = ['point_of_interest', 'establishment'];
/** meters만큼 북쪽에 있는 Google 장소 */
const spot = (id, types, meters = 100) => ({
  id, displayName: id, types, rating: 4.2, userRatingCount: 900, formattedAddress: `${id} 주소`, photos: [],
  location: { lat: () => CENTER.lat + meters / 111195, lng: () => CENTER.lng },
});
const HOTEL = ['hotel', 'lodging', 'restaurant', 'food', ...TAIL];
const MALL = ['shopping_mall', 'movie_theater', 'japanese_restaurant', 'restaurant', 'food', 'store', ...TAIL];
const DEPARTMENT = ['department_store', 'clothing_store', 'restaurant', 'food', 'store', ...TAIL];
const CINEMA = ['movie_theater', 'restaurant', 'food', ...TAIL];
const RAMEN = ['ramen_restaurant', 'japanese_restaurant', 'restaurant', 'food', ...TAIL];

function google(places) {
  const asked = [];
  const answer = async (request) => { asked.push(request); return { places }; };
  return { asked, lib: { Place: { searchNearby: answer, searchByText: answer } } };
}
const order = async (places, type = 'restaurant') => (await nearby(google(places).lib, CENTER, 700, type)).map(({ place_id }) => place_id);

test('음식점이 숙박·쇼핑·백화점·영화관보다 먼저 나오고, 같은 무리에서는 Google이 준 순서를 지킨다', async () => {
  assert.deepEqual(await order([
    spot('호텔', HOTEL), spot('쇼핑몰', MALL), spot('백화점', DEPARTMENT), spot('영화관', CINEMA), spot('라멘집', RAMEN),
    spot('둘째 호텔', ['resort_hotel', 'restaurant']), spot('밥집', ['restaurant', 'food', ...TAIL]),
  ]), ['라멘집', '밥집', '호텔', '쇼핑몰', '백화점', '영화관', '둘째 호텔']);
});

test('포장·식료품·관광지·행사장 표시가 함께 있는 음식점은 뒤로 밀지 않는다', async () => {
  const side = [['tourist_attraction', 'seafood_restaurant', 'restaurant'], ['bakery', 'food_store', 'store', 'restaurant'],
    ['restaurant', 'event_venue', 'meal_takeaway'], ['steak_house', 'bar', 'restaurant']];
  assert.deepEqual(await order([spot('호텔', HOTEL), ...side.map((types, i) => spot(`가게 ${i}`, types))]),
    ['가게 0', '가게 1', '가게 2', '가게 3', '호텔']);
});

test('음식 업종이 시설보다 앞에 적힌 곳과 업종을 모르는 곳은 음식점과 시설 사이에 둔다', async () => {
  assert.deepEqual(await order([
    spot('호텔', HOTEL), spot('없음', undefined), spot('널', null), spot('빈 목록', []), spot('막연함', TAIL),
    spot('숙소 딸린 식당', ['french_restaurant', 'restaurant', 'inn', 'lodging']), spot('라멘집', RAMEN),
  ]), ['라멘집', '없음', '널', '빈 목록', '막연함', '숙소 딸린 식당', '호텔']);
});

test('음식점이 적거나 없어도 받은 곳을 빼지 않고, 업종을 전혀 모르면 받은 순서 그대로다', async () => {
  assert.deepEqual(await order([spot('호텔', HOTEL), spot('쇼핑몰', MALL), spot('라멘집', RAMEN)]), ['라멘집', '호텔', '쇼핑몰']);
  assert.deepEqual(await order([spot('호텔', HOTEL), spot('쇼핑몰', MALL)]), ['호텔', '쇼핑몰']);
  assert.deepEqual(await order([spot('나'), spot('가'), spot('다')]), ['나', '가', '다']);
  assert.deepEqual(await order([]), []);
});

test('관광지 찾기와 글자 검색의 순서는 바꾸지 않는다', async () => {
  const places = [spot('쇼핑몰', MALL), spot('호텔', HOTEL), spot('라멘집', RAMEN)];
  assert.deepEqual(await order(places, 'tourist_attraction'), ['쇼핑몰', '호텔', '라멘집']);
  assert.deepEqual((await searchText(google(places).lib, '맛집')).map(({ place_id }) => place_id), ['쇼핑몰', '호텔', '라멘집']);
});

test('한 번만 묻고, 묻는 조건과 받는 항목을 늘리지 않는다', async () => {
  const { asked, lib } = google([spot('호텔', HOTEL), spot('라멘집', RAMEN)]);
  await nearby(lib, CENTER, 700, 'restaurant');
  assert.deepEqual(asked, [{
    fields: ['id', 'displayName', 'location', 'formattedAddress', 'rating', 'userRatingCount', 'photos', 'types',
      'regularOpeningHours', 'currentOpeningHours', 'utcOffsetMinutes'],
    locationRestriction: { center: CENTER, radius: 700 }, includedTypes: ['restaurant'], maxResultCount: 20, language: 'ko',
  }]);
});

// 먼 라멘집, 가까운 호텔, 중간 거리의 밥집을 Google이 호텔부터 준다
const AROUND = [spot('호텔', HOTEL, 50), spot('라멘집', RAMEN, 400), spot('밥집', ['restaurant', 'food'], 200)];
let shift = 0;
/** 화면 하나를 열어 넘긴 결과와 요청을 모은다. 자리마다 한 번만 묻는 기억에 걸리지 않게 경도를 조금씩 옮긴다. */
async function find(t, path, props) {
  const lng = CENTER.lng + ++shift / 1e5;
  const { asked, lib } = google(AROUND);
  const sent = [];
  const map = { getCenter: () => ({ toJSON: () => ({ lat: CENTER.lat, lng }) }), getZoom: () => 15, addListener: () => ({ remove() {} }),
    getDiv: () => ({ clientWidth: 390, clientHeight: 740 }), panBy() {}, panTo() {} };
  const all = { results: [], onSearchResults: (list) => sent.push(list), onResults: (list) => sent.push(list), onMove() {}, setShowButton() {}, ...props({ lat: CENTER.lat, lng }) };
  const ui = await openScreen(path, { props: all, modules: { 'react-google-maps': { useMap: () => map, useMapsLibrary: () => lib } } });
  t.after(ui.close);
  await ui.settle();
  return { ui, asked, names: () => sent.at(-1).map(({ name }) => name) };
}
const phone = (findWhat) => (at) => ({ stops: [], itinerary: [], isShown: true, addedTo: () => null, cardOf: () => ({ label: ['담기'] }), onFind() {}, find: findWhat(at) });

test('휴대폰 지도, PC 목록, 주변 맛집 모두 음식점부터 보이고 한 번씩만 묻는다', async (t) => {
  const inSight = await find(t, 'components/PhoneFinder.jsx', phone(() => ({ type: 'restaurant' })));
  assert.deepEqual(inSight.names(), ['라멘집', '밥집', '호텔']);

  const list = await find(t, 'components/SearchPlaceButton.jsx', () => ({}));
  await list.ui.press(list.ui.find('restaurant')[0]);
  assert.deepEqual(list.names(), ['라멘집', '밥집', '호텔']);

  const side = await find(t, 'components/NearbyFoodController.jsx', (selectedPlace) => ({ selectedPlace, radius: 700 }));
  assert.deepEqual(side.names(), ['라멘집', '밥집', '호텔']);
  assert.deepEqual([inSight, list, side].map(({ asked }) => asked.length), [1, 1, 1]);
});

test('담은 곳 주변은 음식점끼리 가까운 순서이고, 더 가까운 호텔이 앞서지 않는다. 관광지는 거리 순서 그대로다', async (t) => {
  const food = await find(t, 'components/PhoneFinder.jsx', phone((place) => ({ type: 'restaurant', place })));
  assert.deepEqual(food.names(), ['밥집', '라멘집', '호텔']);
  const sights = await find(t, 'components/PhoneFinder.jsx', phone((place) => ({ type: 'tourist_attraction', place })));
  assert.deepEqual(sights.names(), ['호텔', '밥집', '라멘집']);
});
