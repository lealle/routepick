// src/pages/Login/LoginPage.jsx
import React, { useRef, useState } from 'react';
import { useAuth } from './AuthContext.jsx';
import { useNavigate } from 'react-router-dom';
import { returnPath, withReturn } from '../../lib/loginReturn.js';

import Header from "../../components/common/Header.jsx";
import Footer from "../../components/common/Footer.jsx";
import LoginComponent from "./LoginComponent.jsx";

const LoginPage = () => {
  const { login } = useAuth();
  const navigate = useNavigate();
  const next = returnPath(window.location?.search); // 로그인하기 전에 보던 화면. 없으면 홈
  const [error, setError] = useState('');
  const [isSending, setIsSending] = useState(false);
  const sending = useRef(false); // 버튼이 다시 그려지기 전의 두 번째 누름도 막는다

  // LoginComponent가 호출하는 실제 로그인 함수
  const handleLogin = async (email, password) => {
    if (sending.current) return;
    sending.current = true;
    setIsSending(true);
    setError('');

    let rejected; // 서버가 거절한 상태 코드
    const success = await login(email, password, (status) => { rejected = status; });
    sending.current = false;
    setIsSending(false);

    if (success) {
      navigate(next, { replace: true }); // 뒤로 가기로 로그인 화면이 다시 나오지 않게 한다
    } else {
      setError(rejected === 429 ? "로그인을 여러 번 틀렸습니다. 1분 뒤에 다시 시도해주세요."
        : rejected ? "이메일 또는 비밀번호가 틀렸습니다."
        : "서버에 연결하지 못했거나 서버에 문제가 생겨 로그인하지 못했습니다. 잠시 뒤 다시 시도해주세요.");
    }
  };

  return (
    <>
      <Header />
      <LoginComponent onLogin={handleLogin} error={error} isSending={isSending} signupPath={withReturn('/signup', next)} />
      <Footer />
    </>
  );
};

export default LoginPage;
