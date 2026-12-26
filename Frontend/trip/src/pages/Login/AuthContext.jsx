import React, { createContext, useState, useContext, useEffect } from 'react';
import api from './axiosConfig';
import { countLogin, dropAllDrafts } from '../../lib/draft.js';

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [loading, setLoading] = useState(true);
  // [수정 1] user 상태 선언 및 초기화 (새로고침 시 LocalStorage에서 복구)
  const [user, setUser] = useState(() => {
    const savedUser = localStorage.getItem('user');
    if (savedUser) {
      try {
        return JSON.parse(savedUser);
      } catch (e) {
        return null;
      }
    }
    return null;
  });

  // 새로고침 시 로그인 유지 확인
  useEffect(() => {
    const token = localStorage.getItem('access_token');
    if (token) {
      setIsLoggedIn(true);
    }
    setLoading(false);
  }, []);

  // 새 탭에서 로그인하고 돌아오면 이 탭도 로그인한 상태가 된다.
  // 이미 로그인한 탭은 바꾸지 않는다. 다른 계정으로 바뀐 것은 저장할 때 assertSameAccount가 막는다.
  useEffect(() => {
    const adopt = ({ key, newValue }) => {
      if (key !== 'access_token' || !newValue) return;
      try {
        const saved = JSON.parse(localStorage.getItem('user'));
        if (saved?.memberId) setUser((current) => current ?? saved);
        setIsLoggedIn(true);
      } catch { /* 읽을 수 없는 정보는 쓰지 않는다 */ }
    };
    window.addEventListener('storage', adopt);
    return () => window.removeEventListener('storage', adopt);
  }, []);

  // 성공 여부를 돌려준다. onRejected는 서버가 이메일·비밀번호를 거절했거나(400, 401) 여러 번 틀려 잠시 막은(429) 때만 상태 코드와 서버의 답으로 부른다. 부르지 않은 실패는 서버나 연결 문제다.
  const login = (email, password, onRejected) => signIn('authenticate', email, password, onRejected);

  // 탈퇴한 지 3일이 지나지 않은 계정을 되살리고 로그인한다. 결과는 login과 같다.
  const restore = (email, password, onRejected) => signIn('restore', email, password, onRejected);

  const signIn = async (path, email, password, onRejected) => {
    try {
      const response = await api.post(`/sts/api/v1/auth/${path}`, { email, password });
      
      return startSession(response.data);
    } catch (error) {
      // Axios errors can contain the submitted credentials in config.data.
      // 서버는 틀린 이메일·비밀번호를 400으로 거절한다(GlobalExceptionHandler).
      const status = error.response?.status;
      if ([400, 401, 429].includes(status)) onRejected?.(status, error.response.data);
      return false;
    }
  };

  // 가입과 로그인은 같은 인증 응답을 받는다. 누락된 값으로 세션을 만들지 않는다.
  const startSession = (data) => {
    const { access_token, refresh_token, user_id } = data ?? {};
    if (typeof access_token !== 'string' || !access_token.trim() ||
        typeof refresh_token !== 'string' || !refresh_token.trim() ||
        !Number.isInteger(user_id) || user_id <= 0) return false;

    const userInfo = { memberId: user_id };
    countLogin(); // 로그인하기 전의 초안은 처음 로그인한 회원만 이어서 할 수 있다
    localStorage.setItem('user', JSON.stringify(userInfo));
    localStorage.setItem('refresh_token', refresh_token);
    localStorage.setItem('access_token', access_token);
    setUser(userInfo);
    setIsLoggedIn(true);
    return true;
  };

  const logout = async () => {
    const token = localStorage.getItem('access_token');
    // 서버의 로그인도 끝낸다. 답이 늦거나 실패해도 이 브라우저의 로그인은 기다리지 않고 지운다.
    const notified = token && fetch('/sts/api/v1/auth/logout', {
      method: 'POST', headers: { Authorization: `Bearer ${token}` }, keepalive: true, signal: AbortSignal.timeout(3000),
    }).catch(() => {});
    localStorage.removeItem('access_token');
    localStorage.removeItem('refresh_token');

    // [추가] 로그아웃 시 사용자 정보도 깨끗이 삭제
    localStorage.removeItem('user');
    dropAllDrafts();
    setUser(null);

    setIsLoggedIn(false);
    await notified; // 페이지를 옮기면 보내던 요청이 끊길 수 있다
    window.location.href = '/';
  };

  return (
    <AuthContext.Provider value={{ user, isLoggedIn, login, restore, startSession, logout, loading }}>
      {!loading && children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
