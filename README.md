# RoutePick 🧭

> AI 기반 여행 일정 생성 & 지도 기반 경로 최적화 웹 서비스

여행지를 하나씩 검색하고 동선을 직접 짜는 번거로움을 줄이기 위해 만든 팀 프로젝트입니다. (2025.12 ~ 2026.01)
사용자가 여행 조건을 입력하면 AI가 일정을 만들고, 지도에서 이동 경로를 바로 확인할 수 있습니다.

이 저장소는 팀 저장소(Frontend·Backend 분리)에 있던 코드를 개인 포트폴리오용으로 옮겨 한곳에 모은 사본입니다.
옮긴 뒤의 보안·버그 수정과 검증 기록은 Pull Request로 남깁니다.

## 내 역할

- **팀장 / PM**: 일정·역할 분배, 프론트–백엔드–AI 서버 간 API 계약 조율
- **백엔드**: Spring Boot REST API, Spring Security + JWT 인증/인가, Hashids로 DB id 노출 방지
- **AI 서비스 연동**: Python AI 서버와 백엔드 간 REST 통신 설계
- **프론트엔드 일부**: React 화면 개발 참여

## 주요 기능

- 회원가입 / 로그인 (JWT)
- 여행지 검색 및 선택 (Google Places, SerpAPI)
- AI 기반 여행 일정 자동 생성 (Gemini)
- Google Maps 경로 시각화
- 여행 일정 저장·조회, 리뷰·좋아요

## 기술 스택

| 영역 | 사용 기술 |
| --- | --- |
| Backend | Java 17, Spring Boot 3, Spring Security, JWT, JPA, QueryDSL, Hashids |
| Frontend | React, Vite, JavaScript, Axios |
| AI 서버 | Python, FastAPI, Gemini API, OR-Tools(경로 최적화), scikit-learn |
| 외부 API | Google Maps / Places, SerpAPI |
| 인프라 (팀 배포 당시) | AWS S3, EC2, RDS, Route 53 |

## 저장소 구조

```
Backend/
  sts/SmartRoutePlanner/   Spring Boot API 서버 (Gradle)
  python/                  AI 일정 생성 서버 (FastAPI)
Frontend/
  trip/                    React + Vite 웹 클라이언트
```

## 로컬 실행

설정 파일(DB 접속 정보, JWT 키, 외부 API 키)은 저장소에 넣지 않았습니다. 각자 환경 변수나 로컬 설정 파일로 넣어 주세요.
필요한 키 목록(값 없음): `Backend/sts/SmartRoutePlanner/.env.example`, `Backend/python/.env.example`, `Frontend/trip/.env.example`.

```bash
# Backend
cd Backend/sts/SmartRoutePlanner
./gradlew bootRun

# AI 서버
cd Backend/python
pip install fastapi uvicorn python-dotenv google-generativeai googlemaps google-search-results geopy ortools scikit-learn numpy   # requirements 파일은 아직 없음
uvicorn main_api:app --reload

# Frontend
cd Frontend/trip
npm install
npm run dev
```

CORS 허용 출처는 `app.cors.allowed-origins`(쉼표 구분)로 바꿀 수 있고, 지정하지 않으면 `http://localhost:5173`, `http://localhost:3000`을 허용합니다.

## 더 보기

- 백엔드 상세: [Backend/README.md](Backend/README.md)
- 프론트엔드 상세: [Frontend/README.md](Frontend/README.md)
- 서비스(routepick.store)는 비용 문제로 현재 운영을 중단했습니다.
