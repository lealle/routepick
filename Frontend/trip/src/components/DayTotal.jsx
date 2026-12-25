import { clockText, durationText } from '../lib/dayTime';
import './DayTime.css';

/**
 * 하루의 시작 시각, 돌아갈 시각, 합계와 남는 시간. onChange({ startTime } 또는 { endTime })가 없으면 읽기 전용이다.
 * time은 lib/dayTime.js의 dayTime 결과다.
 */
const DayTotal = ({ time, day, startTime, endTime, onChange, busy }) => {
  if (!time.stops.length) return null;
  const isTransitous = [time.back, ...time.stops.map(({ leg }) => leg)].some((leg) => leg?.source === 'transitous');
  const { travelMin, stayMin, totalMin, missing, leftMin, finish } = time;
  const field = (key, label, value) => (
    <label>{label}<input type="time" aria-label={`${day}일차 ${label}`} value={value ?? ''} disabled={busy}
      onChange={(event) => onChange({ [key]: event.target.value || null })} /></label>
  );
  return (
    <div className="rp-day-total">
      {onChange ? <div className="rp-day-clock">{field('startTime', '시작 시각', startTime)}{field('endTime', '돌아갈 시각', endTime)}</div>
        : (startTime || endTime) && <p>{[startTime && `${startTime} 시작`, endTime && `${endTime}까지 돌아가기`].filter(Boolean).join(' · ')}</p>}
      <p>
        이동 {durationText(travelMin)} + 머무름 {durationText(stayMin)} = <strong>{durationText(totalMin)}</strong>
        {missing > 0 && <span className="rp-missing"> · 미입력 {missing}구간 제외</span>}
      </p>
      {(finish !== null || leftMin !== null) && (
        <p>
          {finish !== null && `${clockText(finish)}에 끝남`}{finish !== null && leftMin !== null && ' · '}
          {leftMin !== null && <strong className={leftMin < 0 ? 'rp-over' : undefined}>{durationText(Math.abs(leftMin))} {leftMin < 0 ? '초과' : '남음'}</strong>}
        </p>
      )}
      {isTransitous && (
        <p>전철 시간 <a href="https://transitous.org/sources/" target="_blank" rel="noopener noreferrer">Transitous</a>, <a
          href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap 기여자</a></p>
      )}
    </div>
  );
};

export default DayTotal;
