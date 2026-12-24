import React from 'react';
import { Link } from 'react-router-dom';
import { CONTACT_EMAIL, OPERATOR } from '../../lib/operator.js';
import RoutePick from '../../resources/img/RoutePick.png';
import '../../resources/css/Footer.css'; 

function Footer() {
    return(
        <footer className="footer-section">
            {/* 1. 로고 */}
            <img src={RoutePick} alt="RoutePick 로고" className="footer-logo"/> 
            
            {/* 2. 약관, 처리방침, 문의처 */}
            <div className="footer-links" >
                <Link to="/terms">이용약관</Link>
                <Link to="/privacy"><strong>개인정보 처리방침</strong></Link>
                <a href={`mailto:${CONTACT_EMAIL}`}>문의 {CONTACT_EMAIL}</a>
                <span>© 2025 {OPERATOR}</span>
            </div>
        </footer>
    );
}

export default Footer;