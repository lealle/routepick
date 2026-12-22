import axios from 'axios';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { authAdapter } from '../../lib/authSession';
import { attachAuthInterceptor, LOGIN_PATH, protectDraft } from './authInterceptor';

/** localStorage 대신 쓰는 메모리 저장소(테스트 환경 node 에는 localStorage 가 없다). */
function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    dump: () => Object.fromEntries(map),
  };
}

const REFRESH_URL = '/sts/api/v1/auth/refresh-token';

// 실제 axios 인스턴스에 화면이 쓰는 어댑터와 인터셉터를 붙인다. 서버 응답과 갱신 요청(fetch)만 가짜다.
describe('attachAuthInterceptor', () => {
  let storage;
  let respond;
  let sent;
  let refresh;
  let onAuthFailure;
  let onForbidden;
  let api;
  const originalAdapter = axios.defaults.adapter;

  const setStorage = (initial) => {
    storage = memoryStorage(initial);
    vi.stubGlobal('localStorage', storage);
  };

  beforeEach(() => {
    setStorage({ access_token: 'old-access', refresh_token: 'r1', user: '{"memberId":1}' });
    sent = [];
    respond = (token) => (token === 'new-access' ? 200 : 401);
    axios.defaults.adapter = async (config) => {
      const authorization = config.headers.Authorization;
      sent.push(authorization);
      const status = respond(authorization?.replace('Bearer ', ''));
      if (!status) throw new axios.AxiosError('Network Error', 'ERR_NETWORK', config);
      const response = { status, data: '', headers: {}, config };
      if (status < 400) return response;
      throw new axios.AxiosError(`HTTP ${status}`, 'ERR_BAD_REQUEST', config, null, response);
    };
    refresh = vi.fn(async () => Response.json({ access_token: 'new-access', refresh_token: 'r2' }));
    vi.stubGlobal('fetch', refresh);
    onAuthFailure = vi.fn();
    onForbidden = vi.fn();
    api = attachAuthInterceptor(axios.create({ adapter: authAdapter(axios) }), { navigate: onAuthFailure, onForbidden });
  });

  afterEach(() => {
    axios.defaults.adapter = originalAdapter;
    vi.unstubAllGlobals();
  });

  it('401 이면 토큰을 한 번 갱신하고 원래 요청을 새 토큰으로 재시도한다', async () => {
    const res = await api.get('/sts/api/route/1');

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refresh.mock.calls[0][0]).toBe(REFRESH_URL);
    expect(refresh.mock.calls[0][1].headers.Authorization).toBe('Bearer r1');
    expect(sent).toEqual(['Bearer old-access', 'Bearer new-access']);
    expect(res.status).toBe(200);
    expect(storage.getItem('access_token')).toBe('new-access');
    expect(storage.getItem('refresh_token')).toBe('r2');
    expect(onAuthFailure).not.toHaveBeenCalled();
  });

  it('_skipLoginRedirect 요청은 갱신하지 못해도 로그인 화면으로 보내지 않고 원래 401 을 넘긴다', async () => {
    for (const saved of [{}, { access_token: 'old', refresh_token: 'dead' }]) {
      setStorage(saved);
      sent = [];
      refresh.mockResolvedValue(new Response(''));

      await expect(api.get('/x', { _skipLoginRedirect: true })).rejects.toMatchObject({ response: { status: 401 } });

      expect(onAuthFailure).not.toHaveBeenCalled();
      expect(sent).toHaveLength(1);
      expect(storage.dump()).toEqual({});
    }
  });

  it('_skipLoginRedirect 요청도 갱신할 수 있으면 한 번 재시도한다', async () => {
    await api.get('/x', { _skipLoginRedirect: true });

    expect(sent).toHaveLength(2);
    expect(storage.getItem('access_token')).toBe('new-access');
  });

  it('갱신이 실패하면 토큰을 지우고 로그인 화면으로 보낸다', async () => {
    refresh.mockResolvedValueOnce(new Response(null, { status: 400 }));

    await expect(api.get('/x')).rejects.toMatchObject({ code: 'AUTH_REQUIRED' });

    expect(sent).toHaveLength(1);
    expect(onAuthFailure).toHaveBeenCalledTimes(1);
    expect(onAuthFailure).toHaveBeenCalledWith(LOGIN_PATH);
    expect(storage.dump()).toEqual({});
  });

  it('리프레시 토큰이 없으면 갱신 요청 없이 로그인 화면으로 보낸다', async () => {
    storage.removeItem('refresh_token');

    await expect(api.get('/x')).rejects.toThrow();

    expect(refresh).not.toHaveBeenCalled();
    expect(onAuthFailure).toHaveBeenCalledTimes(1);
    expect(storage.dump()).toEqual({});
  });

  it('갱신 응답에 access_token 이 없으면 실패로 본다(서버가 빈 본문 200 을 줄 수 있음)', async () => {
    refresh.mockResolvedValueOnce(Response.json({}));

    await expect(api.get('/x')).rejects.toThrow();

    expect(sent).toHaveLength(1);
    expect(onAuthFailure).toHaveBeenCalledTimes(1);
  });

  it('403 은 갱신·재시도 없이 권한 없음으로 처리하고 에러를 그대로 넘긴다', async () => {
    respond = () => 403;

    const err = await api.get('/x').catch((e) => e);

    expect(err.response.status).toBe(403);
    expect(refresh).not.toHaveBeenCalled();
    expect(sent).toHaveLength(1);
    expect(onAuthFailure).not.toHaveBeenCalled();
    expect(onForbidden).toHaveBeenCalledWith(err);
    expect(storage.getItem('access_token')).toBe('old-access');
  });

  it('재시도한 요청이 또 401 이면 다시 갱신하지 않고 끝낸다(무한 루프 없음)', async () => {
    respond = () => 401;

    await expect(api.get('/x')).rejects.toThrow('HTTP 401');

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(sent).toHaveLength(2);
    expect(onAuthFailure).toHaveBeenCalledTimes(1);
    expect(storage.dump()).toEqual({});
  });

  it('로그인 요청 자체의 401 은 갱신하지 않는다', async () => {
    await expect(api.post('/sts/api/v1/auth/authenticate', {})).rejects.toMatchObject({ response: { status: 401 } });

    expect(refresh).not.toHaveBeenCalled();
    expect(onAuthFailure).not.toHaveBeenCalled();
    expect(storage.getItem('access_token')).toBe('old-access');
  });

  it('응답이 없는 네트워크 오류·500 은 건드리지 않는다', async () => {
    respond = () => 0;
    await expect(api.get('/x')).rejects.toThrow('Network Error');
    respond = () => 500;
    await expect(api.get('/x')).rejects.toThrow('HTTP 500');

    expect(refresh).not.toHaveBeenCalled();
    expect(onAuthFailure).not.toHaveBeenCalled();
    expect(onForbidden).not.toHaveBeenCalled();
  });

  it('로그인 화면 경로는 라우터에 있는 /login 이다', () => {
    expect(LOGIN_PATH).toBe('/login');
  });

  it('일정을 편집하는 동안에는 로그인 화면으로 보내지 않고, 편집을 마치면 다시 보낸다', async () => {
    refresh.mockImplementation(async () => new Response(null, { status: 400 }));
    const release = protectDraft();

    await expect(api.get('/x')).rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
    expect(onAuthFailure).not.toHaveBeenCalled();

    release();
    await expect(api.get('/x')).rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
    expect(onAuthFailure).toHaveBeenCalledTimes(1);
  });
});
