// src/pages/Login/LoginComponent.jsx
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FaEye, FaEyeSlash } from 'react-icons/fa';
import '../../resources/css/Login.css';

import LoginImg from '../../resources/img/login.webp';

const LoginComponent = ({ onLogin, error, withdrawn, onRestore, isSending, signupPath = '/signup' }) => {
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const handleSubmit = (e) => {
    e.preventDefault();
    onLogin(email, password);  // AuthContext.login() 호출됨
  };

  return (
    <div className="login-container">
      {/* 이미지 영역 */}
      <div className="login-image-container">
        <img src={LoginImg} alt="여행 친구들과 함께하는 모습" className="login-image" />
      </div>

      {/* 문구 */}
      <p className="login-message">
        지금 떠나볼까?<br />
        <strong>맛있는 추억과 재미</strong>를 한 번에!
      </p>

      {/* 로그인 폼 */}
      <form onSubmit={handleSubmit} style={{ width: '80%' }}>
        <div className="input-group">
          <label htmlFor="email">이메일</label>
          <input
            id="email"
            type="email"
            className="login-input"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="example@gmail.com"
            required
          />
        </div>

        <div className="input-group">
          <label htmlFor="password">비밀번호</label>
          <div className="input-container">
            <input
              id="password"
              type={showPassword ? 'text' : 'password'}
              className="login-input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <button
              type="button"
              className="password-toggle"
              onClick={() => setShowPassword(!showPassword)}
              aria-label={showPassword ? '비밀번호 숨기기' : '비밀번호 보기'}
            >
              {showPassword ? <FaEyeSlash size={20} /> : <FaEye size={20} />}
            </button>
          </div>
        </div>

        {withdrawn && (
          <div className="login-withdrawn" role="alert">
            <p>{withdrawn}</p>
            <button type="button" disabled={isSending} onClick={onRestore}>계정 복구하기</button>
          </div>
        )}
        {error && <p className="error-message" role="alert">{error}</p>}

        <button type="submit" className="login-button" disabled={isSending}>
          {isSending ? '로그인하는 중...' : '로그인'}
        </button>
      </form>

      {/* 링크 */}
      <div className="link-group">
        <Link to={signupPath}>회원가입 하기</Link>
      </div>
    </div>
  );
};

export default LoginComponent;
