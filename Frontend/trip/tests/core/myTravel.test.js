// 마이페이지: 서버의 실제 정보만 보이고, 비밀번호 변경·탈퇴·로그아웃이 동작하며, 없는 화면으로 가는 메뉴는 보이지 않습니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read } from './editorHarness.js';
import { httpError, lostConnection, openScreen as open } from './screenHarness.js';

const PATH = 'pages/MyTravelPage.jsx';
const ME = { id: 7, nickname: '합성 닉네임', email: 'demo@example.invalid' };
const ROUTES = [{ routeId: 1 }, { routeId: 2 }];

/** 서버를 흉내 낸 마이페이지를 엽니다. post(url, body)는 비밀번호 변경·탈퇴에 답합니다. */
async function openScreen(path, { get, post = () => 'ok', session = {} } = {}) {
  const sent = [];
  const calls = { login: [], logout: 0 };
  const notices = [];
  const ui = await open(path, {
    modules: { notify: { notify: (...args) => { notices.push(args); } } },
    api: {
      get: get ?? ((url) => ({ '/sts/api/user/me': ME, '/sts/api/user/routes': ROUTES })[url]),
      place: (url, body) => { sent.push([url, body]); return post(url, body); },
    },
    session: {
      login: async (...args) => { calls.login.push(args); return true; }, logout: () => { calls.logout += 1; }, ...session,
    },
  });
  await ui.settle();
  const button = (label) => ui.find((node) => node.type === 'button' && [node.props.children].flat().join('') === label)[0];
  const type = (id, value) => { ui.find((node) => node.props.id === id)[0].props.onChange({ target: { id, value } }); ui.refresh(); };
  const submit = async () => { ui.find('form')[0].props.onSubmit({ preventDefault() {} }); ui.refresh(); await ui.settle(); };
  return Object.assign(ui, { sent, calls, notices, button, type, submit });
}

async function openPasswordForm(options) {
  const ui = await openScreen(PATH, options);
  await ui.press(ui.button('비밀번호 변경'));
  return Object.assign(ui, {
    fill(current, next, again = next) {
      ui.type('currentPassword', current); ui.type('newPassword', next); ui.type('confirmationPassword', again);
    },
  });
}

test('서버가 준 닉네임·이메일·일정 수를 보인다', async () => {
  const ui = await openScreen(PATH);
  assert.match(ui.text, /합성 닉네임/);
  assert.match(ui.text, /demo@example\.invalid/);
  assert.match(ui.text, /2 ?개/);
  assert.doesNotMatch(ui.text, /안녕 나는 여행자라네|카페 투어|힐링하기 좋은/); // 고정된 견본 값
});

test('정보를 불러오지 못하면 견본 대신 이유와 다시 시도를 보인다', async () => {
  let down = true;
  const ui = await openScreen(PATH, { get: (url) => {
    if (down) throw lostConnection();
    return url.endsWith('/me') ? ME : ROUTES;
  } });
  assert.match(ui.text, /불러오지 못했습니다/);
  down = false;
  await ui.press(ui.button('다시 시도'));
  assert.match(ui.text, /합성 닉네임/);
  assert.doesNotMatch(ui.text, /불러오지 못했습니다/);
});

test('비밀번호를 바꾸면 새 비밀번호로 이어서 로그인한다', async () => {
  const ui = await openPasswordForm();
  ui.fill('old-fixture', 'new-fixture');
  await ui.submit();
  assert.deepEqual(ui.sent, [['/sts/api/user/change-password',
    { currentPassword: 'old-fixture', newPassword: 'new-fixture', confirmationPassword: 'new-fixture' }]]);
  assert.deepEqual(ui.calls.login, [['demo@example.invalid', 'new-fixture']]); // 서버가 모든 로그인을 끝내므로 다시 받는다
  assert.match(ui.text, /비밀번호를 바꿨습니다/);
  assert.equal(ui.find('form').length, 0);
});

test('비밀번호는 바뀌었지만 이어서 로그인하지 못하면 바뀐 사실과 로그인 링크를 보인다', async () => {
  const ui = await openPasswordForm({ session: { login: async () => false } });
  ui.fill('old-fixture', 'new-fixture');
  await ui.submit();
  assert.match(ui.text, /비밀번호는 바뀌었습니다/);
  assert.ok(ui.find((node) => node.props.to?.startsWith('/login')).length);
});

