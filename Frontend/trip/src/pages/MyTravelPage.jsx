import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Header from '../components/common/Header';
import Footer from '../components/common/Footer';
import '../resources/css/MyTravelPage.css';
import { useAuth } from './Login/AuthContext';
import api from './Login/axiosConfig';
import { authMessage } from '../lib/authSession.js';
import { notify } from '../lib/notify.js';

const EMPTY = { currentPassword: '', newPassword: '', confirmationPassword: '' };
const FIELDS = [
  ['currentPassword', '현재 비밀번호', 'current-password'],
  ['newPassword', '새 비밀번호 (8자 이상)', 'new-password'],
  ['confirmationPassword', '새 비밀번호 확인', 'new-password'],
];

/** 서버(ChangePasswordRequest)와 같은 규칙으로 보내기 전에 확인합니다. 문제가 없으면 null. */
function passwordProblem({ newPassword, confirmationPassword }) {
  if (newPassword.length < 8) return '새 비밀번호는 8자 이상이어야 합니다.';
  if (new TextEncoder().encode(newPassword).length > 72) return '새 비밀번호가 너무 깁니다. 영문은 72자, 한글은 24자까지 쓸 수 있습니다.';
  if (newPassword !== confirmationPassword) return '새 비밀번호와 확인이 서로 다릅니다.';
  return null;
}

function passwordError(error) {
  if (error.response?.data?.message === 'Wrong password') return '현재 비밀번호가 틀렸습니다.';
  return authMessage(error) ?? (error.response
    ? '비밀번호를 바꾸지 못했습니다. 잠시 뒤 다시 시도해주세요.'
    : '서버의 답을 받지 못했습니다. 비밀번호가 이미 바뀌었을 수도 있으니, 새 비밀번호로 로그인되는지 확인해주세요.');
}

