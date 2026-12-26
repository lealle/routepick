import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useMap, useMapsLibrary } from '@vis.gl/react-google-maps';
import { observePhoto, photoFor, requestPreview } from '../lib/displayedPhotos';
import { NEED_NAMES, NEED_SHAPES } from '../lib/needs';
import { hasPosition } from '../lib/placeDetails';
import { registerPin } from '../lib/pinLayout';
import { UNASSIGNED_COLOR } from '../lib/routePalette';
import GoogleCredit from './GoogleCredit';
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
 */
function PlacePin({ place, kind = 'search', day, order, optional, color = kind === 'unassigned' ? UNASSIGNED_COLOR : INK, onClick, previewOnClick = !onClick, action, selected, trip = false, showPhotos = true }) {
  const map = useMap();
  const maps = useMapsLibrary('maps');
  const [host] = useState(() => {
    const anchor = document.createElement('div');
    anchor.className = 'rp-pin-anchor';
    return anchor;
  });
  const [open, setOpen] = useState(false);
  const [thumb, setThumb] = useState(false);
  const slot = useRef(null);
  const subscribe = useCallback(fn => observePhoto(place, fn), [place]);
  const photo = useSyncExternalStore(subscribe, () => photoFor(place), () => undefined);
  // 일정 핀 사진은 마우스를 올리거나 키보드로 초점을 맞춘 경우에만 표시한다.
  const autoPhoto = kind !== 'stop' && showPhotos && photo && !photo.previewOnly;
  const { lat, lng } = place;
  const mapDiv = open ? map?.getDiv() : null;
  const narrow = mapDiv?.clientWidth < NARROW_MAP;

  useEffect(() => {
    if (!map || !maps || !hasPosition({ lat, lng })) return; // 없어진 장소는 위치를 모른다
    slot.current = registerPin(map, setThumb, ({ dx, dy, peek, covered }) => {
      host.style.setProperty('--pin-x', dx + 'px');
      host.style.setProperty('--pin-y', dy + 'px');
      host.toggleAttribute('data-offset', Boolean(dx || dy));
      host.toggleAttribute('data-covered', covered);
      if (dx || dy) {
        host.style.setProperty('--leader', Math.hypot(dx, dy) + 'px');
        host.style.setProperty('--angle', Math.atan2(dy, dx) + 'rad');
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
      overlay.getPanes().overlayMouseTarget.appendChild(host);
      maps.OverlayView.preventMapHitsAndGesturesFrom(host);
    };
    overlay.draw = () => {
      const projection = overlay.getProjection();
      const point = projection.fromLatLngToDivPixel({ lat, lng });
      const screen = projection.fromLatLngToContainerPixel({ lat, lng });
      if (!point || !screen) return;
      slot.current.move(screen.x, screen.y);
      host.style.transform = `translate(${Math.round(point.x)}px,${Math.round(point.y)}px)`;
    };
    overlay.onRemove = () => host.remove();
    overlay.setMap(map);
    return () => {
      overlay.setMap(null);
      slot.current.remove();
      slot.current = null;
    };
  }, [host, map, maps, lat, lng]);

  useEffect(() => {
    if (!trip && open && !narrow && showPhotos && !photo) requestPreview(place);
  }, [trip, open, narrow, showPhotos, place, photo]);

  useEffect(() => {
    slot.current?.ready(Boolean(autoPhoto));
  }, [autoPhoto, map, maps, lat, lng]);

  useEffect(() => {
    host.style.setProperty('--pin-color', color);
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
  }, [host, map, maps, lat, lng, color, open, thumb, photo, showPhotos, trip, selected]);

  const name = place.name?.trim() || place.placeName || '이름 정보 없음';
  const need = typeof optional === 'boolean' ? (optional ? 'optional' : 'must') : null;
  const caption = [captionOf({ kind, place, day, order }), need && NEED_NAMES[need]].filter(Boolean).join(' · ');
  return createPortal(
    <div className="rp-pin-group"
      onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}
      onKeyDown={e => { if (e.key === 'Escape') setOpen(false); }}>
      <button type="button" className="rp-stop" data-kind={kind} aria-pressed={selected}
        aria-label={[caption, name, action].filter(Boolean).join(', ')}
        onClick={event => {
          event.stopPropagation();
          setOpen(previewOnClick);
          onClick?.();
        }}>
        {trip ? order : <PinFace kind={kind} place={place} day={day} order={order} />}
        {need && <svg className="rp-need" data-need={need} viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          <path d={NEED_SHAPES[need]} />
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
