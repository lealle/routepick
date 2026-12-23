// 설문 지역: 국내외 여행지를 나눠 보여 주고, 고른 이름을 그대로 다음 단계에 넘깁니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openScreen } from './screenHarness.js';

test('국내와 해외 여행지를 나눠 보여 주고 두 곳까지 골라 저장한다', async () => {
  const stored = new Map([['survey_step_1_completed', 'true']]);
  const ui = await openScreen('pages/survey/SurveyTwoPage.jsx', {
    modules: { useSurveyGuard: { default: () => false } },
    localStorage: { getItem: (key) => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, value) },
  });
  const groups = ui.nodes.filter((node) => node.props.role === 'group').map((node) => node.props['aria-label']);
  assert.deepEqual(groups, ['국내 여행지', '해외 여행지']);
  const tag = (name) => ui.find('survey4-tag').find((node) => node.props.children === name);
  for (const name of ['서울', '부산', '제주', '강릉', '경주', '여수', '전주', '오사카', '도쿄', '후쿠오카', '다낭', '방콕']) assert.ok(tag(name), name);
  await ui.press(tag('강릉'));
  await ui.press(tag('다낭'));
  await ui.press(tag('도쿄'));
  assert.equal(ui.log.alerts.length, 1);
  assert.deepEqual(['강릉', '다낭', '도쿄'].map((name) => tag(name).props['aria-pressed']), [true, true, false]);
  await ui.press(ui.nodes.find((node) => node.props.to === '/survey/SurveyThreePage'));
  assert.deepEqual(JSON.parse(stored.get('survey_destination')), ['강릉', '다낭']);
});
