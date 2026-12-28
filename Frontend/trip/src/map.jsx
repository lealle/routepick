// App.jsx (수정 완료 버전)

import React, { useMemo, useState, useRef } from 'react';
import { DAY_COLORS } from './lib/routePalette.js';
import MapPage from './pages/MapPage.jsx';
import { useEffect } from 'react';
import { useLocation, useParams } from 'react-router-dom'; // 1. useLocation 추가 12-2
import { aiClient, aiErrorMessage, itineraryFromResult, resolveInitialCourse } from './lib/aiClient.js';
import { applyDateLocks, dayCountOf, fitDays, fromDays, googlePlaceIdOf, hasPlace, mergeOptimized, sortedDayKeys, toDays, tripEnds, unlockDay } from './lib/itinerary.js';
import { dropStaleTravel } from './lib/dayInfo.js';
import { easeConflicts } from './lib/easeCourse.js';
import { orderByLodging } from './lib/lodging.js';
import { chosenPlans, sameItinerary } from './lib/dayPlans.js';
import { isApiTargetUnconfirmed, isDemoMode } from './lib/demoPlaces.js';
import { notify } from './lib/notify.js';
import { hasPosition } from './lib/placeDetails.js';
import { timeBetween } from './lib/routeTimes.js';
import { tripDayOn } from './lib/today.js';
import { ApiTargetNotice } from './components/DemoPlaces';

const API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
const DEMO = isDemoMode(import.meta.env);

