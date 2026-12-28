import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axios from 'axios';
import { useAuth } from '../Login/AuthContext';
import { attachAuthInterceptor } from '../Login/authInterceptor';
import Hashids from 'hashids';
import { ask } from '../../lib/ask';
import { assertSameAccount, authAdapter, authMessage, needsLogin } from '../../lib/authSession';
import { fromResponse, placeIdsOf, toPayload, unsavablePlaces } from '../../lib/dayInfo';
import { daySpan, fitDays, fromDays } from '../../lib/itinerary';
import { createFailure, detailFailure, isEditConflict, isResponseLost, isSaveKeyReused, listFailure, LOGIN_REQUIRED, updateFailure } from '../../lib/routeError';
import { loadPlaceDetails, PlaceDetailsError } from '../../lib/placeDetails';
import { newSaveKey } from '../../lib/saveKey';
import { notify } from '../../lib/notify';
// 헬퍼 함수: 숫자 ID를 HashID로 변환
const SALT = import.meta.env.VITE_SALT;
const MIN_LENGTH = 8;

const hashids = new Hashids(SALT, MIN_LENGTH);
const encodeId = (id) => (id ? hashids.encode(id) : id);
// =====================================================================
// 1. [Axios 인스턴스 설정]
// =====================================================================
// 반복되는 서버 URL과 헤더 설정을 미리 정의해두는 곳입니다.

// 저장하는 동안에는 편집 화면을 잠그므로 답이 없으면 끝낸다. 저장됐는지 모르는 때로 다룬다(lib/routeError.js의 isResponseLost).
const SAVE_TIMEOUT_MS = 30_000;

// 토큰 첨부와 만료 시 갱신은 lib/authSession.js가 맡습니다.
const simpleAxios = axios.create({
  baseURL: '/sts/api/route', 
  headers: { 'Content-Type': 'application/json' },
  adapter: authAdapter(axios),
});
// 로그인이 끝났을 때의 화면 이동은 axiosConfig.js 와 같은 규칙을 씁니다: ../Login/authInterceptor.js
attachAuthInterceptor(simpleAxios);
// =====================================================================
// 2. [API 서비스 객체]
// =====================================================================
// 컴포넌트 내부 로직과 API 호출 코드를 분리하여 깔끔하게 관리합니다.

// simpleAxios의 baseURL 덕분에 URL 앞부분('/sts/api/route')을 생략할 수 있습니다.
const api = {
  // [POST] 일정 생성: 데이터(DTO)를 body에 담아 보냄 -> 생성된 ID 반환
  // 같은 saveKey로 다시 보내면 서버가 새로 만들지 않고 처음 ID를 돌려줌
  createRoute: (data, saveKey) =>
    simpleAxios.post('', data, { headers: { 'Idempotency-Key': saveKey }, timeout: SAVE_TIMEOUT_MS }).then(res => res.data),

  // data 형태 -> createPayload 임(객체)

  // [GET] 일정 상세 조회: ID로 특정 여행 일정을 가져옴
  // 공유 링크는 비로그인도 엽니다. 401 이어도 로그인 화면으로 보내지 않고 안내만 합니다(_skipLoginRedirect).
  getRouteDetail: (id) => simpleAxios.get(`/${id}`, { _skipLoginRedirect: true }).then(res => res.data),

  // [GET] 내 일정 목록: 특정 유저(memberId)의 모든 여행 리스트 조회
  getMyRoutes: (memberId) => simpleAxios.get(`/member/${memberId}`).then(res => res.data),

  // [PUT] 일정 수정: ID와 수정할 데이터를 보냄
  updateRoute: (id, data) => simpleAxios.put(`/${id}`, data, { timeout: SAVE_TIMEOUT_MS }).then(res => res.data),

  // [DELETE] 일정 삭제: ID에 해당하는 일정 삭제
  deleteRoute: (id) => simpleAxios.delete(`/${id}`).then(res => res.data),

  // [PATCH] 공개 여부 변경 (작성자만): { isPublic } 반환
  changeVisibility: (id, isPublic) =>
    simpleAxios.patch(`/${id}/visibility`, { isPublic }).then(res => res.data),
};

