// src/pages/Login/LoginPage.jsx
import React, { useRef, useState } from 'react';
import { useAuth } from './AuthContext.jsx';
import { useNavigate } from 'react-router-dom';

import Header from "../../components/common/Header.jsx";
import Footer from "../../components/common/Footer.jsx";
import LoginComponent from "./LoginComponent.jsx";

const LoginPage = () => {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [isSending, setIsSending] = useState(false);
  const sending = useRef(false); // 버튼이 다시 그려지기 전의 두 번째 누름도 막는다

  // LoginComponent가 호출하는 실제 로그인 함수
  const handleLogin = async (email, password) => {
    if (sending.current) return;
    sending.current = true;
    setIsSending(true);
    setError('');

    let rejected = false;
    const success = await login(email, password, () => { rejected = true; });
    sending.current = false;
    setIsSending(false);

    if (success) {
      navigate('/'); // 로그인 성공 시 메인으로 이동
    } else {
      setError(rejected
        ? "이메일 또는 비밀번호가 틀렸습니다."
        : "서버에 연결하지 못했거나 서버에 문제가 생겨 로그인하지 못했습니다. 잠시 뒤 다시 시도해주세요.");
    }
  };

  return (
    <>
      <Header />
      <LoginComponent onLogin={handleLogin} error={error} isSending={isSending} />
      <Footer />
    </>
  );
};

export default LoginPage;
