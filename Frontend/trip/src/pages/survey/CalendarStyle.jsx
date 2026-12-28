import Calendar from "react-calendar";
import styled from "styled-components";
import "react-calendar/dist/Calendar.css";


export const StyledCalendarWrapper = styled.div`
  width: 100%;
  max-width: 440px;
  margin: 12px auto;
  .react-calendar { width:100%; border:0; font:inherit; }
  .react-calendar__navigation { margin:0 0 4px; }
  .react-calendar__navigation button { font-size:17px; font-weight:700; color:#142744; border-radius:10px; }
  .react-calendar__navigation__label:disabled { background:white; }
  .react-calendar__navigation .react-calendar__navigation__arrow { color:#145bd5; font-size:26px; }
  .react-calendar__month-view__weekdays abbr { text-decoration:none; color:var(--rp-muted); font-size:13px; }
  .react-calendar__tile { position:relative; padding:0; height:44px; font-size:15px; color:#172743; }
  .rp-sunday { color:#bc4146; }
  .react-calendar__month-view__days__day--neighboringMonth { color:#758196; }
  .react-calendar__tile--now { background:white; font-weight:bold; color:#145bd5; text-decoration:none; }
  .react-calendar__tile--now::after {
    content:""; position:absolute; bottom:5px; left:calc(50% - 2px);
    width:4px; height:4px; border-radius:50%; background:currentColor; }
  .react-calendar__tile:enabled:hover, .react-calendar__tile--range,
  .react-calendar__tile--hover { background:#eaf2ff; color:#1451b5; }
  .react-calendar__tile--rangeStart { border-radius:24px 0 0 24px; }
  .react-calendar__tile--rangeEnd { border-radius:0 24px 24px 0; }
  .react-calendar__tile--rangeBothEnds { border-radius:24px; }
  .react-calendar__tile:is(.react-calendar__tile--rangeStart,.react-calendar__tile--rangeEnd):enabled {
    color:white; background:#145bd5; font-weight:bold; text-decoration:none;
  }
  button:focus-visible { outline:2px solid #073878; outline-offset:-2px; }
`;

export const StyledCalendar = styled(Calendar)``;

export const StyledDot = styled.div`
  background-color: #FF4949;
  border-radius: 50%;
  width: 0.3rem;
  height: 0.3rem;
  position: absolute;
  top: 70%; /* 이 값을 조정하여 날짜 바로 아래에 위치시킵니다 */
  left: 50%;
  transform: translateX(-50%); /* 수평 중앙 정렬 유지 */
`;

