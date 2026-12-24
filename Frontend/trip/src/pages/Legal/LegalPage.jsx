import Header from '../../components/common/Header';
import Footer from '../../components/common/Footer';
import { CONTACT_EMAIL, OPERATOR, POLICY_DATE } from '../../lib/operator.js';
import './LegalPage.css';

/** 이용약관과 개인정보 처리방침이 함께 쓰는 문서 화면. */
const LegalPage = ({ title, children }) => {
  return (
    <>
      <Header />
      <main className="legal-page">
        <h1>{title}</h1>
        <p className="legal-date">시행일: {POLICY_DATE}</p>
        {children}
        <h2>문의</h2>
        <p>{OPERATOR} · <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a></p>
      </main>
      <Footer />
    </>
  );
};

export default LegalPage;
