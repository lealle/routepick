// 처음 찾는 주변 장소, 담은 장소의 사진 핀, 날짜 버튼을 실제 화면 코드로 이어서 확인합니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { googlePlace, savedRoute } from './editorHarness.js';
import { openScreen } from './screenHarness.js';
import { displayPhoto, photoFor } from '../../src/lib/displayedPhotos.js';

const SEOUL = { lat: 37.5551, lng: 126.9707 };
const nested = {
  TabButton: 'components/TabButton.jsx', SearchResultItem: 'components/SearchResultItem.jsx',
  ItineraryListOptimized: 'components/ItineraryListOptimized.jsx', SearchPlaceButton: 'components/SearchPlaceButton.jsx',
  MapRecenter: 'components/MapRecenter.jsx', MapPage: 'pages/MapPage.jsx',
};
const label = (node) => [node.props.children].flat(9).filter((part) => typeof part === 'string').join('');
const button = (ui, text) => ui.find((node) => node.type === 'button' && label(node).includes(text))[0];
const tab = (ui, i) => ui.press(ui.find('tab-button')[i]);

// 390x664 휴대폰 지도. 옮긴 자리를 기억하고, 맞춤은 범위의 가운데로 간다
async function phone(t, options = {}) {
  const asked = []; const moves = [];
  let center = SEOUL; let zoom = 13;
  const go = (kind, at, z = zoom) => { moves.push(kind); center = { lat: at.lat, lng: at.lng }; zoom = z; };
  class LatLngBounds { points = []; extend(p) { this.points.push(p); } }
  const map = {
    getCenter: () => ({ toJSON: () => center }), getZoom: () => zoom, addListener: () => ({ remove() {} }),
    getDiv: () => ({ clientWidth: 390, clientHeight: 664, addEventListener() {}, removeEventListener() {} }),
    panTo: (at) => go('pan', at), moveCamera: (at) => go('move', at.center, at.zoom),
    fitBounds: ({ points }) => go('fit', { lat: (points[0].lat + points.at(-1).lat) / 2, lng: (points[0].lng + points.at(-1).lng) / 2 }),
  };
  const lib = { Place: class {
    static async searchNearby({ locationRestriction }) { asked.push(locationRestriction.center); return { places: [] }; }
  } };
  const oldObserver = globalThis.ResizeObserver;
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
  const oldWindow = globalThis.window;
  globalThis.window = { matchMedia: () => ({ matches: true }) }; // 움직임을 줄인 설정이라 지도를 한 번에 옮긴다
  t.after(() => { globalThis.ResizeObserver = oldObserver; if (oldWindow === undefined) delete globalThis.window; else globalThis.window = oldWindow; });
  const ui = await openScreen('map.jsx', {
    nested, viteEnv: { VITE_GOOGLE_MAPS_API_KEY: 'test-only' }, ...options,
    window: { google: { maps: { LatLngBounds } }, matchMedia: () => ({ matches: true }), history: { state: { idx: 1 }, replaceState() {}, pushState() {}, back() {} } },
    modules: { 'react-google-maps': { Map: 'map', Marker: 'marker', APIProvider: 'provider', useMap: () => map, useMapsLibrary: () => lib }, ...options.modules },
  });
  t.after(ui.close);
  await ui.settle();
  return { ui, asked, moves };
}
const near = (at, want) => assert.ok(at && Math.abs(at.lat - want.lat) < .2 && Math.abs(at.lng - want.lng) < .2, `${JSON.stringify(at)} != ${JSON.stringify(want)}`);

// 도쿄에 있는 저장한 일정
const tokyo = (id) => ({ ...googlePlace(id), json: async () => ({ ...await googlePlace(id).json(), location: { latitude: 35.68, longitude: 139.76 + Number(id.at(-1)) / 1000 } }) });

test('저장한 일정이 다 열린 뒤 장소 찾기로 옮기면 그 일정 둘레를 찾고 지도는 한 번만 맞춘다', async (t) => {
  const { ui, asked, moves } = await phone(t, { params: { routeId: 'hash-55' }, api: { get: () => savedRoute([[1, 2]]), google: tokyo } });
  assert.equal(moves.filter((kind) => kind === 'fit').length, 1);
  await tab(ui, 0);
  await ui.press(button(ui, '주변 '));
  near(asked[0], { lat: 35.68, lng: 139.76 });
  assert.equal(asked.length, 1);
});

