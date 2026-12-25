import { NEED_NAMES, NEED_SHAPES } from '../lib/needs';
import './NeedMark.css';

/** 필수(별)와 선택(세모) 표시. 누르면 서로 바뀐다. onChange(optional)가 없으면 읽기 전용이다. */
const NeedMark = ({ place, onChange, busy }) => {
  const need = place.optional === true ? 'optional' : 'must';
  const other = need === 'must' ? 'optional' : 'must';
  const mark = (
    <>
      <svg className="rp-need-shape" data-need={need} viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d={NEED_SHAPES[need]} /></svg>
      {NEED_NAMES[need]}
    </>
  );
  if (!onChange) return <span className="rp-need-mark">{mark}</span>;
  const hint = `${NEED_NAMES[other]} 장소로 바꾸기`;
  return (
    <button type="button" className="rp-need-mark" disabled={busy} title={hint}
      aria-label={`${place.name?.trim() || place.placeName || '이름 없는 장소'}, ${NEED_NAMES[need]}. ${hint}`}
      onClick={(event) => { event.stopPropagation(); onChange(other === 'optional'); }}>{mark}</button>
  );
};

export default NeedMark;
