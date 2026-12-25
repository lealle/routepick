// 두 창에서 같은 일정을 고칠 때: 먼저 저장된 내용을 모르고 덮어쓰지 않고, 덮어쓸지는 사용자가 정합니다. 실제 버튼을 누릅니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ids, savedRoute, searched, sentIds } from './editorHarness.js';
import { addFromMap, httpError, lostConnection, openScreen } from './screenHarness.js';

const nested = {
  TabButton: 'components/TabButton.jsx', ItineraryListNormal: 'components/ItineraryListNormal.jsx',
  ItineraryListOptimized: 'components/ItineraryListOptimized.jsx', MapPage: 'pages/MapPage.jsx',
};
const labelOf = ({ props }) => [props.children].flat(9).filter((child) => typeof child === 'string').join('').trim();
const button = (ui, label) => ui.find((node) => node.type === 'button' && labelOf(node) === label)[0];
const press = (ui, label) => { assert.ok(button(ui, label), `버튼이 있어야 함: ${label}`); return ui.press(button(ui, label)); };
const OVERWRITE = '내 내용으로 덮어쓰기';
const conflict = () => { throw httpError(409, { success: false, code: 'ROUTE_EDIT_CONFLICT' }); };

async function open(put) {
  const ui = await openScreen('map.jsx', {
    nested, params: { routeId: 'hash-55' }, viteEnv: { VITE_GOOGLE_MAPS_API_KEY: 'test-only' }, api: { get: () => savedRoute([[1], [2]]), put },
  });
  await ui.settle();
  const [tab] = ui.find((node) => node.type === 'button' && /^나의 일정/.test([node.props.children].flat(9).join('')));
  await ui.press(tab);
  return ui;
}

test('일정을 열 때 받은 버전을 함께 보낸다', async () => {
  const ui = await open(() => null);
  await press(ui, '저장');
  assert.equal(ui.log.put[0].body.editVersion, 3);
  assert.deepEqual(ui.log.navigate, ['/mapdetail/hash-55']);
});

test('다른 창에서 먼저 고쳤으면 저장하지 않고, 최신 일정 링크와 덮어쓰기를 보여 준다', async () => {
  let respond = conflict;
  const ui = await open(() => respond());
  assert.equal(button(ui, OVERWRITE), undefined);
  await press(ui, '저장');
  assert.match(ui.log.alerts.join(), /다른 곳에서 먼저 고쳤/);
  assert.deepEqual(ui.log.navigate, []);
  const [link] = ui.find((node) => node.type === 'a' && node.props.href === '/mapdetail/hash-55');
  assert.equal(link.props.target, '_blank'); // 고치던 내용을 두고 새 탭에서 확인한다

  respond = () => null;
  await press(ui, OVERWRITE);
  assert.equal(ui.log.put[1].body.editVersion, undefined);
  assert.deepEqual(sentIds(ui.log.put[1]), ids([[1], [2]]));
  assert.deepEqual(ui.log.navigate, ['/mapdetail/hash-55']);
});

test('장소를 지우고 바로 저장하다 거절돼도 최신 일정 링크와 덮어쓰기가 보이고, 고친 내용을 보낸다', async () => {
  let respond = conflict;
  const ui = await open(() => respond());
  const [card] = ui.find('place-card');
  card.props.onDelete(card.props.place.id);
  ui.refresh();
  await press(ui, '저장');
  assert.deepEqual(ui.log.navigate, []);
  assert.match(ui.text, /다른 곳에서 먼저 고쳤습니다/);
  assert.equal(ui.find((node) => node.type === 'a' && node.props.href === '/mapdetail/hash-55')[0]?.props.target, '_blank');

  respond = () => null;
  await press(ui, OVERWRITE);
  assert.equal(ui.log.put[1].body.editVersion, undefined);
  assert.deepEqual(sentIds(ui.log.put[1]), ids([[], [2]]));
});

test('날짜를 정하지 않은 장소가 있으면 덮어쓰기를 누를 수 없다', async () => {
  const ui = await open(conflict);
  await press(ui, '저장');
  addFromMap(ui, searched(3));
  ui.refresh();
  await ui.settle();
  assert.equal(button(ui, OVERWRITE).props.disabled, true);
});

test('다른 이유로 실패하면 덮어쓰기를 권하지 않는다', async () => {
  const ui = await open(() => { throw lostConnection(); });
  await press(ui, '저장');
  assert.equal(ui.log.alerts.length, 1);
  assert.match(ui.log.alerts[0], /저장됐는지 확인하지 못했습니다/);
  assert.equal(button(ui, OVERWRITE), undefined);
});
