// 근처 다른 곳: 무엇을 고르고, 어떻게 바꿔 넣고 되돌리는지. 화면 없이 규칙만 확인합니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findAround, moveLock, pickAlternatives, swapPlace, undoSwap } from '../../src/lib/alternatives.js';
import { nearbyOnce } from '../../src/lib/mapsPlaces.js';

const CENTER = { lat: 35.1, lng: 138.8 };
const point = (day, hour) => ({ day, hour, minute: 0 });
const weekdays = [1, 2, 3, 4, 5].map((day) => ({ open: point(day, 9), close: point(day, 18) }));
/** meters만큼 북쪽에 있는 후보 */
const found = (id, { rating = 4, reviews = 200, meters = 100, type = 'restaurant', openingPeriods } = {}) => ({
  place: { id, name: id, rating, reviews, type, lat: CENTER.lat + meters / 111195, lng: CENTER.lng }, openingPeriods });
const pick = (list, more) => pickAlternatives(list, { center: CENTER, itinerary: { day1: [] }, weekday: '목', ...more }).map(({ place }) => place.id);

test('세 곳까지만 고르고, 평점이 같으면 가까운 곳, 거리가 같으면 평점이 높은 곳이 먼저다', () => {
  assert.deepEqual(pick([found('far', { meters: 600 }), found('near'), found('mid', { meters: 300 }), found('farthest', { meters: 690 })]), ['near', 'mid', 'far']);
  assert.deepEqual(pick([found('low', { rating: 3.6 }), found('high', { rating: 4.6 })]), ['high', 'low']);
  assert.deepEqual(pick([]), []);
});

test('리뷰 몇 개뿐인 만점보다 리뷰가 많은 좋은 평점이 먼저이고, 평점이 없는 곳은 뒤로 간다', () => {
  assert.deepEqual(pick([found('none', { rating: 0, reviews: 0 }), found('few', { rating: 5, reviews: 2 }), found('many', { rating: 4.5, reviews: 900 })]),
    ['many', 'few', 'none']);
});

test('관광지와 음식점이 모두 있으면 적어도 한 곳씩 보인다', () => {
  const food = ['a', 'b', 'c'].map((id) => found(id, { rating: 4.8 }));
  assert.deepEqual(pick([...food, found('park', { rating: 3.5, type: 'tourist_attraction' })]), ['a', 'b', 'park']);
});

test('일정에 있는 곳과 방문할 날에 쉬는 곳은 뺀다. 영업시간이나 날짜를 모르면 빼지 않는다', () => {
  const list = [found('here'), found('later'), found('open', { openingPeriods: weekdays }), found('unknown', { meters: 200 })];
  const itinerary = { day1: [{ id: 101, googlePlaceId: 'here' }], day0: [{ id: 'later' }] };
  assert.deepEqual(pick(list, { itinerary }), ['open', 'unknown']);
  assert.deepEqual(pick(list, { itinerary, weekday: '일' }), ['unknown']);
  assert.deepEqual(pick(list, { itinerary, weekday: undefined }), ['open', 'unknown']);
});

test('고른 곳에는 거리와 그날 영업시간이 있다', () => {
  const [first] = pickAlternatives([found('a', { meters: 250, openingPeriods: weekdays })], { center: CENTER, itinerary: {}, weekday: '목' });
  assert.equal(Math.round(first.distance), 250);
  assert.deepEqual(first.hours, { text: '09:00~18:00' });
});

const move = (min) => ({ mode: 'WALK', min, source: 'manual' });
const plan = () => ({
  day1: [{ id: 1, name: '가', travel: move(5) }, { id: 2, name: '나', optional: true, stayMin: 90, travel: move(10) }, { id: 3, name: '다', travel: move(20), returnTravel: move(30) }],
  day2: [{ id: 4, name: '라', travel: move(40) }],
});
const NEW = { id: 'new', name: '새 곳', lat: 1, lng: 2 };

test('같은 날 같은 순서에 넣고, 머무는 시간과 앞뒤 이동은 비우고, 필수·선택은 물려받는다', () => {
  const before = plan();
  const copy = structuredClone(before);
  const after = swapPlace(before, before.day1[1], NEW);
  assert.deepEqual(after.day1.map(({ id }) => id), [1, 'new', 3]);
  assert.deepEqual(after.day1[1], { ...NEW, stayMin: null, optional: true, travel: null, returnTravel: null });
  assert.deepEqual(after.day1[0], before.day1[0]);
  assert.deepEqual([after.day1[2].travel, after.day1[2].returnTravel], [null, before.day1[2].returnTravel]);
  assert.equal(after.day2, before.day2);
  assert.deepEqual(before, copy, '원본은 바꾸지 않는다');
  assert.equal(swapPlace(before, { id: 'gone' }, NEW), before);
});

