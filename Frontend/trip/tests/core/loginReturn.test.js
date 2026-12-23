// 로그인 뒤 보던 화면으로 돌아갑니다. 다른 사이트나 로그인 화면 자신으로는 보내지 않습니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loginPath, returnPath } from '../../src/lib/loginReturn.js';
import { openScreen } from './screenHarness.js';

test('보던 주소를 로그인 주소에 담고 그대로 되돌린다', () => {
  const path = loginPath({ pathname: '/mapdetail/hash-55', search: '?day=2' });
  assert.equal(path, '/login?next=%2Fmapdetail%2Fhash-55%3Fday%3D2');
  assert.equal(returnPath(path.slice('/login'.length)), '/mapdetail/hash-55?day=2');
});

test('홈·로그인·가입 화면이나 주소를 모르는 때는 담지 않는다', () => {
  for (const location of [undefined, {}, { pathname: '/' }, { pathname: '/login', search: '?next=%2Fmap' }, { pathname: '/signup' }]) {
    assert.equal(loginPath(location), '/login');
  }
});

test('앱 밖이나 잘못된 주소는 홈으로 바꾼다', () => {
  for (const next of ['', 'https://example.invalid', '//example.invalid', '/\\example.invalid', '/\t/example.invalid',
    'javascript:alert(1)', 'map', '/login', '/login?next=/login', '/signup']) {
    assert.equal(returnPath(`?next=${encodeURIComponent(next)}`), '/', next);
  }
  assert.equal(returnPath(undefined), '/');
});

/** 로그인 화면을 주소와 함께 열고 로그인에 성공합니다. */
async function signIn(search) {
  const ui = await openScreen('pages/Login/LoginPage.jsx', {
    window: { location: { pathname: '/login', search } },
    session: { login: async () => true }, nested: { LoginComponent: 'pages/Login/LoginComponent.jsx' },
  });
  ui.find('form')[0].props.onSubmit({ preventDefault() {} });
  await ui.settle();
  return ui;
}

test('로그인에 성공하면 보던 화면으로 가고 로그인 화면은 방문 기록에 남기지 않는다', async () => {
  const ui = await signIn('?next=%2Fmytravel');
  assert.deepEqual(ui.log.navigate, ['/mytravel']);
  assert.deepEqual(ui.log.navigateOptions, [{ replace: true }]);
});

test('로그인 화면에서 가입으로 가도 보던 화면을 잊지 않는다', async () => {
  const ui = await openScreen('pages/Login/LoginPage.jsx', {
    window: { location: { pathname: '/login', search: '?next=%2Fmytravel' } },
    session: { login: async () => true }, nested: { LoginComponent: 'pages/Login/LoginComponent.jsx' },
  });
  assert.ok(ui.nodes.some(({ props }) => props.to === '/signup?next=%2Fmytravel'));
});

for (const [name, isLoggedIn, expected] of [['비로그인', false, 1], ['로그인', true, 0]]) {
  test(`설문 첫 화면은 로그인이 필요하다는 것을 미리 알린다: ${name}`, async () => {
    const ui = await openScreen('pages/survey/SurveyFirstPage.jsx', {
      window: { location: { pathname: '/survey/SurveyFirstPage', search: '' } }, session: { isLoggedIn },
    });
    assert.equal(ui.nodes.filter(({ props }) => props.to === '/login?next=%2Fsurvey%2FSurveyFirstPage').length, expected);
    assert.equal(/로그인이 필요/.test(ui.text), !isLoggedIn);
    assert.doesNotMatch(ui.text, /국내 여행을|콕콕/);
  });
}
