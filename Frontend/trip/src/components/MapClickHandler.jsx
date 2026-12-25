// components/MapClickHandler.jsx
import { useEffect, useRef } from 'react';
import { useMap } from '@vis.gl/react-google-maps';

// 지도에서 누른 곳을 정보 창에 넘긴다. 조회와 담기는 정보 창(PlaceInfo)이 한다.
const MapClickHandler = ({ onPlaceSelect }) => {
  const map = useMap();
  const select = useRef(onPlaceSelect);
  useEffect(() => { select.current = onPlaceSelect; }, [onPlaceSelect]);

  useEffect(() => {
    if (!map) return;

    const listener = map.addListener('click', (event) => {
      event.stop(); // 기본 말풍선 방지
      if (event.placeId) {
        select.current({ id: event.placeId, isPOI: true });
      } else if (event.latLng) {
        select.current({
          id: `custom-${Date.now()}`,
          isCustom: true,
          name: '',
          lat: event.latLng.lat(),
          lng: event.latLng.lng(),
          formatted_address: '지도에서 선택된 위치',
          rating: 0,
          user_ratings_total: 0,
          photos: [],
          isPOI: false,
        });
      }
    });

    return () => listener.remove();
  }, [map]);

  return null;
};

export default MapClickHandler;
