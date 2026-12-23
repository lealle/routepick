// 장소 검색이 실패한 AI 작업은 빈 일정이 아니라 실패로 알리고, 설문 답을 남겨 다시 시도할 수 있어야 합니다.
// 실제 설문 화면과 aiClient를 돌리고 서버 응답만 가짜입니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { openScreen } from './screenHarness.js';

const ANSWERS = {
  survey_step_1_completed: 'true',
  survey_destination: JSON.stringify(['부산']),
  survey_schedule: JSON.stringify({ startDate: '2026-12-01', endDate: '2026-12-02', diffDays: 1 }),
};

/** 설문 마지막 화면을 엽니다. jobs는 작업 등록과 조회에 차례로 돌려줄 응답입니다. */
async function openSurvey(jobs) {
  const store = new Map(Object.entries({ ...ANSWERS, access_token: 'fixture', refresh_token: 'fixture-refresh' }));
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, String(value)), removeItem: (key) => store.delete(key),
  } });
  const sent = [];
  globalThis.fetch = async (url, { method }) => { sent.push(`${method} ${url}`); return Response.json(jobs.shift()); };
  const ui = await openScreen('pages/survey/SurveyFourPage.jsx', {
    localStorage: globalThis.localStorage, nested: { useSurveyGuard: 'pages/survey/useSurveyGuard.jsx' },
  });
  const finish = async () => {
    ui.find('survey4-next-btn')[0].props.onClick();
    for (let i = 0; i < 40 && jobs.length; i++) await wait(50);
    await ui.settle();
  };
  return { ui, store, sent, finish };
}

const pending = { jobId: 'job-1', status: 'PENDING', pollAfterMs: 500 };

test('장소 검색 실패는 한 번 알리고 설문 답을 남긴 채 화면에 머문다', async () => {
  const { ui, store, sent, finish } = await openSurvey([pending,
    { jobId: 'job-1', status: 'FAILED', error: { code: 'AI_SERVER_ERROR', message: 'AI 서버가 일정을 만들지 못했습니다.' } }]);
  await finish();
  assert.deepEqual(sent, ['POST /sts/api/ai/generations', 'GET /sts/api/ai/generations/job-1']);
  assert.deepEqual(ui.log.alerts, ['일정 생성 중 오류가 발생했습니다. 다시 시도해주세요.']);
  assert.deepEqual(ui.log.navigate, []);
  for (const [key, value] of Object.entries(ANSWERS)) assert.equal(store.get(key), value);
  assert.equal(ui.find('survey4-next-btn')[0].props.disabled, false);
});

test('완료한 작업은 결과를 들고 편집 화면으로 간다', async () => {
  const result = { optimized_places: [[{ id: 'p1', name: '장소 1' }], []] };
  const { ui, finish } = await openSurvey([pending, { jobId: 'job-1', status: 'DONE', result }]);
  await finish();
  assert.deepEqual(ui.log.alerts, []);
  assert.deepEqual(ui.log.navigate, ['/map']);
  assert.deepEqual(ui.log.navigateOptions[0].state.aiResult, result);
});
