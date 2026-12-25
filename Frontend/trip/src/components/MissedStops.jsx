import { durationText, leftText } from '../lib/dayTime';
import { placeKey } from '../lib/needs';
import { missedStops, planTime } from '../lib/planBuilder';
import { timeBetween } from '../lib/routeTimes';
import './MissedStops.css';

/**
 * 지금 안에서 빠진 선택 장소와 들르면 늘어나는 시간. 누르면 넣는다. state와 count는 lib/planBuilder.js와 같다.
 * onInsert(day, place)와 onForget(day, place)이 없으면 읽기 전용이다.
 */
const MissedStops = ({ day, state, count, busy, onInsert, onForget }) => {
  const stops = missedStops(state, day, count, timeBetween);
  if (!stops.length) return null;
  const now = planTime(state, day, state.itinerary[day] ?? [], count, timeBetween);
  const about = (guessed) => (guessed ? '약 ' : '');
  return (
    <section className="rp-missed-stops" aria-label={`${day.slice(3)}일차에 더 들를 수 있는 곳`}>
      <h4>{now?.leftMin > 0 && !now.guessed ? `남는 ${durationText(now.leftMin)}에 들를 수 있는 곳` : '더 들를 수 있는 곳'}</h4>
      <ul>
        {stops.map(({ place, addMin, leftMin, guessed, isKept }) => {
          const name = place.name?.trim() || place.placeName || '이름 정보 없음';
          const isOver = leftMin !== null && leftMin < 0;
          const cost = addMin === null ? null : `${about(guessed)}+${durationText(addMin)}`;
          const fit = addMin === null ? '위치를 몰라 시간을 알 수 없음' : leftMin !== null && `들르면 ${about(guessed)}${leftText(leftMin)}`;
          const text = (
            <>
              <span><strong>{name}</strong>{fit && <small className={isOver ? 'rp-over' : undefined}>{fit}</small>}</span>
              {cost && <em>{cost}</em>}
            </>
          );
          return (
            <li key={placeKey(place)} className="rp-missed">
              {onInsert ? (
                <button type="button" className="rp-missed-add" disabled={busy} title="가장 덜 늘어나는 자리에 넣기"
                  aria-label={`${name} 넣기, ${[cost, fit].filter(Boolean).join(', ')}`} onClick={() => onInsert(day, place)}>{text}<b aria-hidden="true">넣기</b></button>
              ) : <p className="rp-missed-add">{text}</p>}
              {onForget && isKept && (
                <button type="button" className="rp-missed-remove" disabled={busy} title="목록에서 지우기"
                  aria-label={`${name} 목록에서 지우기`} onClick={() => onForget(day, place)}>×</button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
};

export default MissedStops;
