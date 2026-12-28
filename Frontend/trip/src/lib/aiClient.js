// AI 요청은 FastAPI(/py)를 직접 부르지 않고 Spring(/sts/api/ai)을 거칩니다.
// - POST /api/ai/generations      : 일정 생성 작업 등록(202) → GET /api/ai/generations/{jobId} 폴링, DONE이면 result
// - POST /api/ai/optimize, /nearby, /stay : 동기 호출, 응답 본문을 그대로 돌려줌
// 브라우저 의존(localStorage, fetch, setTimeout)은 주입 가능하게 두어 node --test로 검증합니다.
// 요청·응답 본문은 로그로 남기지 않습니다.
// 401이면 토큰을 한 번 갱신해 같은 요청을 다시 보냅니다. 편집 중인 일정을 잃지 않도록 화면은 옮기지 않습니다.

import { AuthError, authMessage, withAuth } from './authSession.js';

const BASE = '/sts/api/ai';

export class AiRequestError extends Error {
  constructor(message, { status, code } = {}) {
    super(message);
    this.name = 'AiRequestError';
    this.status = status;
    this.code = code;
  }
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const ACTIVE = new Set(['PENDING', 'RUNNING']);

export function createAiClient({
  fetchImpl = (...args) => globalThis.fetch(...args),
  getToken,
  refreshToken = async () => false,
  sleep = defaultSleep,
  maxPolls = 120,
  minPollMs = 500,
  maxPollMs = 5000,
  defaultPollMs = 1500,
} = {}) {
  // 기본은 로그인 세션입니다. getToken을 넣으면 그 토큰을 쓰고, 401이면 refreshToken이 true일 때만 다시 보냅니다.
  const authorized = (send) => (getToken ? withAuth(send, {
    token: getToken(),
    renew: async (error) => {
      if (!await refreshToken()) throw error;
      return getToken();
    },
  }) : withAuth(send));

  const headers = (withBody, token) => {
    const h = {};
    if (withBody) h['Content-Type'] = 'application/json';
    if (token) h.Authorization = `Bearer ${token}`;
    return h;
  };

  const request = (method, path, body, signal) => authorized(async (token) => {
    const init = { method, headers: headers(body !== undefined, token) };
    if (signal) init.signal = signal;
    if (body !== undefined) init.body = JSON.stringify(body);
    const response = await fetchImpl(`${BASE}${path}`, init);
    let data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    if (!response.ok) {
      throw new AiRequestError(`AI 요청 실패 (${response.status})`, {
        status: response.status,
        code: data?.code,
      });
    }
    return data;
  });

  const clampPoll = (ms) => {
    const n = Number.isFinite(ms) ? ms : defaultPollMs;
    return Math.min(maxPollMs, Math.max(minPollMs, n));
  };

  const settle = (job) => {
    if (job?.status === 'DONE') return { done: true, result: job.result ?? null };
    if (job?.status === 'FAILED') {
      throw new AiRequestError('AI 일정 생성 실패', { code: job.error?.code ?? 'AI_JOB_FAILED' });
    }
    if (!ACTIVE.has(job?.status) || !job?.jobId) {
      throw new AiRequestError('알 수 없는 작업 상태', { code: 'AI_JOB_INVALID' });
    }
    return { done: false };
  };

  const generate = async (generateRequest) => {
    let job = await request('POST', '/generations', generateRequest);
    let state = settle(job);
    const jobId = job.jobId;
    for (let i = 0; !state.done; i++) {
      if (i >= maxPolls) {
        throw new AiRequestError('AI 일정 생성 대기 시간 초과', { code: 'AI_POLL_TIMEOUT' });
      }
      await sleep(clampPoll(job.pollAfterMs));
      job = await request('GET', `/generations/${encodeURIComponent(jobId)}`);
      state = settle(job);
    }
    return state.result;
  };

  return {
    generate,
    optimize: (body) => request('POST', '/optimize', body),
    nearby: (body) => request('POST', '/nearby', body),
    stay: (body, signal) => request('POST', '/stay', body, signal),
  };
}

/** 화면 안내 문구. 로그인이 필요한 실패는 따로 알려 줍니다. */
export function aiErrorMessage(error, fallback) {
  return error instanceof AuthError || error?.status === 401 ? authMessage(error) : fallback;
}

// 실행 중이면 같은 Promise를 돌려줘 중복 제출을 막습니다(빠른 더블클릭 등).
export function createSingleFlight(fn) {
  let inFlight = null;
  const run = (...args) => {
    if (inFlight) return inFlight;
    let started;
    try {
      started = Promise.resolve(fn(...args));
    } catch (error) {
      started = Promise.reject(error);
    }
    inFlight = started.finally(() => { inFlight = null; });
    return inFlight;
  };
  run.isRunning = () => inFlight !== null;
  return run;
}

// FastAPI 응답의 optimized_places([[day1], [day2], ...])를 { day1: [...], ... }로 바꿉니다.
export function itineraryFromResult(result, days) {
  const places = result?.optimized_places;
  const itinerary = {};
  for (let i = 0; i < days; i++) {
    const day = places?.[i];
    itinerary[`day${i + 1}`] = Array.isArray(day) ? day : [];
  }
  return itinerary;
}

// 지도 진입 시 초기 일정. SurveyFourPage가 넘긴 aiResult가 있으면 그대로 쓰고 요청하지 않습니다.
// aiResult 없이 generateRequest만 있을 때만 한 번 생성합니다. 둘 다 없으면 null.
export async function resolveInitialCourse({ aiResult, generateRequest, client }) {
  if (!generateRequest) return null;
  const result = aiResult ?? (await client.generate(generateRequest));
  return itineraryFromResult(result, generateRequest.days);
}

export const aiClient = createAiClient();
