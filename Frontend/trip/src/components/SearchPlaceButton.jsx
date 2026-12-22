import { nearby } from '../lib/mapsPlaces';
import React from 'react';
import { useMap, useMapsLibrary } from '@vis.gl/react-google-maps';
import './SearchPlaceButton.css';

const SearchPlaceButton = ({ type, onSearchResults, setShowButton, setActiveTab }) => {
  const map = useMap();
  const placesLib = useMapsLibrary('places');

  const handleSearch = async () => {
    if (!map || !placesLib) return;

    try {
      const results = await nearby(placesLib, map.getCenter(), 3000, type);
      const formatted = results
        .filter(p => p.rating >= 3.5 && p.user_ratings_total >= 50)
        .map(p => ({
          id: p.place_id, name: p.name, rating: p.rating, reviews: p.user_ratings_total,
          lat: p.geometry.location.lat(), lng: p.geometry.location.lng(),
          type, photos: p.photos, vicinity: p.vicinity,
        }));
      if (!formatted.length) {
        alert(type === 'restaurant' ? '조건(★3.5, 리뷰50+)을 만족하는 맛집이 없어요.' : '검색 결과가 없습니다.');
        return;
      }
      onSearchResults(formatted);
      setShowButton(false);
      setActiveTab('search');
      alert(`${formatted.length}개의 장소를 찾았습니다!`);
    } catch {
      alert('주변 검색에 실패했습니다. 지도 설정을 확인해 주세요.');
    }
  };

  return (
    <button
      onClick={handleSearch}
      className={`searchplace-btn ${type === 'restaurant' ? 'restaurant' : 'tour'}`}
    >
      {type === 'restaurant' ? '🍝 찐맛집' : '📷 관광명소'}
    </button>
  );
};

export default SearchPlaceButton;
