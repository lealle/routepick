import React from 'react';
import RoutePick from '../../resources/img/RoutePick.png';
import '../../resources/css/Footer.css'; 

function Footer() {
    return(
        <footer className="footer-section">
            {/* 1. 로고 */}
            <img src={RoutePick} alt="RoutePick 로고" className="footer-logo"/> 
            
            {/* 2. 저작권. 개인정보 처리방침, 이용 약관, 문의처는 내용이 정해지면 링크와 함께 넣는다 */}
            <div className="footer-links" >
                Copyright 2025 tjoeun proj 3팀 - RoutePick
            </div>
        </footer>
    );
}

export default Footer;