import { useEffect, useRef } from 'react';
import { useMap } from '@vis.gl/react-google-maps';

const MIN_WIDTH = 160; // 휴대폰에서 패널을 펼치면 지도 폭이 36px쯤 남는다. 이때 맞추면 세계 지도까지 작아진다
const SETTLE_MS = 200; // 패널이 접히는 동안에는 폭이 계속 바뀐다

const MapRecenter = ({ center, itinerary, lodgings = [] }) => {
  const map = useMap();
  const seenCenter = useRef(null);
  const waiting = useRef(null); // 지도가 좁아서 미룬 맞춤. 지도가 넓어지면 한 번 실행한다

  useEffect(() => {
    if (!map) return undefined;
    let timer;
    const observer = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (map.getDiv().clientWidth < MIN_WIDTH) return;
        const fit = waiting.current;
        waiting.current = null;
        fit?.();
      }, SETTLE_MS);
    });
    observer.observe(map.getDiv());
    return () => { clearTimeout(timer); observer.disconnect(); };
  }, [map]);

  useEffect(() => {
    if (!map) return;
    const isNewCenter = seenCenter.current !== center;
    seenCenter.current = center;
    const stops = Object.values(itinerary ?? {}).flat().concat(itinerary ? lodgings.map(({ place }) => place) : [])
      .filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lng));
    // 보여 주던 경로가 사라진 것만으로는 옮기지 않는다. 보던 자리에서 장소를 이어 담는다.
    const first = stops[0] ?? (isNewCenter ? center : null);
    if (!first) return;
    waiting.current = null;
    if (!stops.some(p => p.lat !== first.lat || p.lng !== first.lng)) {
      map.panTo({ lat: first.lat, lng: first.lng });
      return;
    }
    // 경로를 처음 열거나 일정 자체가 바뀌었을 때만 맞춘다. 사용자 확대와 이동은 유지한다.
    const bounds = new window.google.maps.LatLngBounds();
    stops.forEach(({ lat, lng }) => bounds.extend({ lat, lng }));
    const fit = () => {
      const { clientWidth, clientHeight } = map.getDiv();
      const side = Math.min(105, Math.floor(clientWidth * .18));
      map.fitBounds(bounds, {
        top: Math.min(250, Math.floor(clientHeight * .3)),
        bottom: Math.min(95, Math.floor(clientHeight * .13)), left: side, right: side,
      });
    };
    if (map.getDiv().clientWidth < MIN_WIDTH) waiting.current = fit;
    else fit();
    // 숙소만 바꾼 때는 지도를 옮기지 않는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, center, itinerary]);

  return null;
};

export default MapRecenter;
