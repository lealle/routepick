import { useEffect, useRef, useState } from 'react';
import { useMap, useMapsLibrary } from '@vis.gl/react-google-maps';
import { diningFirst } from '../lib/diningFirst';
import { nearbyOnce } from '../lib/mapsPlaces';
import { hasMoved, inView, panIntoSight, searchArea } from '../lib/mapView';
import { NEARBY_KINDS } from '../lib/nearbyKinds';
import { hasPosition } from '../lib/placeDetails';
import { calcDistance } from '../utils/calcDistance';
import PlacePhoto from './PlacePhoto';
import './PhoneFinder.css';
import { sheetGrip } from '../lib/sheetGrip';

const ICONS = {
  restaurant: 'M5 3v5a3 3 0 0 0 6 0V3M8 3v18M18 21V3c-3 2-4 6-4 11h4',
  tourist_attraction: 'M3 9l9-6 9 6ZM6 12v6M12 12v6M18 12v6M3 21h18',
  save: 'M5 12.5 10 17.5 19.5 7',
  close: 'M6 6l12 12M18 6 6 18',
};
const Icon = ({ name }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[name]} /></svg>;
const SETTLE_MS = 120; // 카드를 넘기다 멈춘 것으로 보는 시간

const toFound = (type) => (p) => ({
  id: p.place_id, placeId: p.place_id, name: p.name, rating: p.rating, reviews: p.user_ratings_total,
  lat: p.geometry.location.lat(), lng: p.geometry.location.lng(), type, photos: p.photos, vicinity: p.vicinity, formatted_address: p.formatted_address || p.vicinity,
});

/**
 * 휴대폰에서 지도를 보는 동안 쓰는 단추와 찾은 곳. 지도 바로 뒤에 두면 찾은 곳은 지도 아래에, 단추는 지도 오른쪽 아래에 놓인다.
 * find는 찾을 것 { type, place, radius }이다. place가 없으면 보이는 지도 안에서 찾는다. 결과는 onResults로 넘기고 results로 다시 받는다.
 * selected는 강조한 곳의 id, fromPin은 핀을 눌러 골랐는지이고 아직 고르지 않았으면 없다. opened는 지도를 맞춰 줄, 정보 창을 연 장소다.
 * cardOf(place)는 카드에 적을 것 { where, hours, closed, label, onPick, done, onUndo }를 준다. done은 담은 자리(글자)다.
 */
