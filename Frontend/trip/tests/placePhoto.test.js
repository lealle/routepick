import { test } from 'node:test';
import assert from 'node:assert/strict';
import { photoNameOf, placesPhotoUrl } from '../src/lib/placePhoto.js';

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
