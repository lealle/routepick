import { NEED_SHAPES } from '../lib/needs';
import './NeedMark.css';

/** 선택 장소 표시(세모). 필수 장소에는 아무것도 적지 않는다. onChange(optional)가 있으면 누를 때마다 선택과 필수가 바뀐다. */
const NeedMark = ({ place, onChange, busy }) => {
  const isOptional = place.optional === true;
  const mark = isOptional ? (
    <>
      <svg className="rp-need-shape" viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d={NEED_SHAPES.optional} /></svg>
      선택
    </>
  ) : '선택으로';
  if (!onChange) return isOptional ? <span className="rp-need-mark" data-optional>{mark}</span> : null;
  const [now, hint] = isOptional ? ['선택', '필수 장소로 바꾸기'] : ['필수', '선택 장소로 바꾸기'];
  return (
    <button type="button" className="rp-need-mark" data-optional={isOptional || undefined} disabled={busy} title={hint}
      aria-label={`${place.name?.trim() || place.placeName || '이름 없는 장소'}, ${now}. ${hint}`}
      onClick={(event) => { event.stopPropagation(); onChange(!isOptional); }}>{mark}</button>
  );
};

export default NeedMark;
