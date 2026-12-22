import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadSavedPhoto, photoCreditsOf, photoNameOf, placesPhotoUrl } from '../src/lib/placePhoto.js';

test('AI 응답의 photo_reference 도 사진 이름으로 쓴다', () => {
  assert.equal(photoNameOf({ photo_reference: 'places/p1/photos/a' }), 'places/p1/photos/a');
});

test('기존 photoReferences 가 있으면 그것을 먼저 쓴다', () => {
  const place = { photoReferences: ['places/p1/photos/b'], photo_reference: 'places/p1/photos/a' };
  assert.equal(photoNameOf(place), 'places/p1/photos/b');
});

test('사진 이름이 없으면 null', () => {
  assert.equal(photoNameOf({ photo_reference: null, photoReferences: [] }), null);
  assert.equal(photoNameOf(undefined), null);
});

test('사진 이름을 Places media URL 로 만든다', () => {
  assert.equal(
    placesPhotoUrl('places/p1/photos/a', 'browser-key'),
    'https://places.googleapis.com/v1/places/p1/photos/a/media?maxWidthPx=400&key=browser-key',
  );
  assert.equal(placesPhotoUrl(null, 'browser-key'), null);
});

const author = { displayName: '사진가', uri: 'https://maps.google.com/maps/contrib/1' };

test('화면에 그리는 첫 사진의 작성자만 고른다', () => {
  const place = { photos: [{ authorAttributions: [author] }, { authorAttributions: [{ displayName: '둘째' }] }] };
  assert.deepEqual(photoCreditsOf(place), [{ name: '사진가', url: 'https://maps.google.com/maps/contrib/1' }]);
  assert.deepEqual(photoCreditsOf({ photos: [{}] }), []);
  assert.deepEqual(photoCreditsOf(undefined), []);
});

test('작성자 링크는 http(s)만 허용하고, //로 시작하는 Google 주소는 https로 연다', () => {
  const urlOf = (uri) => photoCreditsOf({ photos: [{ authorAttributions: [{ displayName: '가', uri }] }] })[0].url;
  assert.equal(urlOf('//maps.google.com/maps/contrib/2'), 'https://maps.google.com/maps/contrib/2');
  for (const uri of ['javascript:alert(1)', 'data:text/html,x', '', undefined]) assert.equal(urlOf(uri), null);
});

test('저장된 사진 이름은 장소 ID를 찾는 데만 쓰고, 사진과 작성자는 새로 받는다', async () => {
  const calls = [];
  const photo = await loadSavedPhoto('places/p1/photos/old', 'browser-key', async (url, init) => {
    calls.push([url, init]);
    return { ok: true, json: async () => ({ photos: [{ name: 'places/p1/photos/new', authorAttributions: [author] }] }) };
  });
  assert.deepEqual(photo, {
    url: 'https://places.googleapis.com/v1/places/p1/photos/new/media?maxWidthPx=400&key=browser-key',
    credits: [{ name: '사진가', url: 'https://maps.google.com/maps/contrib/1' }],
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'https://places.googleapis.com/v1/places/p1');
  // photos 만 요청하면 무료 등급(Place Details Essentials IDs Only)이다. 항목을 늘리면 유료가 된다.
  assert.deepEqual(calls[0][1].headers, { 'X-Goog-Api-Key': 'browser-key', 'X-Goog-FieldMask': 'photos' });
});

test('새로 받지 못하면 사진 없음으로 끝난다', async () => {
  const load = (respond, name = 'places/p1/photos/old', key = 'k') => loadSavedPhoto(name, key, respond);
  assert.equal(await load(async () => { throw new Error('합성 실패'); }), null);
  assert.equal(await load(async () => ({ ok: false, json: async () => ({}) })), null);
  assert.equal(await load(async () => ({ ok: true, json: async () => ({}) })), null);
  const never = () => assert.fail('요청하면 안 된다');
  assert.equal(await load(never, 'places/p1/photos/old', ''), null);
  for (const name of [null, 'not-a-photo', 'places/../photos/x']) assert.equal(await load(never, name), null);
});
