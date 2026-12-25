// 정보 창: 누른 장소의 정보를 보여 주고, 담기를 눌러야 추가합니다. 조회 코드는 실제이고 Google만 가짜입니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openScreen } from './screenHarness.js';
import { hoursOn } from '../../src/lib/openingHours.js';
import { searchText } from '../../src/lib/mapsPlaces.js';

const point = (day, hour, minute = 0) => ({ day, hour, minute });
const weekdays = [1, 2, 3, 4, 5].map((day) => ({ open: point(day, 9), close: point(day, 18, 30) }));
const THURSDAY = { label: '12/31 (목)', weekday: '목' };
const SUNDAY = { label: '1/3 (일)', weekday: '일' };
const answer = (id, more) => ({
  id, displayName: `가게 ${id}`, formattedAddress: `주소 ${id}`, location: { lat: () => 37, lng: () => 127 }, rating: 4.4, userRatingCount: 1234,
  photos: [{ getURI: () => `image-${id}` }], types: ['cafe'], regularOpeningHours: { periods: weekdays }, ...more,
});

/** calls는 장소 정보 요청 [ID], replies는 보류한 응답 { ID: { resolve, reject } }입니다. */
function google({ hold = false, more } = {}) {
  const calls = [];
  const replies = {};
  class Place {
    constructor({ id }) { this.id = id; }
    async fetchFields({ fields }) {
      calls.push(this.id);
      assert.ok(fields.includes('regularOpeningHours'));
      if (hold) { const wait = Promise.withResolvers(); replies[this.id] = wait; await wait.promise; }
      Object.assign(this, answer(this.id, more));
    }
    static async searchByText() { return { places: [answer('found')] }; }
  }
  return { Place, calls, replies };
}

async function openInfo(place, { lib = google(), document, ...more } = {}) {
  const props = { place, position: null, visitDate: THURSDAY, onAdd: (item) => { props.added.push(item); return true; }, onClose() { props.closed = true; }, added: [], ...more };
  const listeners = new Set();
  const ui = await openScreen('components/PlaceInfo.jsx', {
    props, nested: { PlaceReviews: 'components/PlaceReviews.jsx' }, modules: { 'react-google-maps': { useMapsLibrary: () => lib } },
    document: { addEventListener: (_, run) => listeners.add(run), removeEventListener: (_, run) => listeners.delete(run), ...document },
  });
  const key = (name, target = {}) => { [...listeners].forEach((run) => run({ key: name, target })); ui.refresh(); };
  await ui.settle();
  const show = async (next) => { props.place = next; ui.refresh(); await ui.settle(); };
  return { ui, props, lib, key, show, listeners };
}
const button = (ui, label) => ui.find((node) => node.type === 'button' && node.props.children === label)[0];
const poi = (id) => ({ id, isPOI: true });
const custom = (id = 'custom-1') => ({ id, isCustom: true, name: '', lat: 35.1, lng: 138.8, formatted_address: '지도에서 선택된 위치', photos: [] });

test('누른 장소의 사진, 이름, 주소, 평점, 그날 영업시간, 지도 링크를 보이고 담기를 누를 때만 담는다', async () => {
  const { ui, props, lib } = await openInfo(poi('a1'));
  assert.deepEqual(lib.calls, ['a1']);
  for (const text of [/가게 a1/, /주소 a1/, /4\.4/, /1,234/, /12\/31 \(목\)/, /09:00~18:30/]) assert.match(ui.text, text);
  assert.doesNotMatch(ui.text, /이날은 쉽니다/);
  assert.equal(ui.find('photo').length, 1);
  const link = new URL(ui.find('a')[0].props.href);
  assert.equal(link.searchParams.get('query_place_id'), 'a1');
  assert.deepEqual(props.added, []);

  await ui.press(button(ui, '담기'));
  const [{ photos, ...added }] = props.added;
  assert.equal(photos.length, 1);
  assert.deepEqual(added, { id: 'a1', name: '가게 a1', lat: 37, lng: 127, formatted_address: '주소 a1', rating: 4.4, reviews: 1234, types: ['cafe'], isPOI: true });
});

