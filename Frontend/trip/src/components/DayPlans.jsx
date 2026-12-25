import { canAddPlan, plansOf } from '../lib/dayPlans.js';
import './DayPlans.css';

/** 하루의 안을 고르는 탭(1A, 1B, 1C). onAdd, onBuild, onRemove가 없으면 바꿔 보기만 한다. */
function DayPlans({ day, dayInfo, busy, onSwitch, onAdd, onBuild, onRemove }) {
  const number = day.slice(3);
  const plans = plansOf(dayInfo, day);
  const chosen = dayInfo?.[day]?.plan ?? 'A';
  const several = plans.length > 1;
  if (!several && !onAdd) return null;
  return (
    <div className="day-plans" role="group" aria-label={`${number}일차 안`}>
      {several && plans.map((plan) => (
        <button key={plan} type="button" className="day-plan" aria-pressed={plan === chosen} aria-label={`${number}일차 ${plan}안`}
          disabled={busy} onClick={() => { if (plan !== chosen) onSwitch(day, plan); }}>{number}{plan}</button>
      ))}
      {onAdd && canAddPlan(dayInfo, day) && (
        <button type="button" className="day-plan-edit" aria-label={`${number}일차 안 추가`} title="지금 안을 복사해 새 안을 만듭니다"
          disabled={busy} onClick={() => onAdd(day)}>안 추가</button>
      )}
      {onBuild && (
        <button type="button" className="day-plan-edit" aria-label={`${number}일차 안 만들기`} title="필수와 선택 장소로 시간에 맞는 안을 만듭니다"
          disabled={busy} onClick={() => onBuild(day)}>안 만들기</button>
      )}
      {onRemove && several && (
        <button type="button" className="day-plan-edit" disabled={busy} onClick={() => onRemove(day, chosen)}>{number}{chosen} 지우기</button>
      )}
    </div>
  );
}

export default DayPlans;
