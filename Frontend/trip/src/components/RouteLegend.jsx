const RouteLegend = ({ days, itinerary, colors }) => {
  const indices = days.map((_, i) => i).filter(i => itinerary[days[i]]?.length);
  if (indices.length < 2) return null;
  return (
    <ul className="rp-route-legend" aria-label="날짜별 지도 색상">
      {indices.map(i => (
        <li key={days[i]} className="rp-legend-day" style={{ '--day-color': colors[i % colors.length] }}>
          {i + 1}일차
        </li>
      ))}
    </ul>
  );
};

export default RouteLegend;
