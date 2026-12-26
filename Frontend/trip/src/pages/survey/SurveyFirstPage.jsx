import Header from '../../components/common/Header';
import "../../resources/css/SurveyPage.css";
import {Link} from 'react-router-dom';
import survey from './../../resources/img/trip-coast.webp';
import Footer from '../../components/common/Footer';
import { useAuth } from '../Login/AuthContext';
import { loginPath } from '../../lib/loginReturn.js';

function SurveyFirstPage() {
    const { isLoggedIn } = useAuth();

    const handleNextClick = () => {
        localStorage.setItem('survey_step_1_completed', 'true');
    };

    return (
        <div className="page-with-header">
            <Header />
            <div className="survey-center">
                <img src={survey} alt="" />
                <h1>AI로 여행 짜기</h1>
                <h3>여행지와 날짜, 테마를 고르면<br />자동으로 맞춤형 코스를 만들어 드립니다.</h3>
                {!isLoggedIn && (
                    <p>
                        AI 일정을 만들고 저장하려면 로그인이 필요해요.{' '}
                        <Link to={loginPath(window.location)}>먼저 로그인하기</Link>
                    </p>
                )}
                <Link to="/survey/SurveyTwoPage" className="cta-button" onClick={handleNextClick}>
                    여행지 선택하기
                </Link>
            </div>
            <Footer />
        </div>
    );
}

export default SurveyFirstPage;
