// 로그인: 거절과 서버·연결 장애를 나눠 알리고, 요청은 한 번만 보내며, 성공하면 알림창 없이 홈으로 갑니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, read } from './editorHarness.js';
import { httpError, lostConnection, openScreen } from './screenHarness.js';

const issued = { access_token: 'fixture', refresh_token: 'fixture-refresh', user_id: 7 };
const REJECTED = /이메일 또는 비밀번호가 틀렸습니다/;
const UNAVAILABLE = /서버에 연결하지 못했거나/;
const TOO_MANY = /여러 번 틀렸/;

/** 로그인 화면을 채워 엽니다. 로그인 함수는 AuthContext.jsx의 실제 코드이고, respond가 서버 대신 답합니다. */
async function openLogin(respond) {
  const sent = [];
  const stored = [];
  const auth = read('pages/Login/AuthContext.jsx');
  const session = evaluate({
    api: { post: async (url, body) => { sent.push([url, body]); return { data: await respond(url) }; } },
    localStorage: { setItem: (key) => stored.push(key) }, countLogin: () => stored.push('login'), setUser() {}, setIsLoggedIn() {},
  }, `${auth.slice(auth.indexOf('const login ='), auth.indexOf('const logout ='))}\nreturn { login, restore };`);
  const ui = await openScreen('pages/Login/LoginPage.jsx', {
    session, nested: { LoginComponent: 'pages/Login/LoginComponent.jsx' },
  });
  for (const [id, value] of [['email', 'demo@example.invalid'], ['password', 'fixture-pass']]) {
    ui.nodes.find((node) => node.props.id === id).props.onChange({ target: { id, value } });
    ui.refresh();
  }
  const submit = () => { ui.find('form')[0].props.onSubmit({ preventDefault() {} }); ui.refresh(); };
  const button = () => ui.nodes.find((node) => node.props.type === 'submit');
  const notice = () => ui.find((node) => node.props.role === 'alert').length;
  return { ui, sent, stored, submit, button, notice };
}

test('로그인에 성공하면 알림창 없이 홈으로 간다', async () => {
  const { ui, sent, stored, submit, notice } = await openLogin(() => issued);
  submit();
  await ui.settle();
  assert.deepEqual(stored, ['login', 'user', 'refresh_token', 'access_token'], '다른 탭이 새 로그인을 알기 전에 로그인 횟수부터 늘린다');
  assert.deepEqual(sent, [['/sts/api/v1/auth/authenticate', { email: 'demo@example.invalid', password: 'fixture-pass' }]]);
  assert.deepEqual(ui.log.alerts, []);
  assert.deepEqual(ui.log.navigate, ['/']);
  assert.equal(notice(), 0);
});

for (const [name, respond, message, other] of [
  // 서버는 틀린 이메일·비밀번호를 400으로 거절한다(ErrorResponseHttpTest).
  ['거절(400)', () => { throw httpError(400); }, REJECTED, UNAVAILABLE],
  ['거절(401)', () => { throw httpError(401, ''); }, REJECTED, UNAVAILABLE],
  ['여러 번 틀려 잠시 막힘(429)', () => { throw httpError(429); }, TOO_MANY, UNAVAILABLE],
  ['서버 오류(500)', () => { throw httpError(500); }, UNAVAILABLE, REJECTED],
  ['프록시가 서버에 연결하지 못함(502)', () => { throw httpError(502, ''); }, UNAVAILABLE, REJECTED],
  ['동시 저장 충돌(409)', () => { throw httpError(409); }, UNAVAILABLE, REJECTED],
  ['연결 끊김', () => { throw lostConnection(); }, UNAVAILABLE, REJECTED],
  ['인증 정보가 없는 응답', () => '<!doctype html>', UNAVAILABLE, REJECTED],
]) {
  test(`로그인 실패 이유를 화면 안에 알린다: ${name}`, async () => {
    const { ui, submit, notice } = await openLogin(respond);
    submit();
    await ui.settle();
    assert.equal(notice(), 1);
    assert.match(ui.text, message);
    assert.doesNotMatch(ui.text, other);
    assert.deepEqual(ui.log.alerts, []);
    assert.deepEqual(ui.log.navigate, []);
  });
}

