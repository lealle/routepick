import './PinCluster.css';

/** 멀리서 볼 때 거의 한 점에 모인 핀을 대신하는 단추. members는 [{ kind, day, color }]다. */
const PinCluster = ({ members, onClick }) => {
  const days = [...new Map(members.filter(({ day }) => day).map(({ day, color }) => [day, color]))].sort(([a], [b]) => a - b);
  const places = members.filter(({ kind }) => kind !== 'lodging').length;
  const hasLodging = places < members.length;
  const count = places ? `${places}곳` : `숙소 ${members.length}곳`;
  const label = [days.length ? `${days.map(([day]) => day).join(', ')}일차 장소` : places > 0 && '장소', count, places > 0 && hasLodging && '숙소 포함'].filter(Boolean).join(' ');
  return (
    <button type="button" className="rp-pin-cluster" aria-label={`${label}, 누르면 확대`}
      onClick={(event) => { event.stopPropagation(); onClick(); }}>
      {hasLodging && <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path d="M3 11.5 12 4l9 7.5M6 10v10h12V10" /></svg>}
      {days.length > 0 && <span>
        {days.map(([day, color], i) => <b key={day} style={{ color }}>{i > 0 && <i>·</i>}{day}</b>)}일차
      </span>}
      {!days.length && places > 0 && <span>장소</span>}
      <span>{count}</span>
    </button>
  );
};

export default PinCluster;
