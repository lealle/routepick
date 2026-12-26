import React, { useCallback, useEffect, useRef, useState } from "react";
import "./FoodSidebar.css";
import GoogleCredit from "./GoogleCredit";
import { displayPhoto } from "../lib/displayedPhotos";
import { photoCreditOf } from "../lib/placePhoto.js";
import { NEARBY_KINDS } from "../lib/nearbyKinds.js";

const SEARCH_DELAY_MS = 500; // 막대를 멈춘 뒤 검색하기까지. 반경이 바뀔 때마다 유료 주변 검색을 한 번 부른다

// 목록에서 쓰는 이미지를 그대로 미리보기에 전달한다. 화면 밖의 사진은 필요할 때만 읽는다.
function FoodPhoto({ restaurant }) {
  const sharePhoto = useCallback(image => displayPhoto(restaurant, {
    image, ...photoCreditOf(restaurant), previewOnly: true,
  }), [restaurant]);
  return <img ref={sharePhoto} src={restaurant.photoUrl} alt={restaurant.name} className="food-item-image" loading="lazy" />;
}

const FoodSidebar = ({
  basePlace,
  restaurants,
  type = 'restaurant',
  onTypeChange,
  radius,
  onClose,
  onRadiusChange,
  onAddRestaurant,
  onHighlight,
  onShowInfo,
  selection,
  loading,
  busy,
}) => {
  const list = useRef(null);
  useEffect(() => {
    list.current?.scrollTo?.(0, 0);
  }, [basePlace, type, radius]);
  useEffect(() => {
    if (selection?.fromPin) list.current?.querySelector('[data-active]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [selection]);
  const { name, most } = NEARBY_KINDS[type];
  // 막대가 가리키는 값. radius는 검색에 쓰는 값이고, 종류가 바뀌면 그 값에서 다시 시작한다
  const [slid, setSlid] = useState({ type, radius });
  const picked = slid.type === type ? slid.radius : radius;

  useEffect(() => {
    if (picked === radius) return undefined;
    const timer = setTimeout(() => onRadiusChange(picked), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [picked, radius, onRadiusChange]);

  if (!basePlace) return null;

  return (
    <div className="food-sidebar">
      {/* 헤더 */}
      <div className="food-sidebar-header">
        <div>
          <div className="food-kinds" role="group" aria-label="주변에서 찾을 곳">
            {Object.entries(NEARBY_KINDS).map(([kind, { name: label }]) => (
              <button key={kind} type="button" aria-pressed={kind === type}
                onClick={() => { if (kind !== type) onTypeChange(kind); }}>{label}</button>
            ))}
          </div>
          <p className="food-base-place">
            기준: <strong>{basePlace.name}</strong>
          </p>
        </div>

        <button className="food-close-btn" type="button" aria-label="주변 찾기 닫기" onClick={onClose}>
          ✖
        </button>
      </div>

      {/* 반경 */}
      <div className="food-radius-box">
        <label>
          검색 반경: <strong>{picked}m</strong>
        </label>
        <input
          type="range"
          aria-label={`${name} 검색 반경`}
          aria-valuetext={`${picked}m`}
          min={300}
          max={most}
          step={100}
          value={picked}
          onChange={(e) => setSlid({ type, radius: Number(e.target.value) })}
        />
      </div>

      {/* 리스트 */}
      <div className="food-list" ref={list} aria-busy={loading}>
        {loading ? <p className="food-empty" role="status">주변 {name} 찾는 중…</p> : restaurants.length === 0 ? (
          <p className="food-empty">반경 {radius}m 안에 {name} 결과가 없어요. 반경을 넓혀 보세요.</p>
        ) : (
          restaurants.map((r) => (
            <div key={r.id} className="food-item" data-active={selection?.id === r.id || undefined}>
              <button type="button" className="food-preview" aria-label={`${r.name} 지도 핀 강조`}
                aria-pressed={selection?.id === r.id} onClick={() => onHighlight(r)}>
                {r.photoUrl
                  ? <FoodPhoto restaurant={r} />
                  : <span className="food-item-image food-image-empty">이미지 없음</span>}
              </button>
              {r.photoUrl && <GoogleCredit {...photoCreditOf(r)} />}

              {/* 이름 + 추가 */}
              <div className="food-item-top">
                <div className="food-item-title">{r.name}</div>
                <button
                  type="button" className="food-add-icon" disabled={busy}
                  aria-label={`${r.name} 일정에 추가`}
                  onClick={() => onAddRestaurant(r)}
                  title="일정에 추가"
                >
                  +
                </button>
              </div>
              {/* 주소(vicinity) 표시 */}
              <div className="food-item-address">
                {r.vicinity || "주소 정보 없음"}
              </div>

              {/* 평점 및 리뷰 */}
              <div className="food-item-sub">
                <span>⭐ {r.rating || "-"} · 리뷰 {r.reviews || 0}</span>
                <button type="button" className="food-info" aria-label={`${r.name} 정보 보기`} onClick={() => onShowInfo(r)}>정보 보기</button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export default FoodSidebar;
