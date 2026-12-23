// MapPage.jsx
import React, { useState, useEffect, useRef } from 'react';
import { Map, Marker, APIProvider, useMap, useMapsLibrary } from '@vis.gl/react-google-maps';
import { Link } from 'react-router-dom';
import { useLocation } from 'react-router-dom';
import { useParams } from 'react-router-dom';
import { searchText } from '../lib/mapsPlaces';
import { dayCountOf, dayLabel, daySpan, fromDays, hasPlace, localDate, moveInMergedList, movePlace, toDays } from '../lib/itinerary';
import { isDemoPlace, registerDemoPlaces } from '../lib/demoPlaces';
import { authMessage } from '../lib/authSession';
import api from './Login/axiosConfig';
import { protectDraft } from './Login/authInterceptor';
import SearchBox from '../components/SearchBox';
import { DemoMap, DemoSearchBox } from '../components/DemoPlaces';
import MapRecenter from '../components/MapRecenter';
import HandleMapIdle from '../components/HandleMapIdle';
import SearchPlaceButton from '../components/SearchPlaceButton';
import TabButton from '../components/TabButton';
import SearchResultItem from '../components/SearchResultItem';

import ItineraryListNormal from '../components/ItineraryListNormal';
import ItineraryListOptimized from '../components/ItineraryListOptimized';

import DirectionsPolyline from '../components/DirectionsPolyline';

import FoodSidebar from '../components/FoodSidebar';
import NearbyFoodController from '../components/NearbyFoodController';

import MapClickHandler from '../components/MapClickHandler';
import './MapPage.css';
import './ItineraryPanel.css';

// 12/11
import ButtonGroup from 'react-bootstrap/ButtonGroup';
import Dropdown from 'react-bootstrap/Dropdown';
import SplitButton from 'react-bootstrap/SplitButton';

// 12/16
import useRouteLogic from './../pages/Route/useRouteLogic';

/* ============================================================
    🔥 AutoSearcher (검색어 자동 이동)
============================================================ */
const AutoSearcher = ({ keyword, onPlaceFound }) => {
  const map = useMap();
  const placesLib = useMapsLibrary("places");
  const handler = useRef(onPlaceFound);
  useEffect(() => { handler.current = onPlaceFound; }, [onPlaceFound]);

  useEffect(() => {
    if (!map || !placesLib || !keyword) return;
    let active = true;
    searchText(placesLib, keyword, 1).then(([place]) => {
      if (active && place) handler.current(place);
    }).catch(() => {
      if (active) console.warn("초기 장소 검색 실패");
    });
    return () => { active = false; };
  }, [map, placesLib, keyword]);

  return null;
};

