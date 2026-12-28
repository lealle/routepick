# RoutePick 🧭

> AI 기반 여행 일정 생성 & 지도 기반 경로 최적화 웹 서비스

여행지를 하나씩 검색하고 동선을 직접 짜는 번거로움을 줄이기 위해 만든 팀 프로젝트입니다. (2025.12 ~ 2026.01)
사용자가 여행 조건을 입력하면 AI가 일정을 만들고, 지도에서 이동 경로를 바로 확인할 수 있습니다.

이 저장소는 팀 프로젝트가 끝난 뒤 Frontend·Backend 코드를 개인 저장소 한곳에 모아 고치고 검증해 온 코드의 공개본입니다.
커밋 메시지의 `lab-12` 같은 표시는 비공개 작업 저장소의 PR·이슈 번호입니다.

## 내 역할

- **팀장 / PM**: 일정·역할 분배, 프론트–백엔드–AI 서버 간 API 계약 조율
- **백엔드**: Spring Boot REST API, Spring Security + JWT 인증/인가, Hashids로 DB id 노출 방지
- **AI 서비스 연동**: Python AI 서버와 백엔드 간 REST 통신 설계
- **프론트엔드 일부**: React 화면 개발 참여

## 대표 사례

| 문제 | 결과 | 문서와 테스트 |
| --- | --- | --- |
| 일정 목록이 일정 수만큼 SQL을 더 실행 | 일정 10개 기준 31회에서 2회로 줄임. 1,000개에서도 2회(H2, 쿼리 횟수만 측정) | [R5 쿼리 수](docs/upgrade/R5-query-performance.md) · [`QueryCountTest`](Backend/sts/SmartRoutePlanner/src/test/java/com/example/project/perf/QueryCountTest.java) |
| 같은 조건의 AI 일정 요청 10개가 동시에 들어오면 작업도 10개 생김 | 작업 1개만 만들고 나머지는 그 작업을 함께 기다림 | [R3 AI 작업](docs/upgrade/R3-ai-generation-async.md) · [`AiGenerationJobServiceTest`](Backend/sts/SmartRoutePlanner/src/test/java/com/example/project/ai/AiGenerationJobServiceTest.java) |
| Google 장소 조회가 느리거나 실패하면 화면도 멈춤 | 시간 제한과 재시도, 캐시 추가 | [R1 외부 API](docs/upgrade/R1-external-api-resilience.md) · [R2 캐시](docs/upgrade/R2-place-cache.md) |

**부하 측정(2026-12-24):** 회원 299명 동시 사용에서 요청 4,437건 실패 0건, p95 11ms, 최대 42ms. CPU 2개, 메모리 1.5GB, H2 환경이고 Google 호출은 뺐습니다.
**아직 확인하지 않은 것:** 실제 Oracle에서의 부하, 실제 Google·Gemini를 포함한 부하.

## 주요 기능

- 회원가입 / 로그인 (JWT)
- 여행지 검색 및 선택 (Google Places)
- AI 기반 여행 일정 자동 생성 (Gemini)
- Google Maps 경로 시각화
- 여행 일정 저장·조회, 리뷰·좋아요

## 기술 스택

| 영역 | 사용 기술 |
| --- | --- |
| Backend | Java 17, Spring Boot 3, Spring Security, JWT, JPA, QueryDSL, Hashids |
| Frontend | React, Vite, JavaScript, Axios |
| AI 서버 | Python, FastAPI, Gemini API, OR-Tools(경로 최적화), scikit-learn |
| 외부 API | Google Maps / Places |
| 인프라 (팀 배포 당시) | AWS S3, EC2, RDS, Route 53 |

## 저장소 구조

```
Backend/
  sts/SmartRoutePlanner/   Spring Boot API 서버 (Gradle)
  python/                  AI 일정 생성 서버 (FastAPI)
Frontend/
  trip/                    React + Vite 웹 클라이언트
```

## Docker로 로컬 실행

