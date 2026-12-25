import { useEffect, useRef, useState } from 'react';
import { durationText, MAX_MINUTES, MODE_NAMES } from '../lib/dayTime';
import { isDemoMode } from '../lib/demoPlaces';
import { googlePlaceIdOf } from '../lib/itinerary';
import { hasPosition } from '../lib/placeDetails';
import { findTransit, isTransitOn } from '../lib/transit';
import api from '../pages/Login/axiosConfig';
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
 * departAt은 전철 시간을 조회할 출발 시각('2026-12-28T09:30')이다. 없으면 조회하지 않는다.
 */
const LegTime = ({ leg, onChange, departAt, busy }) => {
  const [draft, setDraft] = useState(null); // 고치는 동안의 { mode, min }. min은 입력한 글자다
  const [showMap, setShowMap] = useState(false);
  const [canFind, setCanFind] = useState(false); // 서버의 전철 조회가 켜져 있는지
  const [finding, setFinding] = useState(false);
  const [note, setNote] = useState(null); // 조회 결과나 실패한 이유
  const toggle = useRef(null);
  const request = useRef(null); // 기다리는 조회. 그사이 닫거나 직접 고치면 답을 버린다
  const latest = useRef(onChange); // 기다리는 동안 다른 곳을 고쳤어도 그 내용 위에 넣는다
  useEffect(() => { latest.current = onChange; });
  useEffect(() => () => { request.current = null; }, []);
  if (!leg) return null;
  const known = leg.min !== null;
  // Google의 대중교통 시간에는 버스도 섞여 있다
  const name = leg.source === 'auto' && leg.mode === 'TRANSIT' ? '대중교통' : MODE_NAMES[leg.mode];
  const text = (
    <>
      <span>{name}{known && ` ${durationText(leg.min)}`}</span>
      <small data-missing={!known || undefined}>{known ? (leg.source === 'manual' ? '직접 입력' : '자동') : '시간 미입력'}</small>
    </>
  );
  if (!onChange) return <div className="rp-time"><p className="rp-leg-time">{text}</p></div>;

  // 자동으로 받은 시간은 칸에 채우지 않는다. 그대로 저장하면 Google에서 받은 값이 직접 적은 값으로 남는다.
  const typed = leg.source === 'manual' ? String(leg.min) : '';
  const stop = () => { request.current = null; setFinding(false); setNote(null); };
  const change = (values) => { stop(); setDraft({ ...draft, ...values }); };
  const close = () => { stop(); setDraft(null); setShowMap(false); toggle.current?.focus(); };
  const open = () => {
    setDraft({ mode: leg.mode, min: typed });
    if (departAt && !DEMO && hasPosition(leg.from) && hasPosition(leg.to)) isTransitOn(api).then(setCanFind);
  };
  const find = async () => {
    const mine = {};
    request.current = mine;
    setFinding(true);
    setNote(null);
    const found = await findTransit(api, leg.from, leg.to, departAt);
    if (request.current !== mine) return;
    stop();
    if (found.message) { setNote(found.message); return; }
    latest.current({ mode: 'TRANSIT', min: found.min, source: 'transitous' });
    setDraft({ mode: 'TRANSIT', min: '' });
    setNote([`${departAt.slice(11)} 출발 기준 ${durationText(found.min)}`, `환승 ${found.transfers}회`, found.lines.join(', ')].filter(Boolean).join(' · '));
  };
  const save = (event) => {
    event.preventDefault();
    const min = draft.min === '' ? null : Number(draft.min);
    if (min !== null && !(Number.isInteger(min) && min >= 0 && min <= MAX_MINUTES)) return;
    if (draft.mode !== leg.mode || draft.min !== typed) onChange({ mode: draft.mode, min, source: min === null ? null : 'manual' });
    close();
  };
  return (
    <div className="rp-time" onClick={(event) => event.stopPropagation()}>
      <button type="button" className="rp-leg-time" ref={toggle} disabled={busy} aria-expanded={draft !== null} title="이동 시간 고치기"
        onClick={() => (draft ? close() : open())}>{text}</button>
      {draft && (
        <form className="rp-time-form" onSubmit={save} onKeyDown={(event) => { if (event.key === 'Escape') close(); }}>
          <select aria-label="이동 수단" value={draft.mode} onChange={(event) => change({ mode: event.target.value })}>
            {Object.entries(MODE_NAMES).map(([mode, label]) => <option key={mode} value={mode}>{label}</option>)}
          </select>
          <label><input type="number" inputMode="numeric" min="0" max={MAX_MINUTES} step="1" autoFocus aria-label="이동 시간(분)"
            placeholder={known ? String(leg.min) : undefined} value={draft.min} onChange={(event) => change({ min: event.target.value })} />분</label>
          <button type="submit" disabled={busy}>확인</button>
          {canFind && draft.mode === 'TRANSIT' && (
            <button type="button" disabled={busy || finding} onClick={find}>{finding ? '조회하는 중' : '시간 조회'}</button>
          )}
          {!DEMO && API_KEY && (
            <button type="button" aria-expanded={showMap} onClick={() => setShowMap((open) => !open)}>{showMap ? '지도 닫기' : '지도에서 보기'}</button>
          )}
          {note && <p role="status">{note}</p>}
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