/* ============================================================
    📍 MapPage 컴포넌트
============================================================ */
const MapPage = ({
  scheduleData,
  initialSearchKeyword,
  handleNearby,
  activeTab,
  setActiveTab,
  searchResults,
  setSearchResults,
  nearbyGoogleRestaurants,
  setNearbyGoogleRestaurants,
  recommendedRestaurants,
  itineraryByDay,
  setItineraryByDay,
  handleManualSearch,
  addToItinerary,
  handleMapClick,
  handleOptimize,
  removeFromItinerary,
  isOptimized,
  setIsOptimized,
  mapCenter,
  showButton,
  setShowButton,
  DAY_COLORS,
  API_KEY,
  demo, // 키 없는 로컬 예제 모드
  isLoading, // AI 일정을 받아 오는 중
  generationError, // AI 일정을 만들지 못한 이유
  isOptimizing,
  review, // 결과로 확인하는 일정과 그 출처. 의미는 map.jsx에 있다
  setReview,
}) => {
  // 사이드바 열림/닫힘 상태 관리 (기본값: true/열림)
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);

  // 토글 핸들러
  const toggleSidebar = () => {
    setIsSidebarOpen(prev => !prev);
  };

  // 빈 화면의 '장소 찾기'는 누르면 사라진다. 그때만 검색 입력으로, 입력에 둘 수 없으면 열린 탭으로 초점을 옮긴다.
  const searchBox = useRef(null);
  const sidebarTabs = useRef(null);
  const focusSearch = useRef(false);
  useEffect(() => {
    if (activeTab !== "search" || !focusSearch.current) return;
    focusSearch.current = false;
    const input = searchBox.current?.querySelector('input');
    input?.focus();
    if (!input || document.activeElement !== input) sidebarTabs.current?.querySelector('[aria-pressed="true"]')?.focus();
  }, [activeTab]);

  const location = useLocation();

  // 편집하는 동안에는 로그인이 끊겨도 로그인 화면으로 옮기지 않는다. 옮기면 초안이 사라진다.
  useEffect(() => protectDraft(), []);

  /* ===============================
    🍜 근처 음식점 상태
  =============================== */
  const [selectedPlace, setSelectedPlace] = useState(null);
  const [showFoodPanel, setShowFoodPanel] = useState(false);
  const [foodRadius, setFoodRadius] = useState(700);

  // 🔥 어떤 Day의 어떤 index 아래에 넣을지 저장
  const [foodInsertTarget, setFoodInsertTarget] = useState(null);

  const FOOD_MARKER_ICON = {
    url: "http://maps.google.com/mapfiles/ms/icons/blue-dot.png",
  };

  // ✅ "나의 일정 옆" 추천 패널 표시 여부
  const [showNearbyResult, setShowNearbyResult] = useState(false);

  /* ===============================
    ✅ 음식점 사진 URL 만들기
  =============================== */
  const getPhotoUrlFromPlace = (place, maxWidth = 500) => {
    if (!place?.photos || place.photos.length === 0) return null;
    const photo = place.photos[0];

    // 1) getUrl 함수가 있으면 그대로 사용
    if (typeof photo.getUrl === "function") {
      try {
        return photo.getUrl({ maxWidth, maxHeight: maxWidth });
      } catch {
        return null;
      }
    }
    return null;
  };

  /* ===============================
    🍜 장소 클릭 → 음식점 패널 오픈
    근러 음식점을 열면, 주변 추천 맛집은 닫는다.
  =============================== */
  const handleSelectPlaceForFood = (place, dayKey = null, index = null) => {
    if (demo) return; // 주변 음식점은 지도가 있어야 찾는다
    setSelectedPlace(place);
    setFoodInsertTarget(
      dayKey !== null && index !== null ? { dayKey, index } : null
    );
    setShowFoodPanel(true);
    setShowNearbyResult(false); // 상호 배타적 동작
  };

  const handleSelectDayForFood = (dayKey) => {
    if (demo) return;
    const dayPlaces = itineraryByDay[dayKey];
    if (!dayPlaces || dayPlaces.length === 0) return;

    const basePlace = dayPlaces[0];
    setSelectedPlace(basePlace);
    setFoodInsertTarget(null);
    setShowFoodPanel(true);
    setShowNearbyResult(false); // 상호 배타적 동작
  };

  // place가 itineraryByDay의 어디에 있는지 찾기
  const findPlacePosition = (place) => {
    if (!place?.id || !itineraryByDay) return null;
    for (const [dayKey, places] of Object.entries(itineraryByDay)) {
      const idx = (places || []).findIndex((p) => p.id === place.id);
      if (idx !== -1) return { dayKey, index: idx };
    }
    return null;
  };

  // 전체 순서 목록에서 눌러도 그 장소의 날짜와 자리를 기억한다
  const handleSelectInMergedList = (place) => {
    const pos = findPlacePosition(place);
    handleSelectPlaceForFood(place, pos?.dayKey, pos?.index);
  };

  /* ============================================================
     드래그 앤 드롭 핸들러 (Day 순서 변경 + 장소 이동)
  ============================================================ */
  const handleOnDragEnd = (result) => {
    const { source, destination, type } = result;

    // 드롭 대상이 없으면 리턴
    if (!destination) return;

    // 제자리 드래그면 무시
    if (
      source.droppableId === destination.droppableId &&
      source.index === destination.index
    ) return;

    // ✅ 1. Day(일차) 자체를 드래그해서 순서 변경 (type === 'DAY')
    if (type === 'DAY') {
      // (1) day1, day2... 키를 숫자 순서대로 정렬
      const dayKeys = Object.keys(itineraryByDay).sort((a, b) => {
        const numA = parseInt(a.replace('day', ''), 10);
        const numB = parseInt(b.replace('day', ''), 10);
        return numA - numB;
      });

      // (2) 현재 각 Day에 들어있는 "내용물(배열)"을 추출
      const dayValues = dayKeys.map(key => itineraryByDay[key]);

      // (3) 내용물 배열 순서 변경 (Day 1의 내용을 Day 2 자리로 등등)
      const [movedContent] = dayValues.splice(source.index, 1);
      dayValues.splice(destination.index, 0, movedContent);

      // (4) 변경된 순서대로 다시 객체 생성 (키는 day1, day2... 고정)
      const newItinerary = {};
      dayKeys.forEach((key, index) => {
        newItinerary[key] = dayValues[index];
      });

      setItineraryByDay(newItinerary);
      return;
    }

    // ✅ 2. 장소(Place) 드래그 로직 (기존 유지)
    const { droppableId: sourceId } = source;
    const { droppableId: destId } = destination;

    // (A) 최적화 전: 모든 날짜를 이어 붙인 단일 리스트
    if (sourceId === "normal-list" && destId === "normal-list") {
      setItineraryByDay(moveInMergedList(itineraryByDay, source.index, destination.index));
      return;
    }

    // (B) 최적화 후: Day 간 이동 또는 Day 내 이동
    setItineraryByDay(movePlace(itineraryByDay,
      { day: sourceId, index: source.index }, { day: destId, index: destination.index }));
  };

  // 일정 데이터 로깅
  useEffect(() => {
    if (scheduleData) {
      console.log("📦 전달받은 여행 일정:", scheduleData);
    } else {
      console.log("데이터가 없습니다.");
    }
  }, [scheduleData]);

   // 랭킹 페이지 넘어온 장소 처리
  useEffect(() => {
    // location.state에 placeToAdd가 있는지 확인
    if(location.state && location.state.placeToAdd) {
      const receivedPlace = location.state.placeToAdd;
      console.log("랭킹 페이지에서 장소 도착 : receivedPlace");

      // 탭을 '장소 찾기'로 변경
      if (setActiveTab) setActiveTab("search");

      if (setSearchResults) setSearchResults([receivedPlace]);

      // 2. 중요: 이미 추가했으므로 상태를 비워줌 (새로고침 시 중복 추가 방지)
      // history.replaceState를 사용하여 현재 페이지의 state를 초기화
      window.history.replaceState({}, document.title);
    }
  }, [location, setActiveTab, setSearchResults]);
  
  // 12/16 저장 로직
  const { schedules, currentRoute, loadedRouteId, detailError, checkAccount, handleGetRouteDetail, handleCreateRoute, handleUpdateRoute, title,
    startDate, endDate } = useRouteLogic();
  const { routeId } = useParams(); // URL에서 id 가져오기 (ex: /map/55)

  // 저장된 일정은 조회에 성공한 뒤에만 고칠 수 있다. 그 전에 저장하면 기존 일정이 지워진다.
  const canEdit = () => {
    if (!routeId || loadedRouteId === routeId) return true;
    const reason = detailError?.message ?? "잠시 뒤 새로고침해주세요.";
    alert(`저장된 일정을 불러오지 못해 수정할 수 없습니다. ${reason}${detailError?.canRetry ? " 새로고침하면 다시 불러옵니다." : ""}`);
    return false;
  };
  const [targetDay, setTargetDay] = useState('day1'); // 장소를 추가할 날
  const onAddPlace = (place) => {
    if (!canEdit()) return;
    if (demo && !isDemoPlace(place)) {
      alert("예제 모드에서는 예제 장소만 추가할 수 있습니다.");
      return;
    }
    addToItinerary(place, addDay);
  };

  // 화면에 있는 날은 모두 포함하고, 선택하거나 조회한 기간이 더 길면 그 기간에 맞춘다.
  const plannedDays = routeId ? daySpan(startDate, endDate) : (scheduleData?.diffDays ?? -1) + 1;
  const dayCount = dayCountOf(itineraryByDay, plannedDays);

  // 날짜를 고르지 않은 새 일정은 오늘부터 시작한다.
  const today = new Date();
  const lastDay = new Date(today);
  lastDay.setDate(today.getDate() + dayCount - 1);
  const schedule = scheduleData || { startDate: localDate(today), endDate: localDate(lastDay) };
  const DAY_KEYS = Array.from({ length: dayCount }, (_, i) => `day${i + 1}`);
  const addDay = DAY_KEYS.includes(targetDay) ? targetDay : 'day1';
  const totalItineraryCount = DAY_KEYS.reduce((acc, key) => {
    return acc + (itineraryByDay[key]?.length || 0);
  }, 0);
  const mergedBeforeOptimize = DAY_KEYS.flatMap(key => itineraryByDay[key] || []);
  const [showSaveMenu, setShowSaveMenu] = useState(false);
  const [showMerged, setShowMerged] = useState(false); // 결과를 날짜 구분 없이 볼지

  // 장소 등록부터 일정 저장이 끝날 때까지 한 번만 실행한다. 실패해도 편집 내용은 그대로 남는다.
  const [isSaving, setIsSaving] = useState(false);
  const saving = useRef(false);
  // 서버 응답(일정 조회, 장소 등록)으로 저장을 확인한 장소. 예제 장소를 다시 등록하지 않는 데만 쓴다.
  const storedPlaces = useRef(new Set());
  useEffect(() => {
    currentRoute?.places.flat().forEach((place) => storedPlaces.current.add(place.googlePlaceId));
  }, [currentRoute]);
  const submitRoute = async (send) => {
    if (saving.current) return;
    const demoPlaces = mergedBeforeOptimize.filter(isDemoPlace);
    if (demoPlaces.length > 0 && !demo) {
      alert("예제 장소는 실제 일정으로 저장할 수 없습니다. 예제 장소를 빼고 다시 시도해주세요.");
      return;
    }
    saving.current = true;
    setIsSaving(true);
    try {
      try {
        await registerDemoPlaces(api, demoPlaces, storedPlaces.current, checkAccount);
        checkAccount(); // 여기서 멈추면 저장 확인이 남아, 돌아왔을 때 장소를 다시 등록하지 않는다
      } catch (err) {
        alert(authMessage(err) ?? "예제 장소를 등록하지 못해 일정을 저장하지 않았습니다. 다시 시도해주세요.");
        return;
      }
      // 실패 원인이 사라진 장소일 수 있으므로 다음 시도에서는 모두 다시 등록한다.
      if (!await send()) storedPlaces.current.clear();
    } finally {
      saving.current = false;
      setIsSaving(false);
    }
  };

  const onSaveClick = () => {
    if (saving.current) return;
    if (totalItineraryCount === 0) {
      alert("장소를 한 곳 이상 추가한 뒤 저장해주세요.");
      return;
    }
    const tripTitle = prompt("여행 제목을 입력해주세요!", "나의 멋진 여행");
    if (!tripTitle) return;
    submitRoute(() => handleCreateRoute({
      title: tripTitle,
      startDate: schedule.startDate,
      endDate: schedule.endDate,
      schedule: toDays(itineraryByDay, dayCount)
    }));
  };
  // 1. 페이지 들어오면 기존 데이터 불러와서 채워넣기
  useEffect(() => {
    if (routeId) {
      handleGetRouteDetail(routeId);
      setIsOptimized(true);
    }
  }, [routeId]);

  // 2. 수정 완료 버튼 클릭 시. 제목과 기간은 조회한 값을 유지한다.
  const onUpdateClick = () => {
    if (!canEdit()) return;
    submitRoute(() => handleUpdateRoute(routeId, { title, startDate, endDate, schedule: toDays(itineraryByDay, dayCount) }));
  };

  // 조회에 성공한 일정만 화면에 반영한다. 조회 전 초기값으로 편집 내용을 덮지 않는다.
  useEffect(() => {
    if (!currentRoute) return;
    const saved = fromDays(schedules);
    setItineraryByDay(saved);
    setReview({ source: 'saved', itinerary: saved });
  }, [currentRoute, schedules, setItineraryByDay, setReview]);

  // 저장된 일정은 조회한 내용이 화면에 반영된 뒤부터 다룬다.
  const isReady = !routeId || (loadedRouteId === routeId && review !== null);
  // 최적화했거나 현재 순서를 유지하기로 한 뒤 바뀌지 않은 일정만 저장 단계로 넘긴다.
  const reviewing = isReady && totalItineraryCount > 0 && review?.itinerary === itineraryByDay;
  const isBusy = isOptimizing || isSaving;
  const onKeepOrder = () => setReview({ source: 'manual', itinerary: itineraryByDay });
  // 단계가 바뀌면 같은 자리의 버튼 동작도 바뀐다. 더블클릭의 두 번째 클릭은 무시한다.
  const firstClick = (run) => (event) => { if (!(event?.detail > 1)) run(); };

  // 목록 대신 보여 줄 안내. 장소가 있으면 null
  const findPlaces = { label: "장소 찾기", run: () => { focusSearch.current = true; setActiveTab("search"); } };
  const getNotice = () => {
    if (!isReady) {
      return detailError
        ? { role: "alert", title: "일정을 불러오지 못했습니다", text: detailError.message,
          action: detailError.canRetry && { label: "다시 불러오기", run: () => handleGetRouteDetail(routeId) } }
        : { role: "status", title: "일정을 불러오는 중입니다", text: "잠시만 기다려주세요." };
    }
    if (totalItineraryCount > 0) return null;
    if (isLoading) return { role: "status", title: "AI 일정을 만드는 중입니다", text: "완성되면 여기에 표시합니다." };
    if (generationError) {
      return { role: "alert", title: "AI 일정을 만들지 못했습니다", text: `${generationError} 장소를 직접 찾아 담을 수도 있습니다.`, action: findPlaces };
    }
    return { title: "아직 담은 장소가 없습니다", text: `가고 싶은 곳을 담으면 ${dayCount}일 코스를 만들 수 있습니다.`, action: findPlaces };
  };
  const notice = getNotice();

  const getNote = () => {
    if (!reviewing && review) {
      return `확인한 뒤 일정이 바뀌었습니다. ${demo ? "다시 나누거나" : "다시 최적화하거나"} 현재 순서를 유지해 확인해주세요.`;
    }
    if (!reviewing) {
      return demo ? "예제 규칙으로 날짜만 나눕니다. 실제 경로 계산이 아닙니다." : "최적화하거나 현재 순서를 유지한 뒤 저장할 수 있습니다.";
    }
    return {
      optimized: demo
        ? "예제 규칙으로 나눈 결과입니다. 실제 이동 경로는 계산하지 않았습니다."
        : `${dayCount}일 코스로 최적화한 결과입니다. 확인한 뒤 저장해주세요.`,
      manual: "직접 정한 순서입니다. 이동 경로는 계산하지 않았습니다.",
      saved: "저장된 일정입니다. 지금 순서로 수정할 수 있습니다.",
      ai: "AI가 만든 일정입니다. 확인한 뒤 저장해주세요.",
    }[review.source];
  };
  const note = getNote();

  const getPrimaryLabel = () => {
    if (isOptimizing) return demo ? "나누는 중입니다" : "최적화하는 중입니다";
    if (isSaving) return "저장하는 중입니다";
    if (!reviewing) return demo ? `${dayCount}일 예제로 나누기` : `${dayCount}일 코스로 최적화하기`;
    return routeId ? "수정하기" : "일정 저장하기";
  };
  const primaryLabel = getPrimaryLabel();

  // 예제 모드에서는 Google 지도 스크립트를 불러오지 않는다.
  const Provider = demo ? React.Fragment : APIProvider;
  const providerProps = demo ? {} : { apiKey: API_KEY, libraries: ["places"] };

  return (
    <Provider {...providerProps}>
      <div className="mappage-container">
        {/* 🔍 검색창 */}
        <div className="searchbox-overlay" ref={searchBox} style={{
          left: isSidebarOpen ? 'calc(50% + 200px)' : '50%',
          transition: 'left 0.3s ease'
        }}>
          {demo
            ? <DemoSearchBox initialKeyword={initialSearchKeyword} onResults={setSearchResults} />
            : <SearchBox onPlaceSelect={handleManualSearch} />}
        </div>

        {/* 사이드바 + 패널 컨테이너 */}
        <div className={`sidebar-container ${isSidebarOpen ? 'open' : 'closed'}`} inert={!isSidebarOpen}>
          <div className="sidebar rp-planner">
            <div className="sidebar-tabs" ref={sidebarTabs}>
              <TabButton isActive={activeTab === "search"} onClick={() => setActiveTab("search")}>
                장소 찾기
              </TabButton>
              <TabButton isActive={activeTab === "itinerary"} onClick={() => setActiveTab("itinerary")}>
                나의 일정 ({totalItineraryCount})
              </TabButton>
            </div>

            {isReady && dayCount > 1 && (
              <div className="rp-days" role="group" aria-labelledby="rp-days-label">
                <span className="rp-days-label" id="rp-days-label">장소를 추가할 날</span>
                <div className="rp-day-options">
                  {DAY_KEYS.map((key, i) => (
                    <button key={key} type="button" className="rp-day" aria-pressed={key === addDay} onClick={() => setTargetDay(key)}>
                      <span>{i + 1}일차</span>
                      <small>{dayLabel(routeId ? startDate : schedule.startDate, i)}</small>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* 검색 탭 */}
            {activeTab === "search" && (
              <div className="search-tab">
                <p className="search-tip">{demo ? "상단에서 예제 장소를 검색해 추가하세요." : "상단 검색창 또는 아래 버튼으로 주변을 찾아보세요."}</p>
                {!demo && <div className="search-buttons">
                  <SearchPlaceButton type="restaurant" onSearchResults={setSearchResults} setShowButton={setShowButton} setActiveTab={setActiveTab} />
                  <SearchPlaceButton type="tourist_attraction" onSearchResults={setSearchResults} setShowButton={setShowButton} setActiveTab={setActiveTab} />
                </div>}
                <div className="search-results-box">
                  {searchResults.length === 0 ? (
                    <p className="search-empty">검색 결과가 여기에 표시됩니다.</p>
                  ) : (
                    <ul className="search-results-list">
                      {searchResults.map((place) => (
                        <SearchResultItem key={place.id} place={place} onAdd={onAddPlace} />
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}

            {/* 일정 탭 */}
            {activeTab === "itinerary" && (
              <div className="itinerary-tab">
                {reviewing && (
                  <div className="rp-views" role="group" aria-label="일정 보기 방식">
                    <button type="button" aria-pressed={!showMerged} onClick={() => setShowMerged(false)}>날짜별</button>
                    <button type="button" aria-pressed={showMerged} onClick={() => setShowMerged(true)}>전체 순서</button>
                  </div>
                )}
                {!notice && <p className="rp-note" role="status">{note}</p>}
                <div className="itinerary-scroll">
                  {notice ? (
                    <div className="rp-empty" role={notice.role}>
                      <strong>{notice.title}</strong>
                      <p>{notice.text}</p>
                      {notice.action && <button type="button" onClick={notice.action.run}>{notice.action.label}</button>}
                    </div>
                  ) : reviewing && showMerged ? (
                    <ItineraryListNormal
                      list={mergedBeforeOptimize}
                      handleOnDragEnd={handleOnDragEnd}
                      removeFromItinerary={removeFromItinerary}
                      onSelectPlace={handleSelectInMergedList}
                    />
                  ) : (
                    <ItineraryListOptimized
                      itineraryByDay={itineraryByDay}
                      setItineraryByDay={setItineraryByDay}
                      removeFromItinerary={removeFromItinerary}
                      DAY_COLORS={DAY_COLORS}
                      onSelectDay={handleSelectDayForFood}
                      onSelectPlace={handleSelectPlaceForFood}
                      // 🔥 [핵심] MapPage의 드래그 핸들러를 전달
                      onDragEnd={handleOnDragEnd}
                    />
                  )}
                </div>

                {!notice && (
                  <div className="rp-actions">
                    <div className="save-dropdown-wrapper">
                      <button type="button" className="rp-primary" disabled={isBusy}
                        onClick={firstClick(!reviewing ? handleOptimize : routeId ? onUpdateClick : onSaveClick)}>
                        {primaryLabel}
                      </button>
                      {reviewing && !demo && (
                        <button type="button" className="btn-save-toggle" aria-label="다른 동작 보기" aria-expanded={showSaveMenu}
                          onClick={() => setShowSaveMenu((prev) => !prev)}>▼</button>
                      )}
                      {reviewing && !demo && showSaveMenu && (
                        <div className="save-dropdown-menu">
                          <button type="button" className="save-dropdown-item" onClick={() => {
                              handleNearby();
                              setShowNearbyResult(true);
                              setShowFoodPanel(false);
                              setShowSaveMenu(false);
                            }}>
                            주변 맛집 찾기
                          </button>
                        </div>
                      )}
                    </div>
                    <button type="button" className="rp-secondary" disabled={isBusy}
                      onClick={firstClick(reviewing ? handleOptimize : onKeepOrder)}>
                      {!reviewing ? "현재 순서 유지" : demo ? "예제로 다시 나누기" : "다시 최적화"}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 패널들 */}
          {showNearbyResult && (
            <div className="nearby-panel">
              <div className="nearby-tabs">
                <button className="nearby-tab-btn active">🍽️ 주변 추천 맛집</button>
                <button className="nearby-close-btn" onClick={() => setShowNearbyResult(false)}>✕</button>
              </div>
              <div className="nearby-tab">
                <div className="nearby-scroll">
                  {recommendedRestaurants.length === 0 ? (
                    <p className="nearby-empty">추천 결과가 없습니다.</p>
                  ) : (
                    recommendedRestaurants.map((restaurant) => (
                      <SearchResultItem key={restaurant.id || restaurant.placeId || restaurant.place_id} place={restaurant} onAdd={onAddPlace} />
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {showFoodPanel && (
              <FoodSidebar
                basePlace={selectedPlace}
                restaurants={nearbyGoogleRestaurants}
                radius={foodRadius}
                onRadiusChange={setFoodRadius}
                onClose={() => setShowFoodPanel(false)}
                onAddRestaurant={(restaurant) => {
                  if (!foodInsertTarget) {
                    alert("추가할 위치를 정하려면 일정에서 관광지를 먼저 클릭해주세요!");
                    return;
                  }
                  const { dayKey, index } = foodInsertTarget;
                  const photoUrl = getPhotoUrlFromPlace(restaurant);
                  const newItem = {
                    id: restaurant.id || Date.now().toString(),
                    placeId: restaurant.placeId,
                    name: restaurant.name,
                    rating: restaurant.rating,
                    reviews: restaurant.reviews,
                    lat: restaurant.lat,
                    lng: restaurant.lng,
                    vicinity: restaurant.vicinity,
                    formatted_address: restaurant.vicinity,
                    photoUrl: photoUrl,
                    photos: restaurant.photos ?? [], // 사진 출처도 함께 옮긴다
                    type: "restaurant",
                  };
                  if (hasPlace(itineraryByDay, newItem)) {
                    alert("이미 일정에 추가된 음식점입니다.");
                    return;
                  }
                  const updatedDay = [...(itineraryByDay[dayKey] || [])];
                  updatedDay.splice(index + 1, 0, newItem);
                  setItineraryByDay({
                    ...itineraryByDay,
                    [dayKey]: updatedDay,
                  });
                }}
              />
            )}
        </div>

        <button type="button" className="sidebar-toggle-btn rp-fold" onClick={toggleSidebar} title={isSidebarOpen ? "지도 넓게 보기" : "사이드바 열기"}
          aria-label={isSidebarOpen ? "사이드바 접기" : "사이드바 열기"} aria-expanded={isSidebarOpen}>
          {isSidebarOpen ? '◀' : '▶'}
        </button>

        <div className="map-container">
          {demo ? <DemoMap /> : <Map
            defaultCenter={{ lat: 37.5551, lng: 126.9707 }}
            defaultZoom={13}
            gestureHandling="greedy"
            disableDefaultUI={false}
            onClick={handleMapClick}
            mapTypeControl={false}
            streetViewControl={false}
          >
            <MapClickHandler onPlaceSelect={onAddPlace} />
            {initialSearchKeyword && (
              <AutoSearcher keyword={initialSearchKeyword} onPlaceFound={handleManualSearch} />
            )}
            {showFoodPanel && selectedPlace && !showNearbyResult && (
              <NearbyFoodController selectedPlace={selectedPlace} radius={foodRadius} onResults={setNearbyGoogleRestaurants} />
            )}
            <MapRecenter center={mapCenter} />
            <HandleMapIdle onIdle={() => setShowButton(true)} />
            
            {showButton && activeTab === "search" && (
              <div className="reSearch-btn-box" style={{ backgroundColor: '#ffffff', padding: '8px 8px', borderRadius: '6px', display: 'inline-block' }}>
                <span style={{ fontSize: '12px', color: '#000000ff' }}>Tip. 원하는 장소에 핀트를 찍어서 나의 일정에도 추가할 수 있습니다.</span>
              </div>
            )}

            {/* 마커 렌더링 */}
            {activeTab === "search" && searchResults.map((place) => (
                <Marker key={place.id} position={{ lat: place.lat, lng: place.lng }} onClick={() => onAddPlace(place)} />
            ))}

            {activeTab === "itinerary" && !isOptimized && mergedBeforeOptimize.map((place, index) => (
                <Marker key={place.id} position={{ lat: place.lat, lng: place.lng }} label={{ text: String(index + 1), color: "#fff" }} onClick={() => handleSelectPlaceForFood(place)} />
            ))}

            {activeTab === "itinerary" && isOptimized && DAY_KEYS.map((dayKey, dayIndex) => {
                const dayPlaces = itineraryByDay[dayKey];
                if (!dayPlaces || dayPlaces.length === 0) return null;
                return (
                  <React.Fragment key={dayKey}>
                    {dayPlaces.map((place, idx) => (
                      <Marker key={place.id} position={{ lat: place.lat, lng: place.lng }} label={{ text: `${dayIndex + 1}-${idx + 1}`, color: "#fff", fontSize: "11px", fontWeight: "bold" }} onClick={() => {
                          const pos = findPlacePosition(place);
                          if (pos) handleSelectPlaceForFood(place, pos.dayKey, pos.index);
                          else handleSelectPlaceForFood(place);
                        }} />
                    ))}
                    {dayPlaces.map((place, idx) => {
                      if (idx === dayPlaces.length - 1) return null;
                      return <DirectionsPolyline key={`${dayKey}-route-${idx}`} origin={{ lat: dayPlaces[idx].lat, lng: dayPlaces[idx].lng }} destination={{ lat: dayPlaces[idx + 1].lat, lng: dayPlaces[idx + 1].lng }} color={DAY_COLORS[dayIndex % DAY_COLORS.length]} />;
                    })}
                  </React.Fragment>
                );
              })}

            {showFoodPanel && nearbyGoogleRestaurants.map((r) => (
                <Marker key={r.id || r.place_id} position={{ lat: r.lat, lng: r.lng }} icon={FOOD_MARKER_ICON} />
            ))}
          </Map>}
        </div>
      </div>
    </Provider>
  );
};
export default MapPage;
