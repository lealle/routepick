import Header from '../../components/common/Header';
import "../../resources/css/SurveyPage.css";
import React, { useState } from 'react'; // useEffect는 안 써서 제거함
import 'rsuite/dist/rsuite.min.css';
import Footer from '../../components/common/Footer.jsx'
import survey1 from './../../resources/img/survey1.png';
import { Link } from 'react-router-dom';
import useSurveyGuard from './useSurveyGuard.jsx';
import { notify } from '../../lib/notify';

// AI 서버는 이 이름으로 장소를 검색한다("강릉 관광지"). 목록을 바꿀 때 서버는 고치지 않아도 된다.
const REGIONS = [
    ['국내 여행지', ['서울', '부산', '제주', '강릉', '속초', '경주', '여수', '전주', '대구']],
    ['해외 여행지', ['오사카', '도쿄', '후쿠오카', '삿포로', '타이베이', '다낭', '나트랑', '방콕', '싱가포르']],
];

function SurveyTwoPage() {

    // 🔥 [수정 포인트] 변수명을 selectedTags로 통일했습니다.
    // 기존: const [selectedRegions, setSelectedRegions] = useState([]);
    const [selectedTags, setSelectedTags] = useState([]);

    useSurveyGuard('survey_step_1_completed', '/survey/SurveyFirstPage');

    // ✅ [수정 완료] 지역 선택용 핸들러로 변경
    const handleNextClick = (e) => {
        // 지역이 하나도 선택되지 않았을 때 방어
        if (selectedTags.length === 0) {
            e.preventDefault(); // 이동 막기
            notify("여행할 지역을 최소 1곳 선택해주세요!", 'warning');
            return;
        }

        // 1. 지역 데이터 저장 (키값: survey_destination)
        console.log("📍 저장되는 지역 데이터:", selectedTags);
        localStorage.setItem('survey_destination', JSON.stringify(selectedTags));

        // 2. 가드 플래그 저장
        localStorage.setItem('survey_step_1_completed', 'true');
    };

    // 최대 선택 갯수
    const MAX_SELECTION = 2;

    const toggleTag = (tag) => {
        // 알림은 다른 컴포넌트를 다시 그리므로 상태 갱신 함수 안에서 부르지 않는다
        if (!selectedTags.includes(tag) && selectedTags.length >= MAX_SELECTION) {
            notify(`최대 ${MAX_SELECTION}개 까지만 선택 가능해요`, 'warning');
            return;
        }
        setSelectedTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
    };

    const renderTag = (label) => (
        <button
            key={label}
            type="button"
            aria-pressed={selectedTags.includes(label)}
            className={`survey4-tag ${selectedTags.includes(label) ? "active" : ""}`}
            onClick={() => toggleTag(label)}
        >
            {label}
        </button>
    );

    return (
        <div className="page-with-header">
            <Header />
            <section className='k2'>
                <div className='k1'>
                    <div>
                        <h3>
                            이번 여행, 어디로 떠나볼까요?
                        </h3>
                        <br />
                        <h4>
                            <b>여행을 떠나고 싶은 지역을</b> <br />
                            선택해주세요. (최대 {MAX_SELECTION}개)
                        </h4>
                    </div>
                    <div>
                        <img src={survey1} width={250} alt="설문 이미지" />
                    </div>
                </div>
                {REGIONS.map(([title, names]) => (
                    <div key={title} role="group" aria-label={title} className="survey-regions">
                        <h4>{title}</h4>
                        <div className="survey-grid">{names.map(renderTag)}</div>
                    </div>
                ))}

                <div className='survey-grid2'>
                    <Link to="/survey/SurveyFirstPage" className="back-button">
                        뒤로가기
                    </Link>
                    <Link
                        to="/survey/SurveyThreePage"
                        className="next-button2"
                        onClick={handleNextClick} // Link가 이동하기 전에 클릭 이벤트 처리
                    >
                        다음으로
                    </Link>
                </div>
            </section>
            <Footer />
        </div>
    )
}

export default SurveyTwoPage;