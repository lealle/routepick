import React from 'react';
import './SearchResultItem.css';
import PlacePhoto from './PlacePhoto';

// grip은 번호를 잡고 끌어 옮길 때 번호에 붙이는 속성이다. 카드 전체를 끄는 자리로 두면 손가락 스크롤이 순서를 바꾼다.
// addedTo는 검색 결과를 이미 담은 자리('2일차', '미지정')다. 있으면 다시 담지 않는다.
const SearchResultItem = ({ place, onAdd, onDelete, onClick, index, isToggleOptimized, onIndex, indexPressed, grip, addedTo, showPhoto = true, summary, children }) => {
  // 뱃지 스타일 (점심: 주황, 저녁: 보라, 기타: 회색)
  const getBadgeStyle = (type) => {
    if (type.includes('점심')) return { backgroundColor: '#ff9800', color: 'white' };
    if (type.includes('저녁')) return { backgroundColor: '#673ab7', color: 'white' };
    return { backgroundColor: '#9e9e9e', color: 'white' };
  };

  // 일정 모드 여부 (onDelete가 있으면 일정 모드)
  const isItineraryMode = !!onDelete;

  let actionButton = null;
  if (!isToggleOptimized && onDelete) {
    actionButton = (
      <button
        type="button"
        className="result-add-btn"
        aria-label={`${place.name || '장소'} 삭제`}
        style={{ backgroundColor: 'var(--remove-bg, #ffebee)', color: 'var(--remove-ink, #c62828)' }}
        onClick={(event) => {
          event.stopPropagation();
          onDelete(place.id || place.place_id);
        }}
      >
        ×
      </button>
    );
  } else if (!isToggleOptimized && onAdd) {
    actionButton = (
      <button
        type="button"
        className="result-add-btn"
        aria-disabled={Boolean(addedTo) || undefined}
        onClick={(e) => {
          e.stopPropagation();
          if (!addedTo) onAdd(place);
        }}
      >
        {addedTo ? '담음' : '추가'}
      </button>
    );
  }

  const Index = onIndex ? 'button' : 'div'; // onIndex가 있으면 번호를 누를 수 있다

  return (
    <li className="result-card" onClick={onClick}>

      {/* 🔥 1. 순서 번호 (일정 모드일 때만 표시) */}
      {index !== undefined && (
        <Index
          className={grip ? 'result-index rp-grip' : 'result-index'}
          {...(grip && { ...grip, 'aria-label': `${place.name || '장소'} 옮기기`, title: '누른 채 끌어 옮기기' })}
          {...(onIndex && { type: 'button', 'aria-pressed': indexPressed, onClick: onIndex,
            'aria-label': `${index}번째 ${place.name || '장소'}부터 남은 시간`, title: grip ? '누르면 남은 시간, 누른 채 끌면 옮기기' : '여기부터 하루 끝까지 걸리는 시간' })}
          style={{
            fontWeight: 'bold',
            fontSize: 'var(--stop-size, 1.2rem)',
            marginRight: 'var(--stop-gap, 10px)',
            color: 'var(--stop-ink, #1976d2)',
          }}
        >
          {index}
        </Index>
      )}

      {/* 썸네일 이미지와 사진 작성자 */}
      {showPhoto && <div className="result-photo">
        <PlacePhoto className="result-thumb" place={place} alt={place.name} fallback="/noimage.svg" />
      </div>}

      <div className="result-info">
        
        {/* 🔥 [수정] 제목 및 뱃지 영역 */}
        <div className="result-title" style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
          {place.name?.trim() ? place.name : '이름 정보 없음'}
          
          {/* (1) 뱃지: 검색 모드이고, meal_type이 있을 때만 표시 */}
          {!isItineraryMode && place.meal_type && (
            <span style={{
              fontSize: '0.7rem', 
              padding: '2px 6px', 
              borderRadius: '4px',
              ...getBadgeStyle(place.meal_type)
            }}>
              {place.meal_type}
            </span>
          )}
        </div>

        {/* 🔥 [추가] 카테고리: 검색 모드이고, category가 있을 때만 표시 */}
        {!isItineraryMode && place.category && (
          <div style={{ fontSize: '0.8rem', color: '#666', marginBottom: '2px' }}>
            {place.category}
          </div>
        )}

        {summary}
        {/* 주소 (항상 표시) */}
        <div className="result-sub">
          {place.formatted_address || place.address || place.vicinity || '주소 정보 없음'}
        </div>

        {/* 🔥 [수정] 영업 시간: 검색 모드일 때만 표시 */}
        {!isItineraryMode && place.opening_hours && place.opening_hours.length > 0 && (
          <div style={{ fontSize: '0.8rem', color: '#2e7d32', marginTop: '2px' }}>
            🕒 {place.opening_hours[0]}
          </div>
        )}

        {/* 평점 및 리뷰 (항상 표시) */}
        <div className="result-rating" data-unrated={!place.rating && !place.reviews || undefined}>
          {isItineraryMode ? '★' : '⭐'} {place.rating || '-'} <span>({place.reviews || 0})</span>
        </div>

        {/* 🔥 [수정] 연락처/웹사이트: 검색 모드일 때만 표시 */}
        {!isItineraryMode && (
          <div style={{ marginTop: '4px', display: 'flex', gap: '8px', fontSize: '0.8rem' }}>
            {place.formatted_phone_number && (
              <span style={{ color: '#555' }}>📞 {place.formatted_phone_number}</span>
            )}
            {place.website && (
              <a href={place.website} target="_blank" rel="noopener noreferrer" style={{ color: '#1976d2', textDecoration: 'none' }}>
                🌐 웹사이트
              </a>
            )}
          </div>
        )}
        {addedTo && <p className="result-added">{addedTo}에 담았어요</p>}
      </div>
      
      {children}
      {actionButton}
      </li>

  );
};

export default SearchResultItem;
