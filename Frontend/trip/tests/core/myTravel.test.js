// 마이페이지의 계정 메뉴: 로그아웃은 실제로 로그아웃하고, 없는 화면으로 가는 메뉴는 보이지 않습니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read } from './editorHarness.js';
import { openScreen } from './screenHarness.js';

const PATH = 'pages/MyTravelPage.jsx';

test('로그아웃을 누르면 로그아웃을 한 번 실행한다', async () => {
  let count = 0;
  const ui = await openScreen(PATH, { session: { logout: () => { count += 1; } } });
  const [logout] = ui.find((node) => node.type === 'button' && node.props.children === '로그아웃');
  assert.ok(logout, '로그아웃 단추가 없습니다');
  assert.equal(count, 0);
  await ui.press(logout);
  assert.equal(count, 1);
});

test('없는 화면으로 가는 메뉴가 없다', async () => {
  const ui = await openScreen(PATH);
  const routes = [...read('AppRouter.jsx').matchAll(/<Route path="([^"]+)"/g)].map(([, path]) => path);
  const links = ui.nodes.map(({ props }) => props.href ?? props.to).filter(Boolean);
  assert.deepEqual(links.filter((link) => !routes.includes(link)), []);
  assert.doesNotMatch(ui.text, /비밀번호 변경|FAQ|1:1 문의/);
});
