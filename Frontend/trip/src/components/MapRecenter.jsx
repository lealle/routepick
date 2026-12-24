import { useEffect } from 'react';
import { useMap } from '@vis.gl/react-google-maps';

const MapRecenter = ({ center, itinerary }) => {
  const map = useMap();

  useEffect(() => {
    if (!map) return;
    const stops = Object.values(itinerary ?? {}).flat()
      .filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lng));
    const first = stops[0] ?? center;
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
  }, [map, center, itinerary]);

  return null;
};

export default MapRecenter;
