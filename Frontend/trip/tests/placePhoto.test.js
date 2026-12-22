import { test } from 'node:test';
import assert from 'node:assert/strict';
import { livePhotoOf, loadPlacePhoto, photoCreditOf, photoPlaceIdOf, placesPhotoUrl } from '../src/lib/placePhoto.js';

const author = { displayName: '사진가', uri: 'https://maps.google.com/maps/contrib/1' };
const credits = [{ name: '사진가', url: 'https://maps.google.com/maps/contrib/1' }];
const source = 'https://maps.google.com/photo/1';

test('AI 추천의 photo_reference 로 사진 주소를 만든다', () => {
  assert.deepEqual(livePhotoOf({ photo_reference: 'places/p1/photos/a' }, 'browser-key'), {
    url: 'https://places.googleapis.com/v1/places/p1/photos/a/media?maxWidthPx=400&key=browser-key', credits: [], source: null,
  });
});

test('서버가 저장했던 photoReferences 는 쓰지 않는다', () => {
  assert.equal(livePhotoOf({ photoReferences: ['places/p1/photos/b'] }, 'browser-key'), null);
});

test('사진 정보가 비어 있으면 사진이 없다', () => {
  assert.equal(livePhotoOf({ photo_reference: null, photos: [] }, 'k'), null);
  assert.equal(livePhotoOf(undefined, 'k'), null);
});

test('사진 이름을 Places media URL 로 만든다', () => {
  assert.equal(
    placesPhotoUrl('places/p1/photos/a', 'browser-key'),
    'https://places.googleapis.com/v1/places/p1/photos/a/media?maxWidthPx=400&key=browser-key',
  );
  assert.equal(placesPhotoUrl(null, 'browser-key'), null);
});

test('화면에 그리는 첫 사진의 작성자와 원본 주소만 고른다', () => {
  const place = { photos: [{ authorAttributions: [author], googleMapsUri: source }, { authorAttributions: [{ displayName: '둘째' }] }] };
  assert.deepEqual(photoCreditOf(place), { credits, source });
  assert.deepEqual(photoCreditOf({ photos: [{}] }), { credits: [], source: null });
  assert.deepEqual(photoCreditOf(undefined), { credits: [], source: null });
});

test('링크는 http(s)만 허용하고, //로 시작하는 Google 주소는 https로 연다', () => {
  const both = (uri) => {
    const credit = photoCreditOf({ photos: [{ authorAttributions: [{ displayName: '가', uri }], googleMapsUri: uri }] });
    return [credit.credits[0].url, credit.source];
  };
  const google = 'https://maps.google.com/maps/contrib/2';
  assert.deepEqual(both('//maps.google.com/maps/contrib/2'), [google, google]);
  for (const uri of ['javascript:alert(1)', 'data:text/html,x', '', undefined]) assert.deepEqual(both(uri), [null, null]);
});

test('사진 정보가 아예 없는 장소만 장소 ID로 사진을 새로 받는다', () => {
  assert.equal(photoPlaceIdOf({ place_id: 'p1', id: 12 }), 'p1'); // 저장된 일정
  assert.equal(photoPlaceIdOf({ id: 'p1', photoUrl: '' }), 'p1'); // AI가 만든 일정의 관광지
  assert.equal(photoPlaceIdOf({ id: 'dining_p1_점심', place_id: 'p2', photoUrl: '' }), 'p2'); // AI가 만든 일정의 식당
  assert.equal(photoPlaceIdOf({ place_id: 'p1', photos: [] }), null); // 검색했는데 사진이 없는 장소
  assert.equal(photoPlaceIdOf({ place_id: 'p1', photo_reference: null }), null); // 추천받았는데 사진이 없는 장소
  assert.equal(photoPlaceIdOf({ place_id: 'p1', photoUrl: 'https://img.test/1' }), null);
  assert.equal(photoPlaceIdOf({ id: 'demo-place-01' }), null); // Google에 없는 예제 장소
  assert.equal(photoPlaceIdOf({}), null);
});

test('장소 ID로 지금 유효한 사진과 출처를 받는다', async () => {
  const calls = [];
  const photo = await loadPlacePhoto('p1', 'browser-key', async (url, init) => {
    calls.push([url, init]);
    return { ok: true, json: async () => ({ photos: [{ name: 'places/p1/photos/new', authorAttributions: [author], googleMapsUri: source }] }) };
  });
  assert.deepEqual(photo, {
    url: 'https://places.googleapis.com/v1/places/p1/photos/new/media?maxWidthPx=400&key=browser-key', credits, source,
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'https://places.googleapis.com/v1/places/p1');
  // photos 만 요청하면 무료 등급(Place Details Essentials IDs Only)이다. 항목을 늘리면 유료가 된다.
  assert.deepEqual(calls[0][1].headers, { 'X-Goog-Api-Key': 'browser-key', 'X-Goog-FieldMask': 'photos' });
});

test('새로 받지 못하면 사진 없음으로 끝난다', async () => {
  const load = (respond, id = 'p1', key = 'k') => loadPlacePhoto(id, key, respond);
  assert.equal(await load(async () => { throw new Error('합성 실패'); }), null);
  assert.equal(await load(async () => ({ ok: false, json: async () => ({}) })), null);
  assert.equal(await load(async () => ({ ok: true, json: async () => ({}) })), null);
  const never = () => assert.fail('요청하면 안 된다');
  assert.equal(await load(never, 'p1', ''), null);
  for (const id of [null, '', '../photos', 'a/b']) assert.equal(await load(never, id), null);
});
