import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createAuthErrorHandler, LOGIN_PATH } from './authInterceptor';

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

function httpError(status, config = { url: '/sts/api/route/1', headers: {} }) {
  const err = new Error(`HTTP ${status}`);
  err.config = config;
  err.response = { status };
  return err;
}

describe('createAuthErrorHandler', () => {
  let storage;
  let retry;
  let refresh;
  let onAuthFailure;
  let onForbidden;
  let handle;

  beforeEach(() => {
    storage = memoryStorage({ access_token: 'old-access', refresh_token: 'r1', user: '{"memberId":1}' });
    retry = vi.fn(async (config) => ({ status: 200, config }));
    refresh = vi.fn(async () => ({ access_token: 'new-access', refresh_token: 'r2' }));
    onAuthFailure = vi.fn();
    onForbidden = vi.fn();
    handle = createAuthErrorHandler({ retry, refresh, onAuthFailure, onForbidden, storage });
  });

  it('401 이면 토큰을 한 번 갱신하고 원래 요청을 새 토큰으로 재시도한다', async () => {
    const res = await handle(httpError(401));

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledWith('r1');
    expect(retry).toHaveBeenCalledTimes(1);
    expect(retry.mock.calls[0][0].headers.Authorization).toBe('Bearer new-access');
    expect(res.status).toBe(200);
    expect(storage.getItem('access_token')).toBe('new-access');
    expect(storage.getItem('refresh_token')).toBe('r2');
    expect(onAuthFailure).not.toHaveBeenCalled();
  });

  it('_skipLoginRedirect 요청은 갱신하지 못해도 로그인 화면으로 보내지 않고 원래 401 을 넘긴다', async () => {
    for (const saved of [{}, { access_token: 'old', refresh_token: 'dead' }]) {
      storage = memoryStorage(saved);
      refresh = vi.fn(async () => '');
      handle = createAuthErrorHandler({ retry, refresh, onAuthFailure, storage });
      const error = httpError(401, { url: '/x', headers: {}, _skipLoginRedirect: true });

      await expect(handle(error)).rejects.toBe(error);

      expect(onAuthFailure).not.toHaveBeenCalled();
      expect(retry).not.toHaveBeenCalled();
      expect(storage.dump()).toEqual({});
    }
  });

  it('_skipLoginRedirect 요청도 갱신할 수 있으면 한 번 재시도한다', async () => {
    await handle(httpError(401, { url: '/x', headers: {}, _skipLoginRedirect: true }));

    expect(retry).toHaveBeenCalledTimes(1);
    expect(storage.getItem('access_token')).toBe('new-access');
  });

  it('갱신이 실패하면 토큰을 지우고 로그인 화면으로 보낸다', async () => {
    refresh.mockRejectedValueOnce(new Error('refresh 400'));

    await expect(handle(httpError(401))).rejects.toThrow('refresh 400');

    expect(retry).not.toHaveBeenCalled();
    expect(onAuthFailure).toHaveBeenCalledTimes(1);
    expect(storage.dump()).toEqual({});
  });

  it('리프레시 토큰이 없으면 갱신 요청 없이 로그인 화면으로 보낸다', async () => {
    storage.removeItem('refresh_token');

    await expect(handle(httpError(401))).rejects.toThrow();

    expect(refresh).not.toHaveBeenCalled();
    expect(onAuthFailure).toHaveBeenCalledTimes(1);
  });

  it('갱신 응답에 access_token 이 없으면 실패로 본다(서버가 빈 본문 200 을 줄 수 있음)', async () => {
    refresh.mockResolvedValueOnce({});

    await expect(handle(httpError(401))).rejects.toThrow();

    expect(retry).not.toHaveBeenCalled();
    expect(onAuthFailure).toHaveBeenCalledTimes(1);
  });

  it('403 은 갱신·재시도 없이 권한 없음으로 처리하고 에러를 그대로 넘긴다', async () => {
    const err = httpError(403);

    await expect(handle(err)).rejects.toBe(err);

    expect(refresh).not.toHaveBeenCalled();
    expect(retry).not.toHaveBeenCalled();
    expect(onAuthFailure).not.toHaveBeenCalled();
    expect(onForbidden).toHaveBeenCalledWith(err);
    expect(storage.getItem('access_token')).toBe('old-access');
  });

  it('재시도한 요청이 또 401 이면 다시 갱신하지 않고 끝낸다(무한 루프 없음)', async () => {
    // 실제 axios 처럼 재시도 요청도 같은 인터셉터를 거치게 만든다.
    retry.mockImplementation(async (config) => handle(httpError(401, config)));

    await expect(handle(httpError(401))).rejects.toThrow('HTTP 401');

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(retry).toHaveBeenCalledTimes(1);
    expect(onAuthFailure).toHaveBeenCalledTimes(1);
  });

  it('로그인 요청 자체의 401 은 갱신하지 않는다', async () => {
    const err = httpError(401, { url: '/sts/api/v1/auth/authenticate', headers: {} });

    await expect(handle(err)).rejects.toBe(err);

    expect(refresh).not.toHaveBeenCalled();
    expect(onAuthFailure).not.toHaveBeenCalled();
  });

  it('응답이 없는 네트워크 오류·500 은 건드리지 않는다', async () => {
    const network = new Error('Network Error');
    network.config = { url: '/x', headers: {} };
    await expect(handle(network)).rejects.toBe(network);
    const server = httpError(500);
    await expect(handle(server)).rejects.toBe(server);

    expect(refresh).not.toHaveBeenCalled();
    expect(onAuthFailure).not.toHaveBeenCalled();
    expect(onForbidden).not.toHaveBeenCalled();
  });

  it('로그인 화면 경로는 라우터에 있는 /login 이다', () => {
    expect(LOGIN_PATH).toBe('/login');
  });
});
