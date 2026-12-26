import { useEffect, useRef, useState } from 'react';
import { useMap, useMapsLibrary } from '@vis.gl/react-google-maps';
import { nearby } from '../lib/mapsPlaces';
import { inView, searchArea } from '../lib/mapView';
import { NEARBY_KINDS } from '../lib/nearbyKinds';
import './SearchPlaceButton.css';

/**
 * 지도에 보이는 곳에서 찾는다. stops는 일정에 담은 장소다. 지도가 너무 넓으면 그중 가까운 곳으로 다가가 찾고,
 * 그때 지도를 옮길 곳을 onMove에 넘긴다. onPick이 있으면 여기서 찾지 않고 고른 종류만 넘긴다.
 */
function NearbySearch({ results, stops = [], onSearchResults, setShowButton, onMove, onPick }) {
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
      // Google은 원 안에서만 찾아 준다. 화면을 다 덮는 원으로 찾고 화면 밖의 장소는 뺀다.
      const { view, focus } = searchArea(map, stops, NEARBY_KINDS[type]);
      if (focus) onMove(focus);
      const places = await nearby(placesLib, { lat: view.lat, lng: view.lng }, Math.ceil(view.radius), type);
      if (request.current !== id) return;
      const matches = places
        .filter(p => p.rating >= 3.5 && p.user_ratings_total >= 50)
        .map(p => ({
          id: p.place_id, name: p.name, rating: p.rating, reviews: p.user_ratings_total,
          lat: p.geometry.location.lat(), lng: p.geometry.location.lng(),
          type, photos: p.photos, vicinity: p.vicinity,
        }))
        .filter(p => inView(view, p));
      setQuery({ type, results: matches });
      onSearchResults(matches);
      setShowButton(false);
    } catch {
      if (request.current === id) setQuery({ type, results, failed: true });
    }
  };

  const current = query && query.results === results ? query : null;
  const label = NEARBY_KINDS[current?.type]?.name;
  return (
    <>
      <div className="search-buttons" aria-label="보이는 지도 안에서 찾기" role="group">
        {Object.entries(NEARBY_KINDS).map(([type, { name }]) => (
          <button key={type} type="button" disabled={!map || !placesLib || (current?.pending && current.type === type)}
            className={`searchplace-btn ${type === 'restaurant' ? 'restaurant' : 'tour'}`}
            data-selected={current?.type === type && !current.failed} onClick={() => (onPick ?? search)(type)}>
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
            {label && <span>보이는 지도 안 · 평점 3.5 이상 · 리뷰 50+</span>}</> :
            label ? `보이는 지도 안에 평점 3.5 이상, 리뷰 50개 이상인 ${label} 결과가 없어요. 지도를 옮기거나 넓혀 보세요.` :
              '지도를 움직여 원하는 지역에서 찾아보세요.'}
      </div>
    </>
  );
}

export default NearbySearch;
