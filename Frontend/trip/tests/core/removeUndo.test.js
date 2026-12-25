// 편집 화면에서 지운 장소 되돌리기와 휴대폰에서도 쓰는 사진 끄기(#100).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { savedRoute, searched } from './editorHarness.js';
import { addFromMap, openScreen } from './screenHarness.js';

const nested = {
  TabButton: 'components/TabButton.jsx', ItineraryListNormal: 'components/ItineraryListNormal.jsx',
  ItineraryListOptimized: 'components/ItineraryListOptimized.jsx', UndoRemove: 'components/UndoRemove.jsx', MapPage: 'pages/MapPage.jsx',
};
const childText = (node) => [node?.props?.children ?? []].flat(9).map((child) => (child && typeof child === 'object' ? childText(child) : child ?? '')).join('');
async function open(t, { storage, ...options }) {
  const before = globalThis.localStorage;
  globalThis.localStorage = storage;
  t.after(() => { globalThis.localStorage = before; });
  const ui = await openScreen('map.jsx', { nested, viteEnv: { VITE_GOOGLE_MAPS_API_KEY: 'test-only' }, ...options });
  t.after(ui.close);
  await ui.settle();
  return ui;
}
const button = (ui, label) => ui.find((node) => node.type === 'button' && childText(node).trim() === label)[0];
const names = (ui) => ui.find('place-card').map((node) => node.props.place.name);
const undoBar = (ui) => ui.find('rp-undo')[0];
const remove = async (ui, name) => {
  const { place, onDelete } = ui.find('place-card').find((node) => node.props.place.name === name).props;
  onDelete(place.id);
  await ui.settle();
};

// 1일차 [1, 2], 2일차 [3]. 장소 2는 선택 장소이고 이동 시간과 머무는 시간을 적어 두었다.
const route = () => {
  const saved = savedRoute([[1, 2], [3]]);
  const day = { startTime: null, endTime: null, lodging: null, plan: 'A', otherPlans: [], spare: [] };
  Object.assign(saved.places[0][1], { travel: { mode: 'WALK', min: 10, source: 'manual' }, stayMin: 45, optional: true });
  return { ...saved, days: [{ ...day, startTime: '09:00' }, day] };
};
const openSaved = (t, put = () => 55) => open(t, { params: { routeId: 'hash-55' }, api: { get: route, put } });

test('지운 장소를 되돌리면 자리, 시간, 선택 표시, 날짜 고정이 모두 돌아온다', async (t) => {
  const untouched = await openSaved(t);
  await untouched.press(button(untouched, '저장'));
  const ui = await openSaved(t);
  const pins = () => ui.find('rp-pin').map((node) => node.props['aria-pressed']);
  const locked = pins();
  assert.equal(undoBar(ui), undefined);
  await remove(ui, '장소 2');
  assert.deepEqual(names(ui).slice(0, 2), ['장소 1', '장소 3']);
  assert.match(childText(undoBar(ui)), /장소 2를 지웠어요/);
  await ui.press(button(ui, '되돌리기'));
  assert.deepEqual(names(ui), ['장소 1', '장소 2', '장소 3']);
  assert.equal(undoBar(ui), undefined);
  assert.deepEqual(pins(), locked);
  await ui.press(button(ui, '저장'));
  assert.deepEqual(ui.log.put[0].body, untouched.log.put[0].body);
});

test('마지막 한 곳을 지워 빈 화면이 돼도 되돌릴 수 있고, 미지정 장소는 미지정으로 돌아온다', async (t) => {
  const ui = await open(t, { state: { schedule: { startDate: '2026-12-27', endDate: '2026-12-28', diffDays: 1 } } });
  addFromMap(ui, searched(1));
  ui.refresh();
  await ui.press(ui.find((node) => node.type === 'button' && /나의 일정/.test(childText(node)))[0]);
  assert.equal(ui.find('rp-unassigned').length, 1);
  await remove(ui, '장소 1');
  assert.match(ui.text, /아직 담은 장소가 없습니다/);
  await ui.press(button(ui, '되돌리기'));
  assert.equal(ui.find('rp-unassigned').length, 1);
  assert.deepEqual(names(ui), ['장소 1']);
});

test('다른 것을 고치거나 저장하면 되돌리기 안내가 사라진다', async (t) => {
  const ui = await openSaved(t);
  await remove(ui, '장소 1');
  assert.match(childText(undoBar(ui)), /장소 1을 지웠어요/);
  await remove(ui, '장소 3');
  assert.match(childText(undoBar(ui)), /장소 3을 지웠어요/, '마지막에 지운 곳만 되돌린다');
  await ui.press(button(ui, '되돌리기'));
  assert.deepEqual(names(ui).slice(0, 2), ['장소 2', '장소 3']);

  await remove(ui, '장소 3');
  ui.find('drag-context')[0].props.onDragEnd({ source: { droppableId: 'day1', index: 0 }, destination: { droppableId: 'day2', index: 0 }, type: 'PLACE' });
  await ui.settle();
  assert.equal(undoBar(ui), undefined);

  const saved = await openSaved(t);
  await remove(saved, '장소 1');
  await saved.press(button(saved, '저장'));
  assert.equal(saved.log.put.length, 1);
  assert.equal(undoBar(saved), undefined);
});

test('사진 끄기는 글자로도 상태를 보이고, 고른 값을 다음에 열 때도 쓴다', async (t) => {
  const kept = new Map();
  const storage = { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => { kept.set(key, value); }, removeItem: (key) => { kept.delete(key); } };
  const openIt = () => open(t, { params: { routeId: 'hash-55' }, api: { get: route }, storage });
  const ui = await openIt();
  const toggle = (screen) => screen.find('rp-photo-switch')[0];
  assert.match(childText(toggle(ui)), /사진 끄기/);
  assert.equal(ui.find('rp-compact').length, 0);
  await ui.press(toggle(ui));
  assert.match(childText(toggle(ui)), /사진 켜기/);
  assert.equal(ui.find('rp-compact').length, 1);

  const again = await openIt();
  assert.equal(toggle(again).props['aria-checked'], false);
  assert.equal(again.find('rp-compact').length, 1);
  await again.press(toggle(again));
  assert.equal(toggle(await openIt()).props['aria-checked'], true);
});

test('저장소를 막아 둔 브라우저에서도 사진을 끄고 켤 수 있다', async (t) => {
  const blocked = () => { throw new Error('SecurityError'); };
  const ui = await open(t, { params: { routeId: 'hash-55' }, api: { get: route }, storage: { getItem: blocked, setItem: blocked, removeItem: blocked } });
  await ui.press(ui.find('rp-photo-switch')[0]);
  assert.equal(ui.find('rp-compact').length, 1);
});
