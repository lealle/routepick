// components/DirectionsPolyline.jsx

import { useEffect, useState } from "react";
import { useMap } from "@vis.gl/react-google-maps";
import { notify } from "../lib/notify";
import { rememberTime } from "../lib/routeTimes";
import { watchRoute } from "../utils/getRoutePath";
import { resolveEndpoint } from "../utils/resolveEndpoint";

const NOTICE_GAP_MS = 30_000; // 여러 구간이 함께 실패해도 안내는 한 번만 한다
let noticedAt = -Infinity;

function noticeFailure() {
  if (Date.now() - noticedAt < NOTICE_GAP_MS) return;
  noticedAt = Date.now();
  notify("일부 이동 경로를 불러오지 못해 지도에 선을 표시하지 않았어요. 잠시 후 화면을 다시 열어 주세요.", "warning");
}

/** 실제 경로는 흰 테두리를 두른 실선, 경로가 없는 구간은 점선 직선으로 그린다. 고르지 않은 날(faint)은 가늘고 옅게 그린다. 지도 클릭은 막지 않는다. */
function lineOptions({ path, ends }, color, faint) {
  if (faint) return [{ path: path ?? ends, strokeColor: color || "#999999", strokeOpacity: .35, strokeWeight: 2, zIndex: 0 }];
  if (!path) {
    const icon = { path: "M 0,-1 0,1", strokeColor: color || "#999999", strokeOpacity: 1, scale: 3 };
    return [{ path: ends, strokeOpacity: 0, icons: [{ icon, offset: "0", repeat: "14px" }], zIndex: 2 }];
  }
  return [
    { path, strokeColor: "#FFFFFF", strokeOpacity: 1, strokeWeight: 9, zIndex: 1 },
    { path, strokeColor: color || "#FF7A00", strokeOpacity: 1, strokeWeight: 5, zIndex: 2 },
  ];
}

/** 두 장소 사이의 이동 경로. 대중교통 경로를 먼저 찾고, 없으면 도보 경로를 찾는다. 받은 시간은 목록에서 함께 쓴다. */
const DirectionsPolyline = ({ origin, destination, color, faint = false }) => {
  const map = useMap();
  const ready = Boolean(map);
  const [route, setRoute] = useState(null); // { leg, path, ends }. path가 null이면 경로가 없는 구간
  const [fromLat, fromLng, toLat, toLng] = [origin?.lat, origin?.lng, destination?.lat, destination?.lng];
  const leg = [fromLat, fromLng, toLat, toLng].join();

  useEffect(() => {
    if (!ready || ![fromLat, fromLng, toLat, toLng].every(Number.isFinite)) return;
    // 내부 마커 보정
    const from = resolveEndpoint(origin, destination).point;
    const to = resolveEndpoint(destination, origin).point;
    if (from.lat === to.lat && from.lng === to.lng) return;

    return watchRoute(from, to, ({ path, mode, durationMin, failed }) => {
      if (failed) { noticeFailure(); return; }
      setRoute({ leg, path, ends: [from, to] });
      rememberTime(origin, destination, { mode, durationMin });
    });
    // 좌표가 같으면 객체가 새로 만들어져도 다시 조회하지 않는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, leg]);

  useEffect(() => {
    if (!map || route?.leg !== leg) return; // 구간이 바뀌면 새 응답이 올 때까지 이전 선을 그리지 않는다
    const lines = lineOptions(route, color, faint)
      .map((options) => new window.google.maps.Polyline({ ...options, clickable: false, map }));
    return () => lines.forEach((line) => line.setMap(null));
  }, [map, route, leg, color, faint]);

  return null;
};

export default DirectionsPolyline;
