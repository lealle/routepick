// 이용약관과 개인정보 처리방침: 가입 전에 읽을 수 있고, 화면 아래에서 언제나 열 수 있습니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read } from './editorHarness.js';
import { openScreen } from './screenHarness.js';

const nested = { LegalPage: 'pages/Legal/LegalPage.jsx', Footer: 'components/common/Footer.jsx' };
const routes = [...read('AppRouter.jsx').matchAll(/<Route path="([^"]+)"/g)].map(([, path]) => path);
const targets = (ui) => ui.nodes.map(({ props }) => props.to).filter(Boolean);

test('화면 아래에서 약관, 처리방침, 문의처로 갈 수 있다', async () => {
  const ui = await openScreen('components/common/Footer.jsx');
  assert.deepEqual(targets(ui), ['/terms', '/privacy']);
  assert.ok(targets(ui).every((path) => routes.includes(path)));
  assert.equal(ui.nodes.filter((node) => /^mailto:.+@.+/.test(node.props.href ?? '')).length, 1);
  assert.match(ui.text, /루트픽 운영팀/);
  assert.doesNotMatch(ui.text, /tjoeun/);
});

test('약관은 나이, 공개 범위, 정보의 정확성, 탈퇴, Google 약관을 알린다', async () => {
  const ui = await openScreen('pages/Legal/TermsPage.jsx', { nested });
  for (const text of [/만 14세 이상만 가입/, /영업시간[^.]*실제와 다를 수/, /링크를 아는 사람/, /3일 뒤까지[^.]*복구/, /서비스를 끝낼 때/, /하면 안 되는 일/]) assert.match(ui.text, text);
  assert.ok(ui.nodes.some((node) => node.props.href === 'https://maps.google.com/help/terms_maps/'));
});

test('처리방침은 모으는 정보, 보관 기간, Google로 가는 정보, 권리와 문의처를 알린다', async () => {
  const ui = await openScreen('pages/Legal/PrivacyPage.jsx', { nested });
  for (const text of [/이메일, 비밀번호/, /닉네임/, /일정, 리뷰, 좋아요/, /AI 설문 답변/, /약 7일/, /3일의 복구 기간/, /Google LLC\(미국\)/, /IP 주소/, /30일 안에/, /이용자의 권리/, /문의/]) assert.match(ui.text, text);
  assert.ok(ui.nodes.some((node) => node.props.href === 'https://policies.google.com/privacy'));
});
