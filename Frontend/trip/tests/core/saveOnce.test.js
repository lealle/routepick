// 새 일정의 저장 키(Idempotency-Key). 성공할 때까지 같은 키를 보내야 서버가 두 번째 일정을 만들지 않습니다.
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { ids, keyOf, openEditor, savedRoute, searched, sentIds } from './editorHarness.js';
import { addFromMap, httpError, lostConnection, openScreen } from './screenHarness.js';
import { DRAFT, jwt, openTab } from './authHarness.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// Spring 계약: 같은 키와 내용은 처음 일정의 ID, 같은 키와 다른 내용은 409, 키가 없으면 매번 새 일정입니다.
function fakeServer() {
  const server = { routes: [], lose: 0 };
  server.post = (url, body, headers) => {
    const key = headers?.['Idempotency-Key'];
    const content = JSON.stringify([body.title, body.startDate, body.endDate, sentIds({ body })]);
    const found = key && server.routes.find((route) => route.key === key);
    if (found && found.content !== content) throw httpError(409, { success: false, code: 'SAVE_KEY_REUSED' });
    if (!found) server.routes.push({ key, content });
    if (server.lose > 0) { server.lose--; throw lostConnection(); } // 저장한 뒤 응답만 사라짐
    return 91 + (found ? server.routes.indexOf(found) : server.routes.length - 1);
  };
  return server;
}

async function draft(server) {
  const ui = await openEditor({ api: { post: server.post, get: () => savedRoute([[1]]), put: () => 55 } });
  await ui.act(() => ui.chooseDay('day1'));
  await ui.act(() => ui.add(searched(1)));
  return ui;
}
const keys = (ui) => ui.log.post.map(keyOf);

test('응답을 잃고 다시 저장하면 같은 키를 보내 일정이 하나만 생긴다', async () => {
  const server = fakeServer();
  server.lose = 2;
  const ui = await draft(server);
  for (let i = 0; i < 3; i++) await ui.act(() => ui.save());
  assert.equal(ui.log.post.length, 3);
  assert.match(keys(ui)[0] ?? '', UUID);
  assert.equal(new Set(keys(ui)).size, 1);
  assert.equal(server.routes.length, 1);
  assert.deepEqual(ui.log.navigate, ['/mapdetail/hash-91']);
});

test('응답을 잃은 안내는 바꾸지 않고 다시 저장해도 늘지 않는다고 알린다', async () => {
  const server = fakeServer();
  server.lose = 1;
  const ui = await draft(server);
  await ui.act(() => ui.save());
  assert.doesNotMatch(ui.log.alerts[0], /두 개 생길 수/);
  assert.match(ui.log.alerts[0], /바꾸지 않고 다시 저장하면/);
});

test('다시 저장할 때 앞서 넣은 제목을 기본값으로 보여 준다', async () => {
  const server = fakeServer();
  server.lose = 1;
  const ui = await draft(server);
  ui.log.answer = () => '부산 여행';
  await ui.act(() => ui.save());
  ui.log.answer = () => null; // 취소해도 앞서 넣은 제목을 잊지 않는다
  await ui.act(() => ui.save());
  assert.equal(ui.log.post.length, 1);
  ui.log.answer = (initial) => initial;
  await ui.act(() => ui.save());
  assert.deepEqual(ui.log.prompts, ['나의 멋진 여행', '부산 여행', '부산 여행']);
  assert.equal(server.routes.length, 1);
  assert.equal(ui.log.navigate.length, 1);
});

test('응답을 잃은 뒤 제목을 바꿔 저장해도 키를 바꾸지 않아 두 번째 일정이 생기지 않는다', async () => {
  const server = fakeServer();
  server.lose = 1;
  const ui = await draft(server);
  await ui.act(() => ui.save());
  ui.log.answer = () => '바꾼 제목';
  await ui.act(() => ui.save());
  assert.equal(ui.log.post[1].body.title, '바꾼 제목');
  assert.match(keys(ui)[0] ?? '', UUID);
  assert.equal(keys(ui)[1], keys(ui)[0]);
  assert.equal(server.routes.length, 1);
  assert.deepEqual(ui.log.navigate, []);
  assert.deepEqual(ui.list.map((place) => place.id), ['test-place-01']);
});

test('거절된 저장을 고쳐 다시 보낼 때도 같은 키를 쓴다', async () => {
  let respond = () => { throw httpError(400); };
  const ui = await draft({ post: () => respond() });
  await ui.act(() => ui.save());
  respond = () => 55;
  await ui.act(() => ui.save());
  assert.match(keys(ui)[0] ?? '', UUID);
  assert.equal(keys(ui)[1], keys(ui)[0]);
});

test('저장을 연속으로 눌러도 요청과 일정은 하나다', async () => {
  const server = fakeServer();
  const ui = await draft(server);
  await ui.act(() => { ui.save(); ui.save(); });
  assert.equal(ui.log.post.length, 1);
  assert.equal(server.routes.length, 1);
});

