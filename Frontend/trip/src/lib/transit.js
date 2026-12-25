// 서버를 거쳐 두 곳 사이의 전철 시간을 묻는다. 서버에 연락처가 없으면 꺼져 있다. api는 로그인 토큰을 붙이는 axios다.
import { authMessage } from './authSession.js';
import { durationText, MAX_MINUTES } from './dayTime.js';

const statuses = new WeakMap(); // api마다 켜져 있는지 물은 결과. 실패하면 다음에 다시 묻는다

/** 조회 단추를 보일지. 알 수 없으면 false. */
export function isTransitOn(api) {
  if (!statuses.has(api)) {
    statuses.set(api, api.get('/sts/api/transit').then(({ data }) => data?.enabled === true, () => { statuses.delete(api); return false; }));
  }
  return statuses.get(api);
}

/** 조회 결과 { min, transfers, lines } 또는 이유를 적은 { message }. 예외를 던지지 않는다. */
export async function findTransit(api, from, to, departAt) {
  const spot = ({ lat, lng }) => ({ lat, lng });
  try {
    const { data } = await api.post('/sts/api/transit/leg', { from: spot(from), to: spot(to), departAt });
    if (data?.status === 'found' && Number.isInteger(data.min) && data.min >= 0 && data.min <= MAX_MINUTES) {
      return { min: data.min, transfers: data.transfers ?? 0, lines: data.lines ?? [] };
    }
    if (data?.status === 'none') return { message: '이 구간의 전철을 찾지 못했어요. 지도에서 보고 직접 적어 주세요.' };
    if (data?.status === 'off') return { message: '지금은 시간을 조회할 수 없어요. 직접 적어 주세요.' };
  } catch (error) {
    const wait = Number(error?.response?.headers?.['retry-after']);
    if (error?.response?.status === 429 && wait > 0) {
      return { message: `조회를 너무 많이 했어요. ${durationText(Math.ceil(wait / 60))} 뒤에 다시 조회해 주세요.` };
    }
    if (authMessage(error)) return { message: authMessage(error) };
  }
  return { message: '시간을 조회하지 못했어요. 잠시 뒤 다시 조회하거나 직접 적어 주세요.' };
}
