import { useEffect, useRef, useState } from 'react';
import { useMap, useMapsLibrary } from '@vis.gl/react-google-maps';
import { nearby } from '../lib/mapsPlaces';
import './SearchPlaceButton.css';

const categories = { restaurant: '맛집', tourist_attraction: '관광명소' };

function NearbySearch({ results, onSearchResults, setShowButton }) {
  const map = useMap();
  const placesLib = useMapsLibrary('places');
  const [query, setQuery] = useState(null);
  const request = useRef(0);

  // 탭을 닫거나 검색창에서 새 장소를 고르면 이전 주변 검색은 화면을 바꾸지 않는다.
  useEffect(() => () => { request.current++; }, [results]);

  const search = async type => {
    const id = ++request.current;
    setQuery({ type, results, pending: true });
    try {
      const places = await nearby(placesLib, map.getCenter(), 3000, type);
      if (request.current !== id) return;
      const matches = places
        .filter(p => p.rating >= 3.5 && p.user_ratings_total >= 50)
        .map(p => ({
          id: p.place_id, name: p.name, rating: p.rating, reviews: p.user_ratings_total,
          lat: p.geometry.location.lat(), lng: p.geometry.location.lng(),
          type, photos: p.photos, vicinity: p.vicinity,
        }));
      setQuery({ type, results: matches });
      onSearchResults(matches);
      setShowButton(false);
    } catch {
      if (request.current === id) setQuery({ type, results, failed: true });
    }
  };

  const current = query && query.results === results ? query : null;
  const label = categories[current?.type];
  return (
    <>
      <div className="search-buttons" aria-label="지도 중심에서 3km 이내 검색" role="group">
        {Object.entries(categories).map(([type, name]) => (
          <button key={type} type="button" disabled={!map || !placesLib || (current?.pending && current.type === type)}
            className={`searchplace-btn ${type === 'restaurant' ? 'restaurant' : 'tour'}`}
            data-selected={current?.type === type && !current.failed} onClick={() => search(type)}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {type === 'restaurant'
                ? <path d="M4 3v5a3 3 0 0 0 6 0V3M7 3v18M19 3c-3 1-4 6-4 10h4m0 8V3" />
                : <path d="m2 9 10-6 10 6H2Zm3 3v6m5-6v6m4-6v6m5-6v6M2 21h20" />}
            </svg>
            주변 {name}
          </button>
        ))}
      </div>
      <div className="rp-search-status" role="status" aria-atomic="true">
        {current?.pending ? `주변 ${label} 찾는 중…` :
          current?.failed ? `검색에 실패했어요. 다시 시도해 주세요.${results.length ? ' 이전 결과를 표시합니다.' : ''}` :
          results.length ? <><strong>{label || '검색 결과'} <b>{results.length}곳</b></strong>
            {label && <span>반경 3km · 평점 3.5 이상 · 리뷰 50+</span>}</> :
            label ? `반경 3km에 평점 3.5 이상, 리뷰 50개 이상인 ${label} 결과가 없어요.` :
              '지도를 움직여 원하는 지역에서 찾아보세요.'}
      </div>
    </>
  );
}

export default NearbySearch;
