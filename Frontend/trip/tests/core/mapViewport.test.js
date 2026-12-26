import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHooks } from './editorHarness.js';
import { loadScreen } from './screenHarness.js';
import { thumbSlots } from '../../src/lib/pinLayout.js';
import { displayPhoto, observePhoto, photoFor, requestPreview } from '../../src/lib/displayedPhotos.js';

const center = { lat: 35, lng: 135 };
const end = { lat: 35.01, lng: 135.01 };

async function openMap({ width = 1000, zoom = 13 } = {}) {
  const calls = [];
  const div = { clientHeight: 920, clientWidth: width };
  const sized = new Set();
  class Bounds {
    points = [];
    extend(p) { this.points.push(p); }
  }
  const map = {
    getDiv: () => div,
    fitBounds: (bounds, padding) => calls.push(['fit', bounds.points, padding]),
    panTo: p => calls.push(['pan', p]),
    getZoom: () => zoom,
    moveCamera: camera => calls.push(['move', camera]),
  };
  class ResizeObserver {
    constructor(run) { this.run = run; }
    observe() { sized.add(this.run); }
    disconnect() { sized.delete(this.run); }
  }
  const { api, instance, flush, unmount } = createHooks();
  const Component = await loadScreen('components/MapRecenter.jsx', {
    env: { window: { google: { maps: { LatLngBounds: Bounds } } }, ResizeObserver },
    fakes: { react: api, 'react-google-maps': { useMap: () => map } },
  });
  const draw = instance();
  return {
    calls, close: unmount,
    show: (itinerary, at = center, pinSelection, hold) => flush(() => draw(Component, { center: at, itinerary, pinSelection, hold })),
    resize: async (next) => { div.clientWidth = next; sized.forEach((run) => run()); await new Promise((done) => setTimeout(done, 250)); },
  };
}

async function draw(itinerary) {
  const { calls, show } = await openMap();
  show(itinerary);
  return calls;
}

test('경로를 열면 모든 날짜의 장소가 보이고 사진을 위한 위 여백이 있다', async () => {
  const calls = await draw({ day1: [center], day2: [], day3: [end] });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'fit');
  assert.deepEqual(calls[0][1], [center, end]);
  assert.ok(calls[0][2].top >= 150);
});

test('검색과 같은 위치의 두 장소는 과도하게 확대하지 않는다', async () => {
  assert.deepEqual(await draw(), [['pan', center]]);
  assert.deepEqual(await draw({ day1: [end, end] }), [['pan', end]]);
});

test('여행 전체를 멀리서 보다가 한 곳뿐인 날을 고르면 그곳을 알아볼 만큼 다가간다', async () => {
  const { calls, show } = await openMap({ zoom: 8 });
  show({ day1: [center], day2: [end] });
  calls.length = 0;
  show({ day2: [end] });
  assert.deepEqual(calls, [['move', { center: end, zoom: 14 }]]);
  show(null, { lat: 35.2, lng: 138.9 });
  assert.equal(calls[1][0], 'pan', '검색한 위치로 갈 때는 배율을 바꾸지 않는다');
});

test('경로를 보다가 장소를 담거나 검색 탭을 열어도 처음 위치로 돌아가지 않는다', async () => {
  const { calls, show } = await openMap();
  show(null);
  show({ day1: [center], day2: [end] });
  calls.length = 0;
  show(null);
  assert.deepEqual(calls, []);
  const found = { lat: 35.2, lng: 138.9 };
  show(null, found);
  assert.deepEqual(calls, [['pan', found]]);
});

test('패널이 지도를 덮어 폭이 거의 없으면 맞추지 않고, 지도가 넓어지면 마지막 일정에 맞춘다', async () => {
  const { calls, show, resize } = await openMap({ width: 36 });
  show({ day1: [center], day2: [end] });
  assert.deepEqual(calls, [], '폭이 36px일 때 맞추면 세계 지도까지 작아진다');
  const moved = { lat: 35.3, lng: 135.3 };
  show({ day1: [center], day2: [moved] });
  show(null); // 장소를 담으면 경로를 지운다
  assert.deepEqual(calls, []);
  await resize(390);
  assert.deepEqual(calls.map(([kind, points]) => [kind, points]), [['fit', [center, moved]]]);
  await resize(36);
  await resize(390);
  assert.equal(calls.length, 1, '맞춘 뒤에는 사용자가 보던 자리를 지킨다');
});