function MyTravelPage() {
  const { login, logout } = useAuth();
  const [me, setMe] = useState(null);
  const [routeCount, setRouteCount] = useState(0);
  const [loadError, setLoadError] = useState(null);
  const [panel, setPanel] = useState(null); // 펼친 메뉴: 'password' | 'leave' | null
  const [passwords, setPasswords] = useState(EMPTY);
  const [agreed, setAgreed] = useState(false);
  const [leavePassword, setLeavePassword] = useState('');
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null); // { text, needLogin }
  const [isSending, setIsSending] = useState(false);
  const sending = useRef(false); // 버튼이 다시 그려지기 전의 두 번째 누름도 막는다

  const load = async () => {
    setLoadError(null);
    try {
      const [info, routes] = await Promise.all([api.get('/sts/api/user/me'), api.get('/sts/api/user/routes')]);
      setMe(info.data);
      setRouteCount(routes.data.length);
    } catch (reason) {
      setLoadError(authMessage(reason) ?? '내 정보를 불러오지 못했습니다. 잠시 뒤 다시 시도해주세요.');
    }
  };
  useEffect(() => { load(); }, []);

  const toggle = (name) => {
    setPanel(panel === name ? null : name);
    setPasswords(EMPTY);
    setAgreed(false);
    setLeavePassword('');
    setError(null);
    setNotice(null);
  };

  const sendOnce = async (send) => {
    if (sending.current) return;
    sending.current = true;
    setIsSending(true);
    setError(null);
    try {
      await send();
    } finally {
      sending.current = false;
      setIsSending(false);
    }
  };

  const changePassword = (event) => {
    event.preventDefault();
    const problem = passwordProblem(passwords);
    if (problem) {
      setError(problem);
      return;
    }
    sendOnce(async () => {
      try {
        await api.post('/sts/api/user/change-password', passwords);
      } catch (reason) {
        setError(passwordError(reason));
        return;
      }
      // 서버는 비밀번호를 바꾸면 이 기기를 포함한 모든 로그인을 끝낸다.
      const signedIn = await login(me.email, passwords.newPassword);
      setPanel(null);
      setPasswords(EMPTY);
      setNotice(signedIn
        ? { text: '비밀번호를 바꿨습니다. 다른 기기에서는 다시 로그인해야 합니다.' }
        : { text: '비밀번호는 바뀌었습니다. 새 비밀번호로 다시 로그인해주세요.', needLogin: true });
    });
  };

  const leave = (event) => {
    event.preventDefault();
    sendOnce(requestLeave);
  };

  const requestLeave = async () => {
    let until;
    try {
      const { data } = await api.post('/sts/api/user/delete', { password: leavePassword });
      const [, month, day] = data.restorableUntil.split('-').map(Number);
      until = `${month}월 ${day}일`;
    } catch (reason) {
      setError(reason.response?.data?.code === 'WRONG_PASSWORD' ? '비밀번호가 틀렸습니다.' : authMessage(reason) ?? '탈퇴하지 못했습니다. 잠시 뒤 다시 시도해주세요.');
      return;
    }
    notify(`탈퇴했습니다. ${until}까지 로그인하면 계정을 복구할 수 있습니다.`, 'success', { carry: true });
    await logout();
  };

  return (
    <>
      <Header />
      <div className="main-content-wrapper mytravel-page">
        <div className="page-centered-container" style={{ padding: '20px 0' }}>
          <div className="mytravel-content-area">
            <h1 className="rp-page-title">마이페이지</h1>
            <div className="profile-section">
              {me && (
                <>
                  <span className="rp-avatar" aria-hidden="true">{Array.from(me.nickname || "R")[0]}</span>
                  <p className="nickname">{me.nickname}</p>
                  <p className="profile-email">{me.email}</p>
                  <p className="profile-routes">
                    저장한 일정 <strong>{routeCount}개</strong> · <Link to="/history">내 여행 보기</Link>
                  </p>
                </>
              )}
              {loadError && (
                <div role="alert">
                  <p>{loadError}</p>
                  <button type="button" onClick={load}>다시 시도</button>
                </div>
              )}
              {!me && !loadError && <p role="status">내 정보를 불러오는 중입니다...</p>}
            </div>

            <div className="account-section">
              <h2 className="section-title">계정 관리</h2>
              {notice && (
                <p className="account-notice" role="status">
                  {notice.text} {notice.needLogin && <Link to="/login?next=%2Fmytravel">로그인하기</Link>}
                </p>
              )}
              <ul className="account-list">
                <li><button type="button" onClick={() => logout()}>로그아웃</button></li>
                {me && (
                  <li>
                    <button type="button" aria-expanded={panel === 'password'} disabled={isSending} onClick={() => toggle('password')}>비밀번호 변경</button>
                    {panel === 'password' && (
                      <form className="account-panel" onSubmit={changePassword}>
                        {FIELDS.map(([id, label, autoComplete]) => (
                          <label key={id} htmlFor={id}>
                            {label}
                            <input id={id} type="password" autoComplete={autoComplete} required value={passwords[id]}
                              onChange={(e) => setPasswords((prev) => ({ ...prev, [id]: e.target.value }))} />
                          </label>
                        ))}
                        {error && <p className="account-error" role="alert">{error}</p>}
                        <button type="submit" disabled={isSending}>{isSending ? '바꾸는 중...' : '바꾸기'}</button>
                      </form>
                    )}
                  </li>
                )}
                {me && (
                  <li>
                    <button type="button" aria-expanded={panel === 'leave'} disabled={isSending} onClick={() => toggle('leave')}>회원 탈퇴</button>
                    {panel === 'leave' && (
                      <form className="account-panel" onSubmit={leave}>
                        <p>
                          탈퇴하면 일정과 리뷰가 바로 숨겨지고, 공유한 링크도 열리지 않습니다.
                          3일 안에 로그인하면 복구할 수 있습니다.
                          3일이 지나면 계정, 일정, 리뷰, 좋아요를 모두 지우며 되돌릴 수 없습니다.
                        </p>
                        <label htmlFor="leavePassword">
                          비밀번호 확인
                          <input id="leavePassword" type="password" autoComplete="current-password" required value={leavePassword}
                            onChange={(e) => setLeavePassword(e.target.value)} />
                        </label>
                        <label>
                          <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} /> 위 내용을 확인했습니다.
                        </label>
                        {error && <p className="account-error" role="alert">{error}</p>}
                        <button type="submit" className="danger" disabled={!agreed || !leavePassword || isSending}>탈퇴하기</button>
                      </form>
                    )}
                  </li>
                )}
              </ul>
            </div>
          </div>
        </div>
        <Footer />
      </div>
    </>
  );
}

export default MyTravelPage;