test('방문할 날에 쉬면 알리고, 영업시간을 모르면 아무 말도 하지 않는다', async () => {
  const closed = await openInfo(poi('b1'), { visitDate: SUNDAY });
  assert.match(closed.ui.text, /이날은 쉽니다/);
  const unknown = await openInfo(poi('b2'), { lib: google({ more: { regularOpeningHours: null, rating: null, userRatingCount: null, formattedAddress: null, photos: [] } }), visitDate: SUNDAY });
  assert.doesNotMatch(unknown.ui.text, /쉽니다|영업|평점|리뷰|주소|null|undefined/);
  assert.equal(unknown.ui.find('photo').length, 0);
});

test('이미 받은 장소는 다시 열거나 다른 화면에서 열어도 조회하지 않는다', async () => {
  const { lib, show } = await openInfo(poi('c1'));
  await show(poi('c2'));
  await show(poi('c1'));
  assert.deepEqual(lib.calls, ['c1', 'c2']);
  const again = await openInfo(poi('c1'));
  assert.deepEqual(again.lib.calls, []);
  assert.match(again.ui.text, /가게 c1/);
});

test('검색으로 받은 장소는 영업시간까지 이미 있어 조회하지 않는다', async () => {
  const lib = google();
  await searchText(lib, '카페');
  const { ui } = await openInfo({ id: 'found', name: '검색한 카페', lat: 37, lng: 127, photos: [] }, { lib });
  assert.deepEqual(lib.calls, []);
  assert.match(ui.text, /09:00~18:30/);
});

test('저장된 장소는 한 번만 조회해 영업시간을 채우고, 담긴 자리를 보인다', async () => {
  const saved = { id: 101, googlePlaceId: 'd1', name: '저장한 카페', lat: 37, lng: 127 };
  const { ui, lib, show } = await openInfo(saved, { position: '2일차 3번째' });
  await show({ ...saved });
  assert.deepEqual(lib.calls, ['d1']);
  assert.match(ui.text, /저장한 카페/);
  assert.match(ui.text, /2일차 3번째/);
  assert.match(ui.text, /09:00~18:30/);
  assert.equal(button(ui, '담기'), undefined);
});

test('조회하는 동안 다른 곳을 누르면 늦게 온 응답이 새 내용을 덮지 않는다', async () => {
  const { ui, props, lib, show } = await openInfo(poi('e1'), { lib: google({ hold: true }) });
  assert.equal(button(ui, '담기').props.disabled, true);
  await show(poi('e2'));
  lib.replies.e2.resolve();
  await ui.settle();
  lib.replies.e1.resolve();
  await ui.settle();
  assert.match(ui.text, /가게 e2/);
  assert.doesNotMatch(ui.text, /가게 e1/);
  await ui.press(button(ui, '담기'));
  assert.equal(props.added[0].id, 'e2');
});

test('같은 곳을 연달아 열어도 요청은 하나다', async () => {
  const lib = google({ hold: true });
  const { show } = await openInfo(poi('f1'), { lib });
  await show(custom());
  await show(poi('f1'));
  assert.deepEqual(lib.calls, ['f1']);
});

test('조회에 실패하면 알리고, 다시 시도를 누를 때만 다시 묻는다', async () => {
  const lib = google({ hold: true });
  const { ui } = await openInfo(poi('g1'), { lib });
  lib.replies.g1.reject(new Error());
  await ui.settle();
  assert.equal(ui.find((node) => node.props.role === 'alert').length, 1);
  assert.match(ui.text, /장소 정보를 가져올 수 없습니다/);
  assert.equal(button(ui, '담기'), undefined);
  assert.equal(lib.calls.length, 1);
  await ui.press(button(ui, '다시 시도'));
  lib.replies.g1.resolve();
  await ui.settle();
  assert.equal(lib.calls.length, 2);
  assert.match(ui.text, /가게 g1/);
});

