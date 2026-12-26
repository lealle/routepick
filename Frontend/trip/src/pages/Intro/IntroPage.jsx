import '../../resources/css/IntroPage.css';

// 이미지 리소스
import './Intro.css';
import { useSyncExternalStore } from 'react';
import { phoneSize, watchSize } from '../../lib/phoneLayout';
import { useLocation } from 'react-router-dom';
import Header from "../../components/common/Header.jsx";
import Footer from "../../components/common/Footer.jsx"
import IntroCommponent from './IntroCommponent.jsx';


function IntroPage() {

  const phone = useSyncExternalStore(watchSize, phoneSize, () => false);
  const { search } = useLocation();
  if (phone && new URLSearchParams(search).get('view') !== 'intro') return <IntroCommponent phone home />;
  return (
    <div>   
      <div id="intro-menu"><Header /></div>
      <IntroCommponent phone={phone} />
      <Footer />
    </div>   
  );
}

export default IntroPage;