test('저장 요청이 겹쳐도 같은 키를 쓴다', async () => {
  const tab = openTab({ access: jwt(3600) });
  tab.valid.add(tab.store.get('access_token'));
  await Promise.all([tab.route.handleCreateRoute(DRAFT), tab.route.handleCreateRoute(DRAFT)]);
  assert.equal(tab.keys.length, 2);
  assert.match(tab.keys[0] ?? '', UUID);
  assert.equal(tab.keys[1], tab.keys[0]);
});

test('토큰을 갱신한 뒤 다시 보내는 저장도 같은 키를 쓴다', async () => {
  const tab = openTab();
  assert.equal(await tab.route.handleCreateRoute(DRAFT), true);
  assert.equal(tab.refreshes, 1);
  assert.equal(tab.keys.length, 2);
  assert.match(tab.keys[0] ?? '', UUID);
  assert.equal(tab.keys[1], tab.keys[0]);
});

test('로그인이 끝나 새 탭에서 다시 로그인한 뒤의 저장도 같은 키를 쓴다', async () => {
  const tab = openTab();
  tab.refresh = () => new Response(null, { status: 400 });
  assert.equal(await tab.route.handleCreateRoute(DRAFT), false);
  tab.login(jwt(3600));
  assert.equal(await tab.route.handleCreateRoute(DRAFT), true);
  assert.match(tab.keys[0] ?? '', UUID);
  assert.deepEqual(new Set(tab.keys).size, 1);
});

test('저장에 성공하면 다음 새 일정은 새 키를 쓴다', async () => {
  const tab = openTab({ access: jwt(3600) });
  tab.valid.add(tab.store.get('access_token'));
  await tab.route.handleCreateRoute(DRAFT);
  await tab.route.handleCreateRoute(DRAFT);
  assert.equal(tab.keys.length, 2);
  for (const key of tab.keys) assert.match(key ?? '', UUID);
  assert.notEqual(tab.keys[1], tab.keys[0]);
});

test('저장된 일정을 고칠 때는 키를 보내지 않는다', async () => {
  const ui = await openEditor({ routeId: 'hash-55', api: { get: () => savedRoute([[1], [2]]), put: () => 55 } });
  await ui.settle();
  await ui.act(() => ui.update());
  assert.equal(ui.log.put.length, 1);
  assert.equal(keyOf(ui.log.put[0]), undefined);
});

test('randomUUID가 없는 주소(HTTP)에서도 서버가 받는 UUID를 만든다', async () => {
  const { newSaveKey } = await import('../../src/lib/saveKey.js');
  const insecure = { getRandomValues: (bytes) => crypto.getRandomValues(bytes) };
  const made = Array.from({ length: 200 }, () => newSaveKey(insecure));
  for (const key of made) assert.match(key, UUID);
  assert.equal(new Set(made).size, 200);
  assert.match(newSaveKey(), UUID);
});

// 서버가 '이미 쓴 키, 다른 내용'(409)으로 거절한 뒤의 화면. 실제 버튼을 누릅니다.
const nested = {
  TabButton: 'components/TabButton.jsx', ItineraryListNormal: 'components/ItineraryListNormal.jsx',
  ItineraryListOptimized: 'components/ItineraryListOptimized.jsx', MapPage: 'pages/MapPage.jsx',
};
const labelOf = ({ props }) => [props.children].flat(9).filter((child) => typeof child === 'string').join('').trim();
const button = (ui, label) => ui.find((node) => node.type === 'button' && labelOf(node) === label)[0];
const press = (ui, label) => { assert.ok(button(ui, label), `버튼이 있어야 함: ${label}`); return ui.press(button(ui, label)); };
const AS_NEW = '새 일정으로 저장';

async function conflicted(server) {
  const state = { schedule: { startDate: '2026-12-01', endDate: '2026-12-01', diffDays: 0 } };
  const ui = await openScreen('map.jsx', { nested, state, viteEnv: { VITE_GOOGLE_MAPS_API_KEY: 'test-only' }, api: { post: server.post } });
  ui.addPlace = async (n) => { addFromMap(ui, searched(n)); ui.refresh(); await ui.settle(); };
  await ui.addPlace(1);
  await ui.press(ui.find((node) => node.type === 'button' && /^나의 일정/.test([node.props.children].flat(9).join('')))[0]);
  await press(ui, '현재 순서 유지');
  await press(ui, '저장');
  assert.equal(button(ui, AS_NEW), undefined, '응답을 잃은 것만으로는 새 키를 권하지 않는다');
  ui.log.answer = () => '바꾼 제목';
  await press(ui, '다시 저장');
  return ui;
}

