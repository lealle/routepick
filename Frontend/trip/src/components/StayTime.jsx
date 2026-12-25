import { useRef, useState } from 'react';
import { clockText, durationText, MAX_MINUTES } from '../lib/dayTime';
import './DayTime.css';

/**
 * 한 장소의 도착, 머무는 시간, 출발. 누르면 머무는 분을 직접 적는다. onChange가 없으면 읽기 전용이다.
 * stop은 lib/dayTime.js의 stops 하나이고, onChange는 분을 받는다. 비우면 null(기본값)이다.
 * showRest면 이곳부터 하루가 끝날 때까지의 시간도 보인다.
 */
const StayTime = ({ stop, showRest, onChange, busy }) => {
  const [draft, setDraft] = useState(null); // 고치는 동안 입력한 글자
  const toggle = useRef(null);
  const { stayMin, isUsual, arrive, leave, rest } = stop;
  const text = (
    <span>
      {arrive !== null && `${clockText(arrive)} 도착 · `}{durationText(stayMin)} 머무름
      {isUsual && <small> 기본값</small>}{leave !== null && ` · ${clockText(leave)} 출발`}
    </span>
  );
  const typed = isUsual ? '' : String(stayMin);
  const close = () => { setDraft(null); toggle.current?.focus(); };
  const save = (event) => {
    event.preventDefault();
    const min = draft === '' ? null : Number(draft);
    if (min !== null && !(Number.isInteger(min) && min >= 0 && min <= MAX_MINUTES)) return;
    if (draft !== typed) onChange(min);
    close();
  };
  return (
    <div className="rp-time" onClick={(event) => event.stopPropagation()}>
      {onChange ? (
        <button type="button" className="rp-stay-time" ref={toggle} disabled={busy} aria-expanded={draft !== null} title="머무는 시간 고치기"
          onClick={() => (draft !== null ? close() : setDraft(typed))}>{text}</button>
      ) : <p className="rp-stay-time">{text}</p>}
      {draft !== null && (
        <form className="rp-time-form" onSubmit={save} onKeyDown={(event) => { if (event.key === 'Escape') close(); }}>
          <label><input type="number" inputMode="numeric" min="0" max={MAX_MINUTES} step="1" autoFocus aria-label="머무는 시간(분)"
            placeholder={isUsual ? String(stayMin) : undefined} value={draft} onChange={(event) => setDraft(event.target.value)} />분</label>
          <button type="submit" disabled={busy}>확인</button>
        </form>
      )}
      {showRest && (
        <p className="rp-rest-time" role="status">여기부터 하루 끝까지 {durationText(rest.min)}{rest.missing > 0 && ` · 미입력 ${rest.missing}구간 제외`}</p>
      )}
    </div>
  );
};

export default StayTime;
