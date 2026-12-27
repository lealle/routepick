import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { useMap, useMapsLibrary } from '@vis.gl/react-google-maps';
import { observePhoto, photoFor, requestPreview } from '../lib/displayedPhotos';
import { flyToPlaces } from '../lib/mapFlight';
import { NEED_NAMES, NEED_SHAPES } from '../lib/needs';
import { hasPosition } from '../lib/placeDetails';
import { sharePinGestures } from '../lib/pinGestures';
import { registerPin } from '../lib/pinLayout';
import { UNASSIGNED_COLOR } from '../lib/routePalette';
import GoogleCredit from './GoogleCredit';
import PinCluster from './PinCluster';
import './PlacePin.css';

// 이미 로드한 사진만 복사한다. 확대하거나 핀을 오가도 Places 조회나 이미지 요청이 생기지 않는다.
function PreviewPhoto({ photo, width = 480 }) {
  const canvas = useRef(null);
  useLayoutEffect(() => {
    const { image } = photo;
    const el = canvas.current;
    const scale = Math.max(el.width / image.naturalWidth, el.height / image.naturalHeight);
    const w = image.naturalWidth * scale, h = image.naturalHeight * scale;
    el.getContext('2d').drawImage(image, (el.width - w) / 2, (el.height - h) / 2, w, h);
  }, [photo, width]);
  return <canvas ref={canvas} width={width} height={width * .56} aria-hidden="true" />;
}

function PinPreview({ photo, name, caption }) {
  return (
    <div className="rp-peek">
      {photo && <PreviewPhoto photo={photo} />}
      <div className="rp-peek-body">
        <small>{caption}</small>
        <strong>{name}</strong>
        {photo && <GoogleCredit credits={photo.credits} source={photo.source} />}
      </div>
    </div>
  );
}

const JOINED = ['stop', 'unassigned', 'lodging']; // 멀리서 볼 때 한 묶음으로 만드는 핀. 검색 결과와 주변 장소는 늘 따로 보인다
const PICKED = ['stop', 'unassigned']; // 일정에 담은 핀
const NARROW_MAP = 480; // px. 이보다 좁은 지도에는 핀 옆에 사진이 든 이름표를 놓을 자리가 없다

// 날짜 색은 담은 곳만 쓴다. 나머지는 무채색에 가깝게 두고 모양으로 나눈다.
const INK = '#2B3D52';
const FOOD_ICON = 'M5 3v5a3 3 0 0 0 6 0V3M8 3v18M18 21V3c-3 2-4 6-4 11h4';
const SIGHT_ICON = 'M3 9l9-6 9 6ZM6 12v6M12 12v6M18 12v6M3 21h18';

function PinFace({ kind, place, day, order }) {
  if (kind === 'stop') return `${day}·${order}`;
  if (kind === 'nearby') {
    return <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <path d={place.type === 'restaurant' ? FOOD_ICON : SIGHT_ICON} />
    </svg>;
  }
  if (kind === 'lodging') {
    return <svg viewBox="0 0 36 42" width="36" height="42" aria-hidden="true">
      <path d="M18 2 34 16v16a3 3 0 0 1-3 3h-8l-5 5-5-5H5a3 3 0 0 1-3-3V16Z" />
      <path d="M14 28v-9h8v9Z" />
    </svg>;
  }
  return <i aria-hidden="true" />;
}

function captionOf({ kind, place, day, order }) {
  if (kind === 'stop') return `${day}일차 · ${order}번째`;
  if (kind === 'unassigned') return '날짜 미지정';
  if (kind === 'lodging') return '숙소';
  if (kind === 'search') return '검색 결과';
  return { restaurant: '주변 맛집', tourist_attraction: '관광명소' }[place.type] ?? '근처 장소';
}

/**
 * 지도 핀. kind는 stop(날짜에 담은 곳), unassigned(미지정), search(검색 결과), nearby(주변 장소), lodging(숙소).
 * optional이 true면 선택 장소, false면 필수 장소 표시를 더하고, 없으면 표시하지 않는다.
 * picked면 담은 곳(stop, unassigned)에 체크 배지를 더한다. 휴대폰 편집기만 넘긴다.
 * faint면 번호 대신 작은 점을 제자리에 찍는다(고른 날이 아닌 장소). joins가 참이면 멀리서 볼 때 가까운 핀과 한 묶음이 된다.
 */
