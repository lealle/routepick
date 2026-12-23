import React, { useEffect, useState } from "react";
import "./FoodSidebar.css";
import GoogleCredit from "./GoogleCredit";
import { photoCreditOf } from "../lib/placePhoto.js";

const SEARCH_DELAY_MS = 500; // 막대를 멈춘 뒤 검색하기까지. 반경이 바뀔 때마다 유료 주변 검색을 한 번 부른다

const FoodSidebar = ({
  basePlace,
  restaurants,
  radius,
  onClose,
  onRadiusChange,
  onAddRestaurant,
}) => {
  const [picked, setPicked] = useState(radius); // 막대가 가리키는 값. radius는 검색에 쓰는 값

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
          <h5>🍽️ 근처 음식점</h5>
          <p className="food-base-place">
            기준: <strong>{basePlace.name}</strong>
          </p>
        </div>

        <button className="food-close-btn" onClick={onClose}>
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
          min={300}
          max={2000}
          step={100}
          value={picked}
          onChange={(e) => setPicked(Number(e.target.value))}
        />
      </div>

      {/* 리스트 */}
      <div className="food-list">
        {restaurants.length === 0 ? (
          <p className="food-empty">근처에 음식점이 없습니다.</p>
        ) : (
          restaurants.map((r) => (
            <div key={r.id} className="food-item">
              {/* 🔥 이미지 */}
              {r.photoUrl ? (
                <>
                  <img
                    src={r.photoUrl}
                    alt={r.name}
                    className="food-item-image"
                    loading="lazy"
                  />
                  <GoogleCredit {...photoCreditOf(r)} />
                </>
              ) : (
                <div className="food-item-image food-image-empty">
                  이미지 없음
                </div>
              )}

              {/* 이름 + 추가 */}
              <div className="food-item-top">
                <div className="food-item-title">{r.name}</div>
                <button
                  className="food-add-icon"
                  onClick={() => onAddRestaurant(r)}
                  title="일정에 추가"
                >
                  +
                </button>
              </div>
              {/* 주소(vicinity) 표시 */}
              <div className="food-item-address" style={{ fontSize: "12px", color: "#888", marginTop: "2px" }}>
                {r.vicinity || "주소 정보 없음"}
              </div>

              {/* 평점 및 리뷰 */}
              <div className="food-item-sub">
                ⭐ {r.rating || "-"} · 리뷰 {r.reviews || 0}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export default FoodSidebar;