export default function PhoneFinder({ find, results, stops, isShown, selected, fromPin, opened, cardOf, save, busy, onFind, onResults, onMove, onSelect, onOpen, onList,
  plannerOpen, title, period, itinerary, onPlan, onStop, addedTo }) {
  const grip = useRef(null);
  const map = useMap();
  const lib = useMapsLibrary('places');
  const list = useRef(null);
  const camera = useRef(null); // 찾을 때 보던 자리
  const [answer, setAnswer] = useState(null); // { find, failed, view }
  const [moved, setMoved] = useState(null); // 지도를 옮겼을 때의 find

  useEffect(() => {
    if (!find || !map || !lib) return undefined;
    let active = true;
    const kind = NEARBY_KINDS[find.type];
    const base = find.place && { place: find.place, radius: find.radius ?? kind.radius };
    const { view, camera: seen, focus } = searchArea(map, stops, kind, base);
    camera.current = seen;
    if (focus) onMove(focus);
    // Google은 원 안에서만 찾아 준다. 화면을 다 덮는 원으로 찾고 화면 밖의 장소는 뺀다.
    nearbyOnce(lib, { lat: view.lat, lng: view.lng }, Math.ceil(view.radius), find.type).then((places) => {
      if (!active) return;
      const far = ({ geometry: { location } }) => calcDistance(find.place.lat, find.place.lng, location.lat(), location.lng());
      const good = places.filter((p) => p.rating >= 3.5 && p.user_ratings_total >= (find.place ? 10 : 50));
      // 가까운 순서로 바꿔도 맛집은 음식점이 먼저다
      const sorted = find.place ? diningFirst(good.sort((a, b) => far(a) - far(b)), find.type) : good;
      onResults(sorted.map(toFound(find.type)).filter((p) => inView(view, p)));
      setAnswer({ find, view });
    }).catch(() => { if (active) setAnswer({ find, view, failed: true }); });
    return () => { active = false; };
    // 찾는 동안 일정이나 처리 함수가 바뀌어도 다시 찾지 않는다. 한 번 찾을 때마다 요금이 든다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [find, map, lib]);

  useEffect(() => {
    if (!find || !map) return undefined;
    const listener = map.addListener('idle', () => { if (camera.current) setMoved(hasMoved(map, camera.current) ? find : null); });
    return () => listener.remove();
  }, [find, map]);

  const chosen = results.find(({ id }) => id === selected);
  const added = chosen && addedTo(chosen);
  const wasShown = useRef(false);
  useEffect(() => {
    const returning = isShown && !wasShown.current;
    wasShown.current = isShown;
    if (!chosen || !isShown || (fromPin === undefined && !added)) return;
    if (map && !opened) {
      // 담은 곳 목록이 열리면 지도가 짧아진다. 상단 검색 도구와 하단 출처를 피한다.
      const height = map.getDiv().clientHeight;
      panIntoSight(map, chosen, { top: Math.min(165, height / 2), right: 48, bottom: 64, left: 48 });
    }
    const row = list.current;
    if ((returning || fromPin) && row) {
      const left = results.indexOf(chosen) * (row.scrollWidth - row.clientWidth) / Math.max(1, results.length - 1);
      row.scrollTo?.({ left, behavior: returning ? 'instant' : 'smooth' });
    }
    // 선택과 패널이 바뀔 때만 맞춘다. 지도를 손으로 옮긴 뒤에는 되돌리지 않는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chosen?.id, fromPin, isShown, added]);
  // 상세가 열리면 줄어든 지도 안에 핀을 유지하고, 닫을 때 기존 중심으로 돌아간다.
  const resting = useRef(null); // { center, find }. 창을 연 동안 지도를 직접 움직이면 지운다
  useEffect(() => {
    if (!map) return undefined;
    if (!opened) {
      const last = resting.current;
      resting.current = null;
      if (last && last.find === find) map.panTo(last.center);
      return undefined;
    }
    if (!hasPosition(opened)) return undefined;
    resting.current ??= { center: map.getCenter().toJSON(), find };
    const height = map.getDiv().clientHeight;
    // 별도 하단 패널이 없는 환경에서는 창이 지도 위에 뜬다.
    const docked = map.getDiv().closest?.('[data-phone-sheet]');
    panIntoSight(map, opened, { top: Math.min(112, height / 2), right: 32, bottom: docked ? 40 : height * .55 + 40, left: 32 });
    const listeners = ['dragstart', 'zoom_changed'].map((type) => map.addListener(type, () => { resting.current = null; }));
    return () => listeners.forEach((listener) => listener.remove());
    // 새로 찾으면 창도 닫히므로 창이 열리고 닫힐 때만 본다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, opened]);

  const settled = useRef(0);
  useEffect(() => () => clearTimeout(settled.current), []);
  const onScroll = () => {
    clearTimeout(settled.current);
    settled.current = setTimeout(() => {
      const row = list.current;
      const place = row && results[Math.round(row.scrollLeft / Math.max(1, row.scrollWidth - row.clientWidth) * (results.length - 1))];
      if (place && place.id !== selected) onSelect(place);
    }, SETTLE_MS);
  };

  const index = Math.max(0, results.indexOf(chosen));
  const current = answer?.find === find ? answer : null;
  const loading = Boolean(find) && !current;
  const name = NEARBY_KINDS[find?.type]?.short;
  const heading = !find ? '검색 결과' : find.place?.name ? `${find.place.name.trim()} 주변 ${name}` : `이 화면의 ${name}`;
  const again = moved === find && !loading;
  const widen = () => onFind({ type: find.type, place: { lat: current.view.lat, lng: current.view.lng }, radius: Math.min(20000, Math.round(current.view.width)) });

  const count = itinerary.length;
  const preview = added ? [chosen, ...itinerary.filter(p => p.id !== chosen.id)] : itinerary;
  const closeResults = () => onFind(null);
  const handle = !plannerOpen && (
    <button type="button" className="rp-sheet-grip sidebar-toggle-btn" aria-expanded={plannerOpen} aria-label="일정 보기"
      {...sheetGrip(grip, { up: onPlan, down: isShown ? closeResults : () => {}, tap: onPlan })}>
      <span />
    </button>
  );

  return (
    <>
      <div className="rp-map-tools" >
        {isShown && find && again && (
          <button type="button" className="rp-find-again" onClick={() => onFind({ type: find.type })}>이 화면에서 다시 찾기</button>
        )}
        <div className="rp-map-buttons" role="group" aria-label="지도에서 찾기와 저장">
          {onFind && ['tourist_attraction', 'restaurant'].map((type) => (
            <button key={type} type="button" className="rp-map-button" aria-pressed={find?.type === type} disabled={!map || !lib}
              onClick={() => onFind(find?.type === type ? null : { type })}>
              <Icon name={type} />{NEARBY_KINDS[type].short}
            </button>
          ))}
          <button type="button" className="rp-map-plan" onClick={onPlan}>내 일정 <b>{count}</b></button>
          {save && (
            <button type="button" className="rp-map-button rp-map-save" data-done={save.done || undefined} disabled={busy || save.done} onClick={save.run}>
              <Icon name="save" />{save.label}
            </button>
          )}
        </div>
      </div>
      {!isShown && !plannerOpen && (
        <section className="rp-trip-dock" aria-label="여행 요약">
          {handle}
          <div>
            <button type="button" onClick={onPlan}>
              <strong>{title}</strong><small>{period} · {count}곳 담음</small>
            </button>
            <button type="button" onClick={onPlan}>일정 편집 <span aria-hidden="true">⌃</span></button>
          </div>
        </section>
      )}
      {isShown && (
        <section className="rp-found" aria-label={heading} data-packed={added ? true : undefined}>
          {handle}
          <div className="rp-found-head">
            <h2>{heading}{results.length > 0 && <b> {results.length}곳</b>}</h2>
            {results.length > 1 && <button type="button" onClick={onList}>목록</button>}
            <button type="button" className="rp-found-close" aria-label="찾은 곳 닫기" onClick={() => onFind(null)}><Icon name="close" /></button>
          </div>
          {loading && <p className="rp-found-note" role="status">{name} 찾는 중…</p>}
          {current?.failed && (
            <p className="rp-found-note" role="alert">찾지 못했어요. 연결을 확인해 주세요. <button type="button" onClick={() => onFind({ ...find })}>다시 찾기</button></p>
          )}
          {current && !current.failed && results.length === 0 && (
            <p className="rp-found-note" role="status">이 안에는 평점 3.5 이상인 곳이 없어요. <button type="button" onClick={widen}>더 넓게 찾기</button></p>
          )}
          {!loading && results.length > 0 && (
            <ul className="rp-found-list" ref={list} onScroll={onScroll} key={results[0].id}>
              {results.map((place, i) => {
                const { where, hours, closed, label, onPick, done, onUndo } = cardOf(place);
                return (
                  <li key={place.id} data-added={done ? true : undefined} data-chosen={place.id === selected || undefined}>
                    {/* 사진은 한 장마다 요금이 들어 보고 있는 카드와 그 옆만 받는다 */}
                    {Math.abs(i - index) <= 1 ? <PlacePhoto className="rp-found-photo" place={place} alt="" fallback="/noimage.svg" /> : <span className="rp-found-photo" />}
                    {done && <span className="rp-found-check" aria-hidden="true"><Icon name="save" />담음</span>}
                    <button type="button" className="rp-found-open" aria-label={`${place.name} 정보 보기`} onClick={() => onOpen(place)} />
                    <div className="rp-found-name">
                      <strong>{place.name}</strong>
                      {place.rating > 0 ? (
                        <span>★ {place.rating}{place.reviews > 0 && ` (${place.reviews.toLocaleString('ko-KR')})`}</span>
                      ) : !done && <span>{place.formatted_address || place.vicinity}</span>}
                    </div>
                    {done ? <p className="rp-found-where rp-found-done" role="status">{done}</p> : (
                      <p className="rp-found-where">{hours && <b className={closed ? 'rp-found-closed' : undefined}>{hours}</b>}{hours && where && ' · '}{where}</p>
                    )}
                    {done ? <button type="button" className="rp-found-undo" disabled={busy}
                      onClick={onUndo ?? (() => onStop(place))}>{onUndo ? '되돌리기' : '일정 보기'}</button> : (
                      <button type="button" className="rp-found-add" disabled={busy} aria-label={`${place.name} ${label.join(' ')}`} onClick={onPick}>
                        {label.map((line) => <span key={line}>{line}</span>)}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {added && !loading && (
            <div className="rp-basket">
              <button type="button" onClick={onPlan} aria-label="담은 곳 편집">
                <strong>담은 곳 <b>{count}</b></strong><span>일정 편집 〉</span>
              </button>
              <ol>
                {preview.map(place => (
                  <li key={place.id}>
                    <button type="button" onClick={() => onStop(place)}>
                      <Icon name="save" /><span>{place.name || place.placeName || '이름 정보 없음'}</span>
                      <small>{addedTo(place)}</small>
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </section>
      )}
    </>
  );
}