test('이미 저장된 키라고 거절되면 초안을 두고, 고른 때만 새 키로 저장한다', async () => {
  const server = fakeServer();
  server.lose = 1;
  const ui = await conflicted(server);
  assert.equal(server.routes.length, 1);
  assert.equal(ui.log.alerts.length, 2);
  assert.match(ui.log.alerts[1], /이미 있을 수/);
  assert.match(ui.log.alerts[1], /나의 여행지/);
  assert.doesNotMatch(ui.log.alerts[1], /서버 에러/);
  assert.deepEqual(ui.log.navigate, []);
  assert.equal(ui.find('place-card').length, 1);
  const [note] = ui.find('rp-note');
  assert.equal(note.props.className, 'rp-note'); // rp-brief이면 넓은 화면에서 보이지 않는다
  assert.match(ui.text, /이미 있을 수 있습니다/);
  assert.equal(ui.find((node) => node.props.href === '/history')[0].props.target, '_blank'); // 같은 탭이면 초안이 사라진다

  await press(ui, '다시 저장'); // 그냥 다시 눌러서는 키가 바뀌지 않는다
  assert.equal(new Set(keys(ui)).size, 1);

  ui.log.answer = () => null; // 제목 창을 취소하면 아무것도 바뀌지 않는다
  await press(ui, AS_NEW);
  assert.equal(ui.log.post.length, 3);
  assert.ok(button(ui, AS_NEW));

  ui.log.answer = (initial) => initial;
  await press(ui, AS_NEW);
  assert.equal(ui.log.prompts.at(-1), '바꾼 제목');
  assert.match(keys(ui)[3], UUID);
  assert.notEqual(keys(ui)[3], keys(ui)[0]);
  assert.equal(server.routes.length, 2);
  assert.deepEqual(ui.log.navigate, ['/mapdetail/hash-92']);
});

test('새 일정으로 저장하다 응답을 잃으면 그 새 키로 다시 저장한다', async () => {
  const server = fakeServer();
  server.lose = 1;
  const ui = await conflicted(server);
  server.lose = 1;
  await press(ui, AS_NEW);
  assert.equal(server.routes.length, 2);
  assert.equal(button(ui, AS_NEW), undefined); // 남아 있으면 다시 눌러 세 번째 일정이 생긴다
  await press(ui, '다시 저장');
  assert.equal(keys(ui)[3], keys(ui)[2]);
  assert.equal(server.routes.length, 2);
  assert.equal(ui.log.navigate.length, 1);
});

test('거절된 뒤 처음 내용으로 되돌려 저장하면 앞서 저장된 일정을 연다', async () => {
  const server = fakeServer();
  server.lose = 1;
  const ui = await conflicted(server);
  ui.log.answer = () => '새 여행';
  await press(ui, '다시 저장');
  assert.equal(server.routes.length, 1);
  assert.deepEqual(ui.log.navigate, ['/mapdetail/hash-91']);
});

test('거절된 뒤 일정을 바꾸면 다시 확인하기 전에는 새 일정으로 저장할 수 없다', async () => {
  const server = fakeServer();
  server.lose = 1;
  const ui = await conflicted(server);
  await ui.addPlace(2);
  assert.equal(button(ui, AS_NEW), undefined);
  await press(ui, '현재 순서 유지');
  await press(ui, AS_NEW);
  assert.deepEqual(sentIds(ui.log.post.at(-1)), ids([[1, 2]]));
  assert.equal(server.routes.length, 2);
});

test('답이 오지 않는 저장은 30초 뒤에 끝나고, 다시 저장하면 같은 키를 보낸다', async (t) => {
  t.after(() => mock.timers.reset());
  const turn = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
  for (const [name, save, lost] of [
    ['새 일정', (tab) => tab.route.handleCreateRoute(DRAFT), /응답을 받지 못해/],
    ['저장된 일정', (tab) => tab.route.handleUpdateRoute(55, DRAFT), /응답을 받지 못해/],
  ]) {
    await t.test(name, async () => {
      mock.timers.reset();
      mock.timers.enable({ apis: ['setTimeout'] });
      const tab = openTab({ access: jwt(3600) });
      tab.valid.add(tab.store.get('access_token'));
      const answer = globalThis.fetch;
      const sent = [];
      globalThis.fetch = (url, options) => { sent.push(options.headers['Idempotency-Key']); return new Promise(() => {}); };
      let result;
      save(tab).then((saved) => { result = saved; });
      await turn();
      assert.equal(sent.length, 1);
      mock.timers.tick(29_999);
      await turn();
      assert.equal(result, undefined, '느린 답은 기다린다');
      mock.timers.tick(1);
      await turn();
      assert.equal(result, false);
      assert.match(tab.alerts.at(-1), lost);
      globalThis.fetch = answer;
      assert.equal(await save(tab), true);
      assert.equal(tab.keys.at(-1) ?? undefined, sent[0]);
    });
  }
});
