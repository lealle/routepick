import axios from 'axios';
import { authAdapter } from '../../lib/authSession';
import { attachAuthInterceptor } from './authInterceptor';

// 1. baseURL 제거 (빈 껍데기만 생성)
const api = axios.create({
  headers: {
    'Content-Type': 'application/json',
  },
  withCredentials: true,
  adapter: authAdapter(axios), // 토큰 첨부와 만료 시 갱신
});

// 로그인이 끝나면 로그인 화면으로 보냅니다. 편집 중에는 보내지 않습니다 (authInterceptor.js)
attachAuthInterceptor(api);

export default api;