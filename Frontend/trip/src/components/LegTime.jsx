import { useRef, useState } from 'react';
import { durationText, MAX_MINUTES, MODE_NAMES } from '../lib/dayTime';
import { isDemoMode } from '../lib/demoPlaces';
import { googlePlaceIdOf } from '../lib/itinerary';
import MapLink from './MapLink';
import './DayTime.css';

const API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
const DEMO = isDemoMode(import.meta.env);
const MAP_MODES = { WALK: 'walking', CAR: 'driving' };

const mapUrl = ({ from, to }, mode) => {
  const spot = (place) => (googlePlaceIdOf(place) ? `place_id:${googlePlaceIdOf(place)}` : `${place.lat},${place.lng}`);
  const url = new URL('https://www.google.com/maps/embed/v1/directions');
  Object.entries({ key: API_KEY, origin: spot(from), destination: spot(to), mode: MAP_MODES[mode] ?? 'transit' })
    .forEach(([name, value]) => url.searchParams.set(name, value));
  return url.href;
};

/**
 * 두 곳 사이의 이동 시간 한 줄. 누르면 수단과 분을 직접 적는다. onChange가 없으면 읽기 전용이다.
 * leg는 lib/dayTime.js의 구간이고, onChange는 저장할 이동 값 { mode, min, source }를 받는다.
 * link는 읽기 전용일 때 옆에 두는 길찾기 주소다.
 */
const LegTime = ({ leg, onChange, busy, link }) => {
  const [draft, setDraft] = useState(null); // 고치는 동안의 { mode, min }. min은 입력한 글자다
  const [showMap, setShowMap] = useState(false);
  const toggle = useRef(null);
  if (!leg) return null;
  const known = leg.min !== null;
  // Google의 대중교통 시간에는 버스도 섞여 있다
  const name = leg.source === 'auto' && leg.mode === 'TRANSIT' ? '대중교통' : MODE_NAMES[leg.mode];
  const text = (
    <>
      <span>{name}{known && ` ${durationText(leg.min)}`}</span>
      {leg.source === 'auto' && <small>자동</small>}
      {!known && <small data-missing>{onChange ? '시간 적기' : '시간 미입력'}</small>}
    </>
  );
  if (!onChange) return (
    <div className="rp-time rp-leg rp-time-row">
      <p className="rp-leg-time">{text}</p>
      <MapLink href={link} label={`${leg.from.name || '출발'}에서 ${leg.to.name || '도착'}까지 길찾기`}>길찾기</MapLink>
    </div>
  );

  // 자동으로 받은 시간은 칸에 채우지 않는다. 그대로 저장하면 Google에서 받은 값이 직접 적은 값으로 남는다.
  const typed = leg.source === 'manual' ? String(leg.min) : '';
  const close = () => { setDraft(null); setShowMap(false); toggle.current?.focus(); };
  const save = (event) => {
    event.preventDefault();
    const min = draft.min === '' ? null : Number(draft.min);
    if (min !== null && !(Number.isInteger(min) && min >= 0 && min <= MAX_MINUTES)) return;
    if (draft.mode !== leg.mode || draft.min !== typed) onChange({ mode: draft.mode, min, source: min === null ? null : 'manual' });
    close();
  };
  return (
    <div className="rp-time rp-leg" onClick={(event) => event.stopPropagation()}>
      <button type="button" className="rp-leg-time" ref={toggle} disabled={busy} aria-expanded={draft !== null} title="이동 시간 고치기"
        onClick={() => (draft ? close() : setDraft({ mode: leg.mode, min: typed }))}>{text}</button>
      {draft && (
        <form className="rp-time-form" onSubmit={save} onKeyDown={(event) => { if (event.key === 'Escape') close(); }}>
          <fieldset className="rp-modes" aria-label="이동 수단">
            {Object.entries(MODE_NAMES).map(([mode, label]) => (
              <label key={mode}><input type="radio" name={`mode-${leg.from.id}-${leg.to.id}`} value={mode} checked={draft.mode === mode}
                onChange={() => setDraft({ ...draft, mode })} />{label}</label>
            ))}
          </fieldset>
          <label><input type="number" inputMode="numeric" min="0" max={MAX_MINUTES} step="1" autoFocus aria-label="이동 시간(분)"
            value={draft.min} onChange={(event) => setDraft({ ...draft, min: event.target.value })} />분</label>
          <button type="submit" className="rp-time-save" disabled={busy}>확인</button>
          {!DEMO && API_KEY && (
            <button type="button" aria-expanded={showMap} onClick={() => setShowMap((open) => !open)}>{showMap ? '지도 닫기' : '지도에서 보기'}</button>
          )}
          {showMap && (
            <iframe title={`${leg.from.name || '출발'}에서 ${leg.to.name || '도착'}까지 Google 지도 경로`} src={mapUrl(leg, draft.mode)}
              referrerPolicy="strict-origin-when-cross-origin" allowFullScreen />
          )}
        </form>
      )}
    </div>
  );
};

export default LegTime;
