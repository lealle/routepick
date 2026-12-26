// 휴대폰에서 일정을 볼 때 불편했던 곳(#100): 날짜 바로가기, 담은 표시, 핀 이름표, Enter 검색 결과.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { savedRoute, searched } from './editorHarness.js';
import { openScreen } from './screenHarness.js';

const viteEnv = { VITE_GOOGLE_MAPS_API_KEY: 'test-only' };
const childText = (node) => [node?.props?.children ?? []].flat(9).map((child) => (child && typeof child === 'object' ? childText(child) : child ?? '')).join('');

const openTrip = (days) => openScreen('mapdetail.jsx', {
  params: { id: 'hash-55' }, api: { get: () => savedRoute(days, { startDate: '2026-12-27' }) }, viteEnv,
  nested: { DayBar: 'components/DayBar.jsx', ItineraryListOptimized: 'components/ItineraryListOptimized.jsx', MapDetailPage: 'pages/MapDetailPage.jsx' },
});

test('저장한 일정의 날짜 제목에 며칠째인지와 날짜, 요일이 있다', async (t) => {
  const ui = await openTrip([[1], [2], [3]]);
  t.after(ui.close);
  await ui.settle();
  assert.deepEqual(ui.find('day-title').map(childText), ['1일차12/27 일', '2일차12/28 월', '3일차12/29 화']);
});

test('날짜 줄을 누르면 그날로 옮기고 누른 날을 표시한다', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 20, 12) }); // 떠나기 전. 여행 중이면 오늘부터 보인다
  const ui = await openTrip([[1], [], [3]]);
  t.after(ui.close);
  await ui.settle();
  const days = () => ui.find('day-bar')[0].props.children;
  assert.deepEqual(days().map(childText), ['12/27 일', '12/28 월', '12/29 화']);
  assert.deepEqual(days().map((day) => day.props['aria-label']), ['1일차 12/27 (일)', '2일차 12/28 (월)', '3일차 12/29 (화)']);
  assert.deepEqual(days().map((day) => day.props['aria-current']), ['true', undefined, undefined]);
  await ui.press(days()[2]);
  assert.equal(ui.log.scrolls.length, 1);
  assert.equal(ui.log.scrolls[0].node.props['data-day'], 'day3');
  assert.equal(ui.log.scrolls[0].options.block, 'start');
  assert.deepEqual(days().map((day) => day.props['aria-current']), [undefined, undefined, 'true']);
});

test('하루짜리 일정에는 날짜 줄이 없다', async (t) => {
  const ui = await openTrip([[1]]);
  t.after(ui.close);
  await ui.settle();
  assert.equal(ui.find('day-bar').length, 0);
});

const EDITOR = {
  TabButton: 'components/TabButton.jsx', SearchResultItem: 'components/SearchResultItem.jsx', MapPage: 'pages/MapPage.jsx',
  ItineraryListOptimized: 'components/ItineraryListOptimized.jsx',
};
/** 장소 찾기 탭에 검색 결과가 뜬 편집 화면. */
async function openResults(t, { days, count = 2 }) {
  const ui = await openScreen('map.jsx', {
    nested: EDITOR, viteEnv, state: { schedule: { startDate: '2026-12-27', endDate: `2026-12-${26 + days}`, diffDays: days - 1 } },
    document: { addEventListener() {}, removeEventListener() {} },
    modules: { SearchBox: { default: 'search-box' }, 'react-google-maps': { Map: 'map', APIProvider: 'provider', useMapsLibrary: () => null } },
  });
  t.after(ui.close);
  ui.find('search-box')[0].props.onFound(Array.from({ length: count }, (_, i) => ({
    place_id: `found-${i + 1}`, name: `검색한 곳 ${i + 1}`, geometry: { location: { lat: () => 35 + i, lng: () => 138 } }, photos: [], types: [],
  })));
  ui.refresh();
  await ui.settle();
  return ui;
}
const cards = (ui) => ui.find('result-card');
const addButton = (ui, index) => ui.find('result-add-btn')[index];

test('Enter로 찾은 곳을 모두 순서대로 보이고, 지도는 첫 결과로 옮긴다', async (t) => {
  const ui = await openResults(t, { days: 2, count: 5 });
  assert.deepEqual(ui.find('result-title').map(childText), [1, 2, 3, 4, 5].map((n) => `검색한 곳 ${n}`));
  assert.equal(ui.find('map-pin').length, 5);
  assert.deepEqual(ui.find('recenter')[0].props.center, { lat: 35, lng: 138 });
});

