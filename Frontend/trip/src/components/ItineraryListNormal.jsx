// ItineraryListNormal.jsx
import React from "react";
import { Droppable, Draggable } from "@hello-pangea/dnd";
import SearchResultItem from "./SearchResultItem"; // 🔥 컴포넌트 import 12.10 추가

const ItineraryListNormal = ({ list, colors, removeFromItinerary, onSelectPlace, isToggleOptimized }) => {

  if (isToggleOptimized) {
        return null;
    }
    
  return (
    <>
      {list.length > 1 && <p className="rp-move-tip">번호를 누른 채 끌면 순서가 바뀌어요.</p>}
      <Droppable droppableId="normal-list">
        {(provided) => (
          <div
            className="normal-list-box"
            ref={provided.innerRef}
            {...provided.droppableProps}
          >
            {list.map((place, index) => (
              <Draggable key={place.id} draggableId={String(place.id)} index={index}>
                {(provided, snapshot) => (
                  <div
                    data-stop-id={encodeURIComponent(place.id)}
                    className={`place-item ${snapshot.isDragging ? "dragging" : ""}`}
                    ref={provided.innerRef}
                    {...provided.draggableProps}
                    style={{ ...provided.draggableProps.style, '--day-color': colors?.[index] }}
                  >
                    
                    {/* 🔥 복잡한 HTML 대신 이거 하나면 끝! */}
                    {/* 12/10 추가 */}
                    <SearchResultItem 
                      place={place} 
                      index={index + 1}          // 순서 전달
                      grip={provided.dragHandleProps}
                      onDelete={removeFromItinerary} // 삭제 함수 전달 (이게 있으면 삭제버튼 뜸)
                      onClick={() => onSelectPlace(place)}
                      isToggleOptimized={isToggleOptimized}
                    />
                  </div>
                )}
              </Draggable>
            ))}

            {provided.placeholder}
          </div>
        )}
      </Droppable>
    </>
  );
};

export default ItineraryListNormal;