test('바로 되돌리면 앞뒤 이동까지 그대로이고, 그사이 고쳤으면 그 자리의 장소만 되돌린다', () => {
  const before = plan();
  const from = before.day1[1];
  const after = swapPlace(before, from, NEW);
  const swap = { before, after, from, to: after.day1[1] };
  assert.equal(undoSwap(after, swap), before);

  const edited = { ...after, day1: [after.day1[0], after.day1[2]], day2: [...after.day2, after.day1[1]] };
  const undone = undoSwap(edited, swap);
  assert.deepEqual(undone.day1, edited.day1);
  assert.deepEqual(undone.day2[1], { ...from, travel: null, returnTravel: null });

  assert.equal(undoSwap({ day1: [] }, swap), null, '바꿔 넣은 곳이 없으면 되돌릴 자리가 없다');
  assert.equal(undoSwap({ ...after, day2: [from] }, swap), null, '같은 장소가 두 번 들어가지 않는다');
});

test('날짜 고정은 바꿔 넣은 장소로 옮긴다', () => {
  const locks = new Map([[1, 'pinned'], [2, 'chosen']]);
  assert.deepEqual([...moveLock(locks, 1, 'new')], [[2, 'chosen'], ['new', 'pinned']]);
  assert.equal(moveLock(locks, 9, 'new'), locks);
});

const answer = (id) => ({ id, displayName: `가게 ${id}`, formattedAddress: `주소 ${id}`, location: { lat: () => 35.1, lng: () => 138.8 },
  rating: 4.4, userRatingCount: 1234, types: ['cafe'], regularOpeningHours: { periods: weekdays } });
function google(reply) {
  const calls = [];
  return { calls, Place: { searchNearby: async ({ includedTypes: [type] }) => { calls.push(type); return { places: await reply(type) }; } } };
}

test('관광지와 음식점을 한 번씩만 묻고, 양쪽에 나온 곳은 하나로 합친다', async () => {
  const lib = google((type) => [answer(type), answer('both')]);
  const at = { lat: 1, lng: 1 };
  const list = await findAround(lib, at);
  assert.deepEqual(lib.calls, ['tourist_attraction', 'restaurant']);
  assert.deepEqual(list.map(({ place }) => [place.id, place.type]), [['tourist_attraction', 'tourist_attraction'], ['both', 'tourist_attraction'], ['restaurant', 'restaurant']]);
  assert.deepEqual(list[0].openingPeriods, weekdays);
  const { photos, ...place } = list[0].place;
  assert.deepEqual(photos, []);
  assert.deepEqual(place, { id: 'tourist_attraction', name: '가게 tourist_attraction', lat: 35.1, lng: 138.8,
    formatted_address: '주소 tourist_attraction', rating: 4.4, reviews: 1234, types: ['cafe'], type: 'tourist_attraction' });
  await findAround(lib, { ...at });
  assert.equal(lib.calls.length, 2, '같은 자리는 다시 묻지 않는다');
});

test('주변 맛집에서 받은 음식점은 다시 묻지 않고, 빈 결과도 기억한다', async () => {
  const lib = google(() => []);
  await nearbyOnce(lib, { lat: 2, lng: 2 }, 700, 'restaurant');
  assert.deepEqual(await findAround(lib, { lat: 2, lng: 2 }), []);
  await findAround(lib, { lat: 2, lng: 2 });
  assert.deepEqual(lib.calls, ['restaurant', 'tourist_attraction']);
});

test('실패한 검색만 다시 묻는다', async () => {
  let broken = true;
  const lib = google((type) => { if (broken && type === 'restaurant') throw new Error(); return []; });
  await assert.rejects(findAround(lib, { lat: 3, lng: 3 }));
  broken = false;
  await findAround(lib, { lat: 3, lng: 3 });
  assert.deepEqual(lib.calls, ['tourist_attraction', 'restaurant', 'restaurant']);
});

