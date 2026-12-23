// 상단 메뉴: 로그인이 필요한 메뉴는 이유를 알리고 로그인 화면으로 보내며, 로그인하면 누른 화면으로 갑니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openScreen } from './screenHarness.js';

const open = (isLoggedIn, pathname = '/ranking') => openScreen('components/common/Header.jsx', {
  session: { isLoggedIn, logout() {} }, window: { location: { pathname, search: '' } },
});
const link = (ui, label) => ui.nodes.find((node) => node.type === 'a' && [node.props.children].flat().join('').trim() === label);

test('비로그인으로 마이페이지를 누르면 로그인한 뒤 마이페이지로 간다', async () => {
  const ui = await open(false);
  assert.equal(link(ui, '마이페이지').props.to, '/login?next=%2Fmytravel');
  await ui.press(link(ui, '마이페이지'));
  assert.equal(ui.log.alerts.length, 1);
  assert.deepEqual(ui.log.navigate, []); // 링크가 직접 이동한다
});

test('로그인하기는 보던 화면을 기억한다', async () => {
  assert.equal(link(await open(false), '로그인하기').props.to, '/login?next=%2Franking');
  assert.equal(link(await open(false, '/login'), '로그인하기').props.to, '/login');
});

test('로그인했으면 안내 없이 마이페이지로 간다', async () => {
  const ui = await open(true);
  assert.equal(link(ui, '마이페이지').props.to, '/mytravel');
  await ui.press(link(ui, '마이페이지'));
  assert.deepEqual(ui.log.alerts, []);
});
