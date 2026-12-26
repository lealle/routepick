import '../../resources/css/IntroPage.css';

// 이미지 리소스
import './Intro.css';
import { useSyncExternalStore } from 'react';
import { phoneSize, watchSize } from '../../lib/phoneLayout';
import TodayTrip from '../../components/TodayTrip';
import Header from "../../components/common/Header.jsx";
import Footer from "../../components/common/Footer.jsx"
import IntroCommponent from './IntroCommponent.jsx';


function IntroPage() {

  const phone = useSyncExternalStore(watchSize, phoneSize, () => false);
  return (
    <div>   
      {phone && <TodayTrip phone />}
      <div id="intro-menu"><Header /></div>
      <IntroCommponent phone={phone} />
      <Footer />
    </div>   
  );
}

export default IntroPage;