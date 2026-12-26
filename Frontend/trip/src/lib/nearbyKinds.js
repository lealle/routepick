/**
 * 주변에서 찾는 종류. radius는 담은 곳 주변의 처음 반경, most는 가장 넓은 반경(m)이다. 관광명소는 음식점보다 드물어 더 넓게 찾는다.
 * short는 휴대폰 단추에 쓰는 이름이다.
 * widest는 보이는 지도 안에서 찾을 때 지도의 짧은 쪽 한도(m)다. 한 번에 20곳까지만 받으므로 이보다 넓으면 다가가서 찾는다.
 */
export const NEARBY_KINDS = {
  restaurant: { name: '맛집', short: '맛집', radius: 700, most: 2000, widest: 7000 },
  tourist_attraction: { name: '관광명소', short: '관광지', radius: 2000, most: 5000, widest: 20000 },
};
