import { Link, Routes, Route } from "react-router-dom";

// 페이지 컴포넌트
import SurveyPage from './pages/survey/SurveyFirstPage.jsx';
import SurveyPage2 from './pages/survey/SurveyTwoPage.jsx';
import SurveyPage3 from './pages/survey/SurveyThreePage.jsx';
import SurveyPage4 from './pages/survey/SurveyFourPage.jsx';
import HomePage from './pages/Intro/IntroPage.jsx';
import HistoryPage from './pages/History/HistoryPage.jsx';
import RankingPage from './pages/Ranking/RankingPage.jsx';
import MyTravelPage from './pages/MyTravelPage.jsx';
import LoginPage from './pages/Login/LoginPage.jsx';
import SignupPage from './pages/SignUp/SignupPage.jsx';
import TermsPage from './pages/Legal/TermsPage.jsx';
import PrivacyPage from './pages/Legal/PrivacyPage.jsx';
import MapPage from './map.jsx';
import MapDetailPage from './mapdetail.jsx';

function AppRouter() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/history" element={<HistoryPage />} />
      <Route path="/ranking" element={<RankingPage />} />
      <Route path="/mytravel" element={<MyTravelPage />} />
      <Route path="/map" element={<MapPage />} />
      <Route path="/map/:routeId" element={<MapPage />} />

      <Route path="/survey/SurveyFirstPage" element={<SurveyPage />} />
      <Route path="/survey/SurveyTwoPage" element={<SurveyPage2 />} />
      <Route path="/survey/SurveyThreePage" element={<SurveyPage3 />} />
      <Route path="/survey/SurveyFourPage" element={<SurveyPage4 />} />

      <Route path="/login" element={<LoginPage />} />
      <Route path="/signup" element={<SignupPage />} />
      <Route path="/terms" element={<TermsPage />} />
      <Route path="/privacy" element={<PrivacyPage />} />
      <Route path="/mapdetail/:id" element={<MapDetailPage />} />

      {/* 404 */}
      <Route path="*" element={<div className="not-found"><p>찾는 화면이 없습니다.</p><Link to="/">홈으로 가기</Link></div>} />
    </Routes>
  );
}

export default AppRouter;