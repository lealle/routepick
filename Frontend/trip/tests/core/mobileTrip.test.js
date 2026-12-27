import { test } from 'node:test';
import assert from 'node:assert/strict';
import { savedRoute } from './editorHarness.js';
import { tripRange } from '../../src/lib/phoneLayout.js';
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
  assert.match(foot(ui),/다음 장소 · 전철 40분호텔/);
  assert.match(childText(ui.find(n=>n.props['aria-pressed']===true)[0]),/호텔/);
  await ui.press(ui.find(n=>n.type==='button'&&/항구/.test(childText(n)))[0]);
  assert.equal(link(ui),'항구까지 길찾기');
  await ui.press(ui.find(n=>n.type==='button'&&/돌아갈 숙소/.test(childText(n)))[0]);
  assert.equal(link(ui),'호텔까지 길찾기');
});

test('지도 아래 목록은 고른 곳으로 옮기고, 목록 보기에서는 누른 줄을 그대로 둔다',async t=>{
  const ui=await second(t,new Date(2026,11,28,11,0));
  const scrolled=()=>(ui.log.scrolls??[]).map(({node})=>childText(node));
  assert.match(scrolled().at(-1),/돌아갈 숙소/);
  await ui.press(ui.find(n=>n.type==='button'&&/목록 보기/.test(childText(n)))[0]);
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

// 손가락으로 dx만큼 민다. name은 손이 닿는 자리의 클래스다.
const finger=(x,y,at,more)=>({isPrimary:true,pointerType:'touch',clientX:x,clientY:y,timeStamp:at,...more});
async function swipe(ui,name,dx,{dy=0,end='onPointerUp',...more}={}){
  const on=type=>ui.find(name)[0].props[type];
  on('onPointerDown')(finger(200,500,0,more)); ui.refresh();
  for(const part of [.3,.6,1]){ on('onPointerMove')(finger(200+dx*part,500+dy*part,600*part,more)); ui.refresh(); }
  const peek=ui.find('rt-peek').map(childText);
  on(end)(finger(200+dx,500+dy,620,more)); ui.refresh();
  await ui.settle();
  return peek;
}
const current=ui=>childText(ui.find(n=>n.props['aria-current']==='date')[0]);

test('목록을 옆으로 밀면 다음 날과 전날로 바뀌고, 미는 동안 갈 날을 보인다',async t=>{
  const ui=await second(t,new Date(2026,11,28,9,30));
  assert.deepEqual(await swipe(ui,'rt-pane',-120),['3일차29 화']);
  assert.match(current(ui),/3일차/);
  assert.equal(link(ui),'전망대까지 길찾기');
  assert.equal(ui.find('rt-peek').length,0);
  await swipe(ui,'rt-pane',120); await swipe(ui,'rt-foot',120);
  assert.match(current(ui),/1일차/);
  assert.deepEqual(await swipe(ui,'rt-pane',120),[],'첫날 앞에는 날이 없다');
  assert.match(current(ui),/1일차/);
});

test('날짜 줄과 날짜 이름을 밀어도 바뀌고, 날이 많아 날짜 줄이 넘치면 그 줄은 스크롤된다',async t=>{
  const ui=await second(t,new Date(2026,11,28,9,30));
  await swipe(ui,'rt-dates',-120);
  assert.match(current(ui),/3일차/);
  await swipe(ui,'rt-strip',120);
  assert.match(current(ui),/2일차/);
  const long=await second(t,new Date(2026,11,28,9,30),{calendar:Array.from({length:7},(_,i)=>({number:27+i,weekday:'일'}))});
  assert.equal(long.find('rt-dates')[0].props.onPointerDown,undefined);
});

test('스크롤, 짧은 밀기, 두 손가락, 마우스, 끊긴 손짓은 날짜를 바꾸지 않는다',async t=>{
  const ui=await second(t,new Date(2026,11,28,9,30));
  await swipe(ui,'rt-pane',-60,{dy:-200});
  await swipe(ui,'rt-pane',-30);
  await swipe(ui,'rt-pane',-150,{pointerType:'mouse'});
  await swipe(ui,'rt-pane',-150,{end:'onPointerCancel'});
  assert.match(current(ui),/2일차/);
  const on=type=>ui.find('rt-pane')[0].props[type];
  on('onPointerDown')(finger(200,500,0)); on('onPointerMove')(finger(100,500,300)); ui.refresh();
  on('onPointerDown')(finger(300,500,310,{isPrimary:false})); ui.refresh();
  on('onPointerUp')(finger(60,500,600)); ui.refresh();
  assert.match(current(ui),/2일차/);
  assert.equal(ui.find('rt-peek').length,0);
});

test('지도를 밀면 지도만 움직인다',async t=>{
  const ui=await second(t,new Date(2026,11,28,9,30));
  assert.equal(ui.find('rt-map')[0].props.onPointerDown,undefined);
});

test('날짜 단추에 며칠째인지와 오늘이 보이고, 목록 위에는 끝나는 시각이 보인다',async t=>{
  const ui=await second(t,new Date(2026,11,28,9,30));
  assert.deepEqual(ui.find('rt-dates')[0].props.children.map(childText),['1일차27 일','2일차28 월 오늘','3일차29 화']);
  assert.match(childText(ui.find('rt-strip')[0]),/2일차2곳 · 12:00 끝/);
  await swipe(ui,'rt-pane',-120);
  assert.doesNotMatch(childText(ui.find('rt-strip')[0]),/끝/,'모르는 시각은 쓰지 않는다');
});

test('목록 끝에서 다음 날로 이어 보고, 마지막 날에는 없다',async t=>{
  const ui=await second(t,new Date(2026,11,28,9,30));
  await ui.press(ui.find('rt-day-next')[0]);
  assert.match(current(ui),/3일차/);
  assert.equal(ui.find('rt-day-next').length,0);
});

test('빈 날에는 만든 사람에게만 장소를 담는 곳으로 가는 길이 있다',async t=>{
  const empty={itinerary:{day1:[],day2:[]}};
  const mine=await phone(t,{...empty,editTo:'/map/7'});
  assert.equal(mine.find('rt-add')[0].props.to,'/map/7');
  assert.equal((await phone(t,empty)).find('rt-add').length,0);
});

test('일정 메뉴는 다른 곳을 누르면 닫힌다',async t=>{
  const ui=await phone(t);
  const down=target=>ui.find('rt-day')[0].props.onPointerDownCapture({target});
  const menu={open:true,contains:node=>node==='inside'};
  ui.find('details')[0].props.ref.current=menu;
  down('inside'); assert.equal(menu.open,true);
  down('outside'); assert.equal(menu.open,false);
});

test('일정 상세에서 날짜를 바꾸면 새 날의 첫 장소부터 보인다', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 20, 12) }); // 떠나기 전. 여행 중이면 오늘부터 보인다
  const route = savedRoute([[1], [2]], { startDate: '2026-12-27' });
  const ui = await openScreen('mapdetail.jsx', {
    params: { id: 'hash-55' }, api: { get: () => route },
    nested: { MapLink: 'components/MapLink.jsx', TripDay: 'components/TripDay.jsx', MapDetailPage: 'pages/MapDetailPage.jsx' },
    modules: { phoneLayout: { watchSize: () => () => {}, phoneSize: () => true, tripRange }, RouteLegend: { default: 'route-legend' } },
    viteEnv: { VITE_GOOGLE_MAPS_API_KEY: 'test-only' },
  });
  t.after(ui.close);
  await ui.settle();
  await ui.press(ui.find(n => n.type === 'button' && /일정 상세/.test(childText(n)))[0]);
  const details = () => ui.find('rt-details')[0].props.ref?.current;
  if (details()) details().scrollTop = 300;
  ui.find('rt-dates')[0].props.children[1].props.onClick();
  ui.refresh();
  assert.match(current(ui), /2일차/);
  assert.equal(details()?.scrollTop, 0);
});
