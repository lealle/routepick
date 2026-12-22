# RoutePick 두 사람의 로컬 개발 안내

## 실행 모드 먼저 고르기

| 모드 | 필요한 준비 | 용도 |
|---|---|---|
| 기본 예제 5173 | Git, Docker Desktop, 최초 패키지 다운로드 | 키 없이 화면과 로그인, Spring, H2, 모의 AI 계약 확인 |
| 실제 연동 5174 | 위 준비와 Python 3, 별도 브라우저용 키 및 서버용 키 3개 | 실제 장소 검색, 이동 경로, AI 분석. 사용량에 따라 비용 발생 가능 |

5173의 정상 실행은 실제 지도나 AI까지 검증했다는 의미가 아니다. 두 환경은 컨테이너, 내부 키 볼륨과 H2 계정이 분리된다. 개발자마다 따로 실행한다. Compose 구성을 변경한 뒤에는 다시 빌드해야 한다. 아래의 명령은 각자 실행 시점을 결정해서 사용한다.

### 실제 연동에 필요한 외부 서비스

| 변수 | 발급처와 기능 | 전달 위치 |
|---|---|---|
| VITE_GOOGLE_MAPS_API_KEY | Google Maps Platform의 브라우저용 지도·장소 검색·사진. Maps JavaScript API와 Places API (New), Routes API 사용 | Vite에서 브라우저에 보인다. 개발 주소에 맞는 별도 키가 필요하다 |
| GOOGLE_MAPS_API_KEY | Google Maps Platform의 서버용 장소 검색과 지도 서비스. Python 식당 검색, Spring Places와 Routes 호출 | API와 AI만 받는다. 브라우저 키와 분리한다 |
| SERPAPI_KEY | SerpApi의 Google Maps 검색. 목적지별 관광지 후보와 주변 음식점 수집 | AI만 받는다 |
| GEMINI_API_KEY | Google Gemini API. 체류 시간과 장소 특성 분석 | AI만 받는다 |

