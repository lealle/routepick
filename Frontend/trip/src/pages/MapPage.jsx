// MapPage.jsx
import React, { useState, useEffect, useRef, useSyncExternalStore } from 'react';
import { DragDropContext, Droppable } from '@hello-pangea/dnd';
import { Map, Marker, APIProvider, ControlPosition, useMap, useMapsLibrary } from '@vis.gl/react-google-maps';
import { FiArrowUpRight, FiHome } from 'react-icons/fi';
import { Link, useNavigate } from 'react-router-dom';
import { useLocation } from 'react-router-dom';
import { useParams } from 'react-router-dom';
import { scrollToDay, scrollToStop } from '../lib/scrollToStop';
import { autoScroll, followDay, keepScroll, showMoved, spotOf } from '../lib/dayDrop';
import { receivedPlace, searchText } from '../lib/mapsPlaces';
import { calendarDay, dayCountOf, daySpan, findPlace, fromDays, googlePlaceIdOf, hasPlace, localDate, lockAssigned, lockDay, moveInMergedList, movePlace, sameOrder, toDays, unlockDay } from '../lib/itinerary';
import { clearedTravels, dayInfoPlaces, dropStaleTravel, savedValues } from '../lib/dayInfo';
import { ask, askYes } from '../lib/ask';
import { courseWarnings, warningsText } from '../lib/courseCheck';
import { moveLock, pickAlternatives, swapPlace, undoSwap } from '../lib/alternatives';
import { setDayTime, setPlaceTime } from '../lib/dayTime';
import { changeLodging, clearNightTravel, findLodging, lodgingsOf, nightsText } from '../lib/lodging';
import { hasOptional, setOptional } from '../lib/needs';
import { addPlan, alsoOnOtherDays, chosenPlans, droppedDaysQuestion, keepDays, moveDay, otherPlanCount, plansOf, removePlan, sameItinerary, switchPlan } from '../lib/dayPlans';
import { buildPlans, fillTimes, forgetSpare, insertStop, keepRemoved } from '../lib/planBuilder';
import { planNames } from '../lib/planNames';
import { keepShowPhotos, readShowPhotos } from '../lib/listPhotos';
import { timeBetween } from '../lib/routeTimes';
import { isDemoPlace, registerDemoPlaces } from '../lib/demoPlaces';
import { authMessage, needsLogin } from '../lib/authSession';
import { draftPlaceIds, draftReset, draftSize, dropFound, findDraft, findOther, isFirstLogin, isGuestCopy, keepDraft, loginCount, offerDraft, openDraft } from '../lib/draft';
import { confirmLeave, warnBeforeLeave } from '../lib/leaveGuard';
import { hasPosition, loadPlaceDetails } from '../lib/placeDetails';
import { notify } from '../lib/notify';
import api from './Login/axiosConfig';
import { protectDraft } from './Login/authInterceptor';
import SearchBox from '../components/SearchBox';
import { DemoMap, DemoSearchBox } from '../components/DemoPlaces';
import MapRecenter from '../components/MapRecenter';
import HandleMapIdle from '../components/HandleMapIdle';
import NearbySearch from '../components/SearchPlaceButton';
import PlacePin from '../components/PlacePin';
import PlaceInfo from '../components/PlaceInfo';
import UndoRemove from '../components/UndoRemove';
import NearbyAlternatives from '../components/NearbyAlternatives';
import CourseWarnings from '../components/CourseWarnings';
import LodgingAction from '../components/LodgingAction';
import LodgingLayer from '../components/LodgingLayer';
import RouteLegend from '../components/RouteLegend';
import DayPlans from '../components/DayPlans';
import MissedStops from '../components/MissedStops';
import TabButton from '../components/TabButton';
import TripInfoForm from '../components/TripInfoForm';
import { useAuth } from './Login/AuthContext';
import SearchResultItem from '../components/SearchResultItem';

import ItineraryListNormal from '../components/ItineraryListNormal';
import ItineraryListOptimized from '../components/ItineraryListOptimized';

import DirectionsPolyline from '../components/DirectionsPolyline';

import FoodSidebar from '../components/FoodSidebar';
import NearbyFoodController from '../components/NearbyFoodController';
import TripCover from '../components/TripCover';
import PhoneFinder from '../components/PhoneFinder';
import PlanComparison from '../components/PlanComparison';
import { sheetGrip } from '../lib/sheetGrip';
import './PhoneSheet.css';
import { closeOnBack, dropLeftover } from '../lib/backClose';
import { areaOf } from '../lib/mapView';
import { NEARBY_KINDS } from '../lib/nearbyKinds';
import { hoursOn } from '../lib/openingHours';
import { phoneSize, watchSize } from '../lib/phoneLayout';
import { distanceText, seatFor } from '../lib/seat';

