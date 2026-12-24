// 가입 직후: 알림창 없이 홈으로 가고, 홈은 가입한 사람에게만 환영 문구를 한 번 보여 줍니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openScreen } from './screenHarness.js';

const SIGNUP = 'pages/SignUp/SignupComponent.jsx';
const HOME = 'pages/Intro/IntroCommponent.jsx';
const issued = { access_token: 'fixture', refresh_token: 'fixture-refresh', user_id: 17 };

/** 가입 화면을 채워 엽니다. respond는 가입 요청에 답하고, sent는 보낸 요청 수입니다. */
async function openSignup(respond, search = '', agree = ['over14', 'termsAgreed']) {
  const sent = [];
  const bodies = [];
  globalThis.fetch = async (url, { body }) => { sent.push(url); bodies.push(JSON.parse(body)); return respond(); };
  const ui = await openScreen(SIGNUP, {
    window: { location: { pathname: '/signup', search } }, session: { startSession: (data) => Boolean(data.access_token) },
  });
  const values = { email: 'demo@example.invalid', nickname: '여행자', password: 'fixture-pass', confirmPassword: 'fixture-pass' };
  for (const [id, value] of Object.entries(values)) {
    ui.nodes.find((node) => node.props.id === id).props.onChange({ target: { id, value } });
    ui.refresh();
  }
  for (const id of agree) {
    ui.nodes.find((node) => node.props.id === id).props.onChange({ target: { id, type: 'checkbox', checked: true } });
    ui.refresh();
  }
  const submit = () => { ui.find('form')[0].props.onSubmit({ preventDefault() {} }); ui.refresh(); };
  const button = () => ui.nodes.find((node) => node.props.type === 'submit');
  return { ui, sent, bodies, submit, button };
}

test('가입에 성공하면 알림창 없이 닉네임을 들고 홈으로 간다', async () => {
  const { ui, submit } = await openSignup(() => Response.json(issued));
  submit();
  await ui.settle();
  assert.deepEqual(ui.log.alerts, []);
  assert.deepEqual(ui.log.navigate, ['/']);
  assert.deepEqual(ui.log.navigateOptions, [{ replace: true, state: { welcome: '여행자' } }]);
});

test('로그인이 필요한 화면에서 온 가입은 그 화면으로 돌아간다', async () => {
  const { ui, submit } = await openSignup(() => Response.json(issued), '?next=%2Fsurvey%2FSurveyFirstPage');
  submit();
  await ui.settle();
  assert.deepEqual(ui.log.navigate, ['/survey/SurveyFirstPage']);
  assert.match(ui.log.alerts.join(), /환영해요/); // 환영 문구가 있는 홈을 거치지 않으므로 알림으로 알린다
});

test('자동 로그인에 실패하면 돌아갈 화면을 들고 로그인으로 간다', async () => {
  const { ui, submit } = await openSignup(() => Response.json({}), '?next=%2Fmytravel');
  submit();
  await ui.settle();
  assert.deepEqual(ui.log.navigate, ['/login?next=%2Fmytravel']);
});

test('필수로 받는 항목은 모두 서버로 보내고, 쓰지 않는 생년월일과 성별은 받지 않는다', async () => {
  const { ui, bodies, submit } = await openSignup(() => Response.json(issued));
  const required = ui.nodes.filter((node) => node.props.required).map((node) => node.props.id);
  assert.deepEqual(required, ['email', 'nickname', 'password', 'confirmPassword', 'over14', 'termsAgreed']);
  assert.doesNotMatch(ui.text, /생년월일|성별/);
  submit();
  await ui.settle();
  assert.deepEqual(bodies, [{ email: 'demo@example.invalid', password: 'fixture-pass', nickname: '여행자', over14: true, termsAgreed: true }]);
});

test('나이와 약관을 모두 확인하기 전에는 가입 요청을 보내지 않고, 약관은 새 탭으로 연다', async () => {
  for (const agree of [[], ['over14'], ['termsAgreed']]) {
    const { ui, sent, submit } = await openSignup(() => Response.json(issued), '', agree);
    submit();
    await ui.settle();
    assert.deepEqual(sent, [], agree.join());
  }
  const { ui } = await openSignup(() => Response.json(issued), '', []);
  assert.match(ui.text, /만 14세 이상입니다/);
  const links = ui.nodes.filter((node) => ['/terms', '/privacy'].includes(node.props.to));
  assert.deepEqual(links.map((node) => [node.props.to, node.props.target]), [['/terms', '_blank'], ['/privacy', '_blank']]);
});

test('가입 버튼을 연달아 눌러도 요청은 한 번이고, 실패하면 다시 누를 수 있다', async () => {
  let answer;
  const { ui, sent, submit, button } = await openSignup(() => new Promise((resolve) => { answer = resolve; }));
  const form = ui.find('form')[0]; // 화면이 다시 그려지기 전의 두 번째 누름까지 막아야 한다
  form.props.onSubmit({ preventDefault() {} });
  form.props.onSubmit({ preventDefault() {} });
  ui.refresh();
  submit();
  assert.equal(sent.length, 1);
  assert.equal(button().props.disabled, true);
  answer(Response.json({ message: '이미 사용 중인 이메일입니다.' }, { status: 409 }));
  await ui.settle();
  assert.deepEqual(ui.log.alerts, ['회원가입 실패: 이미 사용 중인 이메일입니다.']);
  assert.equal(button().props.disabled, false);
  submit();
  assert.equal(sent.length, 2);
});

test('가입하고 온 홈은 환영 문구를 보여 주고 새로고침하면 남지 않게 기록을 비운다', async () => {
  const ui = await openScreen(HOME, { state: { welcome: '여행자' } });
  await ui.settle();
  const banner = ui.nodes.find((node) => node.props.role === 'status');
  assert.ok(banner, '환영 문구가 없습니다');
  assert.match(ui.text, /여행자\s*님, 환영해요/);
  assert.deepEqual(ui.log.navigate, ['/']);
  assert.deepEqual(ui.log.navigateOptions, [{ replace: true, state: null }]);
  await ui.press(ui.nodes.find((node) => node.props['aria-label'] === '환영 문구 닫기'));
  assert.doesNotMatch(ui.text, /환영해요/);
});

test('그냥 연 홈과 로그인해서 온 홈에는 환영 문구가 없다', async () => {
  for (const state of [null, {}, { welcome: '' }]) {
    const ui = await openScreen(HOME, { state });
    await ui.settle();
    assert.doesNotMatch(ui.text, /환영해요/);
    assert.deepEqual(ui.log.navigate, []);
  }
});