function PlacePin({ place, kind = 'search', day, order, optional, color = kind === 'unassigned' ? UNASSIGNED_COLOR : INK, onClick, previewOnClick = !onClick, action, selected, picked = false, faint = false, trip = false, joins = !trip && JOINED.includes(kind), showPhotos = true }) {
  const map = useMap();
  const maps = useMapsLibrary('maps');
  const [host] = useState(() => {
    const anchor = document.createElement('div');
    anchor.className = 'rp-pin-anchor';
    return anchor;
  });
  // 밀린 번호와 좌표를 잇는 선. 다른 핀의 번호를 가리지 않게 핀보다 아래층에 둔다.
  const [line] = useState(() => {
    const el = document.createElement('div');
    el.className = 'rp-pin-line';
    return el;
  });
  const [open, setOpen] = useState(false);
  const [thumb, setThumb] = useState(false);
  const [group, setGroup] = useState(null); // 이 핀이 대신 그리는 묶음에 든 핀들
  const slot = useRef(null);
  const subscribe = useCallback(fn => observePhoto(place, fn), [place]);
  const photo = useSyncExternalStore(subscribe, () => photoFor(place), () => undefined);
  // 일정 핀 사진은 마우스를 올리거나 키보드로 초점을 맞춘 경우에만 표시한다.
  const autoPhoto = kind !== 'stop' && !faint && showPhotos && photo && !photo.previewOnly;
  const { lat, lng } = place;
  const mapDiv = open ? map?.getDiv() : null;
  const narrow = mapDiv?.clientWidth < NARROW_MAP;
  const about = useMemo(() => ({ kind, day, color, lat, lng }), [kind, day, color, lat, lng]);

  useEffect(() => {
    if (!map || !maps || !hasPosition({ lat, lng })) return; // 없어진 장소는 위치를 모른다
    let shown = null;
    slot.current = registerPin(map, setThumb, ({ x, y, dx, dy, group: members, hidden, ease, peek, covered }) => {
      host.style.setProperty('--pin-x', x + dx + 'px');
      host.style.setProperty('--pin-y', y + dy + 'px');
      host.toggleAttribute('data-ease', ease);
      host.toggleAttribute('data-hidden', hidden);
      host.toggleAttribute('data-covered', Boolean(covered));
      if (members !== shown) flushSync(() => setGroup(members)); // 자리와 모양을 같은 프레임에 바꾼다. 늦으면 번호가 묶음 자리로 한 번 튄다
      shown = members;
      const moved = !hidden && Boolean(dx || dy);
      line.toggleAttribute('data-shown', moved);
      if (moved) {
        line.style.setProperty('--line-x', x + 'px');
        line.style.setProperty('--line-y', y + 'px');
        line.toggleAttribute('data-cluster', Boolean(members));
        line.style.setProperty('--leader', Math.hypot(dx, dy) + 'px');
        line.style.setProperty('--angle', Math.atan2(dy, dx) + 'rad');
      }
      if (peek) {
        host.style.setProperty('--peek-x', peek.left + 'px');
        host.style.setProperty('--peek-y', peek.top + 'px');
        host.dataset.side = peek.side;
        const edge = peek.side === 'left' ? -peek.left - (peek.rect.right - peek.rect.left) : peek.left;
        host.style.setProperty('--label-gap', Math.max(0, edge - 14) + 'px');
      } else delete host.dataset.side;
    });
    const overlay = new maps.OverlayView();
    overlay.onAdd = () => {
      const panes = overlay.getPanes();
      panes.overlayLayer.appendChild(line);
      panes.overlayMouseTarget.appendChild(host);
      sharePinGestures(host, maps.OverlayView);
    };
    overlay.draw = () => {
      const projection = overlay.getProjection();
      const point = projection.fromLatLngToDivPixel({ lat, lng });
      const screen = projection.fromLatLngToContainerPixel({ lat, lng });
      if (!point || !screen) return;
      slot.current.move(screen.x, screen.y);
      host.style.transform = `translate(${Math.round(point.x)}px,${Math.round(point.y)}px)`;
      line.style.transform = host.style.transform;
    };
    overlay.onRemove = () => { host.remove(); line.remove(); };
    overlay.setMap(map);
    return () => {
      overlay.setMap(null);
      slot.current.remove();
      slot.current = null;
      setGroup(null);
    };
  }, [host, line, map, maps, lat, lng]);

  useEffect(() => {
    // 이름을 열어 둔 핀은 묶음에 넣지 않는다. 보던 핀이 줌하는 동안 사라지지 않는다.
    slot.current?.describe({ joins: joins && !open, faint, day, about });
  }, [joins, open, faint, day, about, map, maps]);

  useEffect(() => {
    if (!trip && open && !narrow && showPhotos && !photo) requestPreview(place);
  }, [trip, open, narrow, showPhotos, place, photo]);

  useEffect(() => {
    slot.current?.ready(Boolean(autoPhoto));
  }, [autoPhoto, map, maps, lat, lng]);

  useEffect(() => {
    host.style.setProperty('--pin-color', color);
    line.style.setProperty('--pin-color', color);
    const current = slot.current;
    if (!current) return;
    const observer = new ResizeObserver(entries => {
      for (const { target } of entries) {
        if (target.classList.contains('rp-peek')) {
          current.preview({ w: target.offsetWidth, h: target.offsetHeight, trip, selected });
        } else current.measure(target.offsetHeight);
      }
    });
    host.querySelectorAll('.rp-peek, .rp-thumb-pin').forEach(el => observer.observe(el));
    if (!trip && !open) current.preview(null);
    return () => observer.disconnect();
  }, [host, line, map, maps, lat, lng, color, open, thumb, photo, showPhotos, trip, selected]);

  const name = place.name?.trim() || place.placeName || '이름 정보 없음';
  const need = typeof optional === 'boolean' ? (optional ? 'optional' : 'must') : null;
  const caption = [captionOf({ kind, place, day, order }), need && NEED_NAMES[need]].filter(Boolean).join(' · ');
  if (group) {
    return createPortal(<div className="rp-pin-group" data-cluster><PinCluster members={group} onClick={() => flyToPlaces(map, group)} /></div>, host);
  }
  return createPortal(
    <div className="rp-pin-group"
      onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}
      onKeyDown={e => { if (e.key === 'Escape') setOpen(false); }}>
      <button type="button" className="rp-stop" data-kind={kind} data-faint={faint || undefined} aria-pressed={selected}
        aria-label={[caption, name, action].filter(Boolean).join(', ')}
        onClick={event => {
          event.stopPropagation();
          setOpen(previewOnClick);
          onClick?.();
        }}>
        {!faint && (trip ? order : <PinFace kind={kind} place={place} day={day} order={order} />)}
        {!faint && need && <svg className="rp-need" data-need={need} viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          <path d={NEED_SHAPES[need]} />
        </svg>}
        {!faint && picked && PICKED.includes(kind) && <svg className="rp-picked" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          <circle cx="8" cy="8" r="7" />
          <path d="M4.8 8.2 7.1 10.5 11.3 5.9" />
        </svg>}
      </button>
      {thumb && autoPhoto && <div className="rp-thumb-pin">
        <PreviewPhoto photo={photo} width={224} />
        <GoogleCredit credits={photo.credits} source={photo.source} />
      </div>}
      {trip && <div className="rp-peek rt-label" data-active={selected || undefined}>
        {selected && showPhotos && photo && <PreviewPhoto photo={photo} width={180} />}
        <strong>{name}</strong>
        {selected && showPhotos && photo && <GoogleCredit credits={photo.credits} source={photo.source} />}
      </div>}
      {!trip && open && !narrow && <PinPreview photo={showPhotos && photo} name={name} caption={caption} />}
      {!trip && narrow && createPortal(
        <p className="rp-pin-label" style={{ '--pin-color': color }} aria-hidden="true"><small>{caption}</small>{name}</p>, mapDiv)}
    </div>, host
  );
}

export default PlacePin;
