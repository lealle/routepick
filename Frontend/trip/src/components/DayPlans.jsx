import { canAddPlan } from '../lib/dayPlans.js';
import { durationText, leftText } from '../lib/dayTime';
import { planTime } from '../lib/planBuilder';
import { placeName, planNames, plansIn } from '../lib/planNames';
import { timeBetween } from '../lib/routeTimes';
import './DayPlans.css';

/** 하루를 채운 막대. 안마다 같은 축척(scale분)이라 길이를 견줄 수 있다. 빨간 선은 돌아갈 시각이다. */
const PlanBar = ({ time: { parts, totalMin, leftMin }, scale }) => {
  const width = (min) => ({ width: `${(min / scale) * 100}%` });
  return (
    <span className="rp-plan-bar" aria-hidden="true">
      {parts.map(({ kind, min }, i) => <i key={i} data-kind={kind} style={width(min)} />)}
      {leftMin > 0 && <i data-kind="rest" style={width(leftMin)} />}
      {leftMin !== null && <i data-kind="limit" style={{ left: `${((totalMin + leftMin) / scale) * 100}%` }} />}
    </span>
  );
};

/**
 * 하루의 안을 한 줄씩 견주는 목록과 안을 만드는 단추. 안이 하나면 단추만 보인다.
 * state와 count는 lib/planBuilder.js와 같다. onAdd, onBuild, onRemove가 없으면 바꿔 보기만 한다.
 */
const DayPlans = ({ day, state, count, busy, onSwitch, onAdd, onBuild, onRemove }) => {
  const number = day.slice(3);
  const plans = plansIn(state, day);
  const several = plans.length > 1;
  if (!several && !onAdd) return null;
  const chosen = state.dayInfo?.[day]?.plan ?? 'A';
  const names = planNames(state, day);
  const rows = plans.map(({ plan, places }) => ({ plan, places, time: places.length ? planTime(state, day, places, count, timeBetween) : null }));
  const scale = Math.max(1, ...rows.map(({ time }) => (time ? time.totalMin + Math.max(time.leftMin ?? 0, 0) : 0)));
  const leftOf = ({ leftMin, totalMin, guessed }) => (leftMin === null ? '모두 ' : '') + (guessed ? '약 ' : '') + (leftMin === null ? durationText(totalMin) : leftText(leftMin));
  return (
    <div className="day-plans">
      {several && (
        <div role="group" aria-label={`${number}일차에 고를 수 있는 플랜`}>
          {rows.map(({ plan, places, time }) => (
            <button key={plan} type="button" className="day-plan" aria-pressed={plan === chosen} disabled={busy}
              onClick={() => { if (plan !== chosen) onSwitch(day, plan); }}>
              <span className="rp-plan-name">{names[plan]}</span>
              {time && <strong className={time.leftMin < 0 ? 'rp-plan-left rp-over' : 'rp-plan-left'}>{leftOf(time)}</strong>}
              {time && <PlanBar time={time} scale={scale} />}
              <span className="rp-plan-stops">{places.map(placeName).join(' · ') || '담은 장소 없음'}</span>
              {time?.guessed > 0 && <span className="rp-plan-guess">이동 {time.guessed}구간 어림</span>}
              {!time && places.length > 0 && <span className="rp-plan-guess">위치를 모르는 장소가 있어 시간을 알 수 없음</span>}
            </button>
          ))}
        </div>
      )}
      {onAdd && (
        <div className="day-plan-edits">
          {onBuild && (
            <button type="button" className="day-plan-edit" title="필수와 선택 장소로 시간에 맞는 플랜을 짭니다" disabled={busy} onClick={() => onBuild(day)}>자동으로 플랜 짜기</button>
          )}
          {canAddPlan(state.dayInfo, day) && (
            <button type="button" className="day-plan-edit" title="지금 플랜을 복사해 새 플랜을 만듭니다" disabled={busy} onClick={() => onAdd(day)}>플랜 추가</button>
          )}
          {several && onRemove && (
            <button type="button" className="day-plan-edit" data-quiet disabled={busy} onClick={() => onRemove(day, chosen)}>이 플랜 지우기</button>
          )}
        </div>
      )}
    </div>
  );
};

export default DayPlans;
