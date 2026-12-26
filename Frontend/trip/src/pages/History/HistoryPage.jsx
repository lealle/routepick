// src/pages/History/History.jsx
import React from "react";
import HistoryComponent from "./HistoryComponent";
import '../../resources/css/HistoryPage.css';
import Header from "../../components/common/Header.jsx";
import Footer from "../../components/common/Footer.jsx"

const History = () => {
  return (
    <div className="history-page">
      <Header />
      <h1 className="history-title">
        내 여행
      </h1>

      <HistoryComponent />

      <Footer />   
    </div>
  );
};

export default History;