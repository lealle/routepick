// src/pages/Login/LoginPage.jsx
import React, { useRef, useState } from 'react';
import { useAuth } from './AuthContext.jsx';
import { useNavigate } from 'react-router-dom';
import { notify } from '../../lib/notify.js';
import { returnPath, withReturn } from '../../lib/loginReturn.js';

import Header from "../../components/common/Header.jsx";
import Footer from "../../components/common/Footer.jsx";
import LoginComponent from "./LoginComponent.jsx";

const LoginPage = () => {
  const { login, restore } = useAuth();
  const navigate = useNavigate();
  const next = returnPath(window.location?.search); // 로그인하기 전에 보던 화면. 없으면 홈
  const [error, setError] = useState('');
  const [withdrawn, setWithdrawn] = useState(null); // 복구할 수 있는 탈퇴 계정: { email, password, message }
  const [isSending, setIsSending] = useState(false);
  const sending = useRef(false); // 버튼이 다시 그려지기 전의 두 번째 누름도 막는다

  const sendOnce = async (send, email, password) => {
    sending.current = true;
    setIsSending(true);
    setError('');
    let rejected; // 서버가 거절한 상태 코드
    let reason;
    const success = await send(email, password, (status, data) => { rejected = status; reason = data; });
    sending.current = false;
    setIsSending(false);
    return { success, rejected, reason };
  };

  const handleRestore = async () => {
    if (sending.current) return;
    const { success, rejected } = await sendOnce(restore, withdrawn.email, withdrawn.password);
    if (success) {
      notify('계정을 복구했습니다. 일정과 리뷰도 그대로 있습니다.', 'success');
      navigate(next, { replace: true });
    } else {
      setError(rejected === 429 ? '여러 번 시도해 잠시 막혔습니다. 1분 뒤에 다시 시도해주세요.'
        : '계정을 복구하지 못했습니다. 잠시 뒤 다시 시도해주세요.');
    }
  };

  // LoginComponent가 호출하는 실제 로그인 함수
  const handleLogin = async (email, password) => {
    if (sending.current) return;
    setWithdrawn(null);
    const { success, rejected, reason } = await sendOnce(login, email, password);

    if (success) {
      navigate(next, { replace: true }); // 뒤로 가기로 로그인 화면이 다시 나오지 않게 한다
    } else if (reason?.code === 'ACCOUNT_WITHDRAWN') {
      setWithdrawn({ email, password, message: reason.message });
    } else {
      setError(rejected === 429 ? "로그인을 여러 번 틀렸습니다. 1분 뒤에 다시 시도해주세요."
        : rejected ? "이메일 또는 비밀번호가 틀렸습니다."
        : "서버에 연결하지 못했거나 서버에 문제가 생겨 로그인하지 못했습니다. 잠시 뒤 다시 시도해주세요.");
    }
  };

  return (
    <>
      <Header />
      <LoginComponent onLogin={handleLogin} error={error} withdrawn={withdrawn?.message} onRestore={handleRestore} isSending={isSending} signupPath={withReturn('/signup', next)} />
      <Footer />
    </>
  );
};

export default LoginPage;
