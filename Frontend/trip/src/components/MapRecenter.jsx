import { useEffect, useRef } from 'react';
import { useMap } from '@vis.gl/react-google-maps';
import { flyToPlace } from '../lib/mapFlight';

const MIN_WIDTH = 160; // 휴대폰에서 패널을 펼치면 지도 폭이 36px쯤 남는다. 이때 맞추면 세계 지도까지 작아진다
const [FAR_ZOOM, STOP_ZOOM] = [12, 14]; // 한 곳만 볼 때 이보다 멀리 있으면 어디인지 알 수 있을 만큼 다가간다
const SETTLE_MS = 200; // 패널이 접히는 동안에는 폭이 계속 바뀐다

// hold면 일정이 바뀌어도 보던 자리를 둔다. 휴대폰에서 지도를 보며 담을 때 여행 전체로 물러나지 않게 한다.
const MapRecenter = ({ center, itinerary, lodgings = [], focus, pinSelection, compact = false, hold = false }) => {
  const map = useMap();
  const previous = useRef({});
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
    const last = previous.current ?? {};
    previous.current = { center, focus, itinerary, pinSelection };
    // 핀으로 검색 탭에서 일정 탭을 열 때도 전체 경로 맞춤으로 시점을 바꾸지 않는다.
    if (pinSelection && pinSelection !== last.pinSelection) return;
    // 맛집 추가와 경로 변경이 한 번에 일어나도 전체 경로 맞춤이 이동을 덮지 않는다.
    if (focus && focus !== last.focus) {
      waiting.current = null;
      return flyToPlace(map, focus);
    }
    const isNewCenter = last.center !== center;
    if (!isNewCenter && (last.itinerary === itinerary || (hold && last.itinerary && itinerary))) return;
    const stops = Object.values(itinerary ?? {}).flat().concat(itinerary ? lodgings.map(({ place }) => place) : [])
      .filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lng));
    // 보여 주던 경로가 사라진 것만으로는 옮기지 않는다. 보던 자리에서 장소를 이어 담는다.
    const first = stops[0] ?? (isNewCenter ? center : null);
    if (!first) return;
    waiting.current = null;
    if (!stops.some(p => p.lat !== first.lat || p.lng !== first.lng)) {
      const at = { lat: first.lat, lng: first.lng };
      if (stops.length && map.getZoom() < FAR_ZOOM) map.moveCamera({ center: at, zoom: STOP_ZOOM });
      else map.panTo(at);
      return;
    }
    // 경로를 처음 열거나 일정 자체가 바뀌었을 때만 맞춘다. 사용자 확대와 이동은 유지한다.
    const bounds = new window.google.maps.LatLngBounds();
    stops.forEach(({ lat, lng }) => bounds.extend({ lat, lng }));
    const fit = () => {
      const { clientWidth, clientHeight } = map.getDiv();
      const side = Math.min(105, Math.floor(clientWidth * .18));
      map.fitBounds(bounds, {
        top: compact ? Math.min(100, Math.floor(clientHeight * .46)) : Math.min(250, Math.floor(clientHeight * .3)),
        bottom: compact ? 49 : Math.min(95, Math.floor(clientHeight * .13)), left: side, right: side,
      });
    };
    if (map.getDiv().clientWidth < MIN_WIDTH) waiting.current = fit;
    else fit();
    // 숙소만 바꾼 때나 목록을 접고 펼 때는 지도를 옮기지 않는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, center, itinerary, focus, pinSelection]);

  return null;
};

export default MapRecenter;
