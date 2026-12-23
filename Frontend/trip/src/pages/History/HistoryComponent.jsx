import React, { useState, useRef, useEffect } from "react";
import "../../resources/css/HistoryPage.css";
import { FaHeart, FaRegHeart } from "react-icons/fa";
import { FaTrash } from "react-icons/fa6";
import Modal from "react-modal";
import OwnCalendar from "./../survey/OwnCalendar";
import { Link, useNavigate } from "react-router-dom";
import useRouteLogic from "./../Route/useRouteLogic";
import PlacePhoto from "../../components/PlacePhoto";
import RoutePick from "./../../../src/resources/img/RoutePick.png";

const HistoryComponent = () => {
  const [isOpen, setIsOpen] = useState(false);
  const copyLinkRef = useRef(null);
  const [modalType, setModalType] = useState(null);

  


  const navigate = useNavigate();

  const {
    encodeId,
    title, setTitle,
    startDate, setStartDate,
    endDate, setEndDate,
    schedule, addPlaceToDay,
    myRoutes, currentRoute, listLoad,
    handleCreateRoute,
    handleGetMyRoutes,
    handleGetRouteDetail,
    handleDeleteRoute,
    handleShareRoute,
  } = useRouteLogic();

  const [detailId, setDetailId] = useState("");

  // 하트를 누른 일정의 routeId. 서버에 저장하지 않으므로 새로고침하면 사라진다.
  const [likedIds, setLikedIds] = useState(new Set());

  const cards = myRoutes.map((item, idx) => ({
    id: idx + 1,
    title: item.title,
    placeId: item.place_id,
    routeId: item.routeId,
    detailId: item.route_id,
    date: item.startDate,
    starttime: item.startDate,
    endtime: item.endDate,
    temp: item.title,
    distance: item.place_name,
    region: item.mainPlaceName,
    tags: ["실내여행지", "바다"],
    liked: likedIds.has(item.routeId),
    mainPlace: { place_id: item.mainPlaceGoogleId },
  }));

  
  useEffect(() => {
    console.log("📌 HistoryComponent mounted");
    handleGetMyRoutes();
  }, []);

const toggleLike = (id) => {
  setLikedIds((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
};
// 기존에 작성하신 cards 변수 선언 바로 아래에 추가하세요
  const handleCopy = () => {
    if (copyLinkRef.current) {
      copyLinkRef.current.select();
      document.execCommand("copy");
      alert("링크가 복사되었습니다!");
    }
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
      alert("여행 기간을 먼저 선택해 주세요.");
      return;
    }

    navigate("/map", {
      state: {
        schedule: selectedSchedule,
      },
    });
  };

  console.log(myRoutes);

  return (
    <div className="history-wrapper">
      <div
        className="history-card2"
        onClick={() => {
          handleDateSelectComplete(null); // 달력은 열 때마다 비어 있으므로 전에 고른 날짜도 비운다
          setModalType("create");
          setIsOpen(true);
        }}
      >
        <h1>➕</h1>
        <br />
        <br />
        <h4>새로운 여행 일정 만들기</h4>
      </div>

      {listLoad.status === "loading" && cards.length === 0 && (
        <div className="history-notice" role="status">일정을 불러오는 중입니다...</div>
      )}
      {listLoad.status === "ready" && cards.length === 0 && (
        <div className="history-notice" role="status">아직 저장한 일정이 없습니다. 새로운 여행 일정을 만들어보세요.</div>
      )}
      {listLoad.status === "failed" && (
        <div className="history-notice" role="alert">
          <strong>내 일정을 불러오지 못했습니다.</strong>
          <p>{listLoad.failure.message}</p>
          {listLoad.failure.kind === "login" && <Link to="/login" className="btn btn-primary">로그인</Link>}
          {listLoad.failure.canRetry && (
            <button type="button" className="btn btn-primary" onClick={handleGetMyRoutes}>다시 시도</button>
          )}
        </div>
      )}

      {cards.map((item) => (
        <div key={item.id} className="history-card">
          <div className="history-img-box">
            <PlacePhoto place={item.mainPlace} alt="trip" fallback={RoutePick} overlay />

            <FaTrash
              className="history-trash-icon"
              size={20}
              onClick={async (e) => {
                e.stopPropagation();
                if (window.confirm("정말 이 일정을 삭제하시겠습니까?")) {
                  await handleDeleteRoute(item.routeId);
                  await handleGetMyRoutes();
                }
              }}
            />
          </div>

          <div className="history-info">
            <div className="history-date-line">
              <span className="history-date-title">{item.title}</span>  
              <span 
    onClick={() => toggleLike(item.routeId)}
    style={{ cursor: 'pointer', display: 'flex', alignItems: 'center' }}
  >
    {item.liked ? (
  <FaHeart size={22} color="red" />
) : (
  <FaRegHeart size={22} color="#555" />
)}
  </span>           
            </div>  
            <div className="history-time-temp">
              <span>🕒 {item.starttime} ~ {item.endtime}</span>
              
            </div>
         
         

            {/* <div className="history-tags">
              {item.tags.map((t, index) => (
                <span key={index} className="tag">
                  태그 들어갈 예정
                </span>
              ))}
            </div> */}
            </div>

            <div className="history-btn-area">
              <button
                className="btn-detail"
                onClick={() => {
                  console.log("➡️ 상세보기 이동 detailId:", Number(item.routeId));
                  navigate(`/mapdetail/${encodeId(item.routeId)}`, {
                    state: { detailId: encodeId(item.routeId) },
                  });
                }}
              >
                자세히 보기
              </button>

              <button
                className="btn-share"
                onClick={async () => {
                  // 1. 여기서 미리 암호화(encodeId)를 합니다.
                  const hashedId = encodeId(item.routeId);

                  // 2. 일정을 공개로 바꿉니다. 새 일정은 기본 비공개라 공개해야 링크가 열립니다.
                  //    실패하면 handleShareRoute 가 안내하고 링크를 보여주지 않습니다.
                  const shared = await handleShareRoute(hashedId);
                  if (!shared) return;

                  // 3. State에 암호화된 ID를 저장합니다.
                  setDetailId(hashedId);
                  setModalType("share");
                  setIsOpen(true);
                }}
              >
                공유하기
              </button>
            </div>
          </div>
        
      ))}

      <Modal
        onRequestClose={() => setIsOpen(false)}
        isOpen={isOpen}
        className="custom-modal"
        overlayClassName="custom-modal-overlay"
      >
        {modalType === "share" && (
          <>
            <h2>👻 링크 만들기</h2>
            <br />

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
                ref={copyLinkRef}
                value={`${window.location.origin}/mapdetail/${detailId}`}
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

            <div style={{ display: "flex", justifyContent: "center", marginTop: "20px" }}>
              <button onClick={() => setIsOpen(false)}>닫기</button>
            </div>
          </>
        )}

        {modalType === "create" && (
          <>
            <h2>📝 새로운 일정 생성</h2>
            <br />

            <div
              style={{
                display: "flex",
                alignItems: "center",
                padding: "0px 10px",
                fontSize: "15px",
                fontWeight: "bold",
              }}
            >
              언제 떠나시나요?
            </div>

            <OwnCalendar onDateSelectComplete={handleDateSelectComplete} />

            <div style={{ display: "flex", justifyContent: "center", marginTop: "20px" }}>
              <button
                onClick={handleMapCheck}
                style={{
                  display: "inline-block",
                  padding: "8px 14px",
                  borderRadius: "6px",
                  textDecoration: "none",
                  background: isDateSelected ? "#ff8c00" : "#cccccc",
                  color: isDateSelected ? "#ffffff" : "#666666",
                  cursor: isDateSelected ? "pointer" : "not-allowed",
                  opacity: isDateSelected ? 1 : 0.6,
                  pointerEvents: isDateSelected ? "auto" : "none",
                }}
              >
                확인하기
              </button>

              &emsp;&emsp;&emsp;

              <button onClick={() => setIsOpen(false)}>취소하기</button>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
};

export default HistoryComponent;
