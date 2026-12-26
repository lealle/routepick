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

test('전철이나 버스로 가는 구간에는 두 곳 사이의 타는 법을 여는 링크가 있고, 걷는 구간에는 없다',async t=>{
  const itinerary={day1:[
    {id:'a',lat:35.6,lng:139.7,name:'도쿄역'},
    {id:'b',lat:35.1,lng:138.86,name:'누마즈역'},
    {id:'c',lat:35.08,lng:138.856,name:'누마즈항',travel:{mode:'BUS',min:22,source:'manual'}},
    {id:'d',lat:35.0801,lng:138.856,name:'수족관',travel:{mode:'WALK',min:2,source:'manual'}},
  ],day2:[]};
  const ui=await phone(t,{itinerary});
  const rides=ui.find('rt-ride');
  assert.deepEqual(rides.map(a=>a.props['aria-label']),['도쿄역에서 누마즈역까지 타는 법','누마즈역에서 누마즈항까지 타는 법']);
  const url=new URL(rides[0].props.href);
  assert.deepEqual(['origin','destination','travelmode'].map(name=>url.searchParams.get(name)),['도쿄역','누마즈역','transit']);
  assert.match(ui.text,/버스 22분/);
  const demo=await phone(t,{itinerary,demo:true});
  assert.equal(demo.find('rt-ride').length,0);
});

const childText=node=>[node].flat(9).map(child=>child?.props?childText(child.props.children):typeof child==='string'||typeof child==='number'?child:'').join('');
const hotel={place_id:'hotel',name:'호텔',lat:35.01,lng:138};
const typed=min=>({mode:'TRANSIT',min,source:'manual'});
// 1일차 밤을 호텔에서 묵는다. 2일차는 08:30에 호텔을 나서 09:00~10:00 항구, 10:20~11:20 수족관, 12:00 호텔.
async function second(t, now, overrides={}) {
  return phone(t,{
    today:2, now,
    dayInfo:{day1:{lodging:hotel},day2:{startTime:'08:30',endTime:'11:30',lodging:hotel}},
    calendar:[{number:27,weekday:'일'},{number:28,weekday:'월'},{number:29,weekday:'화'}],
    itinerary:{day1:[{id:'a',lat:35,lng:138,name:'공항'}],
      day2:[{id:'p1',lat:35,lng:138,name:'항구',stayMin:60,travel:typed(30)},{id:'p2',lat:35.02,lng:138,name:'수족관',stayMin:60,travel:typed(20),returnTravel:typed(40)}],
      day3:[{id:'c',lat:35,lng:138,name:'전망대'}]},
    ...overrides,
  });
}
const rows=ui=>ui.find('rt-row').map(childText);
const foot=ui=>childText(ui.find('rt-foot')[0]);
const link=ui=>ui.find('rp-map-link')[0]?.props['aria-label'];

test('하루 목록은 숙소를 나서는 시각에서 시작해 돌아가는 시각과 넘친 시간으로 끝난다',async t=>{
  const ui=await second(t,new Date(2026,11,28,9,30));
  assert.deepEqual(rows(ui),['08:30호텔출발 숙소','09:001항구1시간 머무름','10:202수족관1시간 머무름','12:00호텔돌아갈 숙소 · 30분 초과']);
  assert.deepEqual(ui.find('rt-leg').map(childText),['전철 30분','전철 20분','전철 40분'].map(leg=>leg+'전철·버스 타는 법'));
  assert.equal(ui.find('map-pin').filter(pin=>pin.props.kind==='stop').length,2,'숙소는 번호를 세지 않는다');
});

test('숙소로 돌아갈 차례이거나 숙소를 누르면 숙소까지 길찾기를 연다',async t=>{
  const ui=await second(t,new Date(2026,11,28,11,0));
  assert.equal(link(ui),'호텔까지 길찾기');
  assert.match(foot(ui),/다음 장소 · 호텔전철 40분/);
  assert.match(childText(ui.find(n=>n.props['aria-pressed']===true)[0]),/호텔/);
  await ui.press(ui.find(n=>n.type==='button'&&/항구/.test(childText(n)))[0]);
  assert.equal(link(ui),'항구까지 길찾기');
  await ui.press(ui.find(n=>n.type==='button'&&/돌아갈 숙소/.test(childText(n)))[0]);
  assert.equal(link(ui),'호텔까지 길찾기');
});

