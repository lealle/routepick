// 오사카 4박 5일(2026-12-27 일요일 ~ 12-31 목요일) 점검에서 서버가 돌려준 배치. 좌표와 영업시간은 시험 값이다.
const WEEK = [0, 1, 2, 3, 4, 5, 6];
export const hours = (from, to, days = WEEK) => days.map((day) => ({ open: { day, hour: from, minute: 0 }, close: { day, hour: to, minute: 0 } }));
const ALWAYS = [{ open: { day: 0, hour: 0, minute: 0 } }];
const NOT_MONDAY = WEEK.filter((day) => day !== 1);

// 이름, 위도, 경도, 머무는 분, 영업시간
const ROWS = {
  castle: ['오사카성 천수각', 34.6873, 135.5259, 120, hours(9, 18)],
  glico: ['글리코사인', 34.669, 135.5011, 60, ALWAYS],
  ajinoya: ['아지노야 오코노미야키', 34.6674, 135.5028, 60, hours(11, 22, NOT_MONDAY)],
  ichiran: ['이치란 도톤보리점 별관', 34.6687, 135.5031, 60, ALWAYS],
  kuromon: ['구로몬 시장', 34.6655, 135.5063, 90, hours(9, 18)],
  tsutenkaku: ['쓰텐카쿠 전망대', 34.6525, 135.5063, 60, hours(10, 20)],
  harukas: ['하루카스 300', 34.6458, 135.514, 60, hours(9, 22)],
  usj: ['유니버설 스튜디오 재팬', 34.6654, 135.4323, 540, hours(9, 21)],
  wheel: ['덴포잔 대관람차', 34.6563, 135.431, 60, hours(10, 22)],
  kaiyukan: ['해유관', 34.6545, 135.429, 120, hours(10, 20)],
  umeda: ['우메다 스카이빌딩', 34.7053, 135.4903, 60, hours(9, 22)],
  airport: ['간사이 국제공항', 34.4347, 135.2441, 60, ALWAYS],
  hotel: ['난바 숙소', 34.6645, 135.5013, null, ALWAYS],
};
export const idOf = (key) => `osaka-${key}`;
export const keyOf = (id) => id.replace('osaka-', '');
export const nameOf = (key) => ROWS[key][0];
export const periodsOf = (key) => ROWS[key][4];

/** 편집 화면이 쓰는 장소. */
export const osaka = (key, more) => {
  const [name, lat, lng, stayMin] = ROWS[key];
  return { id: idOf(key), name, lat, lng, ...(stayMin && { stayMin }), ...more };
};

/** 서버가 좌표로 나눈 결과. 휴무와 하루 한도를 모른다. */
export const SERVER_PLAN = [['castle'], ['glico', 'ajinoya', 'ichiran', 'kuromon', 'tsutenkaku', 'harukas'], ['usj', 'wheel', 'kaiyukan'], ['umeda'], ['airport']];
/** 점검한 사람이 손으로 고친 날짜. */
export const HAND_PLAN = [['ajinoya', 'castle'], ['glico', 'ichiran', 'kuromon', 'tsutenkaku', 'harukas'], ['usj'], ['kaiyukan', 'umeda', 'wheel'], ['airport']];
/** 최적화하기 전. 3일차 유니버설과 5일차 공항만 날짜를 정했다. */
export const DRAFT_PLAN = [SERVER_PLAN.flat().filter((key) => !['usj', 'airport'].includes(key)), [], ['usj'], [], ['airport']];

export const START = '2026-12-27';
const DAY = { startTime: null, endTime: null, lodging: null, plan: 'A', otherPlans: [], spare: [] };
/** 3일차만 09시에 나가 19시까지 돌아온다. lodging이면 네 밤 모두 난바에 묵는다. */
export const daysOf = (lodging) => Array.from({ length: 5 }, (_, i) => ({ ...DAY,
  ...(i === 2 && { startTime: '09:00', endTime: '19:00' }), ...(lodging && i < 4 && { lodging }) }));

/** 서버에 저장된 일정의 응답. */
export const osakaRoute = (plan = DRAFT_PLAN, days = daysOf({ googlePlaceId: idOf('hotel') })) => ({
  routeId: 55, memberId: 7, title: '연말 오사카', startDate: START, endDate: '2026-12-31', editVersion: 3, days,
  places: plan.map((keys) => keys.map((key, i) => ({ id: 100 + Object.keys(ROWS).indexOf(key), googlePlaceId: idOf(key), orderIndex: i + 1, stayMin: ROWS[key][3] }))),
});

/** Google이 주는 장소 정보. unknown에 있는 곳은 영업시간이 없다. */
export const osakaGoogle = (unknown = []) => (id) => {
  const [name, latitude, longitude, , periods] = ROWS[keyOf(id)];
  return { ok: true, status: 200, json: async () => ({ displayName: { text: name }, formattedAddress: name, location: { latitude, longitude },
    rating: 4.5, userRatingCount: 100, types: [], ...(!unknown.includes(keyOf(id)) && { regularOpeningHours: { periods } }) }) };
};
