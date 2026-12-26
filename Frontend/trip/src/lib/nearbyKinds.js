/** 담은 곳 주변에서 찾는 종류. radius는 처음 반경, most는 가장 넓은 반경(m)이다. 관광명소는 음식점보다 드물어 더 넓게 찾는다. */
export const NEARBY_KINDS = {
  restaurant: { name: '맛집', radius: 700, most: 2000 },
  tourist_attraction: { name: '관광명소', radius: 2000, most: 5000 },
};