const App = () => {
  const [searchResults, setSearchResults] = useState([]);
  const [recommendedRestaurants, setRecommendedRestaurants] = useState([]);
  const hasFetched = useRef(false);

  // 12-02 이정민 수정  - 검색어 기반 검색
  // 2. 받아온 데이터 꾸러미(location) 풀기
  const location = useLocation();
  const searchKeyword = location.state?.searchKeyword; // "부산" 같은 글자가 여기 들어옴

  // 12/11 수정 - 기존것들 다 3일로 고정되어 받는중 날짜를 받을때 그 날짜대로 하게끔 수정작업 
  // 🔥 [핵심 수정 1] 넘어온 일정 데이터(schedule) 꺼내기
  const scheduleData = location.state?.schedule; 
  // 이미 만들어진 일정을 받아 오거나 저장한 일정을 고치면 일정부터 보여준다. 지도도 그 여행지에서 시작한다.
  const { routeId } = useParams();
  const [activeTab, setActiveTab] = useState(location.state?.aiResult || routeId ? 'itinerary' : 'search');


  // 12/12 수정 
  // 1. SurveyFourPage에서 보낸 데이터 수신
  const generateRequest = location.state?.generateRequest;


// 상태 관리
  const [isLoading, setIsLoading] = useState(false); // 로딩 상태
  const [generationError, setGenerationError] = useState(null); // AI 일정을 만들지 못한 이유
  const [isOptimizing, setIsOptimizing] = useState(false);
  const optimizing = useRef(false); // 화면이 다시 그려지기 전에 온 두 번째 클릭을 막는다

  // 화면을 떠난 뒤 온 응답은 알리지 않는다
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);



  // 🔥 [핵심 수정 2] 동적으로 초기 State 생성 함수
  // generateRequest 있으면 그 기간만큼 없을때 scheduleData가 있으면 그 기간만큼, 없으면 기본 3일치 생성
  const initializeItinerary = () => {
    if (generateRequest && location.state?.aiResult) {
      return itineraryFromResult(location.state.aiResult, generateRequest.days);
    }
  const days = generateRequest ? generateRequest.days : 
        (scheduleData ? scheduleData.diffDays + 1 : 3);    

        const initialState = {};
    for (let i = 1; i <= days; i++) {
      initialState[`day${i}`] = [];
    }
    return initialState;
  };

  // State 초기값으로 함수(initializeItinerary)를 넣어주면 최초 1회 실행됨
  const [itineraryByDay, setItinerary] = useState(initializeItinerary);
  // 어디서 일정을 바꾸든 앞 장소가 달라진 이동 시간은 버린다
  const setItineraryByDay = useMemo(() => (next) => setItinerary((prev) =>
    dropStaleTravel(prev, typeof next === 'function' ? next(prev) : next)), []);
  const [dayInfo, setDayInfo] = useState({}); // 날짜별 시각, 숙소, 다른 안(lib/dayInfo.js)
  // 최적화를 기다리는 동안 일정이 바뀌었는지 비교하기 위한 최신 값
  const latestItinerary = useRef(itineraryByDay);
  useEffect(() => { latestItinerary.current = itineraryByDay; }, [itineraryByDay]);
  const latestDayInfo = useRef(dayInfo); // 기다리는 동안 정한 숙소도 순서에 쓴다
  useEffect(() => { latestDayInfo.current = dayInfo; }, [dayInfo]);

  const [isOptimized, setIsOptimized] = useState(false); // 지도에 날짜별 경로를 그릴지
  const [lockedIds, setLockedIds] = useState(() => new Map()); // 날짜를 고정한 장소(lib/itinerary.js의 lockDay)

  // 사용자가 결과로 확인하는 일정. { source: 'optimized' | 'manual' | 'saved' | 'ai', itinerary }. 최적화한 결과에는 before와 moved(lib/easeCourse.js)도 있다.
  // 장소나 순서가 바뀌면 itineraryByDay가 새 객체가 되므로, itinerary와 다르면 낡은 결과다.
  const [review, setReview] = useState(() =>
    generateRequest && location.state?.aiResult ? { source: 'ai', itinerary: itineraryByDay } : null);

  const [mapCenter, setMapCenter] = useState({
    lat: 37.5551,
    lng: 126.9707
  });

  const [showButton, setShowButton] = useState(false);



  /* ============================================================
     📍 장소 검색창에서 직접 검색
  ============================================================ */
  // 검색으로 받은 장소를 목록에 쓰는 모양으로 바꾼다. 위치를 모르면 null.
  const toSearchResult = (place) => {
    // 좌표를 여러 방식으로 안전하게 꺼내도록 개선함
    const lat = 
    place.geometry?.location?.lat?.() ??
    place.geometry?.location?.lat ??
    place.lat ??
    place.latitude ??
    null;

  const lng =
    place.geometry?.location?.lng?.() ??
    place.geometry?.location?.lng ??
    place.lng ??
    place.longitude ??
    null;

    if (lat === null || lng === null) return null;
    const photoUrl = 
      place.photos?.[0]?.getUrl({ maxWidth: 500, maxHeight: 500 }) ?? null;
     
      // SearchResultItem.jsx 에 맞춘 photos 배열 강제 통일
      const photosArray = place.photos
        ? place.photos
        : photoUrl
        ? [
            {
              getUrl: () => photoUrl,
            },
          ]
        : [];

    return {
      id: place.place_id || Date.now().toString(),
      name: place.name || "이름없음",
      formatted_address: place.formatted_address || "",  // 주소 필드 추가
      rating: place.rating || 0,
      reviews: place.user_ratings_total || 0,
      lat,
      lng,
      photos: photosArray,
      types: place.types, // 머무는 시간의 기본값을 정한다
      type: 'searched'
      
    };
  };

  // 목록에 넣은 장소들을 돌려준다. 지도에서 볼 자리를 정하는 데 쓴다.
  const handleManualSearch = (places) => {
    const found = places.map(toSearchResult).filter(Boolean);
    if (!found.length) {
      notify("장소 정보를 가져올 수 없습니다.", 'error');
      return;
    }
    setMapCenter({ lat: found[0].lat, lng: found[0].lng });
    setSearchResults(found);
    setActiveTab('search');
    setShowButton(false);
    return found;
  };


  /* ============================================================
     📍 선택한 날에 장소 추가 (고르지 않으면 Day1)
  ============================================================ */
  const addToItinerary = (place, day = 'day1') => {
    // 중복 체크 (모든 day에서 검색)
    if (hasPlace(itineraryByDay, place)) {
      notify("이미 일정에 추가된 장소입니다.", 'warning');
      return false;
    }

    // 지도 조회가 늦게 끝난 추가도 최신 일정에 더하도록 함수형으로 갱신
    // 추천 맛집처럼 id 없이 place_id만 있는 장소는 삭제·정렬에 쓸 id를 채운다
    const added = place.id ? place : { ...place, id: googlePlaceIdOf(place) };
    setItineraryByDay(prev => hasPlace(prev, added) ? prev : {
      ...prev,
      [day]: [...(prev[day] ?? []), added]
    });

    setIsOptimized(false);
    return true;
  };


  


 /* ============================================================
   📍 n일코스 최적화 요청 → Day별로 자동 배분된 결과 생성
============================================================ */
// getCalendar()는 지금 여행의 날짜별 calendarDay(lib/itinerary.js)다. 기다리는 동안 여행 날짜를 고쳐도 맞는 요일로 본다.
const handleOptimize = async (getCalendar) => {
  if (optimizing.current) return;

  // 전체 장소 합치기 (동적 처리)
    const rawPlaces = sortedDayKeys(itineraryByDay).flatMap(day => itineraryByDay[day]);
    if (rawPlaces.length === 0) return;
    const unknown = rawPlaces.filter((place) => !hasPosition(place)).length;
    if (unknown > 0) {
      notify(`위치를 알 수 없는 장소가 ${unknown}곳 있어 최적화할 수 없습니다. 그 장소를 빼거나 일정을 다시 열어주세요.`, 'warning');
      return;
    }
    const dayCount = dayCountOf(itineraryByDay); // 빈 날을 포함한 현재 일수 (예: 5)

    // 🔥 [핵심 수정] 백엔드로 보내기 전에 '함수'를 '문자열'로 변환 (Pre-processing)
    const totalPlaces = rawPlaces.map(place => {
    // 1) 이미 문자열 URL이 있는 경우 (재편집 등)
    let finalUrl = place.photoUrl;

    // 2) 구글맵 객체(함수)가 살아있는 경우 -> 실행해서 문자열로 변환
    if (!finalUrl && place.photos && place.photos.length > 0 && typeof place.photos[0].getUrl === 'function') {
      finalUrl = place.photos[0].getUrl({ maxWidth: 500, maxHeight: 500 });
    }

    // 3) 둘 다 없으면 null (나중에 프론트에서 기본이미지 처리)
    
    return {
      ...place,       // 기존 정보 유지
      photoUrl: finalUrl, // 🔥 이미지 주소를 문자열로 박제해서 보냄!
      // photos: []   // (선택사항) 용량을 줄이려면 원본 객체는 지워도 됨 (필수는 아님)
    };
  });


  optimizing.current = true;
  setIsOptimizing(true);
  try {
    // Spring(/sts/api/ai/optimize) 경유. 본문은 기존과 동일
    // 날짜를 고정한 장소는 그 날짜를 함께 보내, 서버가 그 상태에서 방문 순서를 계산하게 한다.
    const fixedDays = new Map(toDays(itineraryByDay, dayCount)
      .flatMap((places, i) => places.filter(({ id }) => lockedIds.has(id)).map(({ id }) => [id, i + 1])));
    const data = await aiClient.optimize({
      places: totalPlaces.map((place) => (fixedDays.has(place.id) ? { ...place, fixed_day: fixedDays.get(place.id) } : place)),
      days: dayCount
    });

    if (!mounted.current) return;
    if (latestItinerary.current !== itineraryByDay) {
      notify("최적화하는 동안 일정이 바뀌어 결과를 적용하지 않았습니다. 다시 최적화해주세요.", 'warning');
      return;
    }

    // 🔥 백엔드 구조가 [ [..], [..], [..] ] 이므로 dayN으로 변환
    const optimizedDays = fitDays(mergeOptimized(totalPlaces, data?.optimized_places), dayCount);
    if (optimizedDays.length !== dayCount) throw new Error('최적화 결과의 일수가 다릅니다.');

    // 서버가 fixed_day를 모르는 경우(예제 AI)에도 날짜는 지킨다. 이미 지켜졌으면 아무것도 바꾸지 않는다.
    const assigned = fromDays(applyDateLocks(optimizedDays, itineraryByDay, lockedIds));
    // 서버는 숙소와 떠나는 공항을 모른다. 숙소에서 출발해 돌아오고, 고정한 첫날의 첫 장소와 마지막 날의 끝 장소를 지키는 순서로 다시 정한다.
    const ends = tripEnds(itineraryByDay, dayCount, lockedIds);
    // 서버는 휴무와 하루 한도도 모른다. 앱이 이미 아는 만큼은 고정하지 않은 장소를 다른 날로 옮겨 줄인다.
    const calendar = getCalendar();
    const eased = easeConflicts({
      before: itineraryByDay, itinerary: orderByLodging(assigned, latestDayInfo.current, dayCount, ends),
      dayInfo: latestDayInfo.current, calendar, count: dayCount, locks: lockedIds, ends,
      today: tripDayOn(calendar[0]?.iso, calendar.at(-1)?.iso, new Date()),
    }, timeBetween);
    const optimized = dropStaleTravel(itineraryByDay, eased.itinerary);
    // 직전 버전 하나만 보관한다. 다시 최적화해도 이력이 계속 쌓이지 않는다.
    const before = {
      itinerary: itineraryByDay, lockedIds, isOptimized, plans: chosenPlans(dayInfo),
      source: sameItinerary(review?.itinerary, itineraryByDay) ? review.source : null,
      after: optimized, // 결과를 그대로 두었는지 본다
    };
    setItineraryByDay(optimized);
    setReview({ source: 'optimized', itinerary: optimized, before, moved: eased.moved });
    setIsOptimized(true);
    if (DEMO) notify(`예제 규칙으로 ${dayCount}일에 나눠 담았습니다. 실제 이동 경로는 계산하지 않았습니다.`, 'success');

  } catch (err) {
    console.error("최적화 중 오류 발생:", err?.status, err?.code);
    if (mounted.current) notify(aiErrorMessage(err, "백엔드 오류"), 'error');
  } finally {
    optimizing.current = false;
    setIsOptimizing(false);
  }
};