test('로그인을 연달아 눌러도 요청은 한 번이고, 실패하면 다시 누를 수 있다', async () => {
  let answer;
  const { ui, sent, submit, button, notice } = await openLogin(() => new Promise((resolve, reject) => { answer = { resolve, reject }; }));
  const form = ui.find('form')[0]; // 화면이 다시 그려지기 전의 두 번째 누름까지 막아야 한다
  form.props.onSubmit({ preventDefault() {} });
  form.props.onSubmit({ preventDefault() {} });
  ui.refresh();
  assert.equal(sent.length, 1);
  assert.equal(button().props.disabled, true);
  answer.reject(httpError(400));
  await ui.settle();
  assert.equal(button().props.disabled, false);
  assert.equal(notice(), 1);
  submit();
  assert.equal(sent.length, 2);
  assert.equal(notice(), 0); // 다시 보내는 동안 지난 안내를 지운다
  answer.resolve(issued);
  await ui.settle();
  assert.deepEqual(ui.log.navigate, ['/']);
});

test('비밀번호 보기는 이름이 있는 단추이고 로그인을 보내지 않는다', async () => {
  const { ui, sent } = await openLogin(() => issued);
  const toggle = () => ui.find('password-toggle')[0];
  const type = () => ui.nodes.find((node) => node.props.id === 'password').props.type;
  assert.deepEqual([toggle().type, toggle().props.type, toggle().props['aria-label'], type()], ['button', 'button', '비밀번호 보기', 'password']);
  await ui.press(toggle());
  assert.deepEqual([toggle().props['aria-label'], type()], ['비밀번호 숨기기', 'text']);
  assert.deepEqual(sent, []);
});

test('아직 만들지 않은 비밀번호 찾기와 SNS 로그인은 보이지 않는다', async () => {
  const { ui } = await openLogin(() => issued);
  assert.doesNotMatch(ui.text, /비밀번호 찾기|SNS/);
  assert.deepEqual(ui.nodes.filter(({ props }) => /네이버|카카오|구글/.test(props.alt ?? '')), []);
});

// ---- 탈퇴한 계정 ----

const WITHDRAWN = { code: 'ACCOUNT_WITHDRAWN', message: '탈퇴한 계정입니다. 1월 2일까지 복구할 수 있습니다.' };
const RESTORE = '계정 복구하기';
const restoreButton = (ui) => ui.find((node) => node.type === 'button' && node.props.children === RESTORE)[0];

test('탈퇴한 계정이면 기한을 알리고, 누를 때만 복구해 로그인한다', async () => {
  const { ui, sent, submit } = await openLogin((url) => {
    if (url.endsWith('/restore')) return issued;
    throw httpError(400, WITHDRAWN);
  });
  assert.equal(restoreButton(ui), undefined);
  submit();
  await ui.settle();
  assert.match(ui.text, /1월 2일까지 복구/);
  assert.doesNotMatch(ui.text, REJECTED);
  assert.equal(sent.length, 1);
  await ui.press(restoreButton(ui));
  assert.deepEqual(sent[1], ['/sts/api/v1/auth/restore', { email: 'demo@example.invalid', password: 'fixture-pass' }]);
  assert.deepEqual(ui.log.navigate, ['/']);
});

test('복구하지 못하면 이유를 알리고 로그인 화면에 남는다', async () => {
  const { ui, submit } = await openLogin((url) => { throw url.endsWith('/restore') ? httpError(500) : httpError(400, WITHDRAWN); });
  submit();
  await ui.settle();
  await ui.press(restoreButton(ui));
  assert.match(ui.text, /복구하지 못했습니다/);
  assert.ok(restoreButton(ui));
  assert.deepEqual(ui.log.navigate, []);
});
