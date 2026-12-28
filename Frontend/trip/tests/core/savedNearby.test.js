import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openScreen } from './screenHarness.js';

const sites = [
  { id: 'a', name: '첫 공원', lat: 35.45, lng: 129.2 },
  { id: 'b', name: '둘째 공원', lat: 35.46, lng: 129.3 },
];
async function trip(t, { demo = false, places = sites, search, nested = {} } = {}) {
  const ui = await openScreen('components/TripDay.jsx', {
    props: { dayInfo: {}, calendar: [{ number: 1, weekday: '목' }],
      itinerary: { day1: places }, schedule: { title: '여행', startDate: '2027-01-01', endDate: '2027-01-01' },
      today: null, demo, children: () => null },
    nested: { NearbyStops: 'components/NearbyStops.jsx', MapLink: 'components/MapLink.jsx', ...nested },
    window: { google: { maps: { importLibrary: async () => ({ Place: { searchNearby: search } }) } } },
  });
  t.after(ui.close);
  return ui;
}
const button = (ui, name) => ui.find(n => n.type === 'button' && n.props['aria-label'] === name)[0];

test('저장한 일정에서 선택한 장소 주변만 요청한다. 열기 전 요청은 없다', async t => {
  const calls = [];
  const ui = await trip(t, { search: async req => { calls.push(req); return { places: [] }; } });
  assert.ok(button(ui, '첫 공원 주변 맛집'));
  await ui.press(ui.find(n => n.type === 'button' && n.props['aria-pressed'] === false)[0]);
  assert.equal(calls.length, 0);
  assert.ok(button(ui, '둘째 공원 주변 관광명소'));
  await ui.press(button(ui, '둘째 공원 주변 맛집'));
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].locationRestriction, { center: { lat: 35.46, lng: 129.3 }, radius: 700 });
  assert.deepEqual(calls[0].includedTypes, ['restaurant']);
  assert.match(ui.text, /결과가 없어요/);
});

test('예제와 좌표가 없는 장소에서는 주변 요청을 제안하지 않는다', async t => {
  for (const config of [{ demo: true }, { places: [{ id: 'a', name: '첫 공원' }] }]) {
    const ui = await trip(t, config);
    assert.equal(button(ui, '첫 공원 주변 맛집'), undefined);
  }
});

test('검색 실패는 빈 결과와 구별하고 재시도하면 기준 장소를 빼고 가까운 곳부터 표시한다', async t => {
  let calls = 0;
  const site = (id,lat) => ({ id, displayName:id, location:{lat:()=>lat,lng:()=>129.2} });
  const ui = await trip(t, {search: async req => {
    calls++;
    assert.equal(req.locationRestriction.radius, 2000);
    if(calls === 1) throw new Error();
    return {places:[site('a',35.45),site('far',35.459),site('near',35.451)]};
  }});
  await ui.press(button(ui,'첫 공원 주변 관광명소'));
  assert.match(ui.text,/검색하지 못했어요/);
  await ui.press(ui.find(n=>n.type==='button' && n.props.children==='다시 시도')[0]);
  assert.equal(calls,2);
  const titles = ui.find(n=>n.type==='a' && n.props.href?.includes('/maps/search/'));
  assert.deepEqual(titles.map(n=>new URL(n.props.href).searchParams.get('query_place_id')),['near','far']);
});