// 12/11 
const handleNearby = async () => {
  // 1. 현재 일정이 있는지 확인
  if (!itineraryByDay || Object.keys(itineraryByDay).length === 0) {
    notify("최적화된 일정이 없습니다. 먼저 일정을 최적화해주세요.", 'warning');
    return;
  }

  // 2. 데이터 전처리 (이중 리스트 구조 유지 [[Day1], [Day2]...])
  // 백엔드에서 enumerate로 요일별 구분을 하므로 이중 배열로 보내야 합니다.
  const formattedPlaces = Object.values(itineraryByDay).map((dayPlaces) => {
    return dayPlaces.map((place) => {
      // --- 이미지 URL 문자열 변환 로직 (handleOptimize와 동일) ---
      let finalUrl = place.photoUrl;

      // 구글맵 객체(함수)가 살아있는 경우 -> 실행해서 문자열로 변환
      if (
        !finalUrl &&
        place.photos &&
        place.photos.length > 0 &&
        typeof place.photos[0].getUrl === "function"
      ) {
        finalUrl = place.photos[0].getUrl({ maxWidth: 500, maxHeight: 500 });
      }

      return {
        ...place,
        photoUrl: finalUrl, // 문자열로 박제
        // photos: [] // 필요 시 원본 객체 제거
      };
    });
  });

  try {
    // 3. API 호출 — Spring(/sts/api/ai/nearby) 경유, 본문은 기존과 동일
    const data = await aiClient.nearby({
      places: formattedPlaces, // [[...], [...]] 형태
    });

    // 4. 결과 처리
    const recommendations = data?.recommendations || [];

    // 5. 상태 업데이트 (맛집 리스트를 저장할 state가 있다고 가정)
    // 예: const [recommendations, setRecommendations] = useState([]);
    setRecommendedRestaurants(recommendations);
    
    if (recommendations.length > 0) {
      notify(`주변 맛집 ${recommendations.length}곳을 찾았습니다!`, 'success');
    } else {
      notify("주변에 추천할만한 맛집을 찾지 못했습니다.", 'info');
    }

  } catch (err) {
    console.error("❌ 맛집 검색 중 오류 발생:", err?.status, err?.code);
    notify(aiErrorMessage(err, "맛집 추천 기능을 수행하는 중 오류가 발생했습니다."), 'error');
  }
};

  /* ============================================================
     📍 일정 삭제 (Day 안에서 삭제)
  ============================================================ */
  const removeFromItinerary = (id) => {
    setLockedIds(prev => unlockDay(prev, id));
    const updated = {};
    Object.keys(itineraryByDay).forEach(dayKey => {
       updated[dayKey] = itineraryByDay[dayKey].filter(item => item.id !== id);
    });
    if (!updated.day0?.length) delete updated.day0;
    setItineraryByDay(updated);
    // setIsOptimized(false);
  };

  //12/12 수정 설문 작성 시 
  /* ============================================================
     🔥 [NEW] 페이지 진입 시 AI 코스 자동 생성
  ============================================================ */

  useEffect(() => {
    // 1. 데이터가 있고(generateRequest)
    // 2. 아직 데이터를 가져온 적이 없을 때(!hasFetched.current)만 실행
    if (generateRequest && !hasFetched.current) {
      hasFetched.current = true; // "나 이제 가져온다!"라고 깃발 꽂기
      fetchGeneratedCourse();
    }
  }, []); // 🔥 핵심: 의존성 배열을 비워서 '마운트 시 1회'만 실행하게 함

  const fetchGeneratedCourse = async () => {
    setIsLoading(true); // 로딩 시작
    setGenerationError(null);
    try {
      // SurveyFourPage가 넘긴 aiResult가 있으면 재요청 없이 사용.
      // 없을 때만 Spring(/sts/api/ai/generations)으로 1회 생성 + 폴링
      const newItinerary = await resolveInitialCourse({
        aiResult: location.state?.aiResult,
        generateRequest,
        client: aiClient,
      });

      if (!mounted.current) return;
      const drafted = Object.values(latestItinerary.current).some((places) => places.length > 0);
      if (drafted && latestItinerary.current !== itineraryByDay) {
        notify("AI 일정을 만드는 동안 직접 담은 장소가 있어 결과를 적용하지 않았습니다.", 'warning');
        return;
      }

      setItineraryByDay(newItinerary);
      setReview({ source: 'ai', itinerary: newItinerary });
      setIsOptimized(true);
      setActiveTab('itinerary'); 
      
    } catch (err) {
      console.error("❌ 에러 발생:", err?.status, err?.code);
      if (!mounted.current) return;
      const reason = aiErrorMessage(err, "AI 코스 생성 중 오류가 발생했습니다.");
      setGenerationError(reason);
      notify(reason, 'error');
    } finally {
      setIsLoading(false); // 로딩 끝
    }
  };
  /* ... handleManualSearch, handleOptimize 등 기존 함수들 유지 ... */


  // [로딩 화면] AI가 생성하는 동안 보여줄 간단한 UI


  /* ============================================================
     📍 화면 렌더링 (MapPage로 props 전달)
  ============================================================ */
  return (
    <MapPage
      // ★ 3. MapPage에게 검색어 전달 (props로 넘겨줌)
      //  12 -2 수정 
      initialSearchKeyword={searchKeyword} 
      // 12-11 수정 
      scheduleData={scheduleData} // 하고 MapPage에서 useLocation 쓰지 않도록 설정 
      handleNearby={handleNearby}


      activeTab={activeTab}
      setActiveTab={setActiveTab}

      searchResults={searchResults}
      setSearchResults={setSearchResults}

      recommendedRestaurants={recommendedRestaurants}

      itineraryByDay={itineraryByDay}
      setItineraryByDay={setItineraryByDay}
      dayInfo={dayInfo}
      setDayInfo={setDayInfo}

      handleManualSearch={handleManualSearch}
      addToItinerary={addToItinerary}

      handleOptimize={handleOptimize}
      removeFromItinerary={removeFromItinerary}

      isOptimized={isOptimized}
      setIsOptimized={setIsOptimized}
      mapCenter={mapCenter}
      setMapCenter={setMapCenter}
      showButton={showButton}
      setShowButton={setShowButton}

      DAY_COLORS={DAY_COLORS}
      API_KEY={API_KEY}
      demo={DEMO}
      isLoading={isLoading}
      generationError={generationError}
      isOptimizing={isOptimizing}
      review={review}
      setReview={setReview}
      lockedIds={lockedIds}
      setLockedIds={setLockedIds}
    />
  );
};

const MapEditor = () => (isApiTargetUnconfirmed(import.meta.env) ? <ApiTargetNotice /> : <App />);

export default MapEditor;