test('담은 검색 결과는 단추가 담음으로 바뀌고 담은 날을 적는다', async (t) => {
  const ui = await openResults(t, { days: 2 });
  assert.deepEqual(ui.find('result-add-btn').map(childText), ['추가', '추가']);
  await ui.press(addButton(ui, 0));
  assert.deepEqual(ui.find('result-add-btn').map(childText), ['담음', '추가']);
  assert.match(childText(cards(ui)[0]), /미지정에 담았어요/);
  assert.doesNotMatch(childText(cards(ui)[1]), /담았어요/);

  await ui.press(ui.find('rp-day')[1]);
  await ui.press(addButton(ui, 1));
  assert.match(childText(cards(ui)[1]), /2일차에 담았어요/);

  ui.log.alerts.length = 0;
  await ui.press(addButton(ui, 0)); // 다시 눌러도 또 담거나 경고하지 않는다
  assert.deepEqual(ui.log.alerts, []);
  assert.match(ui.text, /나의 일정 \( 2 \)/);
});

test('하루짜리 일정에서는 날 이름 없이 담았다고만 적는다', async (t) => {
  const ui = await openResults(t, { days: 1 });
  await ui.press(addButton(ui, 0));
  assert.match(childText(cards(ui)[0]), /일정에 담았어요/);
});

async function openSearch() {
  const asked = [];
  const selected = [];
  const place = (n) => ({ id: `place-${n}`, displayName: `카페 ${n}`, location: { lat: () => 35, lng: () => 138 } });
  const choice = { placeId: 'pick', text: '고른 카페', toPlace: () => ({ ...place(9), fetchFields: async () => {} }) };
  const lib = {
    Place: { searchByText: async (request) => { asked.push(request); return { places: Array.from({ length: request.maxResultCount }, (_, i) => place(i + 1)) }; } },
    AutocompleteSessionToken: class {},
    AutocompleteSuggestion: { fetchAutocompleteSuggestions: async () => ({ suggestions: [{ placePrediction: choice }] }) },
  };
  const ui = await openScreen('components/SearchBox.jsx', {
    props: { onFound: (found) => selected.push(found) },
    modules: { 'react-google-maps': { useMapsLibrary: () => lib, useMap: () => null } },
  });
  ui.find('input')[0].props.onChange({ target: { value: '카페' } });
  ui.refresh();
  return { ui, asked, selected };
}

test('Enter 검색은 한 번 물어 다섯 곳까지 받는다', async (t) => {
  const { ui, asked, selected } = await openSearch();
  t.after(ui.close);
  ui.find('input')[0].props.onKeyDown({ key: 'Enter', nativeEvent: {}, preventDefault() {} });
  await ui.settle();
  assert.deepEqual(asked.map((request) => request.maxResultCount), [5]);
  assert.deepEqual(selected.map((found) => found.map(({ name }) => name)), [['카페 1', '카페 2', '카페 3', '카페 4', '카페 5']]);
});

test('자동완성에서 고르면 그 한 곳만 넘긴다', async (t) => {
  const { ui, asked, selected } = await openSearch();
  t.after(ui.close);
  await new Promise((resolve) => setTimeout(resolve, 400));
  await ui.settle();
  await ui.press(ui.find((node) => node.props.role === 'option')[0]);
  assert.equal(asked.length, 0);
  assert.deepEqual(selected.map((found) => found.map(({ name }) => name)), [['카페 9']]);
});

/** 지도 폭이 width인 화면에서 사진이 있는 장소의 핀을 누른다. */
async function openPin(t, width) {
  const canvas = { getContext: () => ({ drawImage() {} }), width: 480, height: 268 };
  const place = searched(1);
  const asked = [];
  const div = { clientWidth: width, clientHeight: 266 };
  const map = { getDiv: () => div };
  const portals = [];
  const ui = await openScreen('components/PlacePin.jsx', {
    props: { place, kind: 'stop', day: 2, order: 3, previewOnClick: true },
    modules: {
      'react-google-maps': { useMap: () => map, useMapsLibrary: () => null }, pinLayout: {},
      displayedPhotos: { observePhoto: () => () => {}, photoFor: () => undefined, requestPreview: (target) => asked.push(target) },
      'react-dom': { createPortal: (children, target) => { portals.push(target); return children; } },
    },
    document: { createElement: () => ({ style: { setProperty() {} }, canvas }) },
  });
  t.after(ui.close);
  portals.length = 0;
  await ui.press(ui.find('rp-stop')[0]);
  return { ui, asked, inMap: portals.includes(div) };
}

test('좁은 지도에서 핀을 누르면 사진 없이 이름만 지도 아래쪽에 보인다', async (t) => {
  const { ui, asked, inMap } = await openPin(t, 390);
  assert.equal(ui.find('rp-peek').length, 0);
  const label = ui.find('rp-pin-label')[0];
  assert.match(childText(label), /2일차 · 3번째/);
  assert.match(childText(label), /장소 1/);
  assert.equal(inMap, true, '핀이 아니라 지도 칸에 붙인다');
  assert.deepEqual(asked, [], '보이지 않는 사진은 부르지 않는다');
});

test('넓은 지도에서는 전처럼 핀 옆에 이름표를 띄운다', async (t) => {
  const { ui, asked, inMap } = await openPin(t, 880);
  assert.equal(ui.find('rp-peek').length, 1);
  assert.equal(ui.find('rp-pin-label').length, 0);
  assert.equal(inMap, false);
  assert.equal(asked.length, 1);
});
