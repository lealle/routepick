import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { findAround } from '../lib/alternatives';
import { basisText } from '../lib/openingHours';
import './NearbyAlternatives.css';

const summaryOf = ({ place, distance }) => [
  place.type === 'restaurant' ? '음식점' : '관광지',
  place.rating > 0 && `★ ${place.rating}`,
  place.reviews > 0 && `리뷰 ${place.reviews.toLocaleString('ko-KR')}개`,
  `${Math.round(distance / 10) * 10}m`,
].filter(Boolean).join(' · ');

// 아래 안내와 다른 시간을 본 곳은 그 줄에 적는다.
const hoursText = (hours, dated) => (hours
  ? `${dated && !hours.dated ? '평소 ' : ''}${hours.text}${hours.changed ? ' · 평소와 달라요' : ''}` : '영업시간 정보 없음');

/**
 * 정보 창의 '근처 다른 곳' 단추와 결과. 누를 때만 찾는다.
 * place는 일정의 장소, center는 그 위치이다. around는 찾은 결과 { place, center, status, found }이고 접으면 null이다.
 * choices는 around에서 고른 곳(lib/alternatives.js), day는 방문할 날의 글자이고 날짜를 정하지 않았으면 null이다.
 */
const NearbyAlternatives = ({ place, center, around, choices, day, onAround, onOpen, onSwap }) => {
  const lib = useMapsLibrary('places');
  const dated = choices.some(({ hours }) => hours?.dated);
  const search = async () => {
    const request = { place, center, status: 'loading', found: [] };
    onAround(request);
    let result;
    try {
      result = { status: 'done', found: await findAround(lib, center) };
    } catch {
      result = { status: 'failed' };
    }
    onAround((now) => (now === request ? { ...request, ...result } : now)); // 접거나 다른 곳에서 찾으면 늦은 결과는 버린다
  };

  return (
    <>
      <button type="button" disabled={!lib} aria-expanded={Boolean(around)}
        onClick={() => (around ? onAround(null) : search())}>근처 다른 곳</button>
      {around && (
        <div className="rp-around">
          <p role="status">{{ loading: '근처를 찾는 중입니다', failed: '근처를 검색하지 못했어요' }[around.status]
            ?? (choices.length ? `대신 갈 만한 곳 ${choices.length}곳` : '근처에서 찾지 못했어요')}</p>
          {around.status === 'failed' && <button type="button" onClick={search}>다시 찾기</button>}
          {choices.length > 0 && (
            <ul>
              {choices.map((choice) => (
                <li key={choice.place.id}>
                  <button type="button" className="rp-around-place" aria-label={`${choice.place.name} 정보 보기, ${summaryOf(choice)}`}
                    onClick={() => onOpen(choice.place)}>
                    <strong>{choice.place.name}</strong>
                    <small>{summaryOf(choice)}</small>
                    {day && <small>{hoursText(choice.hours, dated)}</small>}
                  </button>
                  <button type="button" aria-label={`${choice.place.name} 바꿔 넣기`} onClick={() => onSwap(choice.place)}>바꾸기</button>
                </li>
              ))}
            </ul>
          )}
          {day && choices.length > 0 && <small>{day} · {basisText({ dated })}</small>}
        </div>
      )}
    </>
  );
};

export default NearbyAlternatives;
