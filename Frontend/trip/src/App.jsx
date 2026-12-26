import { BrowserRouter } from "react-router-dom";
import * as MyLayout from "./lib/MyLayout.jsx";
import ScreenTop from './components/common/ScreenTop';
import TravelFrame from './components/common/TravelFrame';
import AppRouter from "./AppRouter.jsx";
import { AuthProvider } from "./pages/Login/AuthContext.jsx";
import Feedback from "./components/Feedback.jsx";
import AskDialog from "./components/AskDialog.jsx";

import "./App.css";
import "./resources/css/layout.css";

const App = () => (
  <>
    <BrowserRouter>
      <ScreenTop />
      <AuthProvider>
        <MyLayout.Layout>
          <TravelFrame><AppRouter /></TravelFrame>
        </MyLayout.Layout>
      </AuthProvider>
    </BrowserRouter>
    {/* 라우터 밖에 두어 화면을 옮겨도 알림이 남는다 */}
    <Feedback />
    <AskDialog />
  </>
);

export default App;
