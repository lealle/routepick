// src/components/PrivateRoute.jsx
import React from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from './AuthContext';
import { loginPath } from '../../lib/loginReturn.js';

const PrivateRoute = () => {
  const { isLoggedIn } = useAuth();
  const location = useLocation();
  
  // 로그인 안 했으면 로그인 페이지로 쫓아냄
  return isLoggedIn ? <Outlet /> : <Navigate to={loginPath(location)} replace />;
};

export default PrivateRoute;