import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openScreen } from './screenHarness.js';
import { createAiClient } from '../../src/lib/aiClient.js';

const place = { id: 'a', place_id: 'a', name: '시립미술관', types: ['art_gallery'], lat: 35, lng: 128 };
async function start(t, recommend, item = place) {
  const changes = [];
  const ui = await openScreen('components/StayTime.jsx', {
    props: { stop: { place: item, stayMin: 75, leave: 705 }, onChange: v => changes.push(v) },
    modules: { aiClient: { aiClient: { stay: recommend } } },
  });
  t.after(ui.close);
  await ui.press(ui.find('rp-stay-time')[0]);
  return { ui, changes };
}
test('사용자가 요청한 장소만 추정하고, 선택 후 확인하기 전까지 기존 시간 보존', async t => {
  const calls = [];
  const {ui, changes} = await start(t, async body => { calls.push(body); return {minutes: 100}; });
  assert.deepEqual(calls, []);
  const action = ui.find('rp-stay-ask')[0];
  assert.ok(action, 'AI 추천 버튼');
  await ui.press(action);
  assert.deepEqual(calls, [{name:'시립미술관', types:['art_gallery']}]);
  assert.equal(ui.find('input')[0].props.value, '75');
  const options = ui.find('rp-stay-option');
  assert.equal(options.length, 3);
  await ui.press(options[1]);
  assert.equal(ui.find('input')[0].props.value, '100');
  assert.deepEqual(changes, []);
  ui.find('form')[0].props.onSubmit({preventDefault() {}});
  assert.deepEqual(changes, [100]);
});
test('추천 실패시 유형별 기본 시간을 제시하고 입력값은 보존한다', async t => {
  const {ui,changes} = await start(t, async () => { throw new Error(); });
  assert.ok(ui.find('rp-stay-ask')[0]);
  await ui.press(ui.find('rp-stay-ask')[0]);
  assert.match(ui.text,/유형별/);
  await ui.press(ui.find('rp-stay-option')[1]);
  assert.equal(ui.find('input')[0].props.value, '120');
  assert.deepEqual(changes, []);
});
test('직접 찍은 장소는 외부로 전송하지 않는다', async t => {
  const {ui} = await start(t, assert.fail, {...place, isCustom:true});
  assert.equal(ui.find('rp-stay-ask').length,0);
});
test('AI 구현은 인증된 Spring 경로를 사용한다', async () => {
  const calls = [];
  const client = createAiClient({getToken: () => 'fixture', fetchImpl: async (url, options) => {
    calls.push([url,options.method,Boolean(options.headers.Authorization)]);
    return {ok:true,json:async()=>({minutes:80})};
  }});
  assert.equal(typeof client.stay,'function');
  assert.deepEqual(await client.stay({name:'공원',types:[]}),{minutes:80});
  assert.deepEqual(calls,[['/sts/api/ai/stay','POST',true]]);
});

test('추천을 기다리며 시간을 직접 입력하면 뒤늦은 응답이 입력을 바꾸지 않는다', async t => {
  let resolve;
  const {ui, changes} = await start(t, () => new Promise(done => { resolve = done; }));
  await ui.press(ui.find('rp-stay-ask')[0]);
  ui.find('input')[0].props.onChange({target:{value:'82'}});
  ui.refresh();
  resolve({ minutes: 90 });
  await ui.settle();
  assert.equal(ui.find('input')[0].props.value, '82');
  assert.equal(ui.find('rp-stay-option').length, 3);
  assert.deepEqual(changes, []);
});

test('추천 요청에 취소 신호를 전달하고 빈 응답을 기본값으로 처리한다', async t => {
  let cancel;
  const {ui} = await start(t, (_, signal) => { cancel = signal; return Promise.resolve({minutes:null}); });
  await ui.press(ui.find('rp-stay-ask')[0]);
  assert.ok(cancel instanceof AbortSignal);
  assert.match(ui.text, /유형별/);
  assert.equal(ui.find('input')[0].props.value, '75');
});
