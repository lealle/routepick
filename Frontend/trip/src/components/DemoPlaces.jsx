// 키 없는 로컬 예제 모드에서 지도와 Google 장소 검색을 대신하는 화면
import { useEffect, useState } from 'react';
import { searchDemoPlaces } from '../lib/demoPlaces';
import './SearchBox.css';

export function DemoSearchBox({ initialKeyword = '', onResults }) {
  const [query, setQuery] = useState(initialKeyword);
  useEffect(() => { onResults(searchDemoPlaces(initialKeyword)); }, [initialKeyword, onResults]);

  return (
    <form className="searchbox-container" onSubmit={(event) => { event.preventDefault(); onResults(searchDemoPlaces(query)); }}>
      <input className="searchbox-input" aria-label="예제 장소 검색" placeholder="예제 장소 검색 (예: 서울, 부산, 공원)"
        value={query} onChange={(event) => setQuery(event.target.value)} />
    </form>
  );
}

/** 예제 모드인데 저장될 곳을 확인하지 못했을 때 편집·상세 화면 대신 보여 준다. */
export function ApiTargetNotice() {
  return (
    <div className="demo-map" role="alert">
      <strong>연결할 API를 확인하지 못해 예제 화면을 열지 않았습니다.</strong>
      <p>의도하지 않은 DB에 저장되지 않도록, 환경 변수 ROUTEPICK_API에 이 PC의 개발 API 주소를 지정한 뒤 개발 서버를 다시 시작해주세요.</p>
      <p>예: http://127.0.0.1:8190 (Compose로 실행하면 자동으로 지정됩니다.)</p>
    </div>
  );
}

export function DemoMap() {
  return (
    <div className="demo-map" role="note">
      <strong>RoutePick · 로컬 미리보기</strong>
      <p>지도 키가 없는 개발 환경입니다. 장소는 합성 데이터이고 지도와 이동 경로는 표시하지 않습니다.</p>
    </div>
  );
}