test('일정을 불러오는 동안 장소 찾기를 열어도 서울이 아니라 그 일정 둘레를 찾는다', async (t) => {
  const reply = Promise.withResolvers();
  const { ui, asked } = await phone(t, { params: { routeId: 'hash-55' }, api: { get: () => reply.promise, google: tokyo } });
  await tab(ui, 0);
  reply.resolve(savedRoute([[1, 2]]));
  await ui.settle(); await ui.settle();
  await ui.press(button(ui, '주변 '));
  near(asked[0], { lat: 35.68, lng: 139.76 });
  assert.equal(asked.length, 1);
});

test('기다리는 동안 직접 찾은 곳이 있으면 일정이 열려도 지도를 빼앗지 않는다', async (t) => {
  const reply = Promise.withResolvers();
  const found = { place_id: 'found', name: '찾은 곳', geometry: { location: { lat: () => 35.1, lng: () => 129 } } };
  const { ui, asked } = await phone(t, { params: { routeId: 'hash-55' }, api: { get: () => reply.promise, google: tokyo },
    modules: { SearchBox: { default: 'search-box' } } });
  ui.find('search-box')[0].props.onFound([found]);
  await ui.settle();
  reply.resolve(savedRoute([[1, 2]]));
  await ui.settle(); await ui.settle();
  await ui.press(button(ui, '주변 '));
  near(asked[0], { lat: 35.1, lng: 129 });
});

const ranked = { place_id: 'ranked-1', name: '랭킹 장소', lat: 33.5, lng: 126.5, photoUrl: 'x', photos: [{}] };

test('랭킹에서 고른 장소를 열면 지도도 그곳으로 가서 그 둘레를 찾는다', async (t) => {
  const { ui, asked } = await phone(t, { state: { placeToAdd: ranked } });
  assert.equal(ui.find('result-card').length, 1);
  await ui.press(button(ui, '주변 '));
  near(asked[0], ranked);
});

test('랭킹에서 고른 장소를 담으면 핀과 카드가 같은 장소라서 이미 받은 사진을 함께 쓴다', async (t) => {
  const { ui } = await phone(t, { state: { placeToAdd: ranked } });
  await ui.press(button(ui, '추가'));
  const pin = ui.find('map-pin')[0].props.place;
  assert.equal(pin.id, 'ranked-1');
  assert.equal(ui.find('photo')[0].props.place, pin);
});

test('휴대폰에서 랭킹 장소를 담아도 핀이 카드 사진을 쓰고 사진을 더 부르지 않으며, 되돌렸다 다시 담을 수 있다', async (t) => {
  const phoneLayout = { phoneSize: () => true, watchSize: () => () => {} };
  const { ui } = await phone(t, { state: { placeToAdd: { ...ranked, formatted_address: '제주', vicinity: '제주' } },
    modules: { phoneLayout, PhoneFinder: { default: 'phone-finder' }, 'react-google-maps': { Map: 'map', Marker: 'marker', APIProvider: 'provider', ControlPosition: {}, useMap: () => null, useMapsLibrary: () => null } } });
  const pin = (kind) => ui.find('map-pin').find(({ props }) => props.kind === kind)?.props.place;
  const images = () => ui.find('photo').map(({ props }) => props.place);
  const [card] = images();
  const entry = { image: { complete: true, naturalWidth: 1, removeEventListener() {} } };
  t.after(displayPhoto(card, entry));
  for (let i = 0; i < 2; i++) {
    await ui.press(button(ui, '추가'));
    assert.equal(photoFor(pin('unassigned')), entry, '담은 핀도 카드가 이미 받은 사진을 찾는다');
    assert.deepEqual([images().length, images()[0] === card], [1, true], '사진을 그리는 곳은 카드 하나 그대로다');
    ui.find('phone-finder')[0].props.cardOf(card).onUndo();
    ui.refresh();
    await ui.settle();
    assert.equal(pin('unassigned'), undefined);
  }
});

test('일정 탭에서 날짜를 누르면 목록이 그 날짜로 옮겨 가고 지도나 장소를 다시 부르지 않는다', async (t) => {
  const { ui, asked, moves } = await phone(t, { params: { routeId: 'hash-55' }, api: { get: () => savedRoute([[1, 2], [3]]), google: tokyo } });
  const [moved, loaded] = [moves.length, ui.log.google.length];
  await ui.press(ui.find('rp-day')[1]);
  assert.equal(ui.log.scrolls?.at(-1).node.props['data-day'], 'day2');
  await ui.press(ui.find('rp-day')[1]);
  assert.equal(ui.log.scrolls.length, 2, '같은 날짜를 다시 눌러도 옮긴다');
  assert.deepEqual([moves.length, ui.log.google.length, asked.length], [moved, loaded, 0]);
});