test('지도 아래 목록은 고른 곳으로 옮기고, 전체 일정에서는 누른 줄을 그대로 둔다',async t=>{
  const ui=await second(t,new Date(2026,11,28,11,0));
  const scrolled=()=>(ui.log.scrolls??[]).map(({node})=>childText(node));
  assert.match(scrolled().at(-1),/돌아갈 숙소/);
  await ui.press(ui.find(n=>n.type==='button'&&/전체 일정/.test(childText(n)))[0]);
  const count=scrolled().length;
  await ui.press(ui.find(n=>n.type==='button'&&/항구/.test(childText(n)))[0]);
  assert.equal(scrolled().length,count);
});

test('숙소가 없거나 시각을 모르는 날은 아는 것만 보인다',async t=>{
  const first=await second(t,new Date(2026,11,27,9,0),{today:1});
  assert.deepEqual(rows(first),['미정1공항1시간 머무름','미정호텔돌아갈 숙소']);
  const last=await second(t,new Date(2026,11,28,9,30),{dayInfo:{day2:{startTime:'08:30',endTime:'11:30'}}});
  assert.deepEqual(rows(last),['08:301항구1시간 머무름','09:502수족관1시간 머무름']);
  assert.match(last.text,/40분 남음/);
});

test('하루가 끝나면 첫 장소로 돌아가지 않고 끝났다고 알리며 내일 일정을 연다',async t=>{
  const ui=await second(t,new Date(2026,11,28,20,0));
  assert.match(foot(ui),/내일 첫 장소 · 전망대오늘 일정이 끝났어요/);
  assert.equal(link(ui),undefined);
  assert.match(childText(ui.find(n=>n.props['aria-pressed']===true)[0]),/호텔/,'마지막으로 도착한 곳을 표시한다');
  await ui.press(ui.find(n=>n.type==='button'&&/항구/.test(childText(n)))[0]);
  assert.equal(link(ui),'항구까지 길찾기','직접 고른 곳은 끝난 뒤에도 갈 수 있다');
  await ui.press(ui.find('rt-dates')[0].props.children[1]);
  await ui.press(ui.find(n=>n.type==='button'&&childText(n)==='내일 일정')[0]);
  assert.match(ui.text,/3 ?일차/);
  assert.equal(link(ui),'전망대까지 길찾기');
});

test('여행 마지막 날이 끝나면 다음 날 없이 끝났다고만 알린다',async t=>{
  const ui=await second(t,new Date(2026,11,28,20,0),{calendar:[{number:27,weekday:'일'},{number:28,weekday:'월'}],itinerary:{day1:[],
    day2:[{id:'p1',lat:35,lng:138,name:'항구',stayMin:60,travel:typed(30)},{id:'p2',lat:35.02,lng:138,name:'공항',stayMin:60,travel:typed(20)}]}});
  assert.match(foot(ui),/오늘 일정이 끝났어요/);
  assert.doesNotMatch(foot(ui),/내일/);
  assert.equal(ui.find(n=>n.type==='button'&&childText(n)==='내일 일정').length,0);
});

test('도착 시각을 모르는 곳이 남아 있으면 끝났다고 하지 않고 마지막으로 도착한 곳에 머문다',async t=>{
  const ui=await second(t,new Date(2026,11,28,20,0),{itinerary:{day1:[],day3:[],
    day2:[{id:'p1',lat:35,lng:138,name:'항구',stayMin:60,travel:typed(30)},{id:'p2',lat:35.02,lng:138,name:'수족관',travel:typed(20)},{id:'p3',lat:36,lng:138,name:'온천'}]}});
  assert.doesNotMatch(foot(ui),/끝났어요/);
  assert.equal(link(ui),'수족관까지 길찾기');
});

test('숙소로 돌아가는 구간에도 타는 법 링크가 있다',async t=>{
  const ui=await second(t,new Date(2026,11,28,7,0));
  assert.equal(ui.find('rt-ride').at(-1).props['aria-label'],'수족관에서 호텔까지 타는 법');
});
