// 받침에 맞춰 '을'이나 '를'을 붙인다. 한글이나 숫자로 끝나지 않는 이름에는 붙이지 않는다.
const withObject = (name) => {
  const last = name.at(-1);
  const code = ('영일이삼사오육칠팔구'[last] ?? last).charCodeAt(0) - 0xac00;
  return code >= 0 && code < 11172 ? `${name}${code % 28 ? '을' : '를'}` : name;
};

/** 바로 전에 지우거나 담은 장소(place)나 한 일(text)을 알리고 되돌리는 줄. did는 장소에 한 일이고, more는 이어서 알릴 것이다. */
const UndoRemove = ({ place, did = '지웠어요', more, text, busy, onUndo }) => (
  <p className="rp-undo" role="status">
    <span>{text ?? `${withObject(place.name?.trim() || place.placeName || '이름 없는 장소')} ${did}${more ? `. ${more}` : ''}`}</span>
    <button type="button" disabled={busy} onClick={onUndo}>되돌리기</button>
  </p>
);

export default UndoRemove;