test('빈 땅은 조회하지 않고, 적은 이름으로 담는다', async () => {
  const { ui, props, lib, show } = await openInfo(custom());
  assert.deepEqual(lib.calls, []);
  assert.equal(ui.focused.type, 'input');
  assert.equal(ui.find('input')[0].props.maxLength, 100, '서버가 받는 이름의 최대 길이');
  const type = (value) => { ui.find('input')[0].props.onChange({ target: { value } }); ui.refresh(); };
  type('전망 좋은 곳');
  ui.find('input')[0].props.onKeyDown({ key: 'Enter', nativeEvent: { isComposing: true }, preventDefault() {} });
  assert.deepEqual(props.added, [], '한글을 조합하는 중의 Enter는 담지 않는다');
  ui.find('input')[0].props.onKeyDown({ key: 'Enter', nativeEvent: {}, preventDefault() {} });
  assert.deepEqual([props.added[0].name, props.added[0].isCustom, props.added[0].lat], ['전망 좋은 곳', true, 35.1]);
  await show(custom('custom-2'));
  assert.equal(ui.find('input')[0].props.value, '', '다른 곳의 이름이 남지 않는다');
  await ui.press(button(ui, '담기'));
  assert.equal(props.added[1].name, '사용자 지정 위치');
});

test('열리면 초점을 옮기고, 닫기와 Escape로 닫으면 눌렀던 곳으로 돌려준다', async () => {
  const { ui, props, key, listeners, show } = await openInfo(poi('h1'));
  assert.equal(ui.focused.props.role, 'dialog');
  let returned = 0;
  ui.page.activeElement = { focus() { returned++; } }; // 다른 핀을 눌러 연다
  await show(poi('h2'));
  assert.equal(ui.focused.props.role, 'dialog');
  key('Escape', { closest: () => ({}) });
  assert.equal(props.closed, undefined, '목록이나 검색창에서 누른 Escape로는 닫지 않는다');
  key('Escape');
  assert.equal(props.closed, true);
  assert.equal(returned, 1);
  await ui.press(ui.find((node) => node.props['aria-label'] === '정보 닫기')[0]);
  assert.equal(returned, 2);
  ui.close();
  assert.equal(listeners.size, 0);
});

test('담으면 사라지는 단추 대신 창에 초점이 남는다', async () => {
  const { ui } = await openInfo(poi('i1'));
  ui.page.activeElement = null;
  await ui.press(button(ui, '담기'));
  assert.equal(ui.focused.props.role, 'dialog');
});

test('다른 단추는 담을 때와 같은 장소를 받고, 정보를 모르는 동안에는 null을 받는다', async () => {
  const lib = google({ hold: true });
  const given = [];
  const { ui } = await openInfo(poi('j1'), { lib, actions: (place) => { given.push(place?.name ?? null); return null; } });
  lib.replies.j1.resolve();
  await ui.settle();
  assert.equal(given[0], null);
  assert.equal(given.at(-1), '가게 j1');
});

test('요일의 영업시간: 여러 번 열기, 자정을 넘기기, 하루 종일, 쉬는 날, 정보 없음', () => {
  const periods = (...list) => list.map(([open, close]) => ({ open, close }));
  assert.deepEqual(hoursOn(periods([point(4, 11), point(4, 15)], [point(4, 17), point(4, 21, 30)]), '목'), { text: '11:00~15:00, 17:00~21:30' });
  assert.deepEqual(hoursOn(periods([point(4, 17), point(4, 21)], [point(4, 11), point(4, 15)]), '목'), { text: '11:00~15:00, 17:00~21:00' });
  assert.deepEqual(hoursOn(periods([point(6, 18), point(0, 2)]), '토'), { text: '18:00~다음 날 02:00' });
  assert.deepEqual(hoursOn(periods([point(6, 18), point(0, 2)]), '일'), { closed: true });
  assert.deepEqual(hoursOn(periods([point(6, 9), point(0, 0)]), '토'), { text: '09:00~24:00' });
  assert.deepEqual(hoursOn(periods([point(0, 0), undefined]), '수'), { text: '24시간 영업' });
  assert.deepEqual(hoursOn(periods([point(1, 9), point(3, 18)]), '화'), { text: '24시간 영업' });
  assert.deepEqual(hoursOn(periods([point(5, 9), point(1, 18)]), '일'), { text: '24시간 영업' });
  for (const none of [undefined, null, []]) assert.equal(hoursOn(none, '목'), null);
});
