import React, { useState, useRef, useEffect } from "react";
import "../../resources/css/HistoryPage.css";
import { FaHeart, FaRegHeart } from "react-icons/fa";
import { FiArrowRight, FiShare, FiTrash2 } from "react-icons/fi";
import Modal from "react-modal";
import OwnCalendar from "./../survey/OwnCalendar";
import { Link, useNavigate } from "react-router-dom";
import useRouteLogic from "./../Route/useRouteLogic";
import api from "../Login/axiosConfig";
import { useAuth } from "../Login/AuthContext";
import PlacePhoto from "../../components/PlacePhoto";
import { loginPath } from '../../lib/loginReturn.js';
import { notify } from '../../lib/notify';

function TripCover({ routeId, place }) {
  const [failed, setFailed] = useState(false);
  const fallback = routeId % 2 ? "/trip-city.svg" : "/trip-hills.svg";
  if (failed) return <img src={fallback} alt="" />;
  return <PlacePhoto place={place} alt="" fallback={fallback} overlay onError={() => setFailed(true)} />;
}

const HistoryComponent = () => {
  const [isOpen, setIsOpen] = useState(false);
  const copyLinkRef = useRef(null);
  const [modalType, setModalType] = useState(null);

  


  const navigate = useNavigate();

  const {
    encodeId,
    myRoutes, listLoad,
    handleGetMyRoutes,
    handleDeleteRoute,
    isRoutePublic,
    handleShareRoute,
  } = useRouteLogic();

  // 공유 창에 열린 일정. step: checking(공개 여부 확인 중) | ask(공개할지 묻기) | public | private(비공개로 되돌림)
  const [share, setShare] = useState(null);
  const latestShare = useRef(null);
  const changingShare = useRef(false); // 단추가 다시 그려지기 전의 두 번째 누름도 막는다

  // 하트를 누른 일정의 routeId. 서버에서 받기 전에는 null이고 그동안은 누를 수 없다.
  const [likedIds, setLikedIds] = useState(null);
  const savingLikes = useRef(new Set()); // 저장 답을 기다리는 일정. 같은 하트를 두 번 보내지 않는다
  const { user } = useAuth();
  const likesUrl = `/sts/api/v1/users/${user?.memberId}`;

  const cards = myRoutes.map((item) => ({
    title: item.title,
    placeId: item.place_id,
    routeId: item.routeId,
    detailId: item.route_id,
    date: item.startDate,
    starttime: item.startDate,
    endtime: item.endDate,
    temp: item.title,
    distance: item.place_name,
    liked: Boolean(likedIds?.has(item.routeId)),
    mainPlace: { place_id: item.mainPlaceGoogleId },
  }));

  
  useEffect(() => {
    handleGetMyRoutes();
    if (!user?.memberId) return;
    // 하트를 받지 못해도 일정은 볼 수 있다. 로그인이 끝난 경우의 안내는 일정 조회가 맡는다.
    api.get(`${likesUrl}/likes`, { _skipLoginRedirect: true })
      .then(({ data }) => setLikedIds(new Set(data.map(({ routeId }) => routeId))))
      .catch(() => setLikedIds(new Set()));
  }, []);

  const toggleLike = async (id, liked) => {
    if (savingLikes.current.has(id)) return;
    savingLikes.current.add(id);
    const show = (on) => setLikedIds((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
    show(!liked);
    try {
      const url = `${likesUrl}/routes/${encodeId(id)}/likes`;
      await (liked ? api.delete(url) : api.post(url));
    } catch (error) {
      // 다른 창에서 이미 누르거나 취소했으면 원하는 상태가 된 것이다.
      if (!["LIKE_DUPLICATE", "LIKE_NOT_FOUND"].includes(error.response?.data?.code)) {
        show(liked);
        notify("하트를 저장하지 못했습니다. 잠시 뒤 다시 시도해주세요.", 'error');
      }
    } finally {
      savingLikes.current.delete(id);
    }
  };

  const handleCopy = () => {
    let copied = false;
    try {
      copyLinkRef.current.select();
      copied = document.execCommand("copy");
    } catch {
      // 브라우저가 복사를 막은 경우
    }
    setShare({ ...share, copied });
  };

  const openShare = async (routeId, title) => {
    const request = {};
    latestShare.current = request;
    const id = encodeId(routeId);
    setShare({ id, title, step: "checking" });
    setModalType("share");
    setIsOpen(true);
    const isPublic = await isRoutePublic(id);
    if (latestShare.current === request) setShare({ id, title, step: isPublic ? "public" : "ask" });
  };

  const changeSharing = async (isPublic) => {
    if (changingShare.current) return;
    changingShare.current = true;
    setShare({ ...share, busy: true, error: null });
    let error;
    const changed = await handleShareRoute(share.id, isPublic, (message) => { error = message; });
    changingShare.current = false;
    setShare(changed ? { id: share.id, step: isPublic ? "public" : "private" } : { ...share, busy: false, error });
  };

  // 공개 여부를 바꾸는 동안에는 결과를 놓치지 않도록 창을 닫지 않는다.
  const closeModal = () => {
    if (!changingShare.current) setIsOpen(false);
  };

  const [isDateSelected, setIsDateSelected] = useState(false);
  const [selectedSchedule, setSelectedSchedule] = useState(null);

  const handleDateSelectComplete = (dateData) => {
    if (dateData) {
      setIsDateSelected(true);
      setSelectedSchedule(dateData);
    } else {
      setIsDateSelected(false);
      setSelectedSchedule(null);
    }
  };

  const handleMapCheck = (e) => {
    if (!isDateSelected) {
      e.preventDefault();
      notify("여행 기간을 먼저 선택해 주세요.", 'warning');
      return;
    }

    navigate("/map", {
      state: {
        schedule: selectedSchedule,
      },
    });
  };

  const guest = !user?.memberId && listLoad.failure?.kind === "login";
  const shareHeading = share?.step === "ask" ? `‘${share.title || "내 여행"}’ 일정을 공개할까요?` : "링크 만들기";

  return (
    <div className="history-wrapper">
      <button
        type="button"
        className="history-card2"
        onClick={() => {
          handleDateSelectComplete(null); // 달력은 열 때마다 비어 있으므로 전에 고른 날짜도 비운다
          setModalType("create");
          setIsOpen(true);
        }}
      >
        <span className="history-add-mark" aria-hidden="true">+</span>
        <span className="history-add-label">새 일정 만들기</span>
      </button>

      {listLoad.status === "loading" && cards.length === 0 && (
        <div className="history-notice" role="status">일정을 불러오는 중입니다...</div>
      )}
      {listLoad.status === "ready" && cards.length === 0 && (
        <div className="history-notice" role="status">아직 저장한 일정이 없습니다. 새로운 여행 일정을 만들어보세요.</div>
      )}
      {listLoad.status === "failed" && guest && (
        <div className="history-notice history-guest" role="status">
          <img src="/trip-hills.svg" width="104" height="104" alt="" />
          <strong>로그인하고 내 여행을 확인하세요</strong>
          <p>저장해 둔 일정이 여기에 표시돼요.</p>
          <Link to={loginPath(window.location)}>로그인하기</Link>
        </div>
      )}
      {listLoad.status === "failed" && !guest && (
        <div className="history-notice" role="alert">
          <strong>내 일정을 불러오지 못했습니다.</strong>
          <p>{listLoad.failure.message}</p>
          {listLoad.failure.kind === "login" && <Link to={loginPath(window.location)} className="btn btn-primary">로그인</Link>}
          {listLoad.failure.canRetry && (
            <button type="button" className="btn btn-primary" onClick={handleGetMyRoutes}>다시 시도</button>
          )}
        </div>
      )}

      {cards.map((item) => (
        <div key={item.routeId} className="history-card">
          <div className="history-img-box">
            <TripCover key={item.mainPlace.place_id} routeId={item.routeId} place={item.mainPlace} />
          </div>

          <div className="history-info">
            <div className="history-date-line">
              <span className="history-date-title">{item.title}</span>  
              <button
                type="button"
                className="history-like-icon"
                aria-label={`${item.title} 하트`}
                aria-pressed={item.liked}
                disabled={!likedIds}
                onClick={() => toggleLike(item.routeId, item.liked)}
              >
                {item.liked ? <FaHeart size={22} color="red" /> : <FaRegHeart size={22} color="#555" />}
              </button>
            </div>  
            <div className="history-time-temp">
              <span>{item.starttime?.replaceAll("-", ".")} – {item.endtime?.replaceAll("-", ".")}</span>
            </div>

            <div className="history-btn-area">
              <button
                className="btn-detail"
                aria-label={`${item.title || '여행'} 자세히 보기`}
                onClick={() => {
                  navigate(`/mapdetail/${encodeId(item.routeId)}`, {
                    state: { detailId: encodeId(item.routeId) },
                  });
                }}
              >
                자세히 보기 <FiArrowRight aria-hidden="true" />
              </button>

              <button
                className="btn-share"
                title="공유하기"
                aria-label={`${item.title || '여행'} 공유하기`}
                onClick={() => openShare(item.routeId, item.title)}
              >
                <FiShare aria-hidden="true" /><span>공유하기</span>
              </button>
              <button
                type="button"
                className="history-trash-icon"
                title="삭제"
                aria-label={`${item.title || '여행'} 삭제`}
                onClick={async (e) => {
                  e.stopPropagation();
                  if (await handleDeleteRoute(item.routeId, item.title)) await handleGetMyRoutes();
                }}
              >
                <FiTrash2 aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      ))}

      <Modal
        onRequestClose={closeModal}
        isOpen={isOpen}
        className="custom-modal rp-trip-modal"
        contentLabel={modalType === "create" ? "새로운 일정 생성" : shareHeading}
        overlayClassName="custom-modal-overlay rp-trip-overlay"
      >
        {modalType === "share" && (
          <>
            <h2>{shareHeading}</h2>

            {share.step === "checking" && <p role="status">공개 여부를 확인하는 중입니다...</p>}
            {share.step === "ask" && (
              <>
                <p>링크를 아는 사람은 누구나 로그인 없이 볼 수 있어요.</p>
                <p><strong>숙소와 지도에서 직접 찍은 장소의 이름과 위치도</strong> 함께 공개돼요.</p>
              </>
            )}
            {share.step === "public" && (
              <p role="status">이 일정은 공개 상태입니다. 링크를 아는 사람은 누구나 볼 수 있습니다. 숙소와 지도에서 직접 찍은 장소의 이름과 위치도 함께 보입니다.</p>
            )}
            {share.step === "private" && (
              <p role="status">비공개로 되돌렸습니다. 이제 다른 사람은 이 링크로 일정을 볼 수 없습니다.</p>
            )}

            {share.step === "public" && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "10px",
                  padding: "10px 0",
                }}
              >
                <input
                  type="text"
                  aria-label="공유 링크"
                  ref={copyLinkRef}
                  value={`${window.location.origin}/mapdetail/${share.id}`}
                  readOnly
                  style={{
                    fontSize: "14px",
                    flexGrow: 1,
                    padding: "8px",
                    border: "1px solid #ccc",
                  }}
                />

                <button className="copy-btn" onClick={handleCopy}>
                  복사하기
                </button>
              </div>
            )}
            {share.copied === true && <p role="status">링크를 복사했습니다.</p>}
            {share.copied === false && <p role="alert">복사하지 못했습니다. 위 링크를 선택해 직접 복사해주세요.</p>}
            {share.error && <p role="alert">{share.error}</p>}

            <div className="rp-share-actions">
              <button disabled={Boolean(share.busy)} onClick={closeModal}>{share.step === "ask" ? "취소하기" : "닫기"}</button>
              {share.step === "ask" && (
                <button disabled={Boolean(share.busy)} onClick={() => changeSharing(true)}>공개하고 링크 만들기</button>
              )}
              {share.step === "public" && (
                <button disabled={Boolean(share.busy)} onClick={() => changeSharing(false)}>비공개로 되돌리기</button>
              )}
            </div>
          </>
        )}

        {modalType === "create" && (
          <>
            <h2>새로운 일정 생성</h2>
            <p className="rp-range-summary" role="status">
              {selectedSchedule?.startDate && selectedSchedule?.endDate
                ? selectedSchedule.startDate.slice(5).replace('-', '.') + ' – ' + selectedSchedule.endDate.slice(5).replace('-', '.') + ' · ' + selectedSchedule.text
                : '출발일과 마지막 날을 선택하세요. 최대 5일이에요.'}
            </p>
            <OwnCalendar onDateSelectComplete={handleDateSelectComplete} />
            <div className="rp-range-actions">
              <button type="button" onClick={closeModal}>취소하기</button>
              <button type="button" onClick={handleMapCheck} disabled={!isDateSelected}
                style={{ pointerEvents: isDateSelected ? "auto" : "none" }}>확인하기</button>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
};

export default HistoryComponent;
