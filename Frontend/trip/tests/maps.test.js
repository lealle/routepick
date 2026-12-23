import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getRoutePath } from '../src/utils/getRoutePath.js';
import { enrichPlaces, fetchSeasonCandidates, fetchDetails } from '../src/lib/rankingUtils.js';

const origin = {lat: 37.55, lng: 126.9};
const destination = {lat: 37.56, lng: 127};
const location = {lat: () => origin.lat, lng: () => origin.lng};

function sdk(libs) {
  global.window = {google: {maps: {importLibrary: async name => libs[name]}}};
}

test('a transit route with only the current Routes library returns points and minutes', async () => {
  let request;
  sdk({routes: {Route: {computeRoutes: async input => {
    request = input;
    return {routes: [{path: [location, destination], durationMillis: 90100}]};
  }}}});
  const result = await getRoutePath(origin, destination, 'TRANSIT');
  assert.deepEqual(result, {path: [origin, destination], durationMin: 2});
  assert.equal(request.travelMode, 'TRANSIT');
  assert.deepEqual(request.fields.sort(), ['durationMillis', 'path']);
});

test('정상 응답에 경로가 없을 때만 null이고, 조회 실패와 깨진 응답은 오류로 알린다', async () => {
  const reply = answer => sdk({routes: {Route: {computeRoutes: async () => answer}}});
  for (const answer of [{routes: []}, {}]) {
    reply(answer);
    assert.equal(await getRoutePath(origin, destination), null);
  }
  for (const answer of [undefined, {routes: [{durationMillis: 60000}]}, {routes: [{path: []}]}, {routes: [{path: [{lat: 37.5}, destination]}]}]) {
    reply(answer);
    await assert.rejects(getRoutePath(origin, destination));
  }
  sdk({});
  await assert.rejects(getRoutePath(origin, destination));
  sdk({routes: {Route: {computeRoutes: async () => { throw new Error('PERMISSION_DENIED'); }}}});
  await assert.rejects(getRoutePath(origin, destination));
});

test('시간이 빠진 경로도 좌표는 쓰고, 지원하지 않는 이동 수단은 조회 전에 막는다', async () => {
  let count = 0;
  sdk({routes: {Route: {computeRoutes: async () => { count++; return {routes: [{path: [origin, destination]}]}; }}}});
  assert.deepEqual(await getRoutePath(origin, destination, 'WALKING'), {path: [origin, destination], durationMin: null});
  assert.equal(count, 1);
  await assert.rejects(getRoutePath(origin, destination, 'WALK'), RangeError);
  assert.equal(count, 1);
});

const place = {id: 'abc', displayName: '서울', location, rating: 4.1, userRatingCount: 88,
  formattedAddress: '서울시', photos: [{getURI: ({maxWidth}) => 'image-' + maxWidth}],
  reviews: [{text: '추천'}]};

test('ranking merges duplicate search hits and retains details, photos and reviews', async () => {
  const calls = [];
  class Place {
    constructor({id}) { this.id = id; }
    async fetchFields({fields}) {
      calls.push(fields);
      Object.assign(this, place);
    }
    static async searchByText(request) {
      calls.push(request);
      return {places: [place]};
    }
  }
  sdk({places: {Place}});
  const results = await fetchSeasonCandidates();
  assert.equal(results.length, 1);
  assert.equal(results[0].user_ratings_total, 88);
  assert.equal(results[0].place_id, 'abc');
  const detail = await fetchDetails('abc');
  assert.equal(detail.name, '서울');
  assert.equal(detail.photos[0].getUrl({maxWidth: 500}), 'image-500');
  assert.equal(detail.reviews[0].text, '추천');
  assert.ok(calls.at(-1).includes('reviews'));
});

test('one text query supplies all fields and nearby search retains location and type', async () => {
  const {searchText, nearby, selectPrediction} = await import('../src/lib/mapsPlaces.js');
  let count = 0;
  const lib = {Place: {
    searchByText: async input => {
      count++;
      assert.equal(input.textQuery, '서울');
      assert.equal(input.maxResultCount, 1);
      return {places: [place]};
    },
    searchNearby: async input => {
      assert.deepEqual(input.locationRestriction, {center: origin, radius: 700});
      assert.deepEqual(input.includedTypes, ['restaurant']);
      return {places: [place, {id:'bad'}]};
    },
  }};
  assert.equal((await searchText(lib, ' 서울 ', 1))[0].name, '서울');
  assert.equal(count, 1);
  assert.deepEqual(await searchText(lib, ' ', 1), []);
  assert.equal(count, 1);
  const items = await nearby(lib, origin, 700, 'restaurant');
  assert.equal(items.length, 1);
  assert.equal(items[0].geometry.location.lat(), origin.lat);
  const selected = await selectPrediction({toPlace: () => ({...place, async fetchFields({fields}) {
    assert.ok(fields.includes('location'));
  }})});
  assert.equal(selected.place_id, 'abc');
});

test('사진과 리뷰의 출처는 다른 화면으로 넘길 수 있는 값만 남긴다', async () => {
  const {getDetails} = await import('../src/lib/mapsPlaces.js');
  class Author { get displayName() { return '사진가'; } get uri() { return 'https://maps.test/1'; } toJSON() { return {}; } }
  class Place { async fetchFields() { Object.assign(this, place, {
    photos: [{getURI: () => 'image', authorAttributions: [new Author()], googleMapsURI: 'https://maps.test/photo'}],
    reviews: [{text: '추천', authorAttribution: new Author(), googleMapsURI: 'https://maps.test/review'}, {text: '작성자 없음'}],
  }); } }
  const {photos, reviews} = await getDetails({Place}, 'abc', true);
  assert.deepEqual(structuredClone(photos[0].authorAttributions), [{displayName: '사진가', uri: 'https://maps.test/1'}]);
  assert.equal(photos[0].googleMapsUri, 'https://maps.test/photo');
  assert.deepEqual(structuredClone(reviews), [
    {text: '추천', authorAttributions: [{displayName: '사진가', uri: 'https://maps.test/1'}], googleMapsUri: 'https://maps.test/review'},
    {text: '작성자 없음', authorAttributions: [], googleMapsUri: undefined},
  ]);
});

test('랭킹은 상세 조회로 바꾼 사진과 같은 사진의 작성자를 함께 넘긴다', async () => {
  const photo = (url, displayName) => ({getUrl: () => url, authorAttributions: [{displayName, uri: 'https://maps.test/1'}]});
  class Place { async fetchFields() {
    Object.assign(this, place, {photos: [{getURI: () => 'detail', authorAttributions: photo('', '상세 사진가').authorAttributions}]});
  } }
  sdk({places: {Place}});
  const [ranked] = await enrichPlaces([{place_id: 'abc', photos: [photo('search', '검색 사진가')]}]);
  assert.equal(ranked.photoUrl, 'detail');
  assert.equal(ranked.photos[0].authorAttributions[0].displayName, '상세 사진가');
  assert.equal(ranked.review, '추천');
  assert.equal(ranked.reviewSource.text, '추천');
});
