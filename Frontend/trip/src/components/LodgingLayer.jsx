import { Fragment } from 'react';
import { dayEnds, lodgingsOf } from '../lib/lodging';
import DirectionsPolyline from './DirectionsPolyline';
import PlacePin from './PlacePin';

/**
 * 지도의 숙소 핀과, 숙소에서 나가고 숙소로 돌아오는 경로 선. 같은 숙소의 핀은 하나만 그린다.
 * 경로 선은 하나마다 경로를 조회한다. 갈 곳이 없는 날은 그리지 않는다.
 * only에 날짜 key를 주면 그날 나서거나 돌아가는 숙소와 경로만 또렷하고 나머지는 옅다.
 */
const LodgingLayer = ({ days, itinerary, dayInfo, colors, showRoutes, onSelect, only = null }) => (
  <>
    {lodgingsOf(dayInfo, days.length).map(({ place, nights }) => (
      <PlacePin key={`lodging-${nights[0]}`} place={place} kind="lodging" {...(only && { joins: false, faint: !nights.some((n) => [`day${n}`, `day${n + 1}`].includes(only)) })}
        {...(onSelect && { action: '정보 보기', onClick: () => onSelect(place) })} />
    ))}
    {showRoutes && days.map((day, i) => {
      const places = itinerary[day] ?? [];
      if (!places.length) return null;
      const { start, end } = dayEnds(dayInfo, i + 1, days.length);
      const color = colors[i % colors.length];
      const faint = Boolean(only) && day !== only;
      return (
        <Fragment key={day}>
          {start && <DirectionsPolyline key="start" origin={start} destination={places[0]} color={color} faint={faint} />}
          {end && <DirectionsPolyline key="end" origin={places.at(-1)} destination={end} color={color} faint={faint} />}
        </Fragment>
      );
    })}
  </>
);

export default LodgingLayer;