브라우저에서는 [Route.computeRoutes](https://developers.google.com/maps/documentation/javascript/routes/route-class-overview), [Places 검색](https://developers.google.com/maps/documentation/javascript/place-search), [자동완성](https://developers.google.com/maps/documentation/javascript/place-autocomplete-data)을 사용한다. 서버에서는 Places API (New)와 Routes API를 사용한다. 호환성 검사는 모의 응답으로 진행했다. 실제 서비스별 권한과 요금, 지도 표시, 사진, 경로선은 키를 준비한 뒤 확인한다.

실제 모드를 실행하기 전에 프로젝트 접근 범위와 사용 예산을 두 사람이 정한다. 키는 채팅, 커밋, 이슈, 실행 명령 인자에 쓰지 않는다. PowerShell에서 아래 실행기를 사용하면 현재 프로세스의 환경변수를 먼저 확인하고 누락된 값만 가려서 입력받는다. 개인 설정 파일을 만들 필요가 없다. 브라우저용 지도 키는 공개 클라이언트에 전달되므로 서버 키를 재사용하지 않는다.

```powershell
python -B dev/providers.py check
# 필요한 서비스와 비용을 확인한 뒤에만 실행
python -B dev/providers.py up
python -B dev/providers.py ps
# 사용을 마친 뒤 실제 연동 환경만 종료
python -B dev/providers.py down
```

check는 환경변수가 준비된 경우에만 성공한다. 처음에 누락이 표시돼도 up을 직접 실행하면 해당 값을 입력할 수 있다. 입력값은 다음 실행을 위해 파일에 저장하지 않는다. 실행기는 실제 연동 전용 Compose 프로젝트를 만들며 [연동 웹](http://127.0.0.1:5174/)을 사용한다. 새 계정을 만든 뒤 [로그인](http://127.0.0.1:5174/login)한다. 자동 smoke.py 검사는 예제 전용이다. 실제 모드에서 버튼을 누르면 제3자에게 데이터가 전송되고 비용이 발생할 수 있다. 합성 입력으로 최소 1건만 확인하고 사용량도 함께 점검한다. 실제 모드의 Docker 빌드와 외부 요청은 아직 검증하지 않았다.

AI는 Backend/python/server.py를 사용한다. 이 모드에서 Python 변경은 이미지를 다시 빌드해야 반영된다. 기본 5173에는 실제 생성기가 들어가지 않는다. 개발용 데이터는 아래의 볼륨에 남는다. 운영 배포용 설정은 포함하지 않는다.

## 첫 실행

각자 PC에서 Docker Desktop의 Linux 컨테이너 엔진과 Git을 준비한다. Windows PowerShell에서는 이 문서의 명령을 **compose.yaml이 있는 저장소 루트**에서 실행한다. 원본 보관 폴더를 덮어쓰지 않는다. 처음 받는 사람은 아래 ‘Git으로 둘이 작업하기’의 복제 명령부터 실행한다.

```powershell
git status -sb
docker version
docker compose version
docker compose --env-file NUL config -q
docker compose --env-file NUL up -d --build --wait --wait-timeout 180
docker compose --env-file NUL ps
```

macOS나 Linux에서는 NUL을 /dev/null로 바꾼다. 이 옵션은 개인별 환경 파일이 자동 적용되지 않게 한다. 첫 빌드에는 npm, Gradle, pip 패키지와 기본 이미지 다운로드 시간이 든다. 세 서비스가 모두 healthy이면 [홈](http://127.0.0.1:5173/)을 연다.


### 실행 구성

| 서비스 | 역할 | 수정 후 반영 |
|---|---|---|
| web | React와 Vite. 호스트의 127.0.0.1에서만 접속. /sts 요청은 Spring으로 전달 | src 저장 시 자동 반영. Vite 설정, 의존성, public 변경은 이미지 재빌드 |
| api | Spring Boot와 Oracle 호환 모드 H2. 인증, 요청 검증, 비동기 작업 처리 | Java 수정 뒤 재빌드. 계정과 저장된 일정 유지. 재시작 뒤 다시 로그인 |
| ai | FastAPI와 실제 내부 키 검사. 외부 제공자 대신 dev/fixture.py가 샘플 결과 반환 | fixture와 내부 인증 모듈 수정 후 ai 재시작. 실제 생성기 수정은 별도 Python 테스트로 검증 |

Spring과 AI는 내부 네트워크만 쓴다. 외부 지도·실제 식당 데이터·실제 AI 요금·Oracle 호환성은 이 실행으로 검증되지 않는다. 내부 키는 전용 Docker 볼륨에서 생성한다. 브라우저나 Git에 키를 복사하지 않는다. 각자의 H2 데이터도 공유되지 않는다. 같은 입력을 재현하려면 샘플과 테스트를 Git으로 전달한다.

### 첫 실행에서 직접 확인하기

1. Windows에서 Docker Desktop을 열고 Linux 엔진이 준비될 때까지 기다린다. Windows PowerShell에서 compose.yaml이 있는 저장소 루트를 연다. 이 폴더를 IDE에서 열어야 화면 변경이 반영된다.
2. 기존 컨테이너가 있어도 이 변경을 처음 적용할 때는 위의 up --build 명령으로 이미지를 다시 만든다. start만 하면 이전 Java 이미지가 실행될 수 있다. 기존 메모리 DB에서 자동 이관되지는 않는다. 이전 테스트 자료가 필요하면 먼저 보존한다.
3. [회원가입](http://127.0.0.1:5173/signup)에서 가상 이메일·닉네임·생년월일·성별과 다른 서비스에 쓰지 않는 8자리 이상 암호를 입력한다. [로그인](http://127.0.0.1:5173/login) 후 홈으로 이동하면 [설문](http://127.0.0.1:5173/survey/SurveyFirstPage)에서 이틀 일정을 요청한다. 예제에서는 일자별 Demo 장소가 보인다. 외부 지도와 실제 추천은 5174에서 별도 검증한다.
4. 계정 유지 확인은 중지와 재개 후 방금 만든 계정으로 다시 로그인한다. 테스트로 만든 임시 계정은 실제 개발 DB에 존재하지 않는다. 재시작 후 이전 토큰이 남아 있으면 로그아웃한 다음 기존 계정으로 로그인한다.

### SQL Developer를 함께 쓸 때

기본 모드는 Spring이 컨테이너 안의 H2 파일에 직접 접속한다. Windows의 SQL Developer는 Oracle용 관리 도구다. 로컬 Oracle 연결에서 Docker H2의 회원과 일정은 보이지 않는다. **5173을 사용하기 위해 Oracle에 스키마를 생성할 필요가 없다.** H2의 Oracle 호환 모드와 실제 Oracle에서의 동작은 별도로 검증한다.

Oracle에서 확인하려면 전용 개발용 계정으로 SQL Developer의 새 접속에서 Basic, localhost, 리스너 포트, 서비스 이름을 입력한다. 로컬 Oracle Free의 기본 예시는 1521과 FREEPDB1이다. SID와 서비스 이름을 혼동하지 않는다. 관리자 계정이나 기존 공용 DB를 앱 연결에 사용하지 않는다. 연결 테스트 뒤 현재 스키마를 확인하고, 아래 조회로 대상 테이블과 열 길이를 먼저 대조한다.

```sql
SELECT SYS_CONTEXT('USERENV', 'CON_NAME') AS container_name,
       SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA') AS schema_name
FROM dual;

SELECT table_name, column_name, data_type, char_length
FROM user_tab_columns
WHERE table_name IN ('TRAVEL_USER', 'TOKEN', 'ROUTE', 'ROUTE_PLACE')
ORDER BY table_name, column_id;
```

**Backend/sts/RoutePlanner.sql은 그대로 실행하지 않는다.** 처음에 기존 테이블과 시퀀스를 삭제하는 명령이 있다. TOKEN의 user_id·MEMBER 참조도 현재 엔티티의 memberid·TRAVEL_USER와 다르다. 먼저 별도 개발 스키마에서 매핑과 마이그레이션을 검토한다. 특히 TOKEN.TOKEN이 기존 255자라면 토큰 식별자 추가 후 긴 이메일에서 저장이 실패할 수 있다. 엔티티는 2000자로 지정했다.

Oracle 연결은 이번 기본 구성에 포함되지 않는다. 향후 Docker에서 Windows Oracle을 연결하려면 [Docker Desktop 호스트 연결 방식](https://docs.docker.com/desktop/features/networking/networking-how-tos/)을 참고한다. API 컨테이너 내부의 localhost는 자기 자신이다. 별도 Compose 설정에서 호스트 도달 경로, Oracle JDBC 드라이버, 별도 개발 계정, 스키마 검증 정책을 준비해야 한다. 현재 dev/api.sh는 H2를 직접 지정하므로 환경변수 하나만 바꿔서는 전환되지 않는다. 두 개발자가 같은 Oracle을 공유하려고 인터넷에 DB 포트를 개방하지 않는다.

### 반복 실행과 확인

```powershell
# 전체 기동과 검증
docker compose --env-file NUL up -d --build --wait
python -B dev/smoke.py
Get-Content -Raw dev/check-preview.mjs | docker compose --env-file NUL exec -T web node --input-type=module
docker compose --env-file NUL exec -T web npm run build
# 서버를 두고 UI 회귀 검사 (호스트 Node 22 이상)
node --test Frontend/trip/tests/aiClient.test.js Frontend/trip/tests/signup.test.js Frontend/trip/tests/maps.test.js
# Python 회귀 검사 (외부 API 모의 처리)
Push-Location Backend/python
python -B -m unittest discover -s tests
Pop-Location
# 자바 변경, 예제 응답 변경
docker compose --env-file NUL up -d --build --wait api web
docker compose --env-file NUL restart ai
# 상태와 종료
docker compose --env-file NUL ps
docker compose --env-file NUL logs --tail 40 api
# 잠시 중지할 때만 실행
docker compose --env-file NUL stop
# 중지해 둔 기존 컨테이너를 다시 사용할 때만 실행
docker compose --env-file NUL start
```

smoke.py는 매 실행마다 가상 사용자 한 명과 이틀짜리 작업 한 건을 만든다. API와 데이터만 검사한다. check-preview는 브라우저 없이 React 결과를 렌더링한다. 이 검사는 예제에만 실행한다.

### DB가 남는 조건

API는 파일 H2를 전용 Docker 볼륨 `/data`에 저장한다. 개발용 스키마 정책은 update다. 같은 Docker 엔진, 같은 Compose 프로젝트와 볼륨에서 stop/start, Docker Desktop 재시작, down 후 up, 이미지 재빌드를 해도 커밋한 데이터가 남는다. 로그인 토큰은 API를 다시 시작하면 바뀐 서명 키 때문에 만료될 수 있다. **기존 계정으로 다시 로그인**한다. 5173의 예제 미리보기에는 별도 일정 저장 버튼이 없다. 저장하지 않은 브라우저 화면과 진행 중인 작업의 복원은 보장하지 않는다.

- 예제 볼륨은 `routepick-dev_database`, 실연동은 `routepick-providers_database`다. 프로젝트 이름을 바꾸면 새 DB가 열린다. 계정이 안 보이면 먼저 Docker context, 프로젝트와 모드를 확인한다.
- 기존 메모리 DB에서 자동 이관되지 않는다. 이전 컨테이너가 있다면 필요한 자료를 먼저 별도로 보존하고 첫 적용 시 `docker compose --env-file NUL up -d --build --wait`로 새 구성을 반영한다. 중지한 이전 컨테이너를 start만 하면 새 볼륨이 적용되지 않는다.
- **볼륨 삭제 옵션인 down -v, Docker 초기화, 볼륨 정리 금지.** 볼륨은 백업이 아니다. 중요한 변경 전에 API를 멈추고 Docker Desktop의 Volumes에서 해당 DB 볼륨을 별도 파일로 내보낸다. 복구 시 새 볼륨으로 검증한 후 전환한다. DB 파일, 백업, 키는 Git에 넣지 않는다.
- 보존 확인은 가상 계정 가입 → 테스트 일정 저장 API 사용 → stop/start → 같은 계정으로 로그인 → 저장한 일정 조회 순서로 한다. 자동 검사는 루트에서 `python -B -m unittest discover -s dev -p test_storage.py`, Spring 모듈에서 `.\gradlew.bat test --tests '*DockerStorageTest'`로 실행한다. 각각 두 모드의 볼륨과 임시 H2 재연결을 검사한다.

- 포트 충돌이 나면 PowerShell에서 `$env:ROUTEPICK_PORT = '5175'`로 지정하고 up을 다시 실행한다. 같은 터미널에서 검사하며 브라우저 주소도 5175로 바꾼다. 5174는 실제 연동 전용으로 비워 둔다. 로그인이 풀리면 재로그인한다.
- 같은 PC에서 두 작업 폴더를 동시에 띄울 때는 포트와 함께 `$env:COMPOSE_PROJECT_NAME = 'routepick-b'`도 바꾼다. 이후 ps, logs, down 모두 같은 터미널에서 실행한다.
- 홈은 뜨는데 요청이 실패하면 먼저 ps와 smoke.py를 본다. 401 또는 403은 로그인과 토큰을 확인한다. 400은 요청의 기간·목적지·태그를 확인한다. 429라면 재시도를 멈추고 제한이 풀릴 때까지 기다린다. 502나 503은 api와 ai 상태부터 확인한다. 로그 공유 전 인증 정보, 주소, 요청 본문을 지운다.

## Git으로 둘이 작업하기

두 사람의 공통 출발점은 `dev/routepick-docker-ai`다. 기존 통합 대상은 `personal/local-snapshot-20261208`로 유지한다. 두 개발자는 저장소에 접근할 권한이 필요하다. 개인 브랜치를 push하려면 쓰기 권한도 필요하다. 아직 권한이 없으면 저장소 소유자가 GitHub의 Settings → Collaborators에서 해당 계정을 초대한다.

```powershell
git clone --branch dev/routepick-docker-ai https://github.com/lealle/routepick.git RoutePick-pair
Set-Location RoutePick-pair
git status -sb
git rev-parse --short HEAD
docker compose --env-file NUL config -q
docker compose --env-file NUL up -d --build --wait --wait-timeout 180
```

기존 수정본을 가진 사람은 다시 복제하지 않는다. Git은 코드와 실행 구성을 동기화한다. 각자 Docker를 실행하고 가상 계정을 만든다. DB 볼륨과 키는 공유하지 않는다. Windows PowerShell 외 Linux·macOS에서는 `--env-file NUL`을 `--env-file /dev/null`로 바꾼다.

### 공동 브랜치 운영 제안

1. A가 공통 Docker 구성과 API 계약을 정리하고 B가 깨끗한 체크아웃에서 재현한다. 두 PC에서 같은 커밋과 예제 흐름을 확인하면 기능별로 나눈다.
2. 예를 들어 A는 설문과 결과 화면, B는 Python 생성기와 테스트를 담당한다. 공용 응답의 필드명, 날짜 범위, 오류 상태는 먼저 합의한다. 한 작업에서 양쪽 계약을 바꾸면 예제 응답과 테스트도 함께 변경한다.
3. 로컬에서 아래 명령으로 개인 작업을 분리한다. 새 브랜치를 만들기 전에 현재 폴더가 깨끗한지 확인한다. A와 B는 서로 다른 브랜치 이름을 쓴다.

```powershell
git status -sb
git fetch origin
git switch -c feat/26-survey-result origin/dev/routepick-docker-ai
# B는 별도 PC에서 대신 다음 이름으로 시작
# git switch -c fix/27-meal-search origin/dev/routepick-docker-ai
git diff --stat
git diff --check
git status --short
# 자신의 변경만 선택. 새 파일은 정확한 경로로 별도 추가
git add -p
git diff --cached --stat
git diff --cached --check
git commit -m "fix(ai): reuse completed itinerary on map entry"
```

4. 개인 브랜치를 `git push -u origin HEAD`로 게시한다. 협업 중 기능 PR은 `dev/routepick-docker-ai`로 보낸다. 공통 변경을 원래 기준으로 올릴 때만 `personal/local-snapshot-20261208`을 선택한다. 대화 인용과 개인 설정 없이 현상, 원인, 수정, 전후 수치, 실행한 검사, 미검증 범위를 적는다. 상대 개발자가 로컬에서 확인한 뒤 저장소 담당자가 병합한다.
5. 합쳐진 뒤 다른 사람은 `git fetch origin`으로 새 커밋을 받고 자기 브랜치에서 `git merge origin/dev/routepick-docker-ai`로 반영한다. 충돌이 나오면 `git status`로 파일을 확인하고 두 사람이 결정한다. 충돌을 취소하려면 작업 시작 전에 깨끗했던 폴더에서만 `git merge --abort`를 사용한다. 공유 이력을 강제로 덮어쓰지 않는다.
6. 의존성이나 Docker 설정이 변경됐으면 up --build와 smoke.py를 다시 실행한다. 수정한 쪽의 회귀 테스트도 함께 돌린다. 수치 보고에는 데이터 크기, 동시성, 외부 호출 모의 여부, 반복 횟수 및 실패 횟수를 포함한다.

### 리뷰에 남기는 실험 기록

같은 시나리오로 변경 전 실패를 확인한다. 예를 들어 이틀 일정 설문을 마치고 지도로 이동했을 때 생성 POST는 한 번이어야 한다. 작업 상태를 조회하는 GET은 별개로 센다. 수정 후 같은 검사와 모듈 전체 검사를 돌린다. 응답이 비거나 필수 장소가 빠진 경우에는 호출 횟수가 줄어도 성공으로 세지 않는다.

| 항목 | 작성 내용 |
|---|---|
| 재현 | 기준 SHA, 작업 브랜치, 입력 데이터와 단계, 기대값, 실제 결과, 실패한 테스트 |
| 해결 | 원인 코드 위치, 변경 이유, 호환성, 부작용, 되돌리는 방법 |
| 조건 | 예제 또는 실서비스 구분, CPU·메모리 제한, 데이터 수, 동시성, 캐시, 예열과 반복 횟수 |
| 측정 | 전후 원자료, 중앙값, 충분한 표본이 있을 때 요청별 p95, 실패 수, 외부 호출·DB 조회 수, 자원 사용량 |
| 판정 | 결과 정확성, 같은 테스트 재통과, 빌드 결과, 미검증 항목, 상대방 재현 결과 |

모의 호출 수 감소와 실제 응답 시간, 과금 변화는 각각 따로 기록한다. 반복 측정은 예제와 모의 서비스에서 진행한다. 실제 키가 있는 모드에서 부하 테스트를 실행하지 않는다. 로그에는 키, 개인 정보, 토큰, 요청 원문을 남기지 않는다.