import MapClickHandler from '../components/MapClickHandler';
import './MapPage.css';
import './ItineraryPanel.css';
import './PhoneItinerary.css';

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
// 보관한 때를 '12/25 21:40'처럼 보인다
const draftTime = (at) => {
  const date = new Date(at);
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getMonth() + 1}/${date.getDate()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

const MAX_TRIP_DAYS = 5; // 새 일정 달력(OwnCalendar)과 같은 한도
const SEARCH_RADIUS = 900; // m. 검색한 곳이 한 곳이어도 둘레가 이만큼 보인다

const MapPage = ({
  scheduleData,
  initialSearchKeyword,
  handleNearby,
  activeTab,
  setActiveTab,
  searchResults,
  setSearchResults,
  recommendedRestaurants,
  itineraryByDay,
  setItineraryByDay,
  dayInfo, // 날짜별 시각, 숙소, 다른 안. 모양은 lib/dayInfo.js에 있다
  setDayInfo,
  handleManualSearch,
  addToItinerary,
  handleMapClick,
  handleOptimize,
  removeFromItinerary,
  isOptimized,
  setIsOptimized,
  mapCenter,
  setMapCenter,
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
  lockedIds,
  setLockedIds,
}) => {
  const isPhone = useSyncExternalStore(watchSize, phoneSize, () => false);
  const mobileSheet = isPhone && !demo;
  const gripStart = useRef(null);
  // 새 일정은 지도에서 시작한다. 저장한 일정, 생성 결과와 예제는 편집기로 연다.
  const [isSidebarOpen, setIsSidebarOpen] = useState(() => !mobileSheet || activeTab === 'itinerary' || isLoading);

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
  const navigate = useNavigate();

  // 편집하는 동안에는 로그인이 끊겨도 로그인 화면으로 옮기지 않는다. 옮기면 초안이 사라진다.
  useEffect(() => protectDraft(), []);

  /* ===============================
    🍜 근처 음식점 상태
  =============================== */
  const [openPlace, setOpenPlace] = useState(null);
  const [around, setAround] = useState(null); // '근처 다른 곳'의 결과
  const [mapFocus, setMapFocus] = useState(null);
  const [selectedPlace, setSelectedPlace] = useState(null);
  const [foodType, setFoodType] = useState('restaurant');
  const [foodRadius, setFoodRadius] = useState(NEARBY_KINDS.restaurant.radius);
  const [foodResults, setFoodResults] = useState(null);
  const [foodSelection, setFoodSelection] = useState(null);
  const [showNearbyResult, setShowNearbyResult] = useState(false);

  // 지도는 목록을 펼쳐도 다시 만들지 않는다.
  const onPhoneMap = isPhone && !isSidebarOpen;
  const [find, setFind] = useState(null); // 휴대폰 지도에서 찾는 것 { type, place, radius }. 모양은 PhoneFinder에 있다
  const isFinding = onPhoneMap && (find !== null || searchResults.length > 0);
  const findOnMap = next => {
    setOpenPlace(null);
    setAround(null);
    setFoodSelection(null);
    setSearchResults([]);
    setFind(next);
    if (next) setIsSidebarOpen(false);
  };
  // focus는 { place, radius }. 장소를 열면 정보 창이 아래쪽을 덮으므로 핀을 가운데보다 위에 둔다.
  const showOnMap = (focus, opened = null) => {
    findOnMap(null);
    setIsSidebarOpen(false);
    setOpenPlace(opened);
    setMapFocus(opened ? { ...focus, lift: .22 } : focus);
  };

  // 검색 도중 일정을 정렬하거나 날짜를 옮겨도 클릭한 항목의 현재 자리를 기준으로 한다.
  const foodDay = selectedPlace && Object.keys(itineraryByDay).find(day =>
    itineraryByDay[day].some(item => item.id === selectedPlace.id));
  const showFoodPanel = Boolean(foodDay);
  const restaurants = showFoodPanel ? (foodResults ?? []).filter(item => !hasPlace(itineraryByDay, item)) : [];

  // 접힌 목록이나 검색 탭에서도 일정이 렌더링된 뒤 스크롤한다. 같은 핀을 다시 눌러도 동작한다.
  const itineraryList = useRef(null);
  const [pinSelection, setPinSelection] = useState(null);
  useEffect(() => {
    if (pinSelection) scrollToStop(itineraryList.current, pinSelection.id);
  }, [pinSelection]);
  const selectStopPin = place => {
    if (isPhone) { // 목록을 열면 지도가 가려진다. 정보 창에서 '일정에서 보기'로 간다
      setAround(null);
      setMapFocus(null);
      setOpenPlace(place);
      return;
    }
    setActiveTab('itinerary');
    setIsSidebarOpen(true);
    if (window.matchMedia?.('(max-width: 1180px)').matches) closeFoodPanel();
    setOpenPlace(place);
    setPinSelection({ id: place.id });
  };
  // 찾는 반경이 지도에 꼭 차게 맞춘다. 막대로 반경을 바꾸면 지도도 따라 커지거나 작아진다.
  const changeFoodRadius = (radius, place = selectedPlace) => {
    setFoodSelection(null);
    setFoodResults(null);
    setFoodRadius(radius);
    setMapFocus({ place, radius });
  };
  const changeFoodType = type => {
    setFoodType(type);
    changeFoodRadius(NEARBY_KINDS[type].radius);
  };
  const handleSelectPlaceForFood = (place, type = foodType) => {
    if (demo) return;
    if (!hasPosition(place)) {
      notify('위치 정보가 없어 지도에 표시할 수 없습니다.', 'warning');
      return;
    }
    if (isPhone) { showOnMap({ place }, place); return; }
    setOpenPlace(null);
    setAround(null);
    setFoodSelection(null);
    if (place !== selectedPlace) setFoodResults(null);
    setSelectedPlace(place);
    if (type === foodType) setMapFocus({ place, radius: foodRadius });
    else {
      setFoodType(type);
      changeFoodRadius(NEARBY_KINDS[type].radius, place);
    }
    setShowNearbyResult(false);
  };
  const findAround = (place, type) => {
    if (isPhone) { findOnMap({ type, place }); return; }
    handleSelectPlaceForFood(place, type);
    setIsSidebarOpen(true); // 찾은 목록은 사이드바 안에 있다
  };
  const handleSelectDayForFood = day => {
    const first = itineraryByDay[day]?.[0];
    const known = (itineraryByDay[day] ?? []).filter(hasPosition);
    if (isPhone && !demo && known.length) {
      setTargetDay(day); // 이날을 보다가 찾은 곳은 이날에 담는다
      showOnMap(areaOf(known));
      return;
    }
    if (first) handleSelectPlaceForFood(first);
  };

  /* ============================================================
     드래그 앤 드롭 핸들러 (Day 순서 변경 + 장소 이동)
  ============================================================ */
  // 한 장소 행이 달력 전체보다 넓어도 손가락이나 마우스 아래 날짜 한 곳만 드롭을 받는다.
  const [dropDay, setDropDay] = useState(null);
  const releaseDay = useRef(null); // 끄는 동안에만 있다. 부르면 놓은 순간의 날짜를 준다
  const backToStart = useRef(null); // 끌기 시작한 때의 목록 자리로 되돌린다
  const handleOnDragStart = ({ type, mode }) => {
    backToStart.current = keepScroll(itineraryList.current);
    if (type !== 'DAY' && mode !== 'SNAP') releaseDay.current = followDay(window, document, setDropDay); // SNAP은 키보드로 옮기는 것이다
  };
  // 옮긴 날의 탭을 고르고, 옮긴 장소가 보이게 한다. 넓은 화면의 탭은 새로 담을 날짜라 그대로 둔다.
  const [movedStop, setMovedStop] = useState(null);
  useEffect(() => {
    if (movedStop) showMoved(itineraryList.current, movedStop.id, document);
  }, [movedStop]);
  const toggleLock = id => setLockedIds(prev => (prev.has(id) ? unlockDay(prev, id) : lockDay(prev, id, 'pinned')));
  // 날짜를 직접 고른 장소는 나눌 때 그 날짜에 남긴다. 다시 끌어 옮기는 것은 막지 않고, 옮긴 날짜를 따른다.
  const keepDay = (place) => {
    const id = place.id ?? googlePlaceIdOf(place);
    if (dayCount > 1) setLockedIds(prev => lockDay(prev, id, 'chosen'));
  };
  // info는 날짜째 옮길 때만 바뀌는 날짜별 값, id는 날짜 고정이 바뀔 수 있는 장소다.
  // sent는 장소를 다른 날 탭이나 날짜 고르기로 보낸 것 { place, from, to }이다.
  const commitMove = (next, { info = dayInfo, id, sent } = {}) => {
    if (lockedIds.size && DAY_KEYS.some(day => itineraryByDay[day]?.some(
      p => lockedIds.get(p.id) === 'pinned' && !next[day]?.includes(p)))) {
      notify('날짜가 고정된 장소가 있어요. 날짜별 목록에서 핀을 해제한 뒤 옮겨주세요.', 'warning');
      return false;
    }
    // 이어서 옮기다 전에 있던 순서로 돌아오면 그때의 이동 시간도 함께 돌아온다.
    const moves = lastStep?.kind === 'move' ? steps : [];
    const back = moves.findIndex(({ before: { itinerary } }) => sameOrder(itinerary, next));
    if (back >= 0) {
      setItineraryByDay(moves[back].before.itinerary);
      setDayInfo(moves[back].before.dayInfo);
      setSteps(moves.slice(0, back));
      return true;
    }
    const moved = dropStaleTravel(itineraryByDay, next);
    setItineraryByDay(moved);
    setDayInfo(info);
    setSteps([...moves, { kind: 'move', sent, ids: id ? [id] : [], before: plansState, after: contentOf(moved, info, trip) }]);
    return true;
  };
  const moveToDay = (source, day, index, isSent = false) => {
    const place = itineraryByDay[source.day]?.[source.index];
    const sent = isSent ? { place, from: source.day, to: day } : undefined;
    if (!place || !commitMove(movePlace(itineraryByDay, source, { day, index }), { id: place.id, sent }) || source.day === day) return null;
    keepDay(place);
    if (mobileSheet && day !== 'day0') setTargetDay(day);
    return place;
  };
  const assignDay = (source, day) => {
    if (!source || source.day === day || !DAY_KEYS.includes(day)) return null;
    const place = moveToDay(source, day, itineraryByDay[day].length, source.day !== 'day0');
    if (place && mobileSheet) setMovedStop({ id: place.id });
    return place;
  };
  const undoSent = ({ place, from }) => {
    undoStep();
    if (!mobileSheet) return;
    setTargetDay(from);
    setMovedStop({ id: place.id });
  };
  const handleOnDragEnd = (result) => {
    const over = releaseDay.current?.(); // 따라가지 않았으면 undefined, 날짜 위가 아니었으면 null
    releaseDay.current = null;
    setDropDay(null);
    const { source, destination, type } = result;
    if (over && result.reason !== 'CANCEL') {
      if (!assignDay(spotOf(itineraryByDay, result.draggableId), over)) backToStart.current?.();
      return;
    }

    // 드롭 대상이 없으면 리턴
    if (!destination) { backToStart.current?.(); return; }

    // 제자리 드래그면 무시
    if (
      source.droppableId === destination.droppableId &&
      source.index === destination.index
    ) return;

    // ✅ 1. Day(일차) 자체를 드래그해서 순서 변경 (type === 'DAY')
    if (type === 'DAY') {
      // 미지정 목록은 날짜 순서를 바꿀 때도 항상 맨 위에 남는다.
      const next = moveDay({ itinerary: itineraryByDay, dayInfo }, DAY_KEYS, source.index, destination.index);
      commitMove(next.itinerary, { info: next.dayInfo });
      return;
    }

    // ✅ 2. 장소(Place) 드래그 로직 (기존 유지)
    const { droppableId: sourceId } = source;
    const { droppableId: destId } = destination;

    // (A) 최적화 전: 모든 날짜를 이어 붙인 단일 리스트
    if (sourceId === "normal-list" && destId === "normal-list") {
      commitMove(moveInMergedList(itineraryByDay, source.index, destination.index));
      return;
    }

    // 상단 달력으로 놓으면 해당 날짜의 마지막에 추가한다.
    if (destId.startsWith('calendar-')) {
      if (over === undefined) assignDay({ day: sourceId, index: source.index }, destId.slice('calendar-'.length));
      return;
    }

    // 날짜별 목록 안에서 놓은 위치를 유지한다.
    moveToDay({ day: sourceId, index: source.index }, destId, destination.index);
  };

   // 랭킹 페이지 넘어온 장소 처리
  useEffect(() => {
    // location.state에 placeToAdd가 있는지 확인
    if(location.state && location.state.placeToAdd) {
      const { placeToAdd } = location.state;
      // 담을 때 새 객체를 만들면 핀이 카드의 사진을 찾지 못하므로 id를 미리 채운다
      const receivedPlace = { ...placeToAdd, id: placeToAdd.id ?? googlePlaceIdOf(placeToAdd) };

      // 탭을 '장소 찾기'로 변경
      if (setActiveTab) setActiveTab("search");

      if (setSearchResults) setSearchResults([receivedPlace]);
      if (hasPosition(receivedPlace)) setMapCenter({ lat: receivedPlace.lat, lng: receivedPlace.lng });

      // 2. 중요: 이미 추가했으므로 상태를 비워줌 (새로고침 시 중복 추가 방지)
      // history.replaceState를 사용하여 현재 페이지의 state를 초기화
      // React Router의 순번(idx)은 남긴다. 뒤로 가기를 되물을 때 쓴다.
      window.history.replaceState({ ...window.history.state, usr: null }, document.title);
    }
  }, [location, setActiveTab, setSearchResults, setMapCenter]);
  
  // 12/16 저장 로직
  const { schedules, savedDayInfo, currentRoute, loadedRouteId, detailError, checkAccount, handleGetRouteDetail, handleCreateRoute, handleUpdateRoute, saveKeyReused, sent, restoreSent, loginLost, setLoginLost, editConflict, title,
    startDate, endDate } = useRouteLogic();
  const { routeId } = useParams(); // URL에서 id 가져오기 (ex: /map/55)
  const { isLoggedIn, user } = useAuth();
  const memberId = user?.memberId ?? null;

  // 저장된 일정은 조회에 성공한 뒤에만 고칠 수 있다. 그 전에 저장하면 기존 일정이 지워진다.
  const canEdit = () => {
    if (!routeId || loadedRouteId === routeId) return true;
    const reason = detailError?.message ?? "잠시 뒤 새로고침해주세요.";
    notify(`저장된 일정을 불러오지 못해 수정할 수 없습니다. ${reason}${detailError?.canRetry ? " 새로고침하면 다시 불러옵니다." : ""}`, 'error');
    return false;
  };
  // day0은 편집 중에만 쓰는 미지정 목록이다. 날짜와 저장 대상에서는 제외한다.
  const [album, setAlbum] = useState(false);
  const [basketOpen, setBasketOpen] = useState(false);
  const [targetDay, setTargetDay] = useState('day0');
  const [showPhotos, setShowPhotos] = useState(readShowPhotos);
  const onAddPlace = (place) => {
    if (!canEdit()) return false;
    if (demo && !isDemoPlace(place)) {
      notify("예제 모드에서는 예제 장소만 추가할 수 있습니다.", 'warning');
      return false;
    }
    const added = addToItinerary(place, addDay);
    if (added && addDay !== 'day0') keepDay(place);
    return added;
  };

  // 화면에 있는 날은 모두 포함하고, 선택하거나 조회한 기간이 더 길면 그 기간에 맞춘다.
  // 이 화면에서 고친 제목과 날짜. 저장된 값이나 처음 고른 기간보다 먼저 쓴다.
  const [trip, setTrip] = useState(null);
  const plannedDays = trip ? daySpan(trip.startDate, trip.endDate)
    : routeId ? daySpan(startDate, endDate) : (scheduleData?.diffDays ?? -1) + 1;
  const dayCount = dayCountOf(itineraryByDay, plannedDays);

  // 날짜를 고르지 않은 새 일정은 오늘부터 시작한다.
  const today = new Date();
  const lastDay = new Date(today);
  lastDay.setDate(today.getDate() + dayCount - 1);
  const schedule = trip ?? (routeId ? { startDate, endDate } : scheduleData) ?? { startDate: localDate(today), endDate: localDate(lastDay) };
  const tripTitle = trip?.title ?? (routeId ? title : '');
  const DAY_KEYS = Array.from({ length: dayCount }, (_, i) => `day${i + 1}`);
  const addDay = dayCount === 1 ? 'day1' : DAY_KEYS.includes(targetDay) ? targetDay : 'day0';
  const firstDate = schedule.startDate;
  const calendar = DAY_KEYS.map((_, index) => calendarDay(firstDate, index));
  const period = calendar[0] && (dayCount === 1
    ? calendar[0].stamp
    : `${calendar[0].stamp} - ${calendar.at(-1).stamp}`);
  const latestCalendar = useRef(calendar);
  useEffect(() => { latestCalendar.current = calendar; });
  const optimizeCourse = () => handleOptimize(() => latestCalendar.current);
  // 핀과 사진은 같은 장소를 강조한다. 핀을 누른 경우에만 목록을 열고 해당 카드로 스크롤한다.
  const selectFood = (restaurant, fromPin) => {
    setOpenPlace(null);
    setAround(null);
    if (fromPin) setIsSidebarOpen(true);
    setFoodSelection({ id: restaurant.id, fromPin });
  };
  const selectMapPlace = place => {
    // 추천을 선택한 동안에는 빈 곳을 한 번 눌러 강조만 해제한다.
    if (place.isCustom && showFoodPanel && foodSelection) {
      setFoodSelection(null);
      setOpenPlace(null);
      return;
    }
    setOpenPlace(place);
  };
  // 핀과 카드 강조는 그대로 두고 영업시간이 있는 정보 창만 연다.
  const showFoodInfo = restaurant => {
    selectFood(restaurant, false);
    setOpenPlace(restaurant);
  };
  const closeFoodPanel = () => {
    setFoodSelection(null);
    setSelectedPlace(null);
  };
  const searchFromMap = places => {
    closeFoodPanel();
    setFind(null);
    setOpenPlace(null);
    if (isPhone && !demo) setIsSidebarOpen(false); // 찾은 곳은 지도 아래 카드로 보인다
    const found = handleManualSearch(places);
    if (found) setMapFocus(areaOf(found, SEARCH_RADIUS)); // 멀리서 보고 있었어도 찾은 곳이 어디인지 보이게 한다
  };
  const addRestaurant = restaurant => {
    if (!canEdit() || isBusy || !foodDay || !hasPosition(restaurant)) return false;
    if (hasPlace(itineraryByDay, restaurant)) {
      notify("이미 일정에 담은 곳입니다.", 'warning');
      return false;
    }
    const added = {
      ...restaurant,
      formatted_address: restaurant.formatted_address || restaurant.vicinity,
    };
    const places = [...itineraryByDay[foodDay]];
    const index = places.findIndex(item => item.id === selectedPlace.id);
    places.splice(index + 1, 0, added);
    setItineraryByDay({ ...itineraryByDay, [foodDay]: places });
    if (foodDay !== 'day0') keepDay(added);
    handleSelectPlaceForFood(added);
    return true;
  };
  // 주변 찾기 카드에서 연 정보 창은 카드의 + 단추처럼 기준 장소 바로 뒤에 담는다.
  const isFoodOpen = Boolean(openPlace) && restaurants.some(item => item.id === openPlace.id);
  const addFromInfo = place => (isFoodOpen ? addRestaurant(place) : isPhone && !demo ? addFound(place) : onAddPlace(place));
  // 검색 결과를 담은 자리. 담지 않았으면 undefined
  const addedTo = place => {
    const found = findPlace(itineraryByDay, place);
    if (!found) return undefined;
    if (found.dayKey === 'day0') return '미지정';
    return dayCount === 1 ? '일정' : `${found.dayKey.slice(3)}일차`;
  };
  const opened = openPlace && findPlace(itineraryByDay, openPlace);
  // 휴대폰에서 찾거나 누른 곳은 가장 가까운 일정 장소 바로 뒤에 담고, 그 자리에서 되돌린다.
  const seatOf = place => seatFor(place, { itinerary: itineraryByDay, days: DAY_KEYS, picked: targetDay, base: find?.place });
  const addFound = place => {
    if (!canEdit() || isBusy || hasPlace(itineraryByDay, place)) return false;
    const { day, index } = seatOf(place);
    const address = place.formatted_address || place.vicinity;
    // 채울 값이 없으면 받은 객체를 그대로 담는다. 새 객체를 만들면 핀이 카드의 사진을 찾지 못한다
    const added = place.id && place.formatted_address === address ? place : { ...place, id: place.id ?? googlePlaceIdOf(place), formatted_address: address };
    const places = [...(itineraryByDay[day] ?? [])];
    places.splice(index, 0, added);
    const next = dropStaleTravel(itineraryByDay, { ...itineraryByDay, [day]: places });
    setItineraryByDay(next);
    if (day !== 'day0') keepDay(added);
    setSteps([{ kind: 'add', place: added, ids: [added.id], before: plansState, after: contentOf(next, dayInfo, trip) }]);
    return true;
  };
  const undoAdd = place => (lastStep?.kind === 'add' && lastStep.place.id === place.id ? undoStep : null);
  const dayOfSeat = day => (dayCount > 1 && day !== 'day0' ? [`${day.slice(3)}일차에`, '담기'] : ['담기']);
  const cardOf = place => {
    const found = findPlace(itineraryByDay, place);
    if (found) {
      const day = found.dayKey === 'day0' ? '날짜 미지정으로' : `${dayCount > 1 ? `${found.dayKey.slice(3)}일차 ` : ''}${found.index + 1}번째로`;
      return { done: `${day} 담음`, onUndo: undoAdd(found.place) };
    }
    const { day, near } = seatOf(place);
    const date = calendar[Number(day.slice(3)) - 1];
    const info = receivedPlace(place.id);
    const hours = date && hoursOn(info?.openingPeriods, date.weekday, { current: info?.currentHours, date: date.iso });
    return {
      where: near && near.metres < 50000 && `${near.stop.name?.trim() || '일정 장소'}에서 ${distanceText(near.metres)}`,
      hours: hours && (hours.closed ? `${date.weekday}요일 휴무` : `${date.weekday} ${hours.text}`), closed: hours?.closed,
      ...(pickNight ? { label: [`${pickNight}일차`, '숙소로'], onPick: () => { setLodging(pickNight, place); notify(`${pickNight}일차 숙소로 정했어요.`, 'success'); } }
        : { label: dayOfSeat(day), onPick: () => addFound(place) }),
    };
  };
  // '근처 다른 곳'의 결과. 그 장소나 결과의 장소를 열어 둔 동안만 보인다. 결과의 장소는 바꿔 넣을 날을 기준으로 본다.
  const [lastSwap, setLastSwap] = useState(null); // 바로 전에 바꿔 넣은 것. 모양은 lib/alternatives.js의 undoSwap에 있다
  const swapTarget = around && openPlace && findPlace(itineraryByDay, around.place);
  const swapDate = swapTarget && calendar[Number(swapTarget.dayKey.slice(3)) - 1];
  const choices = swapTarget ? pickAlternatives(around.found, { center: around.center, itinerary: itineraryByDay, weekday: swapDate?.weekday, date: swapDate?.iso }) : [];
  const choice = !opened && choices.find(({ place }) => place.id === openPlace.id)?.place;
  const openSeat = isPhone && !demo && openPlace && !opened && !choice && hasPosition(openPlace) ? seatOf(openPlace) : null; // 정보 창에서 담으면 들어갈 자리
  const isAroundOpen = Boolean(choice || (opened && opened.place === swapTarget?.place));
  const undone = lastSwap && opened?.place.id === lastSwap.to.id && undoSwap(itineraryByDay, lastSwap);
  const labelOf = (place) => `‘${place.name?.trim() || place.placeName || '이름 없는 장소'}’`;
  const swapTo = (next) => {
    if (!canEdit()) return;
    const from = swapTarget.place;
    const after = swapPlace(itineraryByDay, from, next);
    setItineraryByDay(after);
    setLockedIds(prev => moveLock(prev, from.id, next.id));
    setLastSwap({ before: itineraryByDay, after, from, to: next });
    setAround(null);
    setOpenPlace(next);
  };
  const undoLastSwap = () => {
    setItineraryByDay(undone);
    setLockedIds(prev => moveLock(prev, lastSwap.to.id, lastSwap.from.id));
    setLastSwap(null);
    setAround(null);
    setOpenPlace(lastSwap.from);
  };
  // 숙소. lodged는 정보 창의 장소가 숙소일 때 { place, nights }, pickNight는 날짜 목록에서 숙소를 찾겠다고 고른 밤이다.
  const lodged = openPlace && findLodging(dayInfo, openPlace, dayCount);
  const [lodgingNight, setLodgingNight] = useState(null);
  const pickNight = activeTab === 'search' && lodgingNight < dayCount ? lodgingNight : null;
  const pickLodging = (night) => { closeFoodPanel(); setLodgingNight(night); focusSearch.current = true; setActiveTab('search'); };
  const setLodging = (night, place) => {
    if (!canEdit()) return;
    if (demo && place && !isDemoPlace(place)) {
      notify("예제 모드에서는 예제 장소만 추가할 수 있습니다.", 'warning');
      return;
    }
    const next = changeLodging({ dayInfo, itinerary: itineraryByDay, review }, night, place, dayCount);
    setDayInfo(next.dayInfo);
    setItineraryByDay(next.itinerary);
    setReview(next.review);
    setLodgingNight(null);
    setLastSwap(null); // 되돌리면 예전 숙소로 가던 이동 시간이 살아난다
    if (pickNight) setActiveTab('itinerary');
  };
  const changeTime = (day, index, values) => {
    if (!canEdit()) return;
    const next = setPlaceTime({ itinerary: itineraryByDay, review }, day, index, values);
    setDayInfo(prev => fillTimes({ itinerary: next.itinerary, dayInfo: prev }, day, dayCount));
    setItineraryByDay(next.itinerary);
    setReview(next.review);
  };
  const changeNeed = (day, index, optional) => {
    if (!canEdit()) return;
    const next = setOptional({ itinerary: itineraryByDay, dayInfo, review }, day, index, optional);
    setDayInfo(next.dayInfo);
    setItineraryByDay(next.itinerary);
    setReview(next.review);
  };
  const showNeeds = hasOptional(itineraryByDay, dayInfo);
  const changeDayTime = (day, values) => { if (canEdit()) setDayInfo(prev => setDayTime(prev, day, values)); };
  const visitDay = opened?.dayKey ?? (choice ? swapTarget.dayKey : isFoodOpen ? foodDay : openSeat?.day ?? addDay);
  const visitDate = calendar[Number(visitDay.slice(3)) - 1] ?? calendarDay(localDate(today));
  const unassigned = itineraryByDay.day0 ?? [];
  const pending = unassigned.length > 0;
  const mergedBeforeOptimize = unassigned.concat(DAY_KEYS.flatMap(key => itineraryByDay[key] || []));
  const totalItineraryCount = mergedBeforeOptimize.length;
  const [showSaveMenu, setShowSaveMenu] = useState(false);
  const [showMerged, setShowMerged] = useState(false); // 결과를 날짜 구분 없이 볼지

  // 장소 등록부터 일정 저장이 끝날 때까지 한 번만 실행한다. 실패해도 편집 내용은 그대로 남는다.
  const [isSaving, setIsSaving] = useState(false);
  const saving = useRef(false);
  const [saveFailed, setSaveFailed] = useState(false); // 마지막 저장을 마치지 못했는지. 이유는 알림으로 보여 준다
  const [failedContent, setFailedContent] = useState(null); // 그때 보낸 내용
  // 서버 응답(일정 조회, 장소 등록)으로 저장을 확인한 장소. 예제 장소를 다시 등록하지 않는 데만 쓴다.
  const storedPlaces = useRef(new Set());
  useEffect(() => {
    currentRoute?.places.flat().forEach((place) => storedPlaces.current.add(place.googlePlaceId));
  }, [currentRoute]);
  // 사라지면 안 되는 내용: 날짜별 장소와 순서, 아직 날짜를 정하지 않은 장소, 날짜별 값, 고친 제목과 날짜. 핀과 보기 방식은 저장하지 않으므로 뺀다.
  const contentOf = (itinerary, days, info) => JSON.stringify([info, (itinerary.day0 ?? []).map((place) => googlePlaceIdOf(place) ?? place.id),
    savedValues(itinerary, days, dayCount)]);
  // 되돌릴 수 있는 일 [{ kind: 'remove' | 'add' | 'move' | 'plan', before, after }]. before는 하기 전의 상태, after는 한 직후의 내용(contentOf)이다.
  // remove와 add에는 지우거나 담은 장소 place, plan에는 새로 짠 day, plan이 아닌 것에는 날짜 고정이 바뀔 수 있는 장소의 ids가 있다. 이어서 옮긴 것만 여러 개 쌓는다.
  const [steps, setSteps] = useState([]);
  const [savedContent, setSavedContent] = useState(null); // 이 화면에서 마지막으로 저장한 내용
  const submitRoute = async (send) => {
    if (saving.current || pending) return;
    const demoPlaces = mergedBeforeOptimize.concat(dayInfoPlaces(dayInfo)).filter(isDemoPlace);
    if (demoPlaces.length > 0 && !demo) {
      notify("예제 장소는 실제 일정으로 저장할 수 없습니다. 예제 장소를 빼고 다시 시도해주세요.", 'warning');
      return;
    }
    saving.current = true;
    setIsSaving(true);
    let saved = false;
    try {
      try {
        await registerDemoPlaces(api, demoPlaces, storedPlaces.current, checkAccount);
        checkAccount(); // 여기서 멈추면 저장 확인이 남아, 돌아왔을 때 장소를 다시 등록하지 않는다
      } catch (err) {
        notify(authMessage(err) ?? "예제 장소를 등록하지 못해 일정을 저장하지 않았습니다. 다시 시도해주세요.", 'error');
        setLoginLost(needsLogin(err));
        return;
      }
      // 실패 원인이 사라진 장소일 수 있으므로 다음 시도에서는 모두 다시 등록한다.
      saved = await send();
      if (saved) {
        setSavedContent(contentOf(itineraryByDay, dayInfo, trip));
        setSteps([]);
        dropMine(); // 저장하면 곧 다른 화면으로 옮겨 아래 효과가 돌지 않는다
      }
      else storedPlaces.current.clear();
    } finally {
      saving.current = false;
      setIsSaving(false);
      setSaveFailed(!saved);
      setFailedContent(saved ? null : content);
    }
  };

  // 최적화한 결과에 남은 문제. 결과를 고치면 고친 일정으로 다시 센다.
  const readWarnings = () => (review?.source === 'optimized'
    ? courseWarnings({ itinerary: itineraryByDay, dayInfo, calendar, count: dayCount, locks: lockedIds, moved: review.moved }, timeBetween) : []);
  // 저장하기 전에 한 번 묻는다. 물을 것이 없으면 기다리지 않고, 알고 저장하기로 한 내용은 다시 저장할 때 또 묻지 않는다.
  const accepted = useRef('');
  const problemsToAsk = () => { const text = warningsText(readWarnings()); return text !== accepted.current && text; };
  const askProblems = async (text) => {
    const isAccepted = await ask({ title: "확인이 필요한 날이 있어요", text, ok: "그대로 저장", cancel: "돌아가기" });
    if (isAccepted) accepted.current = text;
    return isAccepted;
  };
  // 다시 저장할 때 보여 줄 제목. 제목이 달라지면 서버는 앞서 저장한 일정과 다른 내용으로 본다.
  const draftTitle = useRef("나의 멋진 여행");
  const onSaveClick = async (asNew = false) => {
    if (saving.current) return;
    if (totalItineraryCount === 0 && !otherPlanCount(dayInfo)) {
      notify("장소를 한 곳 이상 추가한 뒤 저장해주세요.", 'warning');
      return;
    }
    const problems = problemsToAsk();
    if (problems && !await askProblems(problems)) return;
    const newTitle = tripTitle || await ask({ title: "여행 제목을 정해 주세요", input: draftTitle.current, ok: "저장" });
    if (!newTitle) return;
    draftTitle.current = newTitle;
    submitRoute(() => handleCreateRoute({
      title: newTitle,
      startDate: schedule.startDate,
      endDate: schedule.endDate,
      schedule: toDays(itineraryByDay, dayCount),
      dayInfo
    }, asNew));
  };
  // 1. 페이지 들어오면 기존 데이터 불러와서 채워넣기
  useEffect(() => {
    if (routeId) {
      handleGetRouteDetail(routeId);
      setIsOptimized(true);
    }
  }, [routeId]);

  // 2. 수정 완료 버튼 클릭 시. 제목과 기간은 고치지 않았으면 조회한 값을 유지한다.
  // stay면 저장하고 이 화면에 남는다. 이어서 저장할 때는 방금 저장한 버전을 바탕으로 한다.
  const onUpdateClick = async (overwrite = false, stay = false) => {
    if (!canEdit()) return;
    const problems = problemsToAsk();
    if (problems && !await askProblems(problems)) return;
    submitRoute(async () => {
      const saved = await handleUpdateRoute(routeId, {
        title: tripTitle, startDate: schedule.startDate, endDate: schedule.endDate, schedule: toDays(itineraryByDay, dayCount), dayInfo, editVersion }, overwrite, stay);
      if (saved && stay) {
        setEditVersion(baseVersion + 1);
        setDraft(null); // 이어서 할지 묻던 것은 방금 저장한 내용보다 오래됐다
        setReview({ source: 'saved', itinerary: itineraryByDay });
      }
      return saved;
    });
  };

  // 조회에 성공한 일정만 화면에 반영한다. 조회 전 초기값으로 편집 내용을 덮지 않는다.
  const startCenter = useRef(mapCenter);
  useEffect(() => {
    if (!currentRoute) return;
    const saved = fromDays(schedules);
    setItineraryByDay(saved);
    setDayInfo(savedDayInfo);
    setLockedIds(lockAssigned(saved));
    setReview({ source: 'saved', itinerary: saved });
    // 기다리는 동안 장소 찾기를 열면 경로 맞춤이 없다. 그사이 찾은 곳이 없을 때만 그 여행지로 옮긴다.
    const first = Object.values(saved).flat().find(hasPosition);
    if (first) setMapCenter(prev => (prev === startCenter.current ? { lat: first.lat, lng: first.lng } : prev));
    setAppliedRoute(currentRoute);
  }, [currentRoute, schedules, savedDayInfo, setItineraryByDay, setDayInfo, setLockedIds, setReview, setMapCenter]);

  // 메뉴 바깥을 누르거나 Esc를 누르면 닫는다. 지도가 이벤트를 막아도 받도록 capture로 듣는다.
  useEffect(() => {
    if (!showSaveMenu) return undefined;
    const close = (event) => {
      const leaving = event.type === 'keydown' ? event.key === 'Escape' : !event.target.closest?.('.save-dropdown-wrapper');
      if (leaving) setShowSaveMenu(false);
    };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('keydown', close, true);
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('keydown', close, true);
    };
  }, [showSaveMenu]);

  // 저장된 일정은 조회한 내용이 화면에 반영된 뒤부터 다룬다. review는 복원하면 비므로 이 판단에 쓰지 않는다.
  const [appliedRoute, setAppliedRoute] = useState(null);
  const isReady = !routeId || (loadedRouteId === routeId && appliedRoute === currentRoute);
  const content = contentOf(itineraryByDay, dayInfo, trip);
  const unsaved = isReady && content !== (savedContent ?? contentOf(routeId ? fromDays(schedules) : {}, savedDayInfo, null));
  useEffect(() => (unsaved ? warnBeforeLeave(window) : undefined), [unsaved]);
  // 최적화했거나 현재 순서를 유지하기로 한 뒤 바뀌지 않은 일정만 저장 단계로 넘긴다.
  const reviewing = isReady && !pending && totalItineraryCount > 0 && sameItinerary(review?.itinerary, itineraryByDay);

  // 저장하지 않은 내용은 바뀔 때마다 이 브라우저에 보관하고, 다시 열면 이어서 할지 묻는다.
  // 고르기 전에는 보관한 것을 지금 내용으로 덮지 않는다.
  const [draft, setDraft] = useState(() => findDraft(memberId, routeId));
  const [initialReset] = useState(draftReset);
  const [draftStopped, setDraftStopped] = useState(false);
  // storage 알림이 늦거나 장소를 기다리는 중에 로그아웃해도 이전 탭은 쓰지 않는다.
  const stopIfLoggedOut = () => {
    if (!draftStopped && draftReset() === initialReset) return false;
    setDraftStopped(true);
    setDraft(null);
    return true;
  };
  const kept = useRef(null); // 이 화면이 마지막으로 보관한 것
  const taken = useRef(null); // 이어서 하기로 했지만 아직 이 화면의 것으로 보관하지 못한 것
  // 로그인하지 않고 이 화면에서 짠 내용이 있으면 { login, member }(lib/draft.js의 표시). 로그인해도 이어서 하기를 고르거나 저장할 때까지 남는다.
  const guestWork = useRef(null);
  const isGuestWork = () => memberId !== null && guestWork.current !== null;
  const dropMine = () => {
    // 처음 로그인한 회원이 아니면 다른 사람이 쓴 것일 수 있어 지우지 않는다
    const canDrop = draftReset() === initialReset && (!isGuestWork() || isFirstLogin(guestWork.current, memberId));
    [kept, taken].forEach((mine) => { if (canDrop) dropFound(mine.current); mine.current = null; });
    guestWork.current = null;
  };
  // 화면을 열어 둔 채 다른 탭에서 다른 회원으로 로그인하면 앞 회원에게 묻던 것을 거둔다.
  const [isOtherAccount, setIsOtherAccount] = useState(false);
  const hasOtherAccount = () => {
    if (stopIfLoggedOut()) return true;
    let isOther = false;
    try { checkAccount(); } catch { isOther = true; }
    setIsOtherAccount(isOther);
    return isOther;
  };
  useEffect(() => {
    const onStorage = (event) => {
      hasOtherAccount();
      if (event?.key === 'access_token' && event.newValue) setLoginLost(false); // 새 탭에서 다시 로그인했다
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
    // 계정이 바뀔 때만 다시 등록한다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberId]);
  const [editVersion, setEditVersion] = useState(undefined); // 이어서 하는 내용의 바탕이 된 버전. 그 뒤 고친 일정이면 서버가 알려 준다
  const [isResuming, setIsResuming] = useState(false);
  const baseVersion = editVersion ?? currentRoute?.editVersion;
  // 로그인하기 전의 것은 열려 있는 내용과 같아도 이 회원이 이어서 할지 묻는다.
  const isSame = draft?.content === content;
  const isPending = isReady && !isLoading && draft !== null && draft.viewer === memberId && (!isSame || isGuestCopy(draft, memberId, routeId));
  const asking = isPending && !isOtherAccount;
  const viewer = useRef(memberId); // 초안을 마지막으로 찾아 본 회원
  useEffect(() => {
    if (mobileSheet && (asking || draftStopped || generationError || isLoading)) setIsSidebarOpen(true);
  }, [mobileSheet, asking, draftStopped, generationError, isLoading]);
  useEffect(() => {
    if (!isReady || isLoading || stopIfLoggedOut()) return;
    const isNewMember = memberId !== null && viewer.current !== memberId;
    viewer.current = memberId;
    if (draft && draft.viewer !== memberId) { setDraft(findDraft(memberId, routeId)); return; } // 로그인하기 전에 찾은 것이다
    if (!draft && isNewMember && !unsaved) { // 화면을 열 때는 로그인하지 않아 이 회원의 초안을 찾지 않았다
      const found = findDraft(memberId, routeId);
      if (found) { setDraft(found); return; }
    }
    if (memberId === null) guestWork.current = unsaved ? { login: loginCount() } : null;
    const isHeld = isGuestWork() && unsaved;
    if (isPending && !isHeld) return;
    // 날짜를 고르지 않은 새 일정은 언제나 오늘부터 시작한다.
    const dates = trip ?? (!routeId && scheduleData ? { title: '', startDate: schedule.startDate, endDate: schedule.endDate } : null);
    const info = { itinerary: itineraryByDay, dayInfo, count: dayCount, trip: dates, content, reviewed: reviewing, editVersion: baseVersion, ...(sent && { sent }) };
    if (isHeld) { // 로그인만으로는 회원 것이 되지 않는다. 고를 때까지 로그인 전 초안에 이어서 보관한다
      const canTake = isFirstLogin(guestWork.current, memberId);
      if (!findOther(null, routeId, [kept.current, taken.current])) kept.current = keepDraft(null, routeId, info, undefined, guestWork.current) ?? kept.current;
      if (canTake && !(isSame && isGuestCopy(draft, memberId, routeId))) setDraft(offerDraft(memberId, routeId, info));
      return;
    }
    if (draft) { // 보관한 것과 같은 내용이 이미 열려 있다
      taken.current = draft;
      setDraft(null);
      if (draft.sent && !sent) restoreSent(draft.sent);
    }
    if (!unsaved) { dropMine(); return; }
    // 다른 탭에서 고쳤거나 로그인하기 전의 것을 이어받을 때 이미 있던 것은 덮지 않고 먼저 묻는다.
    const other = findOther(memberId, routeId, [kept.current, taken.current]);
    if (other && other.content !== content) { setDraft(other); return; }
    const done = keepDraft(memberId, routeId, info, undefined, guestWork.current ?? undefined);
    if (done) {
      if (isGuestCopy(taken.current, memberId, routeId)) dropFound(taken.current); // 회원 것으로 보관했으므로 사본은 지운다
      kept.current = done;
      taken.current = null;
    }
    // 일정에서 저장되는 값은 모두 content에 들어 있다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady, isLoading, draft, isPending, unsaved, content, reviewing, dayCount, baseVersion, sent, memberId, routeId]);
  const resumeDraft = async () => {
    if (hasOtherAccount()) return;
    if (isGuestWork() && isSame) { // 로그인하기 전부터 열려 있던 내용이라 다시 받지 않는다
      taken.current = kept.current ?? draft;
      kept.current = null;
      guestWork.current = null;
      setActiveTab('itinerary');
      setDraft(null);
      return;
    }
    const login = loginCount();
    if (!canEdit()) return;
    if (unsaved && !await askYes('지금 담은 내용 대신 보관한 일정을 열까요? 지금 담은 내용은 사라져요.', '열기')) return;
    if (hasOtherAccount()) return;
    setIsResuming(true);
    const details = await loadPlaceDetails(draftPlaceIds(draft), API_KEY);
    setIsResuming(false);
    // 장소 응답을 기다리는 사이의 로그아웃과 계정 변경도 확인한다.
    if (hasOtherAccount()) return;
    const count = (status) => [...details.values()].filter((place) => place.status === status).length;
    if (count('failed') > 0) {
      notify('장소 정보를 받지 못해 아직 열지 못했어요. 보관한 일정은 그대로 있으니 연결을 확인하고 다시 눌러주세요.', 'error');
      return;
    }
    if (count('missing') > 0) notify(`장소 ${count('missing')}곳은 Google 지도에서 찾을 수 없어 이름과 위치를 표시하지 못해요.`, 'warning');
    const opened = openDraft(draft, details);
    setItineraryByDay(opened.itinerary);
    setDayInfo(opened.dayInfo);
    setLockedIds(lockAssigned(opened.itinerary));
    if (draft.trip) setTrip(draft.trip);
    if (draft.reviewed) setReview({ source: 'manual', itinerary: opened.itinerary });
    setEditVersion(draft.editVersion);
    restoreSent(draft.sent ?? null);
    if (draft.sent) draftTitle.current = draft.sent.title;
    const first = Object.values(opened.itinerary).flat().find(hasPosition);
    if (first && !routeId) setMapCenter({ lat: first.lat, lng: first.lng }); // 저장한 일정은 경로에 맞춰 이미 옮겼다
    setActiveTab('itinerary');
    taken.current = draft;
    // 여는 사이 로그인했어도 로그인하지 않고 연 것은 로그인 전의 내용이다
    guestWork.current = memberId === null ? { login } : null;
    setDraft(null);
  };
  const discardDraft = async () => {
    if (hasOtherAccount() || !await askYes('보관한 일정을 지울까요? 되돌릴 수 없어요.', '지우기') || hasOtherAccount()) return;
    dropFound(draft);
    // 로그인 전후의 것이 둘 다 있었거나 다른 탭에서 더 고쳤으면 남은 것을 이어서 묻는다. 지금 열어 둔 것은 묻지 않는다.
    const rest = findDraft(memberId, routeId);
    const known = [draft, kept.current, taken.current].some((mine) => mine?.text === rest?.text);
    setDraft(known ? null : rest);
  };
  const isBusy = isOptimizing || isSaving || isResuming;
  // 경로 조회는 구간마다 Google 요청을 쓰므로, 직접 정한 순서는 누를 때만 지도에 잇는다.
  const canShowRoutes = reviewing && !isOptimized && !demo && DAY_KEYS.some((key) => itineraryByDay[key]?.length > 1);
  const [comparing, setComparing] = useState(false);
  const [restored, setRestored] = useState(null); // 복원할 때마다 새 객체
  // 다른 안을 보는 동안 복원하면 최적화한 안에는 결과가 남으므로, 그때 고른 안일 때만 비교하고 되돌린다.
  const before = reviewing && review.before?.plans === chosenPlans(dayInfo) && review.before;
  const restore = () => {
    if (!before || isBusy) return;
    setComparing(false);
    setShowMerged(false);
    setShowSaveMenu(false);
    setItineraryByDay(before.itinerary);
    closeFoodPanel();
    setShowNearbyResult(false);
    setLockedIds(before.lockedIds);
    setIsOptimized(before.isOptimized);
    setReview(before.source ? { source: before.source, itinerary: before.itinerary } : null);
    setRestored({});
  };
  const changePlan = (change, day, plan) => {
    const next = change({ itinerary: itineraryByDay, dayInfo, locks: lockedIds }, day, plan);
    setDayInfo(next.dayInfo);
    // 새로 짠 플랜끼리 비교해 본 뒤에도 짜기 전으로 되돌릴 수 있다.
    if (change === switchPlan && lastStep?.kind === 'plan' && lastStep.day === day) {
      setSteps([{ ...lastStep, after: contentOf(dropStaleTravel(itineraryByDay, next.itinerary), next.dayInfo, trip) }]);
    }
    if (next.itinerary === itineraryByDay) return; // 복사했거나 보고 있지 않은 안을 지웠다
    setItineraryByDay(next.itinerary);
    setLockedIds(next.locks);
    if (reviewing && ['saved', 'built'].includes(review.source)) setReview({ source: review.source, itinerary: next.itinerary }); // 저장됐거나 만든 다른 안이다
    closeFoodPanel();
    const repeated = alsoOnOtherDays(next.itinerary, day);
    if (repeated.length) notify(`다른 날에도 있는 장소예요: ${repeated.join(', ')}. 한 번만 가려면 한쪽에서 빼주세요.`, 'info');
  };
  const plansState = { itinerary: itineraryByDay, dayInfo, locks: lockedIds };
  const makePlans = async (day) => {
    if (!canEdit()) return;
    const { problem, question, plans, state } = buildPlans(plansState, day, dayCount, timeBetween);
    if (problem) { notify(problem, 'warning'); return; }
    if (question && !await askYes(question, '다시 짜기')) return;
    const made = dropStaleTravel(itineraryByDay, state.itinerary);
    const after = contentOf(made, state.dayInfo, trip);
    setSteps(after === content ? [] : [{ kind: 'plan', day, before: { ...plansState, review, isOptimized }, after }]);
    setDayInfo(state.dayInfo);
    setItineraryByDay(made);
    setLockedIds(state.locks);
    setReview({ source: 'built', itinerary: made });
    setIsOptimized(false); // 경로는 '경로 보기'를 누를 때만 조회한다
    setLastSwap(null);
    closeFoodPanel();
    notify(plans > 1 ? `${day.slice(3)}일차 플랜 ${plans}개를 짰어요. 플랜을 눌러 비교해보세요.` : `${day.slice(3)}일차는 가능한 플랜이 하나라 순서만 다시 정했어요.`, 'success');
  };
  const addMissed = (day, place) => {
    if (!canEdit()) return;
    const next = insertStop(plansState, day, place, dayCount, timeBetween);
    setDayInfo(next.dayInfo);
    setItineraryByDay(next.itinerary);
    if (reviewing) setReview({ source: review.source === 'built' ? 'built' : 'manual', itinerary: next.itinerary });
    setIsOptimized(false);
    setLastSwap(null);
  };
  // 선택 장소는 안에서 빼도 '더 들를 수 있는 곳'에 남는다.
  const removePlace = (id) => {
    if (id === selectedPlace?.id) closeFoodPanel();
    const day = Object.keys(itineraryByDay).find((key) => itineraryByDay[key].some((place) => place.id === id));
    const place = itineraryByDay[day].find((item) => item.id === id);
    const without = { ...plansState,
      itinerary: dropStaleTravel(itineraryByDay, { ...itineraryByDay, [day]: itineraryByDay[day].filter((item) => item !== place) }) };
    const after = day === 'day0' ? without : keepRemoved(plansState, without, day);
    if (after.dayInfo !== dayInfo) setDayInfo(after.dayInfo);
    setSteps([{ kind: 'remove', place, ids: [id], before: plansState, after: contentOf(after.itinerary, after.dayInfo, trip) }]);
    removeFromItinerary(id);
  };
  // 그 뒤에 아무것도 고치지 않았을 때만 되돌린다. 그사이 바꾼 다른 장소의 날짜 고정은 그대로 둔다.
  const lastStep = steps.length > 0 && steps.at(-1).after === content ? steps.at(-1) : null;
  const undoStep = () => {
    const { kind, day, before: { itinerary, dayInfo: info, locks, review: reviewed, isOptimized: routed } } = lastStep;
    const ids = lastStep.ids ?? [...(itinerary[day] ?? []), ...(itineraryByDay[day] ?? [])].map(({ id }) => id);
    setItineraryByDay(itinerary);
    setDayInfo(info);
    setLockedIds(prev => ids.reduce((kept, id) => (locks.has(id) ? lockDay(unlockDay(kept, id), id, locks.get(id)) : unlockDay(kept, id)), prev));
    if (kind === 'plan') {
      setReview(reviewed);
      setIsOptimized(routed);
    }
    setSteps(kind === 'move' ? steps.slice(0, -1) : []);
  };
  const getUndo = () => {
    if (lastStep?.kind === 'remove') return { place: lastStep.place, onUndo: undoStep };
    const from = lastStep ? steps[0].before : before && before.after === itineraryByDay ? before : null;
    if (!from) return null;
    const cleared = clearedTravels(from.itinerary, itineraryByDay);
    const lost = cleared > 0 && `이동 시간 ${cleared}개가 지워졌어요`;
    if (lastStep?.kind === 'add') return { place: lastStep.place, did: '담았어요', more: lost, onUndo: undoStep };
    if (lastStep?.sent) return { place: lastStep.sent.place, did: `${lastStep.sent.to.slice(3)}일차로 옮겼어요`, more: lost, onUndo: () => undoSent(lastStep.sent) };
    if (lastStep?.kind === 'plan') return { text: [`${lastStep.day.slice(3)}일차를 새로 짰어요`, lost].filter(Boolean).join('. '), onUndo: undoStep };
    return lost ? { text: lastStep ? `순서를 바꿔 ${lost}` : `최적화하면서 ${lost}`, onUndo: lastStep ? undoStep : restore } : null;
  };
  const undo = getUndo();
  const askRemovePlan = async (day, plan) => {
    const places = itineraryByDay[day] ?? [];
    const kept = places.some((place) => place.optional) ? ' 선택 장소는 ‘들를 수 있는 곳’ 목록에 남아요.' : '';
    const name = planNames(plansState, day)[plan];
    if (!await askYes(`이 플랜을 지울까요? ${day.slice(3)}일차 ‘${name}’에 담은 장소 ${places.length}곳도 함께 지워져요.${kept}`, '지우기')) return;
    changePlan((state, key, letter) => keepRemoved(state, removePlan(state, key, letter), key), day, plan);
  };
  const [editingTrip, setEditingTrip] = useState(false);
  const applyTrip = async (info, days) => {
    const question = droppedDaysQuestion(dayInfo, days);
    if (question && !await askYes(question)) return;
    setDayInfo(keepDays(dayInfo, days));
    setTrip(info);
    setEditingTrip(false);
    if (days === dayCount) return;
    // 줄어든 날은 비어 있을 때만 여기까지 온다. 확인한 일정이었으면 확인한 상태를 유지한다.
    // 마지막 날이던 날과 마지막 날이 되는 날에는 돌아갈 숙소가 없다. 숨긴 숙소는 기간을 다시 늘리면 돌아온다.
    const next = clearNightTravel({ ...(pending && { day0: unassigned }), ...fromDays(toDays(itineraryByDay, days)) }, [Math.min(days, dayCount)]);
    setItineraryByDay(next);
    if (reviewing) setReview({ source: review.source, itinerary: next });
  };
  const save = () => (routeId ? onUpdateClick() : onSaveClick());
  const saveHere = () => { // 휴대폰 지도의 저장. 새 일정은 처음 저장할 때만 상세 화면으로 간다
    if (!isLoggedIn) openPlanner(); // 로그인하는 길이 목록의 저장 단추 위에 있다
    return routeId ? onUpdateClick(false, true) : onSaveClick();
  };
  const foundId = foodSelection?.id ?? searchResults[0]?.id;
  const selectFound = (place, fromPin) => {
    setOpenPlace(null);
    setFoodSelection({ id: place.id, fromPin });
  };
  const openPlanner = () => {
    setActiveTab('itinerary');
    setIsSidebarOpen(true);
    setOpenPlace(null);
    setAround(null);
  };
  const showInList = place => {
    openPlanner();
    setBasketOpen(unassigned.some(item => item.id === place.id));
    setPinSelection({ id: place.id });
  };
  // 뒤로 가기는 비교 창이나 정보 창, 찾은 곳 순서로 닫고, 다 닫은 뒤에야 편집 화면을 나간다.
  const isComparing = comparing && Boolean(before);
  const closeTop = useRef(null);
  useEffect(() => {
    closeTop.current = () => {
      if (isComparing) { setComparing(false); return false; } // 목록에서만 열려 아래에 뜬 것이 없다
      if (!openPlace) { findOnMap(null); return false; }
      setOpenPlace(null);
      setAround(null);
      return isFinding;
    };
  });
  const isOver = isComparing || (onPhoneMap && !demo && (Boolean(openPlace) || isFinding));
  useEffect(() => dropLeftover(window), []);
  useEffect(() => (isOver ? closeOnBack(window, () => closeTop.current()) : undefined), [isOver]);
  // 저장이 충돌하면 고를 단추가, 로그인이 끝났으면 로그인하는 길이 목록 아래에 있다.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (isPhone && (editConflict || saveKeyReused || loginLost)) openPlanner(); }, [isPhone, editConflict, saveKeyReused, loginLost]);
  // 미지정 장소가 있으면 저장을 막는 대신 그 자리에서 날짜를 고르고 이어서 저장한다. 자동으로 나누면 결과를 본 뒤 직접 저장한다.
  const saveNext = useRef(null); // { stay }
  const placeAndSave = async (stay = false) => {
    if (!canEdit()) return;
    const day = await ask({
      title: `날짜를 정하지 않은 장소가 ${unassigned.length}곳 있어요`, text: "어느 날에 담고 저장할까요?",
      choices: [...DAY_KEYS.map((key, i) => ({ value: key, label: `${i + 1}일차`, note: calendar[i]?.label })),
        { value: 'split', label: optimizeLabel, note: "나눈 뒤 확인하고 저장" }],
    });
    if (day === 'split') optimizeCourse();
    if (!DAY_KEYS.includes(day)) return;
    const { day0, ...rest } = itineraryByDay;
    setItineraryByDay(dropStaleTravel(itineraryByDay, { ...rest, [day]: [...(rest[day] ?? []), ...day0] }));
    day0.forEach(keepDay);
    saveNext.current = { stay };
  };
  useEffect(() => {
    if (!saveNext.current || pending) return;
    const { stay } = saveNext.current;
    saveNext.current = null;
    (stay ? saveHere : save)();
  });
  const onKeepOrder = () => setReview({ source: 'manual', itinerary: itineraryByDay });
  const canOpenMenu = !pending && totalItineraryCount > 0;
  // 누르면 같은 자리의 버튼이 바뀔 수 있다. 더블클릭의 두 번째 클릭은 무시한다.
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
    if (totalItineraryCount > 0 || otherPlanCount(dayInfo) > 0) return null; // 비운 안에서도 다른 안으로 돌아갈 수 있어야 한다
    if (isLoading) return { role: "status", title: "AI 일정을 만드는 중입니다", text: "완성되면 여기에 표시합니다." };
    if (generationError) {
      return { role: "alert", title: "AI 일정을 만들지 못했습니다", text: `${generationError} 장소를 직접 찾아 담을 수도 있습니다.`, action: findPlaces };
    }
    return { title: "아직 담은 장소가 없습니다", text: `가고 싶은 곳을 담으면 ${dayCount}일 코스를 만들 수 있습니다.`, action: findPlaces };
  };
  const notice = getNotice();
  const phonePlan = mobileSheet && activeTab === 'itinerary' && !notice && !editingTrip;
  const photoView = phonePlan && showPhotos && album && !(reviewing && showMerged);
  // 최적화하거나 복원하면 날짜마다 길이가 달라져, 같은 스크롤 자리에 다른 날이 온다. 휴대폰에서는 탭에 표시한 날로 맞춘다.
  // moved는 최적화할 때마다 새로 만들고 결과를 고치는 동안에는 그대로다.
  const moved = review?.moved;
  const showChosenDay = () => { if (phonePlan) scrollToDay(itineraryList.current, addDay === 'day0' ? 'day1' : addDay, 'instant'); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (moved) showChosenDay(); }, [moved]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (restored) showChosenDay(); }, [restored]);
  const editorView = phonePlan && isSidebarOpen ? (photoView ? 'album' : 'timeline') : undefined;

  // 거절된 내용 그대로이거나 순서를 다시 확인했을 때만 하나 더 만드는 것을 권한다.
  const isReused = saveKeyReused && (reviewing || content === failedContent);
  const getNote = () => {
    // 고친 뒤 바로 저장하다 거절된 때도 이유와 다음 선택지를 먼저 보여 준다.
    if (editConflict === 'unsure') return "앞서 보낸 저장이 이미 반영됐을 수 있습니다. 최신 일정을 확인하고, 지금 내용과 다르면 덮어써주세요.";
    if (editConflict) return "이 일정을 다른 곳에서 먼저 고쳤습니다. 덮어쓰면 그 내용은 사라집니다.";
    if (totalItineraryCount === 0) return "이 플랜에는 장소가 없습니다. 장소를 담거나 다른 플랜을 골라주세요.";
    if (pending) return demo
      ? "날짜로 끌어 놓거나 예제로 나눠 보세요. 실제 경로 계산이 아닙니다."
      : "날짜로 끌어 놓거나 코스 최적화로 전체를 배치하세요.";
    if (isReused) return "앞서 저장한 일정이 이미 있을 수 있습니다. 먼저 확인해주세요.";
    if (!reviewing && review) return "일정이 바뀌었습니다. 저장하면 지금 순서 그대로 반영됩니다.";
    if (!reviewing) {
      if (mobileSheet) return "저장하면 지금 순서가 반영됩니다. 동선을 바꾸려면 코스 최적화를 선택하세요.";
      return demo ? "더 보기에서 예제 규칙으로 날짜만 나눌 수 있습니다. 실제 경로 계산이 아닙니다." : "지금 순서 그대로 저장합니다. 동선을 줄이려면 더 보기에서 최적화하세요.";
    }
    return {
      optimized: demo
        ? "예제 규칙으로 나눈 결과입니다. 실제 이동 경로는 계산하지 않았습니다."
        : `${dayCount}일 코스로 최적화한 결과입니다. 확인한 뒤 저장해주세요.`,
      manual: isOptimized ? "직접 정한 순서입니다. 지도에 이동 경로를 표시했습니다." : "직접 정한 순서입니다. 이동 경로는 계산하지 않았습니다.",
      saved: "저장된 일정입니다. 지금 순서로 수정할 수 있습니다.",
      built: `시간에 맞춰 만든 플랜입니다. 모르는 이동 시간은 거리로 어림했습니다.${demo ? '' : ' 경로 보기를 누르면 받은 시간으로 다시 계산합니다.'}`,
      ai: "AI가 만든 일정입니다. 확인한 뒤 저장해주세요.",
    }[review.source];
  };
  const note = getNote();
  const showNote = !totalItineraryCount || demo || saveKeyReused || editConflict
    || (!phonePlan && (pending || (!reviewing && review)))
    || (phonePlan && reviewing && review.source !== 'saved');

  // 큰 버튼은 언제나 저장이다. 날짜나 순서를 다시 정하는 동작은 같은 자리에 두지 않는다.
  const getPrimaryLabel = () => {
    if (isOptimizing) return demo ? "나누는 중입니다" : "최적화하는 중입니다";
    if (isSaving) return "저장하는 중입니다";
    return saveFailed ? "다시 저장" : "저장";
  };
  const primaryLabel = getPrimaryLabel();
  const getOptimizeLabel = () => {
    if (reviewing) return demo ? "예제로 다시 나누기" : "다시 최적화";
    return demo ? `${dayCount}일 예제로 나누기` : `${dayCount}일 코스로 최적화하기`;
  };
  // 최적화가 날짜를 얼마나 바꾸는지 누르기 전에 알린다
  const getPinGuide = () => {
    if (dayCount === 1) return null;
    if (!lockedIds.size) return pending ? null : "날짜까지 다시 나눠요. 핀을 누른 장소는 그 날짜에 남아요.";
    if (lockedIds.size < totalItineraryCount - unassigned.length) return `날짜를 고정한 ${lockedIds.size}곳만 그 날짜에 남고, 나머지는 바뀔 수 있어요.`;
    return `${pending ? "미지정 장소만 날짜를 나누고, 나머지는" : "날짜는 그대로 두고"} 순서만 바꿔요. 첫날 첫 장소와 마지막 날 끝 장소는 그대로예요.`;
  };
  const pinGuide = getPinGuide();
  const optimizeLabel = getOptimizeLabel();
  const optimizeProps = { type: 'button', disabled: isBusy, 'aria-describedby': pinGuide ? 'rp-pin-guide' : undefined,
    onClick: firstClick(() => {
      setShowSaveMenu(false);
      sidebarTabs.current?.parentElement?.scrollTo(0, 0); // 휴대폰에서는 결과 안내와 전후 비교가 목록 위에 있다
      optimizeCourse();
    }) };

  // 예제 모드에서는 Google 지도 스크립트를 불러오지 않는다.
  const Provider = demo ? React.Fragment : APIProvider;
  const providerProps = demo ? {} : { apiKey: API_KEY, libraries: ["places"] };

  return (
    <Provider {...providerProps}>
      {/* 저장을 기다리는 동안 고친 내용은 저장에도 초안에도 남지 않으므로, 끝날 때까지 고치지 못하게 한다. */}
      <div className="mappage-container" data-plan-view={editorView} inert={isSaving} data-phone-sheet={mobileSheet ? (isSidebarOpen ? 'editor' : 'map') : undefined} data-stop-info={(!isPhone && opened && openPlace.id === pinSelection?.id) || undefined}>
        {editorView === 'album' && <TripCover place={itineraryByDay[addDay]?.[0] ?? mergedBeforeOptimize[0]} />}
        {editorView && (
          <div className="rp-edit-top">
            <button type="button" className="rp-edit-name" disabled={isBusy} onClick={() => setEditingTrip(true)}
              aria-label="제목·날짜 변경"><span>{tripTitle || '나의 여행'}</span>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 16 17 3l4 4-13 13-5 1zM14 6l4 4" /></svg>
            </button>
            {!(reviewing && showMerged) && (
              <button type="button" className="rp-edit-view" aria-pressed={photoView}
                aria-label={photoView ? '시간표 보기' : '사진 보기'}
                onClick={() => {
                  if (!showPhotos) { keepShowPhotos(true); setShowPhotos(true); }
                  setAlbum(!photoView);
                }}>
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  {photoView ? <path d="M3 5h3m3 0h12M3 12h3m3 0h12M3 19h3m3 0h12" /> :
                    <><rect x="3" y="4" width="18" height="16" rx="3"/><path d="m4 17 5-6 4 4 3-3 5 5"/><circle cx="15" cy="8" r="1"/></>}
                </svg>
                {photoView ? '시간표 보기' : '사진 보기'}
              </button>
            )}
          </div>
        )}
        {/* 🔍 검색창 */}
        <div className="searchbox-overlay" ref={searchBox} style={{
          left: isSidebarOpen ? 'calc(50% + 200px)' : '50%',
          transition: 'left 0.3s ease'
        }}>
          {demo
            ? <DemoSearchBox initialKeyword={initialSearchKeyword} onResults={setSearchResults} />
            : <SearchBox onFound={searchFromMap} />}
        </div>

        {/* 사이드바 + 패널 컨테이너 */}
        <div className={`sidebar-container ${isSidebarOpen ? 'open' : 'closed'}`} inert={!isSidebarOpen}>
          {mobileSheet && isSidebarOpen && (
            <button type="button" className="rp-sheet-grip rp-edit-grip sidebar-toggle-btn" aria-expanded={isSidebarOpen}
              aria-label="지도 보기" {...sheetGrip(gripStart, { up: openPlanner, down: toggleSidebar, tap: toggleSidebar })}>
              <span />지도 보기
            </button>
          )}
          <DragDropContext onDragEnd={handleOnDragEnd} onDragStart={handleOnDragStart} autoScrollerOptions={autoScroll}>
          <div className="sidebar rp-planner">
            <div className="sidebar-tabs" ref={sidebarTabs}>
              <Link to="/" className="rp-brand" aria-label="RoutePick 홈으로 가기" title="홈으로 가기"
                onClick={async (event) => {
                  if (!unsaved) return;
                  event.preventDefault();
                  if (await confirmLeave()) navigate('/');
                }}><FiHome aria-hidden="true" />RoutePick</Link>
              <TabButton isActive={activeTab === "search"} onClick={() => { closeFoodPanel(); setActiveTab("search"); }}>
                장소 찾기
              </TabButton>
              <TabButton isActive={activeTab === "itinerary"} onClick={() => setActiveTab("itinerary")}>
                나의 일정 ({totalItineraryCount})
              </TabButton>
            </div>

            {draftStopped && (
              <div className="rp-draft" role="status">
                <p>다른 탭에서 로그아웃해 자동 보관이 중단됐어요. 이 탭을 닫으면 수정 내용이 사라져요.</p>
              </div>
            )}
            {asking && (
              <div className="rp-draft" role="status">
                <p><strong>저장하지 않은 일정이 있어요</strong>{draftTime(draft.at)} · 장소 {draftSize(draft)}곳</p>
                {routeId && draft.editVersion !== currentRoute?.editVersion && <p>그 뒤에 이 일정을 다시 저장했어요. 이어서 저장할 때 덮어쓸지 다시 물어봐요.</p>}
                {unsaved && !isSame && <p>고르기 전에는 지금 담는 내용이 보관되지 않아요.</p>}
                <button type="button" disabled={isBusy} onClick={resumeDraft}>{isResuming ? '여는 중' : '이어서 하기'}</button>
                {!isSame && <button type="button" data-quiet disabled={isBusy} onClick={discardDraft}>지우기</button>}
              </div>
            )}

            {isReady && (dayCount > 1 || period || totalItineraryCount > 0) && (
              <div className={dayCount > 1 ? 'rp-days' : 'rp-days rp-single'} role="group" aria-labelledby="rp-days-label">
                <div className="rp-calendar-heading">
                  <span className="rp-days-label" id="rp-days-label">
                    {dayCount === 1 ? '당일 일정' : reviewing ? '여행 기간' : '담을 날짜'}
                    {dayCount > 1 && !reviewing && (
                      <button type="button" className="rp-reset-day" aria-pressed={addDay === 'day0'}
                        title="날짜를 정하지 않고 담기" onClick={() => setTargetDay('day0')}>미지정</button>
                    )}
                  </span>
                  {period && <span className="rp-period">{period}</span>}
                  {!editingTrip && (
                    <button type="button" className="rp-trip-edit" disabled={isBusy} onClick={() => setEditingTrip(true)}>제목·날짜 수정</button>
                  )}
                  {activeTab === 'itinerary' && totalItineraryCount > 0 && (
                    <button type="button" className="rp-photo-switch" role="switch"
                      aria-label="일정에 장소 사진 표시" aria-checked={showPhotos}
                      title={showPhotos ? '사진을 접고 간결한 목록으로 보기' : '장소 사진 펼치기'}
                      onClick={() => { keepShowPhotos(!showPhotos); setShowPhotos(!showPhotos); setAlbum(false); }}>
                      사진 <b>{showPhotos ? '끄기' : '켜기'}</b><span aria-hidden="true" />
                    </button>
                  )}
                </div>
                {tripTitle && !editingTrip && <p className="rp-trip-title">{tripTitle}</p>}
                {editingTrip && (
                  <TripInfoForm info={{ title: tripTitle, startDate: schedule.startDate, endDate: schedule.endDate }}
                    titleRequired={Boolean(routeId)} usedDays={DAY_KEYS.findLastIndex((key) => itineraryByDay[key]?.length) + 1}
                    maxDays={Math.max(MAX_TRIP_DAYS, dayCount)} onApply={applyTrip} onCancel={() => setEditingTrip(false)} />
                )}
                {dayCount > 1 && (
                  <div className="rp-day-options">
                    {DAY_KEYS.map((key, i) => {
                      const date = calendar[i];
                      const day = `${i + 1}일차`;
                      return (
                        <Droppable key={key} droppableId={`calendar-${key}`} type="PLACE"
                          isDropDisabled={dropDay !== key}>
                          {(provided) => (
                            <button type="button" className="rp-day" data-drop-day={key} data-current={phonePlan && reviewing && addDay === 'day0' && i === 0 || undefined}
                              aria-pressed={key === addDay}
                              style={{ '--day-color': DAY_COLORS[i % DAY_COLORS.length] }}
                              ref={provided.innerRef} {...provided.droppableProps}
                              data-drop-target={dropDay === key || undefined}
                              aria-label={date ? `${day} ${date.label}` : day}
                              onClick={() => { setTargetDay(key); scrollToDay(itineraryList.current, key); }}>
                              <span className="rp-day-label">{day}</span>
                              <small>{date?.label}</small>
                              {date && <span className="rp-calendar-number">{date.number}</span>}
                              {date && <span className="rp-weekday">{date.weekday}</span>}
                              <span hidden>{provided.placeholder}</span>
                            </button>
                          )}
                        </Droppable>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* 검색 탭 */}
            {activeTab === "search" && (
              <div className="search-tab">
                {demo ? <p className="search-tip">상단에서 예제 장소를 검색해 추가하세요.</p> :
                  <NearbySearch results={searchResults} stops={mergedBeforeOptimize.filter(hasPosition)} onSearchResults={setSearchResults}
                    setShowButton={setShowButton} onMove={setMapFocus} onPick={isPhone ? type => findOnMap({ type }) : undefined} />}
                {pickNight && (
                  <p className="rp-lodging-tip" role="status">
                    <span>{pickNight}일차 밤 숙소를 고르세요. 검색하거나 지도에서 누르면 돼요.</span>
                    <button type="button" onClick={() => { setLodgingNight(null); setActiveTab('itinerary'); }}>취소</button>
                  </p>
                )}
                <div className="search-results-box">
                  {searchResults.length === 0 ? (
                    <p className="search-empty">검색 결과가 여기에 표시됩니다.</p>
                  ) : (
                    <ul className="search-results-list">
                      {searchResults.map((place) => (
                        <SearchResultItem key={place.id} place={place} onAdd={pickNight ? undefined : isPhone && !demo ? addFound : onAddPlace} addedTo={pickNight ? undefined : addedTo(place)}>
                          {pickNight && <button type="button" className="result-add-btn" disabled={isBusy} onClick={() => setLodging(pickNight, place)}>숙소로 정하기</button>}
                        </SearchResultItem>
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
                  <div className="rp-review-row">
                    <span className="rp-review-label" aria-hidden="true">{{
                      optimized: demo ? '예제 일정' : '최적화 완료', manual: '현재 순서 유지',
                      saved: '저장된 일정', ai: 'AI 추천 일정', built: '자동으로 짠 플랜'
                    }[review.source]}</span>
                    {before && (
                      <button type="button" className="rp-compare-link" aria-haspopup="dialog" disabled={isBusy}
                        onClick={() => setComparing(true)}>전후 비교</button>
                    )}
                    {canShowRoutes && (
                      <button type="button" className="rp-compare-link" title="지도에 날짜별 이동 경로를 그립니다"
                        onClick={() => setIsOptimized(true)}>경로 보기</button>
                    )}
                    {phonePlan && !before && !canShowRoutes && <span className="rp-edit-period">{period}</span>}
                    <div className="rp-views" role="group" aria-label="일정 보기 방식">
                      <button type="button" aria-pressed={!showMerged} onClick={() => setShowMerged(false)}>날짜별</button>
                      <button type="button" aria-pressed={showMerged} onClick={() => setShowMerged(true)}>전체 순서</button>
                    </div>
                  </div>
                )}
                {comparing && before && (
                  <PlanComparison before={before} after={itineraryByDay} dayInfo={dayInfo} calendar={calendar} period={period}
                    demo={demo} onClose={() => setComparing(false)} onRestore={restore} />
                )}
                {!notice && <p className={showNote ? 'rp-note' : 'rp-note rp-brief'} role="status">{note}
                  {isReused && <> <a href="/history" target="_blank" rel="noopener noreferrer">나의 여행지 새 탭으로 열기</a></>}
                  {editConflict && <> <a href={`/mapdetail/${routeId}`} target="_blank" rel="noopener noreferrer">최신 일정 새 탭으로 열기</a></>}</p>}
                <div ref={itineraryList} className={showPhotos ? 'itinerary-scroll' : 'itinerary-scroll rp-compact'}>
                  {!notice && <CourseWarnings read={readWarnings} result={review?.moved} />}
                  {notice ? (
                    <div className="rp-empty" role={notice.role}>
                      <strong>{notice.title}</strong>
                      <p>{notice.text}</p>
                      {notice.action && <button type="button" onClick={notice.action.run}>{notice.action.label}</button>}
                    </div>
                  ) : reviewing && showMerged ? (
                    <ItineraryListNormal
                      list={mergedBeforeOptimize}
                      colors={DAY_KEYS.flatMap((key, i) => (itineraryByDay[key] ?? []).map(() => DAY_COLORS[i % DAY_COLORS.length]))}
                      removeFromItinerary={removePlace}
                      onSelectPlace={(place) => handleSelectPlaceForFood(place)}
                    />
                  ) : (
                    <ItineraryListOptimized
                      dayColors={DAY_COLORS}
                      calendar={calendar}
                      addDay={dayCount > 1 ? addDay : null}
                      itineraryByDay={itineraryByDay}
                      removeFromItinerary={removePlace}
                      onSelectDay={handleSelectDayForFood}
                      onSelectPlace={(place) => handleSelectPlaceForFood(place)}
                      onAssignDay={assignDay}
                      lockedIds={lockedIds}
                      onToggleLock={toggleLock}
                      renderPlans={(day) => <DayPlans day={day} state={plansState} count={dayCount} busy={isBusy} onAdd={(key) => changePlan(addPlan, key)}
                        onBuild={itineraryByDay[day]?.length || plansOf(dayInfo, day).length > 1 ? makePlans : null}
                        onSwitch={(key, plan) => changePlan(switchPlan, key, plan)} onRemove={askRemovePlan} />}
                      renderMissed={(day) => <MissedStops day={day} state={plansState} count={dayCount} busy={isBusy} onInsert={addMissed}
                        onForget={(key, place) => { if (canEdit()) setDayInfo(prev => forgetSpare(prev, key, place)); }} />}
                      busy={isBusy}
                      dayInfo={dayInfo}
                      onPickLodging={pickLodging}
                      onRemoveLodging={(night) => setLodging(night, null)}
                      onChangeTime={changeTime}
                      onChangeDayTime={changeDayTime}
                      onChangeNeed={changeNeed}
                      phonePlan={phonePlan}
                      showPhoto={!mobileSheet || showPhotos}
                      basketOpen={basketOpen}
                      onToggleBasket={() => setBasketOpen(value => !value)}
                      inEditor
                    />
                  )}
                </div>

                {notice && undo && <UndoRemove {...undo} busy={isBusy} />}
                {!notice && (
                  <div className="rp-actions">
                    {undo && <UndoRemove {...undo} busy={isBusy} />}
                    {(!isLoggedIn || loginLost) && (
                      <p className="rp-login-tip">
                        <span>저장 전까지 이 탭은 열어 두세요.</span>
                        <a href="/login" target="_blank" rel="noopener noreferrer">새 탭에서 로그인<FiArrowUpRight aria-hidden="true" /></a>
                      </p>
                    )}
                    {saveFailed && !isSaving && !editConflict && !saveKeyReused && (
                      <p className="rp-save-failed" role="status"><strong>저장을 마치지 못했어요.</strong> 고친 내용은 이 화면에 그대로 있어요.</p>
                    )}
                    {phonePlan && !pending && canOpenMenu && (
                      <button className="rp-secondary rp-fast-opt" {...optimizeProps}>{reviewing ? '다시 최적화' : '코스 최적화'}</button>
                    )}
                    <div className="save-dropdown-wrapper">
                      <button type="button" className="rp-primary" disabled={isBusy}
                        aria-describedby={pending ? 'rp-save-reason' : undefined} onClick={firstClick(pending ? placeAndSave : save)}>
                        {primaryLabel}
                      </button>
                      {canOpenMenu && (
                        <button type="button" className="btn-save-toggle" aria-expanded={showSaveMenu}
                          onClick={() => setShowSaveMenu((prev) => !prev)}>더 보기</button>
                      )}
                      {canOpenMenu && (
                        <div className="save-dropdown-menu" hidden={!showSaveMenu}>
                          {!phonePlan && <button className="save-dropdown-item" {...optimizeProps}>{optimizeLabel}</button>}
                          {pinGuide && <p className="rp-pin-guide" id="rp-pin-guide">{pinGuide}</p>}
                          {dayCount > 1 && lockedIds.size > 0 && (
                            <button type="button" className="save-dropdown-item" disabled={isBusy}
                              onClick={() => { setLockedIds(new globalThis.Map()); setShowSaveMenu(false); }}>날짜 고정 모두 풀기</button>
                          )}
                          {!reviewing && (
                            <button type="button" className="save-dropdown-item" disabled={isBusy}
                              onClick={firstClick(() => { setShowSaveMenu(false); onKeepOrder(); })}>현재 순서 유지</button>
                          )}
                          {!demo && (
                            <button type="button" className="save-dropdown-item" onClick={() => {
                              handleNearby();
                              setShowNearbyResult(true);
                              closeFoodPanel();
                              setShowSaveMenu(false);
                            }}>주변 맛집 찾기</button>
                          )}
                        </div>
                      )}
                    </div>
                    {pending && (
                      <>
                        <p className="rp-save-reason" id="rp-save-reason">
                          날짜를 정하지 않은 장소가 {unassigned.length}곳 있어요. 저장을 누르면 날짜를 고를 수 있어요.
                        </p>
                        <button className="rp-secondary rp-fast-opt" {...optimizeProps}>{phonePlan ? '코스 최적화' : optimizeLabel}</button>
                        {pinGuide && <p className="rp-pin-guide" id="rp-pin-guide">{pinGuide}</p>}
                      </>
                    )}
                    {isReused && (
                      <button type="button" className="rp-secondary" disabled={isBusy}
                        onClick={firstClick(() => onSaveClick(true))}>새 일정으로 저장</button>
                    )}
                    {editConflict && (
                      <button type="button" className="rp-secondary" disabled={isBusy || pending}
                        onClick={firstClick(() => onUpdateClick(true))}>내 내용으로 덮어쓰기</button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          </DragDropContext>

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
                      <SearchResultItem key={restaurant.id || restaurant.placeId || restaurant.place_id} place={restaurant} onAdd={onAddPlace} addedTo={addedTo(restaurant)} />
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {showFoodPanel && (
            <FoodSidebar
              basePlace={selectedPlace}
              restaurants={restaurants}
              type={foodType}
              onTypeChange={changeFoodType}
              loading={foodResults === null}
              radius={foodRadius}
              selection={foodSelection}
              busy={isBusy}
              onHighlight={restaurant => selectFood(restaurant, false)}
              onShowInfo={showFoodInfo}
              onRadiusChange={changeFoodRadius}
              onClose={closeFoodPanel}
              onAddRestaurant={addRestaurant}
            />
          )}
        </div>

        {!mobileSheet && <button type="button" className="sidebar-toggle-btn rp-fold" onClick={toggleSidebar} title={isSidebarOpen ? "지도 넓게 보기" : "사이드바 열기"}
          aria-label={isPhone ? (isSidebarOpen ? "지도 보기" : "일정 보기") : isSidebarOpen ? "사이드바 접기" : "사이드바 열기"} aria-expanded={isSidebarOpen}>
          {isSidebarOpen ? '◀' : '▶'}{isPhone && <span>{isSidebarOpen ? '지도' : '일정'}</span>}
        </button>}

        <div className="map-container" inert={isPhone && isSidebarOpen}>
          {demo ? <DemoMap /> : <Map
            defaultCenter={{ lat: 37.5551, lng: 126.9707 }}
            defaultZoom={13}
            renderingType="VECTOR"
            isFractionalZoomEnabled
            scaleControl
            gestureHandling="greedy"
            disableDefaultUI={false}
            onClick={handleMapClick}
            mapTypeControl={false}
            streetViewControl={false}
            fullscreenControl={!isPhone}
            cameraControl={isPhone ? !editorView : undefined}
            cameraControlOptions={isPhone ? { position: ControlPosition?.LEFT_BOTTOM } : undefined}
          >
            <MapClickHandler onPlaceSelect={selectMapPlace} />
            {initialSearchKeyword && (
              <AutoSearcher keyword={initialSearchKeyword} onPlaceFound={place => searchFromMap([place])} />
            )}
            {showFoodPanel && selectedPlace && !showNearbyResult && (
              <NearbyFoodController selectedPlace={selectedPlace} type={foodType} radius={foodRadius} onResults={setFoodResults} />
            )}
            <MapRecenter compact={Boolean(editorView)} hold={onPhoneMap} pinSelection={pinSelection} focus={mapFocus} center={mapCenter} itinerary={activeTab === 'itinerary' && (isOptimized || editorView) ? itineraryByDay : null} lodgings={lodgingsOf(dayInfo, dayCount)} />
            <HandleMapIdle onIdle={() => setShowButton(true)} />
            
            {showButton && activeTab === "search" && !searchResults.length && (
              <div className="reSearch-btn-box rp-map-tip">지도에서 장소를 눌러 일정에 담을 수 있어요.</div>
            )}

            {/* 마커 렌더링 */}
            {(activeTab === "search" || isFinding) && searchResults.filter((place) => !hasPlace(itineraryByDay, place)).map((place) => (
                <PlacePin key={place.id} place={place} kind={place.type in NEARBY_KINDS ? 'nearby' : 'search'} showPhotos={!isPhone} selected={isFinding ? place.id === foundId : undefined}
                  onClick={() => (isFinding ? selectFound(place, true) : setOpenPlace(place))} action={isFinding ? '목록에서 강조' : '정보 보기'} />
            ))}

            {/* 담은 곳은 어느 탭에서나 보인다. 경로 선은 일정 탭에서만 조회한다 */}
            {DAY_KEYS.map((dayKey, dayIndex) => {
                const dayPlaces = itineraryByDay[dayKey];
                if (!dayPlaces || dayPlaces.length === 0) return null;
                return (
                  <React.Fragment key={dayKey}>
                    {dayPlaces.map((place, idx) => (
                      <PlacePin key={place.id} place={place} showPhotos={showPhotos} picked={isPhone} photoStop={editorView === 'timeline'} kind="stop" day={dayIndex + 1} order={idx + 1} optional={showNeeds ? place.optional === true : undefined}
                        color={DAY_COLORS[dayIndex % DAY_COLORS.length]} action="정보 보기" onClick={() => selectStopPin(place)} />
                    ))}
                    {activeTab === "itinerary" && isOptimized && dayPlaces.map((place, idx) => {
                      if (idx === dayPlaces.length - 1) return null;
                      return <DirectionsPolyline key={`${dayKey}-route-${idx}`} origin={{ lat: dayPlaces[idx].lat, lng: dayPlaces[idx].lng }} destination={{ lat: dayPlaces[idx + 1].lat, lng: dayPlaces[idx + 1].lng }} color={DAY_COLORS[dayIndex % DAY_COLORS.length]} />;
                    })}
                  </React.Fragment>
                );
              })}

            {unassigned.map((place) => (
                <PlacePin key={place.id} place={place} showPhotos={showPhotos} picked={isPhone} kind="unassigned" onClick={() => setOpenPlace(place)} action="정보 보기" />
            ))}
            <LodgingLayer days={DAY_KEYS} itinerary={itineraryByDay} dayInfo={dayInfo} colors={DAY_COLORS}
              showRoutes={activeTab === 'itinerary' && isOptimized} onSelect={setOpenPlace} />
            {openPlace?.isCustom && !opened && !lodged && <Marker position={{ lat: openPlace.lat, lng: openPlace.lng }} />}

            {restaurants.map(r => (
              !(isAroundOpen && choices.some(({ place }) => place.id === r.id)) &&
                <PlacePin key={r.id} place={r} kind="nearby" selected={r.id === foodSelection?.id}
                  onClick={() => selectFood(r, true)} action="목록에서 강조" />
            ))}
            {isAroundOpen && choices.map(({ place }) => (
                <PlacePin key={place.id} place={place} kind="nearby" onClick={() => setOpenPlace(place)} action="정보 보기" />
            ))}
          </Map>}
          {!demo && isPhone && isReady && (
            <PhoneFinder plannerOpen={isSidebarOpen} title={tripTitle || '나의 여행'} period={period}
              itinerary={mergedBeforeOptimize} onPlan={openPlanner} onStop={showInList} addedTo={addedTo}
              find={find} results={searchResults} stops={mergedBeforeOptimize.filter(hasPosition)} isShown={isFinding}
              selected={foundId} fromPin={foodSelection?.fromPin} opened={onPhoneMap && openPlace !== mapFocus?.place ? openPlace : null} cardOf={cardOf} busy={isBusy}
              save={totalItineraryCount > 0 ? { label: isSaving ? '저장 중' : unsaved ? '저장' : '저장됨', done: !unsaved, run: firstClick(() => (pending ? placeAndSave(true) : saveHere())) } : null}
              onFind={findOnMap} onResults={setSearchResults} onMove={setMapFocus} onSelect={place => selectFound(place, false)} onOpen={setOpenPlace}
              onList={() => { setActiveTab('search'); setIsSidebarOpen(true); }} />
          )}
          {!demo && openPlace && (
            <PlaceInfo onAdd={addFromInfo} mobileSheet={mobileSheet} onShowInList={opened && mobileSheet ? () => showInList(opened.place) : undefined} addLabel={openSeat ? dayOfSeat(openSeat.day).join(' ') : undefined} onClose={() => { setOpenPlace(null); setAround(null); }}
              place={opened?.place ?? lodged?.place ?? openPlace} visitDate={visitDate} lodging={lodged && nightsText(lodged.nights)}
              position={opened && `${opened.dayKey === 'day0' ? '날짜 미지정 ·' : `${opened.dayKey.slice(3)}일차`} ${opened.index + 1}번째`}
              actions={(place) => (choice ? <>
                <button type="button" onClick={() => swapTo(choice)}>{labelOf(swapTarget.place)} 대신 넣기</button>
                <button type="button" onClick={() => setOpenPlace(swapTarget.place)}>다른 후보 보기</button>
              </> : <>
                {opened && <button type="button" onClick={() => findAround(opened.place, 'restaurant')}>주변 맛집</button>}
                {opened && <button type="button" onClick={() => findAround(opened.place, 'tourist_attraction')}>주변 관광명소</button>}
                {opened && isPhone && undoAdd(opened.place) && <button type="button" onClick={undoStep}>담기 되돌리기</button>}
                {undone && <button type="button" title={`${labelOf(lastSwap.from)} 다시 넣기`} onClick={undoLastSwap}>되돌리기</button>}
                <LodgingAction key={openPlace.id} place={place} dayInfo={dayInfo} calendar={calendar} night={pickNight} busy={isBusy} onChange={setLodging} />
                {opened && place && <NearbyAlternatives place={opened.place} center={{ lat: place.lat, lng: place.lng }} around={isAroundOpen ? around : null} choices={choices}
                  day={swapDate?.label} onAround={setAround} onOpen={setOpenPlace} onSwap={swapTo} />}
              </>)} />
          )}
          {!demo && activeTab === 'itinerary' && isOptimized && (
            <RouteLegend days={DAY_KEYS} itinerary={itineraryByDay} colors={DAY_COLORS} />
          )}
        </div>
      </div>
    </Provider>
  );
};
export default MapPage;
