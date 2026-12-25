import MapLink from './MapLink';
import './Lodging.css';

/** 날짜 목록의 맨 위와 맨 아래에 놓는 숙소 한 줄. 번호가 없고 끌어 옮길 수 없다. clock은 출발하거나 돌아오는 시각이다. onRemove가 없으면 읽기 전용이다. */
const LodgingStop = ({ place, label, clock, onRemove, removeLabel, busy, link }) => {
  if (!place) return null;
  return (
    <div className="rp-lodging">
      {clock && <span className="rp-clock">{clock}</span>}
      <svg viewBox="0 0 24 24" width="23" height="23" aria-hidden="true">
        <path d="M12 3 2.5 11.5h2.8V21h13.4v-9.5h2.8Z" />
      </svg>
      <span className="rp-lodging-text">
        <small>{label}</small>
        <span>{place.name?.trim() || '이름 정보 없음'}</span>
      </span>
      {link && <MapLink href={link} label={`${place.name?.trim() || '숙소'} Google 지도에서 보기`}>지도</MapLink>}
      {onRemove && (
        <button type="button" className="rp-lodging-remove" aria-label={removeLabel} title={removeLabel} disabled={busy} onClick={onRemove}>×</button>
      )}
    </div>
  );
};

export default LodgingStop;
