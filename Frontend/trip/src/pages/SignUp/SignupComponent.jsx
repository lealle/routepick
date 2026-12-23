import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../Login/AuthContext";
import '../../resources/css/SignupPage.css';


// 비밀번호 표시/숨김 아이콘 (Login.jsx에서 재사용)
const EyeIcon = (props) => (
  <svg {...props} xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>
);
const EyeOffIcon = (props) => (
  <svg {...props} xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7c.73 0 1.45-.08 2.14-.23"/><line x1="2" x2="22" y1="2" y2="22"/></svg>
);


const SignupComponent = () => {

  const navigate = useNavigate();
  const { startSession } = useAuth();

  const [formData, setFormData] = useState({
    email: '',
    nickname: '',
    birthdate: '',
    gender: '',
    password: '',
    confirmPassword: '',
  });
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const sending = useRef(false); // 버튼이 다시 그려지기 전의 두 번째 누름도 막는다
  
  // 비밀번호 일치 여부와 8자 이상 여부를 동시에 관리
  const [passwordMatch, setPasswordMatch] = useState(true);
  const [isPasswordValid, setIsPasswordValid] = useState(true); // 8자 이상 유효성 상태

  const handleChange = (e) => {
    const { id, value } = e.target;
    setFormData(prev => ({ ...prev, [id]: value }));

    if (id === 'password') setIsPasswordValid(value.length >= 8);

    // 비밀번호 일치 검사 (현재 입력된 값과 다른 쪽 값 비교)
    if (id === 'password' || id === 'confirmPassword') {
      const p1 = id === 'password' ? value : formData.password;
      const p2 = id === 'confirmPassword' ? value : formData.confirmPassword;
      // 두 필드 모두 값이 있을 때만 일치 여부 확인, 아니면 true (오류 메시지 숨김)
      if (p1 && p2) {
        setPasswordMatch(p1 === p2);
      } else {
        setPasswordMatch(true);
      }
    }
  };

  const isFormValid = formData.password && formData.confirmPassword && passwordMatch && isPasswordValid;

  const handleSignup = async (e) => {
    e.preventDefault();

    if (!isFormValid) {
        console.error('오류: 입력 필드를 확인해 주세요 (비밀번호 불일치 또는 길이 부족).');
        return;
    }

    // 2. 백엔드(AuthenticationService)가 기대하는 데이터 구조로 변환
    const requestBody = {
        email: formData.email,
        password: formData.password,
        nickname: formData.nickname,
        gender: formData.gender, // 예: "MALE" or "FEMALE"
    };

    try {
        // 3. 백엔드로 요청 전송 (포트번호 8080 가정)
        const response = await fetch('/sts/api/v1/auth/register', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(requestBody),
        });

        if (response.ok) {
            try {
                if (startSession(await response.json())) {
                    navigate('/', { replace: true, state: { welcome: formData.nickname } });
                    return;
                }
            } catch {
                // 가입은 성공했지만 응답을 읽거나 세션을 저장하지 못한 경우
            }
            alert("가입은 완료됐어요. 자동 로그인에 실패해 직접 로그인해주세요.");
            navigate('/login', { replace: true });
        } else {
            // 서버에서 에러 응답이 온 경우
            const errorData = await response.json(); // 백엔드 에러 메시지 확인
            alert(`회원가입 실패: ${errorData.message || '알 수 없는 오류'}`);
        }
    } catch {
        alert("서버와 통신 중 오류가 발생했습니다.");
    }
  };

  // 응답을 기다리는 동안 다시 누르면 가입된 뒤에 중복 이메일 오류가 뜨므로 한 번만 보낸다.
  const submitOnce = async (e) => {
    e.preventDefault();
    if (sending.current) return;
    sending.current = true;
    setIsSending(true);
    try {
      await handleSignup(e);
    } finally {
      sending.current = false;
      setIsSending(false);
    }
  };

  return (
    
    <div className="center-style">

        {/* 회원가입 제목 섹션 */}
        <h2 className="signup-title">
          회원가입 <br />
        </h2>

        <form onSubmit={submitOnce} className="form-style">
          
          {/* 1. 이메일 */}
          <div className="input-group">
            <label htmlFor="email">이메일</label>
            <input
              id="email"
              type="email"
              className="login-input"
              value={formData.email}
              onChange={handleChange}
              placeholder="example@gmail.com"
              required
            />
          </div>
          
          
          {/* 3. 닉네임 */}
          <div className="input-group">
            <label htmlFor="nickname">닉네임</label>
            <input
              id="nickname"
              type="text"
              className="login-input"
              value={formData.nickname}
              onChange={handleChange}
              required
            />
          </div>

          {/* 4. 생년월일 */}
          <div className="input-group">
            <label htmlFor="birthdate">생년월일 </label>
            <input
              id="birthdate"
              type="date" // 캘린더 대신 date input 사용
              className="login-input"
              value={formData.birthdate}
              onChange={handleChange}
              required
            />
          </div>
          
          {/* 5. 성별 */}
          <div className="input-group">
            <label htmlFor="gender">성별</label>
            <select 
              id="gender" 
              className="login-input" 
              value={formData.gender} 
              onChange={handleChange} 
              required
            >
              <option value="" disabled>선택</option>
              <option value="M">남성</option>
              <option value="F">여성</option>
            </select>
          </div>
          
          {/* 6. 비밀번호 */}
          <div className="input-group">
            <label htmlFor="password">비밀번호</label>
            <div className="input-container">
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                // 비밀번호가 유효하지 않을 때만 input-error 클래스 적용
                className={`login-input ${!isPasswordValid ? 'input-error' : ''}`}
                value={formData.password}
                onChange={handleChange}
                required
              />
              <div 
                className="password-toggle" 
                onClick={() => setShowPassword(!showPassword)}
                role="button"
                aria-label={showPassword ? "비밀번호 숨기기" : "비밀번호 보기"}
              >
                {showPassword ? <EyeOffIcon size={20} /> : <EyeIcon size={20} />}
              </div>
            </div>
             {/* 8자 미만일 때 오류 메시지 표시 */}
            {!isPasswordValid && formData.password.length > 0 && (
                <p className="error-message">비밀번호는 8자 이상이어야 합니다.</p>
            )}
          </div>
          
          {/* 7. 비밀번호 확인 */}
          <div className="input-group">
            <label htmlFor="confirmPassword">비밀번호 확인 </label>
            <div className="input-container">
              <input
                id="confirmPassword"
                type={showConfirmPassword ? 'text' : 'password'}
                // 비밀번호 불일치 시 input-error 클래스 적용
                className={`login-input ${!passwordMatch && formData.confirmPassword.length > 0 ? 'input-error' : ''}`}
                value={formData.confirmPassword}
                onChange={handleChange}
                required
              />
              <div 
                className="password-toggle" 
                onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                role="button"
                aria-label={showConfirmPassword ? "비밀번호 숨기기" : "비밀번호 보기"}
              >
                {showConfirmPassword ? <EyeOffIcon size={20} /> : <EyeIcon size={20} />}
              </div>
            </div>
            {/* 비밀번호가 다르고, 확인 필드에 내용이 있을 때만 오류 메시지 표시 */}
            {!passwordMatch && formData.confirmPassword.length > 0 && (
                <p className="error-message">비밀번호가 일치하지 않습니다.</p>
            )}
          </div>
          

          {/* 회원가입 버튼 */}
          <button 
            type="submit" 
            className="login-button" 
            disabled={!passwordMatch || isSending}
            style={{ 
              backgroundColor: passwordMatch && !isSending ? '#ff8c00' : '#cccccc',
              cursor: passwordMatch && !isSending ? 'pointer' : 'not-allowed'
            }}
          >
            {isSending ? '가입하는 중...' : '회원가입하기'}
          </button>
        </form>
      </div>
  
  );
};

export default SignupComponent;
