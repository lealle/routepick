import { emptyDayInfo } from '../lib/dayInfo';
import { durationText } from '../lib/dayTime';
import { planTime } from '../lib/planBuilder';
import { timeBetween } from '../lib/routeTimes';
import './DayPlans.css';

function resultOf({ totalMin, leftMin, guessed }) {
  const about = guessed ? '약 ' : '';
  const text = leftMin === null ? `모두 ${about}${durationText(totalMin)}` : `${about}${durationText(Math.abs(leftMin))} ${leftMin < 0 ? '초과' : '남음'}`;
  return <><strong className={leftMin < 0 ? 'rp-over' : undefined}>{text}</strong>{guessed > 0 && ` · ${guessed}구간 어림`}</>;
}

/** 안이 여럿인 날에 안마다 장소 수와 남는 시간을 한 줄씩 보인다. 모르는 구간은 어림해 더한다. state와 count는 lib/planBuilder.js와 같다. */
const PlanTimes = ({ day, state, count }) => {
  const { plan: chosen, otherPlans } = { ...emptyDayInfo(), ...state.dayInfo?.[day] };
  if (!otherPlans.length) return null;
  const plans = [{ plan: chosen, places: state.itinerary[day] ?? [] }, ...otherPlans].sort((a, b) => (a.plan < b.plan ? -1 : 1));
  return (
    <ul className="rp-plan-times" aria-label={`${day.slice(3)}일차 안마다 걸리는 시간`}>
      {plans.map(({ plan, places }) => {
        const time = planTime(state, day, places, count, timeBetween);
        const optional = places.filter((place) => place.optional === true).length;
        return (
          <li key={plan} className="rp-plan-time" aria-current={plan === chosen || undefined}>
            {day.slice(3)}{plan} {places.length}곳{optional > 0 && `(선택 ${optional}곳)`}
            {places.length > 0 && <> · {time ? resultOf(time) : '위치를 모르는 장소가 있어 시간을 알 수 없음'}</>}
          </li>
        );
      })}
    </ul>
  );
};

export default PlanTimes;
