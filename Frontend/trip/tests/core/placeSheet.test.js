// 휴대폰의 장소 바텀시트: 손잡이로 펼치고 접고 닫으며, 담은 뒤에는 일정에서 보기를 앞에 둡니다. 모양과 실제 손짓은 브라우저에서 확인합니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openScreen } from './screenHarness.js';
import { read } from './editorHarness.js';

const h = (type, props, children) => ({ type, props: { ...props, children } });
const stop = (id = 's1') => ({ id, name: `가게 ${id}`, lat: 37, lng: 127, formatted_address: `주소 ${id}`, rating: 4.4, isCustom: true });

async function openSheet(more = {}) {
  const props = {
    place: stop(), position: '1일차 2번째', visitDate: { label: '12/31 (목)', weekday: '목' }, mobileSheet: true, closed: 0, shown: 0,
    onAdd: () => true, onClose() { props.closed++; }, onShowInList() { props.shown++; },
    actions: () => h('button', { type: 'button' }, '주변 맛집'), ...more,
  };
  const ui = await openScreen('components/PlaceInfo.jsx', {
    props, modules: { 'react-google-maps': { useMapsLibrary: () => null } }, document: { addEventListener() {}, removeEventListener() {} },
  });
  const handle = () => ui.find('rp-info-handle')[0];
  const drag = (from, to, end = 'onPointerUp') => {
    const event = (clientY) => ({ clientY, isPrimary: true, pointerId: 1, currentTarget: { setPointerCapture() {} } });
    handle().props.onPointerDown(event(from));
    handle().props[end](event(to));
    ui.refresh();
  };
  const show = (id) => { props.place = stop(id); ui.refresh(); };
  return { ui, props, handle, drag, show, expanded: () => handle().props['aria-expanded'] };
}
const button = (ui, label) => ui.find((node) => node.type === 'button' && node.props.children === label)[0];
const within = (node, match) => {
  if (Array.isArray(node)) return node.some((child) => within(child, match));
  return Boolean(node?.props) && (match(node) || within(node.props.children, match));
};

test('손잡이를 누르면 펼치고 다시 누르면 접는다', async () => {
  const { ui, handle, expanded } = await openSheet();
  assert.equal(handle()?.type, 'button');
  assert.equal(expanded(), false);
  await ui.press(handle());
  assert.equal(expanded(), true);
  await ui.press(handle());
  assert.equal(expanded(), false);
});

test('위로 끌면 펼치고, 아래로 끌면 접은 다음 닫는다', async () => {
  const { props, drag, expanded } = await openSheet();
  drag(500, 420);
  assert.equal(expanded(), true);
  drag(200, 280);
  assert.deepEqual([expanded(), props.closed], [false, 0]);
  drag(500, 580);
  assert.equal(props.closed, 1);
});

test('조금 움직이거나 끊긴 손짓은 무시하고, 끌고 난 뒤의 클릭으로 되돌리지 않는다', async () => {
  const { ui, props, handle, drag, expanded } = await openSheet();
  drag(500, 510);
  drag(500, 400, 'onPointerCancel');
  assert.deepEqual([expanded(), props.closed], [false, 0]);
  drag(500, 400);
  await ui.press(handle(), { detail: 1 });
  assert.equal(expanded(), true);
  drag(500, 400);
  await ui.press(handle(), { detail: 0 });
  assert.equal(expanded(), false, '끈 뒤에도 키보드로 누를 수 있다');
});

test('담은 뒤에는 위치와 일정에서 보기를 두고, 나머지는 더보기로 편다', async () => {
  const { ui, props } = await openSheet({ lodging: '1일차 밤 숙소' });
  const footer = () => ui.find('rp-info-actions').at(-1); // 앞은 더보기 메뉴다
  const extra = (node) => node.props.children === '주변 맛집';
  assert.match(ui.text, /1일차 2번째 · 1일차 밤 숙소/);
  assert.equal(within(footer(), extra), false);
  assert.equal(ui.find('rp-info-menu')[0].props.hidden, true);
  await ui.press(button(ui, '일정에서 보기'));
  assert.equal(props.shown, 1);
  await ui.press(button(ui, '더보기'));
  assert.equal(ui.find('rp-info-menu')[0].props.hidden, false);
  assert.equal(within(ui.find('rp-info-menu')[0], extra), true);
  assert.equal(button(ui, '접기').props['aria-expanded'], true);
});

test('담기 전에는 담기와 나머지 단추를 바로 보인다', async () => {
  const { ui } = await openSheet({ position: null });
  assert.equal(ui.find('rp-info-menu').length, 0);
  assert.equal(within(ui.find('rp-info-actions')[0], (node) => node.props.children === '주변 맛집'), true);
  assert.equal(button(ui, '일정에서 보기'), undefined);
  assert.ok(ui.find('rp-info-add')[0]);
});

test('다른 곳을 열면 접힌 채로 시작하고, 펼쳤던 곳으로 돌아오면 그대로 편다', async () => {
  const { ui, handle, show, expanded } = await openSheet();
  await ui.press(handle());
  show('s2');
  assert.equal(expanded(), false);
  show('s1');
  assert.equal(expanded(), true);
});

test('접힌 채로 리뷰를 열면 시트도 편다', async () => {
  const { ui, expanded } = await openSheet();
  const click = (row) => { ui.find('rp-info-body')[0].props.onClick({ target: { closest: () => row } }); ui.refresh(); };
  click(null);
  assert.equal(expanded(), false);
  click({});
  assert.equal(expanded(), true);
});

test('데스크톱 정보 창에는 손잡이와 더보기가 없다', async () => {
  const { ui } = await openSheet({ mobileSheet: false });
  for (const name of ['rp-info-handle', 'rp-info-menu', 'rp-info-sheet']) assert.equal(ui.find(name).length, 0, name);
  assert.equal(button(ui, '더보기'), undefined);
  assert.equal(within(ui.find('rp-info-actions')[0], (node) => node.props.children === '주변 맛집'), true);
});

test('시트는 지도 위에 겹치지 않고 같은 줄기에서 자리를 차지한다', () => {
  const css = read('components/PlaceInfo.css');
  const rule = css.match(/section\.rp-info\.rp-info-sheet \{([^}]*)\}/)?.[1] ?? '';
  for (const line of ['position: relative', 'inset: auto', 'flex: none', 'width: 100%', 'border-radius: 24px 24px 0 0', '--rp-blue: #155cf0']) {
    assert.ok(rule.includes(line), line);
  }
});
