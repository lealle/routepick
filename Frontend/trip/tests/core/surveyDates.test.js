// 설문의 날짜 선택: 고르지 않아도 뒤로 갈 수 있고, 받지 않은 기간은 달력에도 남지 않습니다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import moment from 'moment';
import { openScreen } from './screenHarness.js';

const link = (ui, label) => ui.find((node) => node.type === 'a' && String(node.props.children).trim() === label)[0];
const click = (node) => { let stopped = false; node.props.onClick?.({ preventDefault() { stopped = true; } }); return stopped; };

test('날짜를 고르지 않아도 뒤로 갈 수 있고, 다음으로는 갈 수 없다', async () => {
  const ui = await openScreen('pages/survey/SurveyThreePage.jsx', {
    modules: { useSurveyGuard: { default: () => false }, Header: { default: 'header' }, Footer: { default: 'footer' } },
  });
  assert.equal(click(link(ui, '뒤로가기')), false);
  assert.deepEqual(ui.log.alerts, []);
  assert.equal(click(link(ui, '다음으로')), true);
  assert.equal(ui.log.alerts.length, 1);
});

const openCalendar = async () => {
  const chosen = [];
  const ui = await openScreen('pages/survey/OwnCalendar.jsx', {
    props: { onDateSelectComplete: (data) => chosen.push(data) },
    modules: { moment: { default: moment }, CalendarStyle: { StyledCalendarWrapper: 'div', StyledCalendar: 'days', StyledDot: 'i' } },
  });
  const days = () => ui.find('days')[0].props;
  const choose = (from, to) => { days().onChange([new Date(2026, 11, from), new Date(2026, 11, to, 23, 59)]); ui.refresh(); };
  return { ui, chosen, days, choose };
};

test('달력은 아무 날짜도 고르지 않은 채 열린다', async () => {
  const { chosen, days } = await openCalendar();
  assert.equal(days().value, null);
  assert.deepEqual(chosen, []);
});

test('5일까지 고를 수 있고, 더 길면 알리고 선택을 비운다', async () => {
  const { ui, chosen, days, choose } = await openCalendar();
  choose(1, 5);
  assert.deepEqual([chosen.at(-1).startDate, chosen.at(-1).endDate, chosen.at(-1).diffDays], ['2026-12-01', '2026-12-05', 4]);
  assert.equal(days().value.length, 2);
  choose(1, 6);
  assert.equal(chosen.at(-1), false);
  assert.equal(days().value, null);
  assert.match(ui.log.alerts.join(), /최대 5일/);
});
