import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMap, useMapsLibrary } from '@vis.gl/react-google-maps';
import { displayedPhotos } from '../lib/displayedPhotos';
import GoogleCredit from './GoogleCredit';
import './PlacePin.css';

// 이미 로드한 사진만 복사한다. 확대하거나 핀을 오가도 Places 조회나 이미지 요청이 생기지 않는다.
function PreviewPhoto({ photo }) {
  const canvas = useRef(null);
  useLayoutEffect(() => {
    const { image } = photo;
    canvas.current.getContext('2d').drawImage(image, 0, 0, 480, 480 * image.naturalHeight / image.naturalWidth);
  }, [photo]);
  return <canvas ref={canvas} width={480} height={Math.round(480 * photo.image.naturalHeight / photo.image.naturalWidth)} aria-hidden="true" />;
}

function PinPreview({ place, name, caption }) {
  const photo = displayedPhotos.get(place);
  const ready = photo?.image?.complete && photo.image.naturalWidth > 0;
  return (
    <div className="rp-peek">
      {ready && <PreviewPhoto photo={photo} />}
      <div className="rp-peek-body">
        <small>{caption}</small>
        <strong>{name}</strong>
        {ready && <GoogleCredit credits={photo.credits} source={photo.source} />}
      </div>
    </div>
  );
}

export default function PlacePin({ place, day, order, color = '#155CC5', onClick, action }) {
  const map = useMap();
  const maps = useMapsLibrary('maps');
  const [host] = useState(() => {
    const anchor = document.createElement('div');
    anchor.className = 'rp-pin-anchor';
    return anchor;
  });
  const [open, setOpen] = useState(false);
  const { lat, lng } = place;

  useEffect(() => {
    if (!map || !maps) return;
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
      host.style.transform = `translate(${point.x}px,${point.y}px)`;
      const below = screen.y < Math.min(350, map.getDiv().clientHeight / 2);
      host.setAttribute('data-below', String(below));
      const width = map.getDiv().clientWidth;
      const half = Math.min(126, width / 2);
      const shift = Math.max(half - screen.x, Math.min(0, width - half - screen.x));
      host.style.setProperty('--shift', shift + 'px');
    };
    overlay.onRemove = () => host.remove();
    overlay.setMap(map);
    return () => overlay.setMap(null);
  }, [host, map, maps, lat, lng]);

  const name = place.name?.trim() || place.placeName || '이름 정보 없음';
  const caption = day ? `${day}일차 · ${order}번째` : order ? `일정 · ${order}번째` :
    place.type === 'restaurant' ? '주변 맛집' : place.type === 'tourist_attraction' ? '관광명소' : '검색 결과';
  return createPortal(
    <div className="rp-pin-group" style={{ '--pin-color': color }}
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
      {open && <PinPreview place={place} name={name} caption={caption} />}
    </div>, host
  );
}