// =====================================================================
// 3. [Custom Hook: useRouteLogic]
// =====================================================================
// 비즈니스 로직(Logic)을 분리

// 컴포넌트는 이 Hook이 뱉어주는 함수와 변수만 가져다 쓰면 됩니다.
const useRouteLogic = () => {
  const navigate = useNavigate(); // 페이지 이동을 위한 Hook

  // -------------------------------------------------------------------
  // [State 관리]
  // -------------------------------------------------------------------
  const [title, setTitle] = useState('');       // 여행 제목
  const [startDate, setStartDate] = useState(''); // 여행 시작일 (YYYY-MM-DD)
  const [endDate, setEndDate] = useState('');     // 여행 종료일 (YYYY-MM-DD)
  
  // [2] Context에서 user 정보 꺼내기
  const { user } = useAuth();

  // [3] memberId 변수 설정 (하드코딩 제거)
  // user가 있으면 memberId를 쓰고, 없으면(비로그인) null
  const memberId = user?.memberId || null;

  // ★ [핵심 데이터 구조: 2차원 배열]
  // 여행 일정은 "여러 날(Day)"과 각 날짜의 "여러 장소(Place)"로 구성됩니다.
  // schedule[0] -> 1일차 장소 목록 배열
  // schedule[1] -> 2일차 장소 목록 배열
  // 초기값: [ [] ] (1일차만 있고 장소는 없는 상태)
  const [savedSchedule, setSchedule] = useState([ [] ]);
  const [savedDayInfo, setSavedDayInfo] = useState({}); // 조회한 날짜별 시각, 숙소, 다른 안(lib/dayInfo.js)
  
  // 목록 조회 시 받아온 리스트 데이터 저장소
  const [myRoutes, setMyRoutes] = useState([]);
  // 목록 조회 상태. status: loading | ready | failed, failure: 실패했을 때 lib/routeError.js의 안내
  const [listLoad, setListLoad] = useState({ status: 'loading' });
  const latestListRequest = useRef(null);

  // 상세 조회 시 받아온 현재 보고 있는 여행 데이터 원본
  const [currentRoute, setCurrentRoute] = useState(null);

  // 끝까지 불러온 일정의 ID. 조회 중이거나 실패하면 null
  const [loadedRouteId, setLoadedRouteId] = useState(null);
  const [detailError, setDetailError] = useState(null); // 마지막 상세 조회가 실패한 이유
  const latestDetailRequest = useRef(null);

  // 작성 중인 새 일정의 저장 키. 처음 저장할 때 만들고 성공할 때까지 바꾸지 않습니다.
  // sent { key, title(그때의 제목) }는 화면이 초안과 함께 보관합니다. 탭을 닫았다 이어서 저장해도 같은 키를 보내 일정이 두 개가 되지 않습니다.
  const saveKey = useRef(null);
  const [sent, setSent] = useState(null);
  const [saveKeyReused, setSaveKeyReused] = useState(false); // 그 키로 만든 일정이 이미 있어 저장이 거절됐는지
  // 일정을 연 뒤 다른 곳에서 먼저 고쳐 수정이 거절됐는지. 응답을 받지 못한 내 저장 때문일 수도 있으면 'unsure'
  const [editConflict, setEditConflict] = useState(false);
  const updateLost = useRef(false); // 마지막 수정 요청의 응답을 받지 못했는지
  const [loginLost, setLoginLost] = useState(false); // 로그인이 끝나 마지막 저장을 마치지 못했는지
  const restoreSent = (next) => {
    saveKey.current = next?.key ?? null;
    setSent(next);
    setSaveKeyReused(false);
  };


  // -------------------------------------------------------------------
  // [UI Helper Functions] 화면 조작을 도와주는 함수들
  // -------------------------------------------------------------------
  
  // 날짜에 맞춰 일정의 일수를 계산합니다. 날짜가 줄어도 장소가 있는 날은 버리지 않습니다.
  const schedules = useMemo(() => {
    const days = daySpan(startDate, endDate);
    return days > 0 ? fitDays(savedSchedule, days) : savedSchedule;
  }, [savedSchedule, startDate, endDate]);


  // Day 추가 버튼 클릭 시: 빈 배열을 하나 더 추가하여 날짜를 늘림 / 사용안할거같아서 주석처리 
//   const addDay = () => setSchedule([...schedule, []]);

  // 특정 Day에 장소 추가:
  // dayIndex: 몇 번째 날인지 (0부터 시작)
  // googlePlace: 구글 지도 API에서 선택한 장소 객체 (전체 정보 포함)
  const addPlaceToDay = (dayIndex, googlePlace) => {
    const newSchedule = [...schedules]; // 불변성 유지를 위해 복사
    newSchedule[dayIndex] = [...newSchedule[dayIndex], googlePlace]; // 해당 날짜 배열에 장소 추가
    setSchedule(newSchedule); // 상태 업데이트
  };

  // -------------------------------------------------------------------
  // [Data Transformation Helper] ★ 프론트엔드 -> 백엔드 변환
  // -------------------------------------------------------------------
  // 백엔드 API(DTO) 스펙에 맞춰 데이터를 가공하는 함수입니다.
  // 프론트엔드의 googlePlace 객체는 너무 방대하므로, DB 저장에 필요한 핵심만 추립니다.
const createPayload = (paramTitle, paramStart, paramEnd, paramSchedule, paramDayInfo) => {
    const finalTitle = paramTitle || title;
    const finalStart = paramStart || startDate;
    const finalEnd = paramEnd || endDate;
    const finalSchedule = paramSchedule || schedules;
    const finalDayInfo = paramDayInfo || savedDayInfo;

    // Google 장소 ID도 직접 찍은 위치도 없으면 서버가 장소를 찾지 못하므로 다른 번호를 대신 보내지 않는다.
    const itinerary = fromDays(finalSchedule);
    const unknown = unsavablePlaces(itinerary, finalDayInfo);
    if (unknown.length > 0) {
      const names = unknown.map((place) => place.name || place.placeName || "이름 없는 장소").join(", ");
      notify(`Google 장소 정보가 없어 저장할 수 없습니다: ${names}`, 'error');
      return null;
    }

    return {
      memberId: memberId, // 이제 진짜 로그인한 사람의 ID가 들어갑니다 (예: 1, 5, 100...)      
      title: finalTitle,
      startDate: finalStart,
      endDate: finalEnd,
      ...toPayload(itinerary, finalDayInfo, finalSchedule.length)
    };
  };
  // 데이터 받고 저장할 준비하는 객체

  // -------------------------------------------------------------------
  // [Event Handlers] 실제 기능 동작 함수들
  // -------------------------------------------------------------------

  // 이 화면을 연 계정이 아니면 예외를 던집니다. 장소 등록을 포함해 서버에 쓰기 직전마다 부릅니다.
  const checkAccount = () => assertSameAccount(memberId);

  // 저장 요청(토큰 갱신·재시도 포함)과 후처리가 끝나면 성공 여부를 돌려줍니다.
  // 실패해도 예외 없이 안내만 하고 화면을 옮기지 않으므로 편집 내용이 남습니다.
  // explain은 로그인 문제가 아닌 오류를 안내 문장으로 바꿉니다.
  const save = async (request, onSaved, explain) => {
    let result;
    try {
      checkAccount();
      result = await request();
    } catch (err) {
      const reason = authMessage(err);
      console.error("저장 실패", err?.response?.status, err?.code); // 오류 객체에는 토큰이 들어 있다.
      notify(reason ? `저장하지 못했습니다. ${reason}` : explain(err), 'error');
      setLoginLost(needsLogin(err));
      return false;
    }
    setLoginLost(false);
    onSaved(result);
    return true;
  };

  // 1. [Create] 일정 저장. Promise<boolean>
  // asNew: 앞서 저장된 일정과 별개로 하나 더 만듭니다. 사용자가 직접 고른 때만 씁니다.
  const handleCreateRoute = async (customData = null, asNew = false) => {
    let payload;

    if (customData) {
      // MapPage에서 넘겨준 데이터가 있다면 그걸로 Payload 생성
      payload = createPayload(
        customData.title,
        customData.startDate,
        customData.endDate,
        customData.schedule,
        customData.dayInfo
      );
    } else {
      // 없다면 useRouteLogic 내부 state 사용 (기존 방식)
      // 유효성 검사
      if (!title || !startDate || !endDate) {
        notify("기본 정보를 입력해주세요.", 'warning');
        return false;
      }
      payload = createPayload();
    }

    if (!payload) return false;

    return save(() => {
      if (asNew || !saveKey.current) restoreSent({ key: newSaveKey(), title: payload.title });
      return api.createRoute(payload, saveKey.current);
    }, (newRouteId) => {
      restoreSent(null);
      notify("일정이 저장되었습니다!", 'success');
      navigate(`/mapdetail/${encodeId(newRouteId)}`);
    }, (err) => {
      if (isSaveKeyReused(err)) setSaveKeyReused(true);
      return createFailure(err);
    });
  };

  // 5. [Update] 일정 수정. Promise<boolean>
  // overwrite: 다른 곳에서 먼저 고친 내용이 있어도 덮어씁니다. 사용자가 직접 고른 때만 씁니다.
  // stay: 저장한 뒤 상세 화면으로 옮기지 않습니다. 서버의 버전은 보낸 버전보다 1 커집니다.
  const handleUpdateRoute = async (routeId, customData = null, overwrite = false, stay = false) => {
    let payload;

    // (1) 데이터 포장 (createPayload 재사용)
    if (customData) {
      // MapPage 등에서 데이터를 직접 넘겨준 경우
      payload = createPayload(
        customData.title,
        customData.startDate,
        customData.endDate,
        customData.schedule,
        customData.dayInfo
      );
    } else {
      // 현재 hook의 state(title, schedule 등)를 사용하는 경우
      if (!title || !startDate || !endDate) {
        notify("기본 정보를 입력해주세요.", 'warning');
        return false;
      }
      payload = createPayload();
    }

    if (!payload) return false;

    // (2) API 호출 (PUT)
    // 버전을 보내면 그사이 다른 곳에서 고친 일정을 서버가 거절한다.
    if (!overwrite) payload.editVersion = customData?.editVersion ?? currentRoute?.editVersion;
    return save(() => api.updateRoute(routeId, payload), () => {
      setEditConflict(false);
      updateLost.current = false;
      notify(stay ? "일정을 저장했어요." : "일정이 수정되었습니다!", 'success');
      if (stay) return;
      // 수정 후 상세 페이지로 이동 (경로는 프로젝트 설정에 맞게 수정)
      const hashedId = isNaN(routeId) ? routeId : encodeId(routeId);
      navigate(`/mapdetail/${hashedId}`);
    }, (err) => {
      const unsure = updateLost.current;
      updateLost.current = isResponseLost(err) || (unsure && isEditConflict(err));
      setEditConflict(isEditConflict(err) && (unsure ? 'unsure' : true));
      return updateFailure(err, unsure);
    });
  };

 // 2. [Read - Detail] 상세 조회 및 복원
  // Promise<boolean>. 가장 최근 요청이 완전한 일정을 받아 반영한 때만 true이고, 실패해도 예외를 던지지 않습니다.
  const handleGetRouteDetail = async (routeId) => {
    // 🛑 [추가] ID가 비어있으면 서버에 요청하지 않고 멈춤!
    if (!routeId) {
      return false;
    }
    const request = {};
    latestDetailRequest.current = request;
    setLoadedRouteId(null);
    setDetailError(null);
    return api.getRouteDetail(routeId)
      .then(async (data) => {
        if (latestDetailRequest.current !== request) return false; // 다시 조회한 뒤 늦게 온 응답
        if (!data?.startDate || !data.endDate || !Array.isArray(data.places) || !data.places.every(Array.isArray)) {
          throw new Error("일정 상세 응답이 완전하지 않습니다.");
        }

        // 서버에는 장소 ID만 있다. 이름과 위치는 열 때마다 Google에서 새로 받는다.
        const details = await loadPlaceDetails(placeIdsOf(data),
          import.meta.env.VITE_GOOGLE_MAPS_API_KEY);
        if (latestDetailRequest.current !== request) return false; // 장소 정보를 받는 사이 다른 일정을 열었다
        const count = (status) => [...details.values()].filter((place) => place.status === status).length;
        const [failed, missing] = [count('failed'), count('missing')];
        if (failed > 0 && count('found') === 0) throw new PlaceDetailsError();
        if (failed > 0) notify(`장소 ${failed}곳의 정보를 받지 못했습니다. 새로고침하면 다시 받아옵니다.`, 'warning');
        if (missing > 0) notify(`장소 ${missing}곳은 Google 지도에서 찾을 수 없어 이름과 위치를 표시하지 못합니다. 문을 닫았거나 옮긴 곳일 수 있습니다.`, 'warning');

        setCurrentRoute(data);
        setTitle(data.title);
        setStartDate(data.startDate);
        setEndDate(data.endDate);

        // ★ [복원 로직] 백엔드 DTO -> 프론트엔드 객체 변환
        const restored = fromResponse(data, details);
        setSchedule(restored.schedule);
        setSavedDayInfo(restored.dayInfo);
        setLoadedRouteId(routeId);
        return true;
      })
      .catch((err) => {
        console.error("상세 조회 실패", err?.response?.status, err?.code);
        if (latestDetailRequest.current !== request) return false;
        // 비공개 일정: 비로그인 401, 다른 회원 403 (서버가 작성자만 보여줌)
        const failure = detailFailure(err);
        setDetailError(failure);
        if (['login', 'forbidden'].includes(failure.kind)) notify(failure.message, 'error');
        return false;
      });
  };

  // 5. [Share] 목록 응답에는 공개 여부가 없어 상세에서 확인합니다. 확인하지 못하면 false라 공개 전에 다시 묻게 됩니다.
  const isRoutePublic = (hashedRouteId) =>
    api.getRouteDetail(hashedRouteId)
      .then((data) => data?.isPublic === true)
      .catch((err) => {
        console.error("공개 여부 확인 실패", err?.response?.status, err?.code);
        return false;
      });

  //    공개 여부를 바꿉니다. 서버가 바꿨다고 답한 때만 true, 실패하면 tell로 안내 후 false.
  const handleShareRoute = (hashedRouteId, isPublic = true, tell = (message) => notify(message, 'error')) => {
    if (!hashedRouteId) {
      tell("공유할 일정을 찾을 수 없습니다.");
      return Promise.resolve(false);
    }
    return api.changeVisibility(hashedRouteId, isPublic)
      .then((data) => data?.isPublic === isPublic)
      .catch((err) => {
        console.error("공개 여부 변경 실패", err?.response?.status, err?.code);
        return false;
      })
      .then((ok) => {
        if (!ok) tell(isPublic
          ? "공개하지 못했거나 결과를 확인하지 못했습니다. 잠시 뒤 '공유하기'를 다시 눌러 확인해주세요."
          : "비공개로 바꾸지 못했습니다. 아직 공개 상태일 수 있으니 다시 시도해주세요.");
        return ok;
      });
  };


  // 3. [Read - List] 내 여행 목록 조회
  const handleGetMyRoutes = async () => {
    const request = {};
    latestListRequest.current = request;
    const finish = (list, load) => {
      if (latestListRequest.current !== request) return; // 다시 조회한 뒤 늦게 온 응답
      setMyRoutes(list);
      setListLoad(load);
    };
    if (!memberId) {
      finish([], { status: 'failed', failure: LOGIN_REQUIRED });
      return;
    }
    setListLoad({ status: 'loading' });
    try {
      const list = await api.getMyRoutes(encodeId(memberId));
      if (!Array.isArray(list)) throw new Error("일정 목록 응답이 올바르지 않습니다.");
      finish(list, { status: 'ready' });
    } catch (err) {
      console.error("목록 조회 실패", err?.response?.status, err?.code);
      finish([], { status: 'failed', failure: listFailure(err) });
    }
  };

  

  // 4. [Delete] 일정 삭제. Promise<boolean> 삭제하기로 했는지
  const handleDeleteRoute = async (routeId, title) => {
    const hashedMemberId = encodeId(routeId);

    if (!await ask({
      title: title ? `‘${title}’ 일정을 삭제할까요?` : "이 일정을 삭제할까요?",
      text: "일정에 달린 리뷰와 좋아요도 함께 지워지며 복구할 수 없습니다.",
      ok: "일정 삭제",
      danger: true,
    })) return false;
    api.deleteRoute(hashedMemberId)
      .then(() => {
        notify("삭제되었습니다.", 'success', { carry: true }); // 곧바로 새로고침하므로 이어서 보여 준다
        window.location.reload(); // ✅ F5 느낌 (전체 새로고침)
      })
      .catch(err => notify(`삭제 실패${authMessage(err) ? `: ${authMessage(err)}` : ""}`, 'error', { carry: true })); // 로그인이 끝났으면 로그인 화면을 새로 연다
    return true;
  };

  // -------------------------------------------------------------------
  // [Return] 컴포넌트로 내보낼 값과 함수들
  // -------------------------------------------------------------------
  return {
    encodeId,
    // State 변수들 (화면에 보여줄 데이터)
    title, setTitle,
    startDate, setStartDate,
    endDate, setEndDate,
    savedDayInfo,    // 조회한 날짜별 값
    schedules,       // 현재 작성/조회 중인 일정 (2차원 배열)
    myRoutes,       // 내 여행 목록 리스트
    listLoad,       // 목록 조회 상태와 실패 안내
    currentRoute,   // 상세 조회된 원본 데이터
    loadedRouteId,  // 조회에 성공한 일정의 ID
    detailError,    // 상세 조회 실패 안내
    editConflict,   // 다른 곳에서 먼저 고쳐 수정이 거절됐는지
    saveKeyReused,  // 앞서 저장한 일정이 있어 새 저장이 거절됐는지
    sent, restoreSent, // 새 일정의 저장 키를 초안에 보관하고 되돌리는 데 쓴다
    loginLost, setLoginLost,

    // Helper 함수들 (UI 조작용)
    // addDay,
    addPlaceToDay,

    // API 연동 함수들 (이벤트 핸들러용)
    checkAccount,
    handleCreateRoute,  // 1. [Create] 일정 저장
    handleGetRouteDetail, // 2. [Read - Detail] 상세 조회 및 데이터 복원 ★ 중요
    handleGetMyRoutes,  // 3. [Read - List] 내 여행 목록 조회
    handleDeleteRoute, // 4. [Delete] 일정 삭제
    isRoutePublic,     // 5. [Share] 공개 여부 확인
    handleShareRoute,  // 5. [Share] 공개 여부 변경
    handleUpdateRoute    // 🔥 [Update] 추가됨!
  };
};

export default useRouteLogic;
