import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useMap, useMapsLibrary } from '@vis.gl/react-google-maps';
import { observePhoto, photoFor } from '../lib/displayedPhotos';
import { hasPosition } from '../lib/placeDetails';
import { registerPin } from '../lib/pinLayout';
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

export default function PlacePin({ place, day, order, color = '#155CC5', onClick, action, showPhotos = true }) {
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
  const { lat, lng } = place;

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
    slot.current?.ready(Boolean(photo && showPhotos));
  }, [photo, showPhotos, map, maps, lat, lng]);

  useEffect(() => {
    host.style.setProperty('--pin-color', color);
    const current = slot.current;
    if (!current) return;
    const observer = new ResizeObserver(entries => {
      for (const { target } of entries) {
        if (target.classList.contains('rp-peek')) {
          current.preview({ w: target.offsetWidth, h: target.offsetHeight });
        } else current.measure(target.offsetHeight);
      }
    });
    host.querySelectorAll('.rp-peek, .rp-thumb-pin').forEach(el => observer.observe(el));
    if (!open) current.preview(null);
    return () => observer.disconnect();
  }, [host, map, maps, lat, lng, color, open, thumb, photo, showPhotos]);

  const name = place.name?.trim() || place.placeName || '이름 정보 없음';
  const caption = day ? `${day}일차 · ${order}번째` : order ? `일정 · ${order}번째` :
    place.type === 'restaurant' ? '주변 맛집' : place.type === 'tourist_attraction' ? '관광명소' : '검색 결과';
  return createPortal(
    <div className="rp-pin-group"
      onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}
      onKeyDown={e => { if (e.key === 'Escape') setOpen(false); }}>
      <button type="button" className="rp-stop" aria-label={[caption, name, action].filter(Boolean).join(', ')}
        onClick={event => {
          event.stopPropagation();
          if (onClick) { setOpen(false); onClick(); }
          else setOpen(true);
        }}>
        {day ? `${day}·${order}` : order || <i aria-hidden="true" />}
      </button>
      {showPhotos && thumb && photo && <div className="rp-thumb-pin">
        <PreviewPhoto photo={photo} width={224} />
        <GoogleCredit credits={photo.credits} source={photo.source} />
      </div>}
      {open && <PinPreview photo={showPhotos && photo} name={name} caption={caption} />}
    </div>, host
  );
}

