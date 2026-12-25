// components/MapClickHandler.jsx
import { getDetails } from '../lib/mapsPlaces';
import { notify } from '../lib/notify';
import { useEffect, useRef } from 'react';
import { useMap, useMapsLibrary } from '@vis.gl/react-google-maps';

const MapClickHandler = ({ onPlaceSelect }) => {
  const map = useMap();
  const placesLib = useMapsLibrary("places");

  // 화면이 다시 그려져도 진행 중인 장소 조회를 버리지 않고, 끝나면 최신 일정에 추가한다.
  const select = useRef(onPlaceSelect);
  useEffect(() => { select.current = onPlaceSelect; }, [onPlaceSelect]);

  useEffect(() => {
    if (!map || !placesLib) return;

    // 지도 클릭 이벤트 리스너 등록
    let active = true;
    const listener = map.addListener('click', async (event) => {
      // 1. 기본 말풍선 방지
      event.stop();

      // -------------------------------------------------
      // 케이스 A: POI(장소 아이콘) 클릭
      // -------------------------------------------------
      if (event.placeId) {
        try {
          const place = await getDetails(placesLib, event.placeId);
          if (!active || !place) return;
          const added = select.current({
            id: place.place_id, name: place.name,
            lat: place.geometry.location.lat(), lng: place.geometry.location.lng(),
            formatted_address: place.formatted_address, rating: place.rating || 0,
            reviews: place.user_ratings_total || 0, photos: place.photos,
            types: place.types, isPOI: true,
          });
          if (added) notify(`${place.name || '선택한 장소'} · 일정에 추가했어요.`, 'success');
        } catch {
          if (active) notify('장소 정보를 가져올 수 없습니다.', 'error');
        }
      }
      // -------------------------------------------------
      // 케이스 B: 빈 땅 클릭
      // -------------------------------------------------
      else if (event.latLng) {
        const lat = event.latLng.lat();
        const lng = event.latLng.lng();

        // 🔥 1. 이름을 입력받는 팝업창 띄우기
        const userInput = window.prompt("이 장소의 이름을 입력해주세요:", "나만의 장소");

        // 🔥 2. '취소'를 눌렀다면 추가하지 않음
        if (userInput === null) return;

        // 🔥 3. 입력값이 없으면 기본값 사용, 있으면 입력값 사용
        const placeName = userInput.trim() === "" ? "사용자 지정 위치" : userInput.slice(0, 100); // 서버가 받는 최대 길이

        const customPlace = {
          id: `custom-${Date.now()}`,
          isCustom: true,
          name: placeName,
          lat: lat,
          lng: lng,
          formatted_address: "지도에서 선택된 위치",
          rating: 0,
          user_ratings_total: 0,
          photos: [],
          isPOI: false
        };

        select.current(customPlace);
      }
    });

    // 컴포넌트 사라질 때 리스너 제거 (필수)
    return () => { active = false; listener.remove(); };

  }, [map, placesLib]);

  return null; // 화면에 아무것도 그리지 않음 (로직만 담당)
};

export default MapClickHandler;