// 업종 코드는 Google 장소 유형 표에 있는 값이고 장소는 지어낸 것이다.
const kind = (id, types, more) => { const item = found(id, more); return { ...item, place: { ...item.place, types } }; };
const HOTEL = ['hotel', 'lodging', 'restaurant', 'food'];
const MALL = ['shopping_mall', 'restaurant', 'food', 'store'];
const RAMEN = ['ramen_restaurant', 'restaurant', 'food'];
const sight = { type: 'tourist_attraction' };

test('같은 응답이면 맛집 찾기처럼 근처 다른 곳에서도 음식점이 호텔과 쇼핑몰보다 먼저다', async () => {
  const google = (id, types, rating) => ({ ...answer(id), types, rating });
  const foods = [google('호텔', HOTEL, 4.8), google('쇼핑몰', MALL, 4.7), google('라멘집', RAMEN, 4.1), google('우동집', RAMEN, 4.3)];
  const calls = [];
  const lib = { Place: { searchNearby: async ({ includedTypes: [type] }) => { calls.push(type); return { places: type === 'restaurant' ? foods : [] }; } } };
  const at = { lat: 4, lng: 4 };
  const list = await findAround(lib, at);
  assert.deepEqual((await nearbyOnce(lib, at, 700, 'restaurant')).map(({ place_id }) => place_id).slice(0, 2), ['라멘집', '우동집']);
  assert.deepEqual(pick(list), ['우동집', '라멘집', '호텔'], '음식점끼리는 점수 순서');
  assert.deepEqual(calls, ['tourist_attraction', 'restaurant']);
});

test('점수가 높은 호텔이 세 자리를 채워도 음식점과 관광지가 먼저 들어간다', () => {
  const hotels = ['a', 'b', 'c'].map((id) => kind(`호텔 ${id}`, HOTEL, { rating: 4.9 }));
  assert.deepEqual(pick([...hotels, kind('라멘집', RAMEN, { rating: 3.6 })]), ['라멘집', '호텔 a', '호텔 b']);
  assert.deepEqual(pick([...hotels, kind('라멘집', RAMEN, { rating: 3.6 }), found('공원', { ...sight, rating: 4.2 })]), ['공원', '라멘집', '호텔 a']);
  const parks = ['1', '2', '3'].map((id) => found(`공원 ${id}`, { ...sight, rating: 4.7 }));
  assert.deepEqual(pick([...hotels, ...parks, kind('라멘집', RAMEN, { rating: 3.6 })]), ['공원 1', '공원 2', '라멘집']);
});

test('일정에 있거나 그날 쉬는 음식점만 있으면 원래 순서대로 고른다', () => {
  const list = [kind('호텔', HOTEL, { rating: 4.8 }), found('공원', { ...sight, rating: 4.5 }), kind('라멘집', RAMEN, { openingPeriods: weekdays })];
  assert.deepEqual(pick(list), ['공원', '라멘집', '호텔']);
  assert.deepEqual(pick(list, { weekday: '일' }), ['호텔', '공원']);
  assert.deepEqual(pick(list, { itinerary: { day1: [{ id: 1, googlePlaceId: '라멘집' }] } }), ['호텔', '공원']);
});

test('음식점이 관광지로도 나왔으면 호텔에 자리를 내주지 않는다', () => {
  const crab = (rating) => kind('게 요릿집', ['tourist_attraction', 'seafood_restaurant', 'restaurant'], { ...sight, rating });
  const parks = ['1', '2', '3'].map((id) => found(`공원 ${id}`, { ...sight, rating: 4.7 }));
  const hotel = kind('호텔', HOTEL, { rating: 4.9 });
  assert.deepEqual(pick([hotel, crab(4)]), ['게 요릿집', '호텔']);
  assert.deepEqual(pick([hotel, ...parks.slice(0, 2), crab(4)]), ['공원 1', '공원 2', '게 요릿집']);
  assert.deepEqual(pick([hotel, ...parks, crab(4)]), ['공원 1', '공원 2', '게 요릿집']);
});

test('음식점인지 알 수 없는 곳뿐이면 호텔을 뒤로 밀지 않고, 관광지로 나온 쇼핑몰은 관광지로 둔다', () => {
  assert.deepEqual(pick([kind('호텔', HOTEL, { rating: 4.8 }), kind('모름', undefined), kind('빈 목록', [], { meters: 200 })]), ['호텔', '모름', '빈 목록']);
  assert.deepEqual(pick([kind('쇼핑몰', ['shopping_mall', 'tourist_attraction', 'restaurant'], { ...sight, rating: 4.8 }), kind('라멘집', RAMEN)]), ['쇼핑몰', '라멘집']);
});
