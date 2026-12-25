import { useEffect, useRef } from 'react';
import { useMap } from '@vis.gl/react-google-maps';

const MapRecenter = ({ center, itinerary, lodgings = [] }) => {
  const map = useMap();
  const seenCenter = useRef(null);

  useEffect(() => {
    if (!map) return;
    const isNewCenter = seenCenter.current !== center;
    seenCenter.current = center;
    const stops = Object.values(itinerary ?? {}).flat().concat(itinerary ? lodgings.map(({ place }) => place) : [])
      .filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lng));
    // 보여 주던 경로가 사라진 것만으로는 옮기지 않는다. 보던 자리에서 장소를 이어 담는다.
    const first = stops[0] ?? (isNewCenter ? center : null);
    if (!first) return;
    if (!stops.some(p => p.lat !== first.lat || p.lng !== first.lng)) {
      map.panTo({ lat: first.lat, lng: first.lng });
      return;
    }
    // 경로를 처음 열거나 일정 자체가 바뀌었을 때만 맞춘다. 사용자 확대와 이동은 유지한다.
    const bounds = new window.google.maps.LatLngBounds();
    stops.forEach(({ lat, lng }) => bounds.extend({ lat, lng }));
    const { clientWidth, clientHeight } = map.getDiv();
    const side = Math.min(105, Math.floor(clientWidth * .18));
    map.fitBounds(bounds, {
      top: Math.min(250, Math.floor(clientHeight * .3)),
      bottom: Math.min(95, Math.floor(clientHeight * .13)), left: side, right: side,
    });
    // 숙소만 바꾼 때는 지도를 옮기지 않는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, center, itinerary]);

  return null;
};

export default MapRecenter;
