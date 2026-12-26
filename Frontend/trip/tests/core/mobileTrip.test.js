import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openScreen } from './screenHarness.js';

async function phone(t, overrides = {}) {
  const ui = await openScreen('components/TripDay.jsx', {
    props: {
      today: 1, now: new Date(2026,11,27,9,15), dayInfo: {day1:{startTime:'09:00'}},
      calendar: [{number:27,weekday:'일'}, {number:28,weekday:'월'}],
      itinerary: { day1:[{ id:'p1',lat:35,lng:138,name:'항구',stayMin:50 },{id:'p2',lat:35.001,lng:138,name:'수족관',travel:{mode:'WALK',min:5}}],day2:[] },
      schedule:{title:'여행',startDate:'2026-12-27',endDate:'2026-12-28'},
      children:()=>null, ...overrides,
    },
    nested: {MapLink:'components/MapLink.jsx'},
  });
  t.after(ui.close);
  return ui;
}

test('여행 중에는 다음 장소가 선택되고 확대와 축소 후에도 누른 날짜를 유지한다', async t=>{
  const ui=await phone(t);
  assert.deepEqual(ui.find('map-pin').map(pin=>pin.props.selected),[false,true]);
  assert.equal(ui.find('directions').length,1);
  assert.ok(ui.text.includes('12.27 - 12.28'));
  await ui.press(ui.find('rt-zoom')[0]);
  assert.equal(ui.find('rt-day')[0].props['data-view'],'large');
  await ui.press(ui.find('rt-dates')[0].props.children[1]);
  await ui.press(ui.find('rt-zoom')[0]);
  assert.equal(ui.find('rt-day')[0].props['data-view'],'map');
  assert.match(ui.text,/이날은 담은 장소가 없어요/);
  assert.equal(ui.find('map-pin').length,0);
  assert.equal(ui.find('rt-foot').length,0);
});

test('핀 선택은 길찾기 목적지만 바꾸며 읽기 전용이면 편집 링크가 없다',async t=>{
  const ui=await phone(t);
  assert.equal(ui.find('rp-map-link')[0].props['aria-label'],'수족관까지 길찾기');
  await ui.press(ui.find('map-pin')[0]);
  assert.equal(ui.find('rp-map-link')[0].props['aria-label'],'항구까지 길찾기');
  assert.equal(ui.find(n=>n.props.to?.startsWith('/map/')).length,0);
});

test('예제 일정은 지도와 길찾기 요청 없이 열리고 작성자는 편집 가능하다',async t=>{
  const ui=await phone(t,{demo:true,editTo:'/map/demo'});
  assert.equal(ui.find('directions').length,0);
  assert.equal(ui.find('rp-map-link').length,0);
  assert.equal(ui.find(n=>n.props.to==='/map/demo').length,1);
});
