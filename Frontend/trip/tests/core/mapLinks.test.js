// 저장한 일정에서 Google 지도 앱으로 넘어가는 링크와, 보고 있는 지도를 기준으로 하는 검색.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { savedRoute, searched } from './editorHarness.js';
import { openScreen } from './screenHarness.js';
import { directionsLink, placeLink } from '../../src/lib/mapLinks.js';

const read = (href) => { const url = new URL(href); return [url.origin + url.pathname, Object.fromEntries(url.searchParams)]; };
const STATION = { place_id: 'ChIJ-station', name: '누마즈역', lat: 35.1029, lng: 138.8597 };
const PIER = { id: 'custom-1', isCustom: true, name: '배 타는 곳 & 매표소', lat: 35.0849, lng: 138.8577 };

test('장소는 이름과 Google 장소 ID로, 직접 찍은 곳은 좌표로 연다', () => {
  assert.deepEqual(read(placeLink(STATION)), ['https://www.google.com/maps/search/', { api: '1', query: '누마즈역', query_place_id: 'ChIJ-station' }]);
  assert.deepEqual(read(placeLink(PIER))[1], { api: '1', query: '35.0849,138.8577' });
  assert.equal(read(placeLink({ place_id: 'ChIJ-gone' }))[1].query_place_id, 'ChIJ-gone', '이름과 위치를 못 받아도 ID가 있으면 연다');
  assert.equal(placeLink({ id: 'custom-2', name: '위치 없음' }), null);
});

test('길찾기는 두 곳과 이동 수단을 넘긴다. 버스는 대중교통으로 찾는다', () => {
  assert.deepEqual(read(directionsLink({ from: STATION, to: PIER, mode: 'BUS' })), ['https://www.google.com/maps/dir/', {
    api: '1', origin: '누마즈역', origin_place_id: 'ChIJ-station', destination: '35.0849,138.8577', travelmode: 'transit' }]);
  assert.deepEqual(['WALK', 'TRANSIT', 'CAR'].map((mode) => read(directionsLink({ from: STATION, to: PIER, mode }))[1].travelmode), ['walking', 'transit', 'driving']);
  assert.equal(directionsLink({ from: STATION, to: { id: 'custom-2' }, mode: 'WALK' }), null);
});

test('출발지를 주지 않은 길찾기는 Google이 지금 있는 곳에서 시작한다', () => {
  assert.deepEqual(read(directionsLink({ to: PIER, mode: 'WALK' }))[1], { api: '1', destination: '35.0849,138.8577', travelmode: 'walking' });
  assert.equal(directionsLink({ from: { id: 'custom-2' }, to: PIER, mode: 'WALK' }), null, '출발지를 주었는데 어디인지 모르면 열지 않는다');
});

const nested = {
  MapLink: 'components/MapLink.jsx',
  LodgingStop: 'components/LodgingStop.jsx', LegTime: 'components/LegTime.jsx', StayTime: 'components/StayTime.jsx',
  ItineraryListOptimized: 'components/ItineraryListOptimized.jsx', MapDetailPage: 'pages/MapDetailPage.jsx',
};
const withLodging = () => {
  const route = savedRoute([[1, 2], [3]]);
  const day = { startTime: null, endTime: null, lodging: null, plan: 'A', otherPlans: [], spare: [] };
  return { ...route, days: [{ ...day, lodging: { googlePlaceId: 'test-place-07', custom: null } }, day] };
};
const links = (ui) => ui.find('rp-map-link').map(({ props }) => [props['aria-label'], new URL(props.href).pathname]);

test('저장한 일정에는 장소와 숙소마다 지도, 구간마다 길찾기가 있다', async () => {
  const ui = await openScreen('mapdetail.jsx', { params: { id: 'hash-55' }, api: { get: withLodging }, nested, viteEnv: { VITE_GOOGLE_MAPS_API_KEY: 'test-only' } });
  await ui.settle();
  const [place, route] = ['/maps/search/', '/maps/dir/'];
  assert.deepEqual(links(ui), [
    ['장소 1 Google 지도에서 보기', place],
    ['장소 1에서 장소 2까지 길찾기', route], ['장소 2 Google 지도에서 보기', place],
    ['장소 2에서 장소 7까지 길찾기', route], ['장소 7 Google 지도에서 보기', place],
    ['장소 7 Google 지도에서 보기', place],
    ['장소 7에서 장소 3까지 길찾기', route], ['장소 3 Google 지도에서 보기', place],
  ]);
  for (const { props } of ui.find('rp-map-link')) {
    assert.deepEqual([props.target, props.rel, props.draggable], ['_blank', 'noopener noreferrer', false]);
    assert.doesNotMatch(props.href, /key=|test-only/, '키를 붙이지 않는다');
  }
});

test('편집 화면 목록에는 링크를 넣지 않는다', async () => {
  const ui = await openScreen('components/ItineraryListOptimized.jsx', { nested: { MapLink: nested.MapLink, LegTime: nested.LegTime, StayTime: nested.StayTime },
    props: { itineraryByDay: { day1: [searched(1), searched(2)] }, onChangeTime() {} } });
  assert.deepEqual(links(ui), []);
});

const openSearch = async (map) => {
  const asked = [];
  const lib = {
    Place: { searchByText: async (request) => { asked.push(request); return { places: [] }; } },
    AutocompleteSessionToken: class {},
    AutocompleteSuggestion: { fetchAutocompleteSuggestions: async (request) => { asked.push(request); return { suggestions: [] }; } },
  };
  const ui = await openScreen('components/SearchBox.jsx', { modules: { 'react-google-maps': { useMapsLibrary: () => lib, useMap: () => map } } });
  const input = () => ui.find('input')[0].props;
  input().onChange({ target: { value: '스타벅스' } });
  ui.refresh();
  return { ui, asked, input };
};

test('Enter 검색은 지금 보는 지도 근처를 먼저 찾고, 한국으로 묶지 않는다', async () => {
  const bounds = { name: '누마즈' };
  const { ui, asked, input } = await openSearch({ getBounds: () => bounds });
  input().onKeyDown({ key: 'Enter', nativeEvent: {}, preventDefault() {} });
  await ui.settle();
  assert.equal(asked.length, 1);
  assert.equal(asked[0].locationBias, bounds);
  assert.equal('region' in asked[0], false);
});

test('지도가 아직 없으면 전처럼 검색한다', async () => {
  for (const map of [null, { getBounds: () => undefined }]) {
    const { ui, asked, input } = await openSearch(map);
    input().onKeyDown({ key: 'Enter', nativeEvent: {}, preventDefault() {} });
    await ui.settle();
    assert.equal(asked[0].region, 'kr');
    assert.equal('locationBias' in asked[0], false);
  }
});

test('자동완성도 같은 지도를 기준으로 한다', async () => {
  const bounds = { name: '누마즈' };
  const { asked } = await openSearch({ getBounds: () => bounds });
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal(asked[0].input, '스타벅스');
  assert.equal(asked[0].locationBias, bounds);
});
