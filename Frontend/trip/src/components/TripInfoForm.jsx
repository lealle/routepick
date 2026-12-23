import { useState } from 'react';
import { daySpan } from '../lib/itinerary';

/**
 * 여행 제목과 날짜를 고칩니다. usedDays는 장소가 있는 마지막 날로, 그보다 짧게 줄일 수 없습니다.
 * 적용할 수 있을 때만 onApply({ title, startDate, endDate }, 일수)를 부릅니다.
 */
function TripInfoForm({ info, titleRequired, usedDays, maxDays, onApply, onCancel }) {
  const [draft, setDraft] = useState(info);
  const [problem, setProblem] = useState(null);
  const change = ({ target }) => setDraft((prev) => ({ ...prev, [target.name]: target.value }));

  const submit = (event) => {
    event.preventDefault();
    const { startDate, endDate } = draft;
    const title = draft.title.trim();
    const days = daySpan(startDate, endDate);
    const found = titleRequired && !title ? '제목을 입력해주세요.'
      : !startDate || !endDate ? '날짜를 모두 골라주세요.'
      : !days ? '돌아오는 날은 떠나는 날보다 빠를 수 없어요.'
      : days < usedDays ? `${usedDays}일차에 장소가 있어 ${usedDays}일보다 줄일 수 없어요. 장소를 먼저 옮기거나 빼주세요.`
      : days > maxDays ? `최대 ${maxDays}일까지 고를 수 있어요.` : null;
    setProblem(found);
    if (!found) onApply({ title, startDate, endDate }, days);
  };

  return (
    <form className="rp-trip-form" aria-label="제목과 날짜 수정" onSubmit={submit}>
      <label>제목
        <input name="title" value={draft.title} maxLength={100} placeholder="저장할 때 정할 수도 있어요" onChange={change} />
      </label>
      <div className="rp-trip-dates">
        <label>떠나는 날
          <input name="startDate" type="date" value={draft.startDate} onChange={change} />
        </label>
        <label>돌아오는 날
          <input name="endDate" type="date" value={draft.endDate} min={draft.startDate} onChange={change} />
        </label>
      </div>
      {problem && <p role="alert">{problem}</p>}
      <div className="rp-trip-buttons">
        <button type="submit">적용</button>
        <button type="button" onClick={onCancel}>취소</button>
      </div>
    </form>
  );
}

export default TripInfoForm;
