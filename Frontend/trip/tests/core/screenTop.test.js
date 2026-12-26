// 다른 화면으로 옮기면 맨 위부터 보이는지 확인합니다. 이전에는 긴 화면에서 내려온 위치가 다음 화면에 그대로 남았습니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { read } from './editorHarness.js';
import { openScreen } from './screenHarness.js';

async function open(t, start) {
  const place = { pathname: start, search: '', move: 'POP' };
  const scrolls = [];
  const ui = await openScreen('components/common/ScreenTop.jsx', {
    modules: { 'react-router-dom': { useLocation: () => place, useNavigationType: () => place.move } },
    window: { scrollTo: (...to) => scrolls.push(to) },
  });
  t.after(ui.close);
  const go = (move, pathname, search = '') => {
    Object.assign(place, { move, pathname, search });
    ui.refresh();
    return scrolls.splice(0).length;
  };
  return { go, scrolls };
}

test('링크로 다른 화면에 가면 맨 위부터 보인다', async (t) => {
  const { go } = await open(t, '/survey/SurveyFirstPage');
  assert.equal(go('PUSH', '/survey/SurveyTwoPage'), 1);
  assert.equal(go('REPLACE', '/login'), 1);
});

test('처음 연 화면과 뒤로 간 화면은 브라우저가 기억한 위치를 그대로 둔다', async (t) => {
  const { go, scrolls } = await open(t, '/history');
  assert.equal(scrolls.length, 0);
  assert.equal(go('PUSH', '/ranking'), 1);
  assert.equal(go('POP', '/history'), 0);
});

test('같은 화면에서 주소의 조건만 바뀌면 움직이지 않는다', async (t) => {
  const { go } = await open(t, '/history');
  assert.equal(go('PUSH', '/history', '?page=2'), 0);
  assert.equal(go('POP', '/history'), 0);
  assert.equal(go('PUSH', '/history', '?page=3'), 0);
});

test('앱의 모든 화면에 적용한다', () => {
  assert.match(read('App.jsx'), /<BrowserRouter>\s*<ScreenTop \/>/);
});
