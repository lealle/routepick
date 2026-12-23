import React from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../../pages/Login/AuthContext.jsx";
import { notify } from '../../lib/notify.js';
import { loginPath, withReturn } from '../../lib/loginReturn.js';
import RoutePick from "../../resources/img/RoutePick.png";
import "../../resources/css/Header.css";

function Header() {
  const { isLoggedIn, logout } = useAuth();  
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();           
    navigate("/");
  };

  const askLogin = () => {
    if (!isLoggedIn) notify("로그인한 뒤 볼 수 있어요. 로그인하면 마이페이지로 이동합니다.", 'warning');
  };

  return (
    <header className="main-header">
      <nav className="header-nav-left" style={{ display: 'flex', alignItems: 'center' }}>
        <Link to="/" style={{ marginRight: '30px' }}>
          <img src={RoutePick} alt="LOGO" className="header-logo"/>
        </Link>
        <Link to="/">소개</Link>
        <Link to="/history">나의 여행지
        </Link>
        <Link to="/ranking">랭킹</Link>
        <Link to={isLoggedIn ? "/mytravel" : withReturn("/login", "/mytravel")}
          onClick={askLogin}>마이페이지</Link>
      </nav>

      <nav className="header-nav-right">
        {isLoggedIn ? (
          <button onClick={handleLogout} className="logout-button">
            로그아웃
          </button>
        ) : (
          <Link to={loginPath(window.location)}>로그인하기</Link>
        )}
      </nav>
    </header>
  );
}

export default Header;
