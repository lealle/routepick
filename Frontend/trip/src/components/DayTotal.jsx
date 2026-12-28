import { clockText, durationText, leftText } from '../lib/dayTime';
import './DayTime.css';

/**
 * 하루의 시작 시각, 돌아갈 시각, 합계와 남는 시간. onChange({ startTime } 또는 { endTime })가 없으면 읽기 전용이다.
 * time은 lib/dayTime.js의 dayTime 결과, problems는 영업시간과 맞지 않는 장소 수,
 * usualProblems는 그중 그 날짜의 시간을 몰라 평소 시간으로 본 장소 수다.
 * 이동 시간이 빈 구간이 있으면 남는 시간을 말하지 않고 그 구간에 쓸 수 있는 시간을 알린다.
 */
const DayTotal = ({ time, day, startTime, endTime, problems = 0, usualProblems = problems, onChange, busy }) => {
  if (!time.stops.length) return null;
  const { travelMin, stayMin, totalMin, missing, leftMin, finish } = time;
  const field = (key, label, value) => (
    <label>{label}<input type="time" aria-label={`${day}일차 ${label}`} value={value ?? ''} disabled={busy}
      onChange={(event) => onChange({ [key]: event.target.value || null })} /></label>
  );
  const isShort = leftMin < 0 || (leftMin === 0 && missing > 0); // 모르는 구간은 0분일 수 없다
  const getLeft = () => {
    if (leftMin === null) return `모두 ${durationText(totalMin)}`;
    if (!missing) return leftText(leftMin);
    if (!isShort) return '남는 시간 계산 전';
    return leftMin < 0 ? `최소 ${leftText(leftMin)}` : '이동할 시간 없음';
  };
  return (
    <div className="rp-day-total">
      {onChange ? <div className="rp-day-clock">{field('startTime', '시작 시각', startTime)}{field('endTime', '돌아갈 시각', endTime)}</div>
        : (startTime || endTime) && <p>{[startTime && `${startTime} 시작`, endTime && `${endTime}까지 돌아가기`].filter(Boolean).join(' · ')}</p>}
      <p className="rp-day-left">
        <strong className={isShort ? 'rp-over' : undefined}>{getLeft()}</strong>
        {finish !== null && <span>{clockText(finish)}에 끝남</span>}
        {missing > 0 && <span className="rp-missing">미입력 {missing}구간 제외</span>}
      </p>
      {leftMin > 0 && missing > 0 && <p>빈 구간을 합쳐 {durationText(leftMin)}이 넘으면 {endTime}까지 못 돌아가요.</p>}
      <p>{(travelMin > 0 || !missing) && `이동 ${durationText(travelMin)} · `}머무름 {durationText(stayMin)}</p>
      {problems > 0 && <p className="rp-hours-note">영업시간과 맞지 않는 곳 {problems}곳. {usualProblems === 0 ? '이날 영업시간 기준이에요.'
        : `${usualProblems < problems ? `${usualProblems}곳은 ` : ''}평소 시간 기준이라 연말과 공휴일은 다를 수 있어요.`}</p>}
    </div>
  );
};

export default DayTotal;
