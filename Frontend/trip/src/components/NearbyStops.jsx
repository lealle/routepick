import { useEffect, useRef, useState } from 'react';
import { nearbyOnce } from '../lib/mapsPlaces';
import { NEARBY_KINDS } from '../lib/nearbyKinds';
import { googlePlaceIdOf } from '../lib/itinerary';
import { placeLink } from '../lib/mapLinks';
import { calcDistance } from '../utils/calcDistance';
import GoogleCredit from './GoogleCredit';
import './NearbyStops.css';

const distanceText = m => m < 1000 ? Math.round(m) + 'm' : (m / 1000).toFixed(1) + 'km';
const stopGesture = event => event.stopPropagation();

function NearbyResults({ place, type, onClose }) {
  const panel = useRef(null);
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const kind = NEARBY_KINDS[type];
  useEffect(() => {
    const dialog = panel.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      active = false;
      setResult({ failed: true });
    }, 10000);
    async function load() {
      try {
        const lib = await window.google.maps.importLibrary('places');
        if (!active) return;
        const items = await nearbyOnce(lib, place, kind.radius, type);
        if (!active) return;
        const id = googlePlaceIdOf(place);
        const rows = items.filter(p => p.place_id !== id).map(p => ({
          ...p, meters: calcDistance(place.lat, place.lng, p.geometry.location.lat(), p.geometry.location.lng()),
        }));
        setResult({ rows: rows.sort((a, b) => a.meters - b.meters) });
      } catch {
        if (active) setResult({ failed: true });
      } finally {
        clearTimeout(timer);
      }
    }
    load();
    return () => { active = false; clearTimeout(timer); };
  }, [place, type, kind.radius, attempt]);

  return <dialog className="rt-near-dialog" ref={panel} aria-labelledby="rt-near-heading"
    onCancel={onClose} onClick={e => { if (e.target === panel.current) onClose(); }}
    onTouchStart={stopGesture} onTouchEnd={stopGesture} onWheel={stopGesture}>
    <div>
      <header>
        <div><small>{place.name || '선택한 장소'}에서 직선거리순</small>
          <h2 id="rt-near-heading">주변 {kind.name} <span>반경 {distanceText(kind.radius)}</span></h2>
        </div>
        <button type="button" aria-label="주변 검색 닫기" onClick={onClose}>×</button>
      </header>
      {!result && <p role="status">가까운 곳을 찾고 있어요.</p>}
      {result?.failed && <p role="alert">주변을 검색하지 못했어요.
        <button type="button" onClick={() => { setResult(null); setAttempt(n => n + 1); }}>다시 시도</button>
      </p>}
      {result?.rows?.length === 0 && <p role="status">이 반경 안에 검색 결과가 없어요.</p>}
      {result?.rows?.map(p => <a key={p.place_id} href={placeLink(p)} target="_blank" rel="noopener noreferrer">
        <span><strong>{p.name || '이름 정보 없음'}</strong>
          <small>{distanceText(p.meters)}{p.rating > 0 && ' · ★ ' + p.rating}{p.formatted_address && ' · ' + p.formatted_address}</small>
        </span>
        <span>지도 ↗</span>
      </a>)}
      <GoogleCredit />
    </div>
  </dialog>;
}

export default function NearbyStops({ place }) {
  const [type, setType] = useState(null);
  return <div className="rt-near">
    {Object.entries(NEARBY_KINDS).map(([key, kind]) => (
      <button type="button" key={key} aria-haspopup="dialog"
        aria-label={`${place.name || '선택한 장소'} 주변 ${kind.name}`} onClick={() => setType(key)}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d={key === 'restaurant' ? 'M4 3v5a4 4 0 0 0 8 0V3M8 3v18M19 21V3q-4 2-4 10h4' : 'M3 9l9-6 9 6ZM6 12v6M12 12v6M18 12v6M3 21h18'} />
        </svg>
        주변 {kind.name}
      </button>
    ))}
    {type && <NearbyResults place={place} type={type} onClose={() => setType(null)} />}
  </div>;
}
