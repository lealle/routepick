/** Google 지도를 새 창이나 앱으로 여는 글자 링크. href가 없으면 그리지 않는다. */
const MapLink = ({ href, label, children }) => (href
  // 링크를 끌면 목록의 끌어 놓기 대신 브라우저가 주소를 끈다
  ? <a className="rp-map-link" href={href} target="_blank" rel="noopener noreferrer" draggable={false} aria-label={label}>{children}</a>
  : null);

export default MapLink;