test('지도가 넓어지기 전에 다른 장소를 찾으면 그 장소로 간다', async () => {
  const { calls, show, resize } = await openMap({ width: 36 });
  show({ day1: [center], day2: [end] });
  const found = { lat: 35.2, lng: 138.9 };
  show(null, found);
  await resize(390);
  assert.deepEqual(calls, [['pan', found]]);
});

test('축소하면 숫자만 보이고 확대해도 사진이 위쪽의 다른 핀이나 검색창을 가리지 않는다', () => {
  const pins = [[120,320],[125,390],[500,200],[900,600]].map(([x,y])=>({x,y,ready:true}));
  assert.equal(thumbSlots(pins, 14, 1000, 900).size, 0);
  assert.deepEqual([...thumbSlots(pins, 15, 1000, 900)], [pins[0],pins[3]]);
  pins[0].ready = false;
  assert.deepEqual([...thumbSlots(pins, 15, 1000, 900)], [pins[3]]);
});

test('늦게 열린 목록 사진을 핀에 알리고 목록에서 지우면 참조도 사라진다', () => {
  const place = {};
  const image = new EventTarget();
  const updates = [];
  const stop = observePhoto(place, () => updates.push(photoFor(place)?.image));
  const detach = displayPhoto(place, { image });
  assert.equal(photoFor(place), undefined);
  image.naturalWidth = 200;
  image.dispatchEvent(new Event('load'));
  detach();
  stop();
  assert.deepEqual(updates, [image, undefined]);
  assert.equal(photoFor(place), undefined);
});

test('화면 밖 추천 사진은 미리보기를 열 때 같은 목록 이미지를 읽고 닫힌 목록은 참조하지 않는다', () => {
  const place = {};
  const image = Object.assign(new EventTarget(), { loading: 'lazy' });
  const detach = displayPhoto(place, { image, previewOnly: true });
  assert.equal(image.loading, 'lazy');
  requestPreview(place);
  assert.equal(image.loading, 'eager');
  image.naturalWidth = 400;
  image.dispatchEvent(new Event('load'));
  assert.equal(photoFor(place).image, image);
  assert.equal(photoFor(place).previewOnly, true);
  detach();
  assert.equal(photoFor(place), undefined);
  const next = Object.assign(new EventTarget(), { loading: 'lazy' });
  displayPhoto(place, { image: next, previewOnly: true })();
  requestPreview(place);
  assert.equal(next.loading, 'lazy');
});

test('번호 핀으로 일정 탭을 열면 전체 경로 맞춤을 생략하고 이후 경로 변경 시 다시 맞춘다', async () => {
  const { calls, show } = await openMap();
  const selection = { id: 'stop-1' };
  show(null);
  calls.length = 0;
  show({ day1: [center, end] }, center, selection);
  assert.deepEqual(calls, []);
  show({ day1: [end, center] }, center, selection);
  assert.equal(calls[0][0], 'fit');
});

test('휴대폰에서 지도를 보며 장소를 담으면 보던 자리를 지키고, 처음 받은 일정에는 맞춘다', async () => {
  const { calls, show } = await openMap({ width: 390 });
  show(null, center, null, true);
  calls.length = 0;
  show({ day1: [center, end] }, center, null, true);
  assert.equal(calls.length, 1, '목록을 먼저 접었어도 일정이 오면 보인다');
  show({ day1: [center, { lat: 35.005, lng: 135 }, end] }, center, null, true);
  show({ day1: [center, { lat: 35.005, lng: 135 }, end] }, center, null, false);
  assert.equal(calls.length, 2, '목록에서 일정을 고치면 예전처럼 맞춘다');
});
