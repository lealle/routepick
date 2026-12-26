import React, { useState, useEffect, useMemo } from 'react';
import { DAY_COLORS } from './lib/routePalette.js';
import MapDetailPage from './pages/MapDetailPage.jsx'; 
import { Link, useLocation, useParams } from 'react-router-dom';
import useRouteLogic from './pages/Route/useRouteLogic.jsx'; 
import { isApiTargetUnconfirmed, isDemoMode } from './lib/demoPlaces.js';
import { ApiTargetNotice } from './components/DemoPlaces';
import { mapDayInfo } from './lib/dayInfo.js';
import { daySpan, distinctDays, fromDays } from './lib/itinerary.js';
import { hasPosition } from './lib/placeDetails.js';
import { loginPath } from './lib/loginReturn.js';
import { useAuth } from './pages/Login/AuthContext';
import './mapdetail.css';

const API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
const DEMO = isDemoMode(import.meta.env);
const DEFAULT_CENTER = { lat: 37.5551, lng: 126.9707 };

// 조회한 장소를 읽기 전용 화면의 장소 모양으로 바꾼다.
const toSavedPlace = (place) => ({
  id: place.place_id || place.id, // PlacePhoto가 이 장소 ID로 사진을 새로 받는다
  name: place.name,
  address: place.formatted_address,
  lat: place.lat,
  lng: place.lng,
  rating: place.rating,
  reviews: place.reviews,
  type: 'saved',
  types: place.types,
  isCustom: place.isCustom,
  stayMin: place.stayMin,
  optional: place.optional,
  travel: place.travel,
  returnTravel: place.returnTravel,
});

const App = () => {
  // 1. URL 파라미터 및 Location 정보
  const { id } = useParams();
  const location = useLocation();
  const detailId = id || location.state?.detailId;

  // 🔥 [Hook 사용] useRouteLogic에서 필요한 함수와 상태를 가져옵니다.
  const { 
    handleGetRouteDetail, 
    schedules: hookSchedule, 
    savedDayInfo,
    title: hookTitle,
    startDate: hookStartDate,
    endDate: hookEndDate,
    currentRoute,
    detailError
  } = useRouteLogic();

  const { user } = useAuth();
  const isOwner = Boolean(user?.memberId) && currentRoute?.memberId === user.memberId; // 저장은 서버도 작성자에게만 허락한다

  const [attempt, setAttempt] = useState(0);
  // 조회 결과는 요청별로 구분한다. 일정이나 시도가 바뀌면 새 결과가 올 때까지 로딩이다.
  const request = `${detailId}#${attempt}`;
  const [outcome, setOutcome] = useState({});
  const status = outcome.request === request ? outcome.status : 'loading'; // loading | ready | failed
  const retry = () => setAttempt((n) => n + 1);

  // ============================================================
  // 📡 [Effect 1] 상세 정보 요청 (useRouteLogic 활용)
  // ============================================================
  useEffect(() => {
    if (!detailId) return;
    // 다른 일정으로 옮기거나 다시 시도하면 이전 조회의 결과는 무시한다.
    let active = true;
    const finish = (status) => { if (active) setOutcome({ request, status }); };
    Promise.resolve(handleGetRouteDetail(detailId))
      .then((loaded) => finish(loaded ? 'ready' : 'failed'))
      .catch(() => finish('failed'));
    return () => { active = false; };
  }, [detailId, request]);

  // 화면에 보일 값은 조회 결과에서 바로 계산한다.
  const scheduleData = hookStartDate && hookEndDate
    ? { title: hookTitle, startDate: hookStartDate, endDate: hookEndDate, diffDays: daySpan(hookStartDate, hookEndDate) - 1 }
    : null;
  const itineraryByDay = useMemo(() => fromDays(distinctDays(hookSchedule.map((day) => day.map(toSavedPlace)))), [hookSchedule]);
  const dayInfo = useMemo(() => mapDayInfo(savedDayInfo, toSavedPlace), [savedDayInfo]);
  const mapCenter = useMemo(() => {
    const first = Object.values(itineraryByDay).flat().find(hasPosition);
    return first ? { lat: first.lat, lng: first.lng } : DEFAULT_CENTER;
  }, [itineraryByDay]);

  if (detailId && status === 'failed') {
    const needsLogin = detailError?.kind === 'login';
    const canRetry = detailError?.canRetry !== false;
    return (
      <div className="trip-failed" role="alert">
        <h2>여행 일정을 불러오지 못했습니다.</h2>
        <p>{detailError?.message}</p>
        {needsLogin && <Link to={loginPath(window.location)} className="trip-failed-main">로그인</Link>}
        {canRetry && <button type="button" className="trip-failed-main" onClick={retry}>다시 시도</button>}
        <Link to="/history" className={needsLogin || canRetry ? 'trip-failed-sub' : 'trip-failed-main'}>내 일정 목록</Link>
      </div>
    );
  }

  if (detailId && (status === 'loading' || !scheduleData)) {
    return (
      <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', backgroundColor: '#f8f9fa' }}>
        <h2 style={{color: '#333'}}>✈️ 여행 정보를 불러오는 중입니다...</h2>
        <div className="loading-spinner" style={{ marginTop: '20px', width: '40px', height: '40px', border: '4px solid #ddd', borderTop: '4px solid #7C97FE', borderRadius: '50%', animation: 'spin 1s linear infinite' }}></div>
        <style>{`@keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }

  return (
    <MapDetailPage
      scheduleData={scheduleData}
      itineraryByDay={itineraryByDay}
      dayInfo={dayInfo}
      mapCenter={mapCenter}
      DAY_COLORS={DAY_COLORS}
      API_KEY={API_KEY}
      demo={DEMO}
      isOwner={isOwner}
    />
  );
};

const MapDetail = () => (isApiTargetUnconfirmed(import.meta.env) ? <ApiTargetNotice /> : <App />);

export default MapDetail;