Docker Desktop에서 Linux 컨테이너를 사용한다. 저장소 루트에서 다음 명령을 실행한 뒤 [예제 웹](http://127.0.0.1:5173/)을 연다. 외부 API 키 없이 가입, 로그인과 예제 일정을 확인할 수 있다.

```powershell
docker compose --env-file NUL up -d --build --wait --wait-timeout 180
docker compose --env-file NUL ps
```

잠시 중지할 때는 `docker compose --env-file NUL stop`, 다시 시작할 때는 `docker compose --env-file NUL start`를 실행한다. 계정과 DB에 저장한 일정은 프로젝트 전용 볼륨에 남는다. 볼륨을 삭제하지 않는다. 다시 시작해도 14일 동안은 로그인이 유지된다. 실제 API 모드, 테스트, 브랜치 운영은 [개발 안내](docs/LOCAL-PAIR.md)를 참고한다.

## 모듈별 직접 실행

처음이라면 [Docker 없이 켜기](docs/LOCAL-PAIR.md#docker-없이-켜기)를 따라 하세요. JDK 17, Node.js와 파일 H2만으로 가입과 직접 일정 만들기를 쓸 수 있고, 필요한 설정이 명령에 들어 있습니다.

설정 파일(DB 접속 정보, JWT 키, 외부 API 키)은 저장소에 넣지 않았습니다. 각자 환경 변수나 로컬 설정 파일로 넣어 주세요. **아래 명령은 설정을 넣은 뒤에만 동작합니다.**
필요한 키 목록(값 없음): `Backend/sts/SmartRoutePlanner/.env.example`, `Backend/python/.env.example`, `Frontend/trip/.env.example`.

Spring에는 다음 설정이 필요합니다. 로그인, 일정 주소, Google 설정은 코드에 기본값이 없어 하나라도 빠지면 서버가 켜지지 않습니다.

| 설정 | 환경 변수 |
| --- | --- |
| DB | `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME`, 필요하면 `SPRING_DATASOURCE_PASSWORD` |
| 로그인 서명 키(Base64, 원본 32바이트 이상) | `APPLICATION_SECURITY_JWT_SECRETKEY` |
| 로그인 유지 시간(밀리초) | `APPLICATION_SECURITY_JWT_EXPIRATION`, `APPLICATION_SECURITY_JWT_REFRESHTOKEN_EXPIRATION` |
| 일정 주소 변환. 화면의 `VITE_SALT`와 같은 값, 길이는 8 | `HASHIDS_SALT`, `HASHIDS_MINLENGTH` |
| Google 서버 키. 외부 호출을 쓰지 않으면 `offline` 같은 표시값 | `GOOGLE_MAPS_APIKEY`, `GOOGLE_PLACES_APIKEY` |

AI 서버의 `INTERNAL_API_KEY`와 Spring의 `APP_AIGENERATION_INTERNALAPIKEY`에는 **같은 임의 값**을 넣습니다. 외부에서 발급받는 키가 아니라 두 서버가 서로 확인하는 값입니다. AI 서버에 값이 없으면 모든 요청을 503으로, Spring이 보낸 값이 없거나 다르면 401로 거절합니다. 직접 일정 만들기와 저장에는 AI 서버가 필요 없습니다.

```bash
# Backend (H2를 쓰면 ./gradlew -PdockerH2 bootRun)
cd Backend/sts/SmartRoutePlanner
./gradlew bootRun

# AI 서버 (INTERNAL_API_KEY 필요)
cd Backend/python
python -m pip install -r requirements.txt
uvicorn server:app --reload

# Frontend
cd Frontend/trip
npm install
npm run dev
```

CORS 허용 출처는 `app.cors.allowed-origins`(쉼표 구분)로 바꿀 수 있고, 지정하지 않으면 `http://localhost:5173`, `http://localhost:3000`을 허용합니다. 값을 지정하면 기본 주소에 더하지 않고 전체를 대신합니다.

## 더 보기

- 백엔드 상세: [Backend/README.md](Backend/README.md)
- 프론트엔드 상세: [Frontend/README.md](Frontend/README.md)
- 서비스(routepick.store)는 비용 문제로 현재 운영을 중단했습니다.
