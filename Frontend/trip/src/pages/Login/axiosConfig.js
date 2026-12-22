import axios from 'axios';
import { attachAuthInterceptor } from './authInterceptor';

// 1. baseURL 제거 (빈 껍데기만 생성)
const api = axios.create({
  headers: {
    'Content-Type': 'application/json',
  },
  withCredentials: true,
});

// [요청 인터셉터] - 토큰 넣기 (그대로 유지)
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('access_token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// [응답 인터셉터] 401 → 토큰 갱신 1회 후 재시도, 갱신 실패 → 로그인 화면, 403 → 재시도 없음 (authInterceptor.js)
attachAuthInterceptor(api);

export default api;