import { useEffect, useRef, useState } from 'react';
import { clockText, durationText, MAX_MINUTES, usualStay } from '../lib/dayTime';
import { aiClient } from '../lib/aiClient';
import { isDemoPlace } from '../lib/demoPlaces';
import './DayTime.css';

// 직접 찍은 위치와 사용자가 붙인 이름은 외부에 보내지 않는다.
function stayRequest(place) {
  const name = place.name?.trim();
  if (place.isCustom || isDemoPlace(place) || !name || name.length > 100) return null;
  const types = [...new Set([...(place.types ?? []), place.type])]
    .filter(t => typeof t === 'string' && /^[a-z0-9_]{1,50}$/.test(t)).slice(0, 8);
  return { name, types };
}

function StayAdvice({ place, draft, pick, busy }) {
  const [answer, setAnswer] = useState(null);
  const request = useRef(null);
  const body = stayRequest(place);
  useEffect(() => () => request.current?.abort(), []);

  const recommend = async () => {
    if (request.current || !body) return;
    const controller = new AbortController();
    request.current = controller;
    setAnswer({ loading: true });
    const timeout = setTimeout(() => controller.abort(), 12000);
    let minutes;
    try {
      minutes = (await aiClient.stay(body, controller.signal))?.minutes;
    } catch {
      // 연결이 끊겨도 직접 입력과 유형별 시간 선택은 계속할 수 있다.
    } finally {
      clearTimeout(timeout);
      request.current = null;
    }
    const valid = Number.isInteger(minutes) && minutes >= 5 && minutes <= 480;
    setAnswer({ minutes: valid ? minutes : usualStay(place), ai: valid });
  };

  if (body && !answer) return <div className="rp-stay-advice">
    <button type="button" className="rp-stay-ask" disabled={busy} onClick={recommend}>AI로 시간 추천받기</button>
    <small>장소 이름과 종류만 Gemini에 보내요.</small>
  </div>;
  if (answer?.loading) return <p role="status">머무는 시간을 추정하고 있어요…</p>;
  const normal = answer?.minutes ?? usualStay(place);
  const short = Math.max(1, Math.min(normal - 1, Math.round(normal * 0.7 / 5) * 5));
  const long = Math.max(normal + 5, Math.round(normal * 1.5 / 5) * 5);
  return <div className="rp-stay-advice">
    <small role="status">{answer?.ai ? 'AI 예상 시간 기준' : body ? 'AI 추천이 어려워 유형별 기본값을 보여드려요.' : '유형별 기본 시간'}</small>
    <div>
      {[['짧게', short], ['보통', normal], ['여유롭게', long]].map(([label, minutes]) => (
        <button type="button" key={label} className="rp-stay-option" disabled={busy}
          aria-pressed={Number(draft) === minutes} onClick={() => pick(String(minutes))}>
          {label}<b>{durationText(minutes)}</b>
        </button>
      ))}
    </div>
  </div>;
}

/**
 * 한 장소에 머무는 시간과 출발 시각. 도착 시각은 목록이 왼쪽 칸에 따로 적는다. 누르면 머무는 분을 직접 적는다. onChange가 없으면 읽기 전용이다.
 * stop은 lib/dayTime.js의 stops 하나이고, onChange는 분을 받는다. 비우면 null(기본값)이다.
 * showRest면 이곳부터 하루가 끝날 때까지의 시간도 보인다.
 */
const StayTime = ({ stop, showRest, onChange, busy }) => {
  const [draft, setDraft] = useState(null); // 고치는 동안 입력한 글자
  const toggle = useRef(null);
  const { stayMin, isUsual, leave, rest } = stop;
  const text = (
    <span>
      {durationText(stayMin)} 머무름{isUsual && <small> 기본값</small>}{leave !== null && ` · ${clockText(leave)} 출발`}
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
        <StayAdvice key={stop.place.id} place={stop.place} busy={busy} draft={draft} pick={setDraft} />
      )}
      {draft !== null && (
        <form className="rp-time-form" onSubmit={save} onKeyDown={(event) => { if (event.key === 'Escape') close(); }}>
          <label><input type="number" inputMode="numeric" min="0" max={MAX_MINUTES} step="1" autoFocus aria-label="머무는 시간(분)"
            placeholder={isUsual ? String(stayMin) : undefined} value={draft} onChange={(event) => setDraft(event.target.value)} />분</label>
          <button type="submit" className="rp-time-save" disabled={busy}>확인</button>
        </form>
      )}
      {showRest && (
        <p className="rp-rest-time" role="status">여기부터 하루 끝까지 {durationText(rest.min)}{rest.missing > 0 && ` · 미입력 ${rest.missing}구간 제외`}</p>
      )}
    </div>
  );
};

export default StayTime;
