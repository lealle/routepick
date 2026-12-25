import { useState } from 'react';
import { findLodging, lodgingsOf } from '../lib/lodging';
import './Lodging.css';

/**
 * 정보 창에서 이 장소를 숙소로 정하는 단추. 정한 숙소가 있으면 묵을 밤을 고르게 한다.
 * place는 아직 모르면 null이다. night는 날짜 목록에서 먼저 고른 밤이고 없으면 null이다.
 * onChange(night, place)를 부른다. 숙소에서 뺄 때는 place가 null이다.
 */
const LodgingAction = ({ place, dayInfo, calendar, night, busy, onChange }) => {
  const [choosing, setChoosing] = useState(false);
  const count = calendar.length;
  if (count < 2) return null;
  const disabled = !place || busy;
  const chosen = (place && findLodging(dayInfo, place, count)?.nights) ?? [];
  if (night) {
    return <button type="button" disabled={disabled} onClick={() => onChange(night, place)}>{night}일차 밤 숙소로 정하기</button>;
  }
  if (count === 2 || !lodgingsOf(dayInfo, count).length) {
    return (
      <button type="button" disabled={disabled} onClick={() => onChange(1, chosen.length ? null : place)}>
        {chosen.length ? '숙소에서 빼기' : '숙소로 정하기'}
      </button>
    );
  }
  return (
    <>
      <button type="button" disabled={disabled} aria-expanded={choosing} onClick={() => setChoosing((open) => !open)}>
        {chosen.length ? '묵는 밤 바꾸기' : '숙소로 정하기'}
      </button>
      {choosing && (
        <div className="rp-nights" role="group" aria-label="이 숙소에서 묵는 밤">
          {calendar.slice(0, -1).map((date, i) => {
            const on = chosen.includes(i + 1);
            return (
              <button type="button" key={i} aria-pressed={on} disabled={disabled} title={date?.label}
                onClick={() => onChange(i + 1, on ? null : place)}>{on && '✓ '}{i + 1}일차 밤</button>
            );
          })}
        </div>
      )}
    </>
  );
};

export default LodgingAction;