for (const [name, next, again, message] of [
  ['8자 미만', '1234567', undefined, /8자 이상/],
  ['72바이트 초과', '가'.repeat(25), undefined, /너무 깁니다/],
  ['확인 값이 다름', 'new-fixture', 'new-fixturE', /서로 다릅니다/],
]) {
  test(`보내기 전에 새 비밀번호를 확인한다: ${name}`, async () => {
    const ui = await openPasswordForm();
    ui.fill('old-fixture', next, again);
    await ui.submit();
    assert.deepEqual(ui.sent, []);
    assert.match(ui.text, message);
  });
}

for (const [name, error, message] of [
  ['현재 비밀번호가 틀림', httpError(400, { code: 'ILLEGAL_STATE', message: 'Wrong password' }), /현재 비밀번호가 틀렸습니다/],
  ['서버 오류', httpError(500), /바꾸지 못했습니다/],
]) {
  test(`비밀번호 변경 실패를 화면 안에 한국어로 알리고 로그인은 그대로 둔다: ${name}`, async () => {
    const ui = await openPasswordForm({ post: () => { throw error; } });
    ui.fill('old-fixture', 'new-fixture');
    await ui.submit();
    assert.match(ui.text, message);
    assert.doesNotMatch(ui.text, /Wrong password/);
    assert.deepEqual(ui.calls, { login: [], logout: 0 });
  });
}

test('응답을 받지 못한 비밀번호 변경은 바뀌었을 수도 있다고 알린다', async () => {
  const ui = await openPasswordForm({ post: () => { throw lostConnection(); } });
  ui.fill('old-fixture', 'new-fixture');
  await ui.submit();
  assert.match(ui.text, /바뀌었을 수도 있/);
});

test('비밀번호 변경을 연달아 눌러도 한 번만 보낸다', async () => {
  const ui = await openPasswordForm();
  ui.fill('old-fixture', 'new-fixture');
  const form = ui.find('form')[0];
  form.props.onSubmit({ preventDefault() {} });
  form.props.onSubmit({ preventDefault() {} });
  await ui.settle();
  assert.equal(ui.sent.length, 1);
});

async function openLeaving(post) {
  const ui = await openScreen(PATH, { post });
  await ui.press(ui.button('회원 탈퇴'));
  ui.find((node) => node.props.type === 'checkbox')[0].props.onChange({ target: { checked: true } });
  ui.refresh();
  ui.type('leavePassword', 'fixture-pass');
  return ui;
}

test('탈퇴는 결과를 알리고 확인한 뒤에만 한 번 보내고 로그아웃한다', async () => {
  const ui = await openScreen(PATH, { post: () => ({ restorableUntil: '2027-01-02' }) });
  await ui.press(ui.button('회원 탈퇴'));
  assert.deepEqual(ui.sent, []);
  assert.match(ui.text, /3일 안에 로그인하면 복구/);
  assert.match(ui.text, /공유한 링크/);
  assert.match(ui.text, /3일이 지나면.*되돌릴 수 없/);
  const leave = ui.button('탈퇴하기');
  assert.equal(leave.props.disabled, true);
  ui.find((node) => node.props.type === 'checkbox')[0].props.onChange({ target: { checked: true } });
  ui.refresh();
  assert.equal(ui.button('탈퇴하기').props.disabled, true); // 비밀번호도 있어야 한다
  ui.type('leavePassword', 'fixture-pass');
  assert.equal(ui.button('탈퇴하기').props.disabled, false);
  const form = ui.find('form')[0];
  form.props.onSubmit({ preventDefault() {} });
  form.props.onSubmit({ preventDefault() {} });
  await ui.settle();
  assert.deepEqual(ui.sent, [['/sts/api/user/delete', { password: 'fixture-pass' }]]);
  assert.equal(ui.calls.logout, 1);
  assert.deepEqual(ui.notices, [['탈퇴했습니다. 1월 2일까지 로그인하면 계정을 복구할 수 있습니다.', 'success', { carry: true }]]);
});

test('탈퇴할 때 비밀번호가 틀리면 로그인을 유지하고 다시 넣게 한다', async () => {
  const ui = await openLeaving(() => { throw httpError(400, { code: 'WRONG_PASSWORD' }); });
  await ui.submit();
  assert.equal(ui.calls.logout, 0);
  assert.match(ui.text, /비밀번호가 틀렸습니다/);
  assert.equal(ui.button('탈퇴하기').props.disabled, false);
});

test('탈퇴하지 못하면 로그인을 유지하고 이유를 보인다', async () => {
  const ui = await openLeaving(() => { throw httpError(500); });
  await ui.submit();
  assert.equal(ui.calls.logout, 0);
  assert.match(ui.text, /탈퇴하지 못했습니다/);
});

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
  assert.doesNotMatch(ui.text, /FAQ|1:1 문의/);
});
