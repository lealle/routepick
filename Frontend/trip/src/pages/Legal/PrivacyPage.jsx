import LegalPage from './LegalPage';
import { OPERATOR } from '../../lib/operator.js';

const COLLECTED = [
  ['이메일, 비밀번호', '가입, 로그인, 탈퇴한 계정 복구', '탈퇴한 뒤 3일의 복구 기간이 끝날 때까지'],
  ['닉네임, 가입일', '회원 표시와 관리', '탈퇴한 뒤 3일의 복구 기간이 끝날 때까지'],
  ['일정, 리뷰, 좋아요', '저장한 내용을 다시 보여주고 공유', '직접 지우거나, 탈퇴한 뒤 3일의 복구 기간이 끝날 때까지'],
  ['AI 설문 답변(여행지, 날짜, 취향)', 'AI 일정 만들기', '약 7일. 만들어진 추천 결과는 약 10분'],
  ['로그인 기록(로그인 상태를 확인하는 값)', '로그인 유지와 계정 보호', '로그아웃하거나 기한이 지난 뒤 약 하루'],
];

const PrivacyPage = () => {
  return (
    <LegalPage title="개인정보 처리방침">
      <p>{OPERATOR}은 RoutePick을 운영하는 데 필요한 개인정보만 모으고, 필요가 없어지면 지웁니다.</p>

      <h2>1. 모으는 정보와 보관 기간</h2>
      <table>
        <thead><tr><th scope="col">정보</th><th scope="col">쓰는 곳</th><th scope="col">보관 기간</th></tr></thead>
        <tbody>
          {COLLECTED.map(([item, purpose, period]) => (
            <tr key={item}><td>{item}</td><td>{purpose}</td><td>{period}</td></tr>
          ))}
        </tbody>
      </table>
      <p>비밀번호는 원래 값을 알 수 없게 바꿔 저장합니다. 이 정보는 회원 서비스를 제공하는 데 필요하며, 주지 않으면 가입하거나 해당 기능을 쓸 수 없습니다. 광고에는 쓰지 않습니다.</p>

      <h2>2. 만 14세 미만</h2>
      <p>만 14세 미만의 가입을 받지 않습니다. 14세 미만이 가입한 것을 알게 되면 그 계정과 정보를 지웁니다.</p>

      <h2>3. Google로 가는 정보</h2>
      <p>지도, 장소 검색, 이동 경로에 Google 지도를 사용합니다. 이때 아래 정보가 인터넷으로 Google에 전달됩니다. 이메일, 닉네임, 비밀번호는 보내지 않습니다.</p>
      <ul>
        <li><strong>받는 곳:</strong> Google LLC(미국). Google이 서버를 둔 다른 나라에서도 처리될 수 있습니다. 문의는 <a href="https://support.google.com/policies/answer/9581826" target="_blank" rel="noopener noreferrer">Google 개인정보 문의</a>에서 합니다.</li>
        <li><strong>보내는 정보:</strong> 여행지, 검색어, 고른 장소와 경로의 위치. 지도를 볼 때는 IP 주소와 브라우저 정보도 함께 갑니다.</li>
        <li><strong>보내는 때와 이유:</strong> 지도를 보거나, 장소를 검색하거나, AI 일정을 만들거나, 저장한 일정을 열 때 장소와 경로를 보여주기 위해서입니다.</li>
        <li><strong>보관 기간:</strong> Google의 <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer">개인정보처리방침</a>을 따릅니다.</li>
        <li><strong>원하지 않으면:</strong> 지도와 일정 기능을 쓰지 않으면 됩니다. 그러면 장소 검색, AI 일정, 저장한 일정 보기를 쓸 수 없습니다.</li>
      </ul>
      <p>그 밖에는 법에 따른 요청이 있을 때를 빼고 다른 곳에 주지 않습니다.</p>

      <h2>4. 다른 사람에게 보이는 정보</h2>
      <p>일정을 공개하면 링크를 아는 사람이 일정의 제목, 날짜, 장소를 볼 수 있습니다. 공개한 일정에 쓴 리뷰도 다른 회원에게 보일 수 있습니다. 일정을 비공개로 바꾸면 다시 보이지 않습니다.</p>

      <h2>5. 브라우저에 저장하는 정보</h2>
      <p>로그인을 유지하는 값, 작성 중인 설문 답변, 저장하지 않은 일정을 브라우저 저장소에 둡니다. 저장하지 않은 일정은 14일이 지나면 쓰지 않고 지웁니다. 로그아웃하면 로그인 값과 저장하지 않은 일정이 지워지고, 브라우저 설정에서 직접 지울 수도 있습니다. Google 지도는 자체 쿠키를 쓸 수 있습니다.</p>

      <h2>6. 지우는 방법</h2>
      <ul>
        <li>마이페이지에서 탈퇴하면 3일 동안 숨겼다가 계정, 일정, 리뷰, 좋아요, 로그인 기록, AI 작업 기록을 모두 지웁니다. 3일 동안은 실수로 탈퇴한 계정을 복구할 수 있게 보관합니다.</li>
        <li>복구 기간을 기다리지 않고 바로 지우고 싶으면 문의처로 요청해 주세요.</li>
        <li>장애에 대비한 백업에 남은 정보는 백업한 날부터 30일 안에 지웁니다.</li>
        <li>파일은 복구할 수 없는 방법으로 삭제합니다.</li>
      </ul>

      <h2>7. 이용자의 권리</h2>
      <p>내 정보를 보거나, 고치거나, 지우거나, 사용을 멈추도록 언제든 요청할 수 있습니다. 문의처로 가입한 이메일과 함께 보내 주시면 본인인지 확인하고 10일 안에 답합니다.</p>

      <h2>8. 정보를 지키는 방법</h2>
      <p>비밀번호 암호화, 로그인 시도 횟수 제한, 운영자만 접근할 수 있는 데이터베이스로 정보를 지킵니다.</p>

      <h2>9. 책임자와 도움을 받을 곳</h2>
      <p>개인정보 보호 업무는 {OPERATOR}이 맡습니다. 개인정보 침해에 대한 상담은 아래 기관에서도 받을 수 있습니다.</p>
      <ul>
        <li>개인정보침해 신고센터: 국번 없이 118, <a href="https://privacy.kisa.or.kr" target="_blank" rel="noopener noreferrer">privacy.kisa.or.kr</a></li>
        <li>개인정보 분쟁조정위원회: 1833-6972, <a href="https://www.kopico.go.kr" target="_blank" rel="noopener noreferrer">www.kopico.go.kr</a></li>
      </ul>

      <p>이 방침을 바꿀 때는 7일 전에 화면에 알립니다.</p>
    </LegalPage>
  );
};

export default PrivacyPage;
