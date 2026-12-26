# RoutePick 두 사람의 로컬 개발 안내

## 실행 모드 먼저 고르기

| 모드 | 필요한 준비 | 용도 |
|---|---|---|
| 기본 예제 5173 | Git, Docker Desktop, 최초 패키지 다운로드 | 키 없이 화면과 로그인, Spring, H2, 모의 AI 계약 확인 |
| 실제 연동 5174 | 위 준비와 Python 3, 별도 브라우저용 키 및 서버용 키 2개 | 실제 장소 검색, 이동 경로, AI 분석. 사용량에 따라 비용 발생 가능 |
| 휴대폰용 5175 | 5174와 같은 키, `cloudflared` | 정한 사람만 휴대폰으로 여는 서버. DB가 따로다. [휴대폰으로 열기](#휴대폰으로-열기) 참고 |
| Docker 없이 5183 | JDK 17, Node.js, 최초 패키지 다운로드 | 키와 Docker 없이 가입, 직접 일정 만들기, 저장 확인. [Docker 없이 켜기](#docker-없이-켜기) 참고 |

5173의 정상 실행은 실제 지도나 AI까지 검증했다는 의미가 아니다. 5173과 5174는 컨테이너, 내부 키 볼륨과 H2 계정이 분리된다. 개발자마다 따로 실행한다. Compose 구성을 변경한 뒤에는 다시 빌드해야 한다. 아래의 명령은 각자 실행 시점을 결정해서 사용한다.

키 없는 5173과 5183에서 랭킹 메뉴(`/ranking`)를 열면 안내 문구만 나오고 Google에 요청하지 않는다. 실제 키를 쓰는 5174에서는 랭킹을 처음 열 때(새로고침 포함) 검색과 사진 요청이 여러 건 나가므로 요금에 주의한다. 지도의 정보 창에서는 평점 줄을 눌러 리뷰를 펼칠 때만 장소마다 한 건씩 리뷰를 요청한다(Place Details Enterprise + Atmosphere).

### 실제 연동에 필요한 외부 서비스

| 변수 | 발급처와 기능 | 전달 위치 |
|---|---|---|
| VITE_GOOGLE_MAPS_API_KEY | Google Maps Platform의 브라우저용 지도·장소 검색·사진. Maps JavaScript API와 Places API (New), Routes API 사용 | Vite에서 브라우저에 보인다. 개발 주소에 맞는 별도 키가 필요하다 |
| GOOGLE_MAPS_API_KEY | Google Maps Platform의 서버용 장소 검색과 지도 서비스. Python의 Places API (New) Text Search로 목적지별 관광지 후보·식당·주변 음식점 수집, Spring Places와 Routes 호출 | API와 AI만 받는다. 브라우저 키와 분리한다 |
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

check는 환경변수가 준비된 경우에만 성공한다. 처음에 누락이 표시돼도 up을 직접 실행하면 해당 값을 입력할 수 있다. 입력값은 다음 실행을 위해 파일에 저장하지 않는다. 실행기는 실제 연동 전용 Compose 프로젝트를 만들며 포트 5174를 사용한다. 브라우저에서는 `http://localhost:5174`나 `http://127.0.0.1:5174`로 연다. compose.providers.yaml이 두 주소를 Spring의 허용 목록에 넘긴다. 실제 브라우저에서 가입과 로그인을 확인한 기록은 아직 없다. 자동 smoke.py 검사는 예제 전용이다. 실제 모드에서 버튼을 누르면 제3자에게 데이터가 전송되고 비용이 발생할 수 있다. 합성 입력으로 최소 1건만 확인하고 사용량도 함께 점검한다. 실제 모드의 Docker 빌드와 외부 요청은 아직 검증하지 않았다.

AI는 Backend/python/server.py를 사용한다. 이 모드에서 Python 변경은 이미지를 다시 빌드해야 반영된다. 기본 5173에는 실제 생성기가 들어가지 않는다. 개발용 데이터는 아래의 볼륨에 남는다. 운영 배포용 설정은 포함하지 않는다.

## 첫 실행

각자 PC에서 Docker Desktop의 Linux 컨테이너 엔진과 Git을 준비한다. Windows PowerShell에서는 이 문서의 명령을 **compose.yaml이 있는 저장소 루트**에서 실행한다. 원본 보관 폴더를 덮어쓰지 않는다. 처음 받는 사람은 아래 ‘Git으로 둘이 작업하기’의 복제 명령부터 실행한다. 새 복제본에는 커밋되어 원격에 올라간 내용만 있다. 다른 PC의 미커밋 수정은 포함되지 않는다.

기동 명령을 실행하기 전에 디스크 여유와 5173 포트를 확인한다. 여유 공간은 10GB 이상을 권한다. 실측 요구량은 아니다.

```powershell
[math]::Round(([IO.DriveInfo]'C').AvailableFreeSpace/1GB, 2)
Get-NetTCPConnection -State Listen -LocalPort 5173 -ErrorAction SilentlyContinue |
  Select-Object LocalAddress,OwningProcess
```

5173에 이 저장소의 기존 컨테이너가 아닌 프로그램이 나오면 아래를 실행하지 않는다. `::1`이나 `::`은 IPv6에서 쓰는 프로그램이다. `localhost:5173`을 열 때 그 프로그램이 대신 응답할 수 있으므로 원래 켠 곳에서 종료하고 다시 확인한다.

```powershell
git status -sb
docker version
docker compose version
docker compose --env-file NUL config -q
docker compose --env-file NUL up -d --build --wait --wait-timeout 180
docker compose --env-file NUL ps
```

macOS나 Linux에서는 NUL을 /dev/null로 바꾼다. 이 옵션은 개인별 환경 파일이 자동 적용되지 않게 한다. 첫 빌드에는 npm, Gradle, pip 패키지와 기본 이미지 다운로드 시간이 든다. 세 서비스가 모두 healthy이면 5173 포트를 다시 확인하고 브라우저에서 `http://localhost:5173`을 연다.

**브라우저 주소는 Spring의 허용 목록에 있어야 한다.** compose.yaml이 `localhost`와 `127.0.0.1`의 5173을 모두 허용한다. PR #30 이전에 만든 api 컨테이너에는 이 설정이 없어 `127.0.0.1:5173`의 가입과 로그인이 `Invalid CORS request`와 함께 403이 된다. 이때는 위의 `up --build` 명령으로 다시 만든다. Docker 없이 Spring만 켜면 `http://localhost:5173`과 `http://localhost:3000`만 허용한다. 실제 브라우저를 거친 확인은 아직 하지 않았다.

### 실행 구성

| 서비스 | 역할 | 수정 후 반영 |
|---|---|---|
| web | React와 Vite. 호스트의 127.0.0.1에서만 접속. /sts 요청은 Spring으로 전달 | src 저장 시 자동 반영. Vite 설정, 의존성, public 변경은 이미지 재빌드 |
| api | Spring Boot와 Oracle 호환 모드 H2. 인증, 요청 검증, 비동기 작업 처리 | Java 수정 뒤 재빌드. 계정, 저장된 일정, 로그인 유지 |
| ai | FastAPI와 실제 내부 키 검사. 외부 제공자 대신 dev/fixture.py가 샘플 결과 반환 | fixture와 내부 인증 모듈 수정 후 ai 재시작. 실제 생성기 수정은 별도 Python 테스트로 검증 |

Spring과 AI는 내부 네트워크만 쓴다. 외부 지도·실제 식당 데이터·실제 AI 요금·Oracle 호환성은 이 실행으로 검증되지 않는다. 내부 키는 전용 Docker 볼륨에서 생성한다. 브라우저나 Git에 키를 복사하지 않는다. 각자의 H2 데이터도 공유되지 않는다. 같은 입력을 재현하려면 샘플과 테스트를 Git으로 전달한다.

### 첫 실행에서 직접 확인하기

1. Windows에서 Docker Desktop을 열고 Linux 엔진이 준비될 때까지 기다린다. Windows PowerShell에서 compose.yaml이 있는 저장소 루트를 연다. 이 폴더를 IDE에서 열어야 화면 변경이 반영된다.
2. 기존 컨테이너가 있어도 이 변경을 처음 적용할 때는 위의 up --build 명령으로 이미지를 다시 만든다. start만 하면 이전 Java 이미지가 실행될 수 있다. 기존 메모리 DB에서 자동 이관되지는 않는다. 이전 테스트 자료가 필요하면 먼저 보존한다.
3. 브라우저에서 `http://localhost:5173/signup`을 열고 필수 항목을 가상 정보로 채운 뒤, 다른 서비스에 쓰지 않는 8자리 이상 암호를 입력한다. 가입하면 바로 로그인되고 홈에 환영 문구가 나온다. 이어서 `/survey/SurveyFirstPage`에서 이틀 일정을 요청한다. 예제에서는 일자별 Demo 장소가 보여야 한다. 외부 지도와 실제 추천은 5174에서 별도 검증한다.
4. 계정 유지 확인은 중지와 재개 후 방금 만든 계정으로 다시 로그인한다. 테스트로 만든 임시 계정은 실제 개발 DB에 존재하지 않는다. 로그인이 풀려 있으면 기존 계정으로 다시 로그인한다.

### 직접 일정 만들기

**먼저 받은 코드에 이 기능이 있는지 확인한다.** 저장소 루트에서 실행한다.

```powershell
Test-Path .\Frontend\trip\src\lib\demoPlaces.js
```

`False`이면 이 기능이 들어오기 전의 코드다. 예제 화면은 설문 결과만 보여 주고 직접 편집과 저장 버튼이 없다. 최신 main을 받기 전에는 이 절을 건너뛴다. `True`일 때만 아래를 진행한다.

예제 편집은 다음 조건이 모두 맞을 때만 켜진다. Vite 개발 서버의 docker 모드, 브라우저 지도 키 없음, `localhost`나 `127.0.0.1` 주소, 그리고 직접 지정한 로컬용 API다. `ROUTEPICK_API`가 내 PC 주소이거나 `http://api:8080`이어야 한다. Compose는 이 값을 이미 넘긴다. Docker 없이 켤 때 지정하지 않으면 편집 화면 대신 지정 방법을 안내한다. 로그인 같은 다른 화면은 이때도 기본값 `localhost:8080`으로 요청을 보낸다. **공용이나 운영 API에는 절대 연결하지 않는다.** 저장할 때 합성 장소와 일정이 연결된 DB에 실제로 기록된다. 코드는 API 주소만 검사하며 그 뒤의 DB가 무엇인지는 알지 못한다.

이전 버전의 컨테이너를 쓰고 있었다면 `vite.config.js`가 이미지에 들어 있으므로 [첫 실행](#첫-실행)의 확인을 거쳐 `up --build`로 web 이미지를 다시 만들어야 한다. `start`만 하면 화면 코드만 새것이고 예제 편집은 켜지지 않는다.

**다음 중 하나라도 보이면 가입이나 저장을 하지 않고 중지한다.**

- 주소가 Compose로 연 5173도, [Docker 없이 켠](#docker-없이-켜기) 5183도 아니거나, 다른 프로그램이 같은 포트를 함께 쓰고 있다.
- 편집 화면에 `RoutePick · 로컬 미리보기` 안내가 없다. 실제 지도나 지도 오류가 나오는 경우도 포함한다.
- 프론트가 어느 API에 연결됐는지 모른다. `ROUTEPICK_API`를 직접 바꾼 적이 있다면 로컬 주소인지 먼저 확인한다.

1. 가상 계정으로 로그인하고 홈의 `직접 일정 만들기`를 누르거나 `/history`를 연다. `➕ 새로운 여행 일정 만들기`에서 1~5일의 기간을 고르고 `확인하기`를 누른다. 설문은 거치지 않는다.
2. `장소 찾기`에서 합성 장소 10곳을 검색해 `추가`한다. 날짜를 고르지 않으면 `미지정`에 담기고, 위쪽의 날짜를 누르면 그날에 담긴다. `나의 일정`에서 끌어서 순서와 날짜를 바꾼다. 날짜를 직접 고른 장소는 핀이 켜지고, 날짜를 나눌 때 그날에 남는다. 핀을 누르면 고정이 풀린다. `제목·날짜 수정`에서 여행 제목과 기간(최대 5일)을 바꾼다.
3. 지금 순서가 좋으면 `저장`을 바로 누른다. 날짜를 나누려면 `더 보기`에서 `2일 예제로 나누기` 같은 버튼을 누르고 `전후 비교`로 확인한 뒤 저장한다. `미지정` 장소가 남아 있으면 저장 버튼이 막히고 이유와 나누기 버튼이 그 아래에 나온다. 저장할 때 합성 장소를 먼저 등록하고 일정을 저장한다.
4. 상세 화면의 날짜와 순서를 확인하고, 새로고침해서 다시 본다. `수정하기`로 고친 뒤 한 번 더 저장한다. 다시 연 일정은 모든 장소의 날짜가 고정돼 있어 다시 나눠도 순서만 바뀐다. 날짜까지 나누려면 핀을 누르거나 `더 보기`의 `날짜 고정 모두 풀기`를 누른다.
5. 새 일정은 비공개다. 로그아웃하거나 다른 계정으로 열면 상세가 보이지 않아야 한다. `/history`에서 공유하기를 누르면 공개로 바뀌고 링크가 나온다.

`예제로 나누기` 버튼은 장소를 날짜에 규칙대로 나눌 뿐 **실제 최적화가 아니다.** 이동 경로와 거리를 계산하지 않는다.

저장한 뒤 응답을 받지 못했다는 안내가 나오면 제목과 일정을 바꾸지 않고 같은 화면에서 다시 저장한다. 일정이 두 개 생기지 않는다.

편집 중 로그인이 끊기면 **새 탭에서 같은 계정으로 다시 로그인**하고 원래 탭에서 저장을 다시 누른다. 원래 탭을 새로고침하거나 다른 화면으로 옮기면 저장하지 않은 내용은 사라진다. 편집 화면이 아닌 곳에서 로그인이 끝나면 로그인 화면으로 이동한다.

화면 코드는 가짜 API로, 서버는 MockMvc와 메모리 H2로 각각 자동 검사한다. 예제 모드의 가입, 편집, 저장, 수정은 Chrome과 Spring, H2를 함께 켜고 확인했다. 실제 지도와 AI 키를 쓰는 화면은 따로 확인해야 한다.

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

**Backend/sts/RoutePlanner.sql은 그대로 실행하지 않는다.** 원문은 처음에 기존 테이블과 시퀀스를 삭제하므로 파일 전체를 주석으로 바꿔 보존한다. 예전 복제본에는 주석 처리하지 않은 원문이 남아 있을 수 있다. 주석을 풀어서 실행하지도 않는다. 자세한 내용은 [구형 SQL 안내](legacy-routeplanner-sql.md)에 있다. TOKEN의 user_id·MEMBER 참조도 현재 엔티티의 memberid·TRAVEL_USER와 다르다. 먼저 별도 개발 스키마에서 매핑과 마이그레이션을 검토한다. 특히 TOKEN.TOKEN이 기존 255자라면 토큰 식별자 추가 후 긴 이메일에서 저장이 실패할 수 있다. 엔티티는 2000자로 지정했다.

Oracle 연결은 이번 기본 구성에 포함되지 않는다. 향후 Docker에서 Windows Oracle을 연결하려면 [Docker Desktop 호스트 연결 방식](https://docs.docker.com/desktop/features/networking/networking-how-tos/)을 참고한다. API 컨테이너 내부의 localhost는 자기 자신이다. 별도 Compose 설정에서 호스트 도달 경로, Oracle JDBC 드라이버, 별도 개발 계정, 스키마 검증 정책을 준비해야 한다. 현재 dev/api.sh는 H2를 직접 지정하므로 환경변수 하나만 바꿔서는 전환되지 않는다. 두 개발자가 같은 Oracle을 공유하려고 인터넷에 DB 포트를 개방하지 않는다.

### Docker 없이 켜기

Java를 자주 고치거나 디버깅할 때 쓴다. 화면은 5183, Spring은 8190을 쓰므로 Docker 예제 5173과 겹치지 않는다. 아래 명령은 코드와 대조하고 문법만 확인했다. 이 순서대로 실행한 기록은 아직 없다.

```text
브라우저 → 화면 5183(Vite) → Spring 8190 → 파일 H2
                                   └→ Python 8000 (최적화, 설문, 주변 맛집에만)
```

| 준비물 | 버전 |
|---|---|
| JDK | 17 |
| Node.js | 20.19 이상 20.x 또는 22.12 이상 |
| Gradle, Oracle, API 키 | 필요 없다. Gradle은 저장소의 Wrapper가 내려받는다 |

DB와 가상 환경은 저장소 옆의 `routepick-local` 폴더에 둔다. **Docker의 H2, 이 폴더의 H2, 상대 PC의 H2는 모두 다른 DB다.** 한쪽에서 만든 계정과 일정은 다른 쪽에 보이지 않는다.

먼저 버전과 포트를 확인한다. 마지막 명령에 아무것도 나오지 않아야 한다. 무언가 나오면 원래 켠 곳에서 종료한다.

```powershell
java -version
node --version
Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
  Where-Object LocalPort -in 5183, 8190 |
  Select-Object LocalAddress, LocalPort, OwningProcess
```

#### 터미널 A: Spring

**이 작업만 할 새 PowerShell 창**을 저장소 루트에서 연다. 첫 부분은 이 창에 남은 다른 DB와 키 설정을 비운다. Windows에 저장된 환경 변수와 파일은 바꾸지 않는다. `java -version`이 17이 아니면 먼저 이 창의 `JAVA_HOME`을 JDK 17 폴더로 지정한다.

```powershell
if (-not (Test-Path .\compose.yaml)) {
  '중지: 저장소 루트로 이동한 뒤 다시 실행한다'
} else {
  $root = (Get-Location).Path
  $local = Join-Path (Split-Path $root) 'routepick-local'
  $localUrl = $local -replace '\\', '/'
  New-Item -ItemType Directory -Force "$local\db" | Out-Null

  Get-ChildItem Env: |
    Where-Object Name -match '^(SPRING_|APP_|APPLICATION_|SERVER_|GOOGLE_|HASHIDS_|JAVA_TOOL_OPTIONS$|JDK_JAVA_OPTIONS$)' |
    ForEach-Object { Remove-Item "Env:$($_.Name)" }

  # 개인 설정 파일을 읽지 않고 아래 값만 쓴다
  $env:SPRING_CONFIG_LOCATION = "optional:file:$localUrl/no-config/"
  $env:SPRING_DATASOURCE_URL = "jdbc:h2:file:$localUrl/db/routepick;MODE=Oracle;WRITE_DELAY=0"
  $env:SPRING_DATASOURCE_USERNAME = 'sa'
  $env:SPRING_DATASOURCE_DRIVER_CLASS_NAME = 'org.h2.Driver'
  $env:SPRING_JPA_HIBERNATE_DDL_AUTO = 'update'
  $env:SERVER_ADDRESS = '127.0.0.1'
  $env:SERVER_PORT = '8190'

  # 로그인 서명 키. 이 블록을 실행할 때마다 새로 만든다
  $bytes = New-Object byte[] 48
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  $rng.GetBytes($bytes)
  $rng.Dispose()
  $env:APPLICATION_SECURITY_JWT_SECRETKEY = [Convert]::ToBase64String($bytes)
  $env:APPLICATION_SECURITY_JWT_EXPIRATION = '3600000'
  $env:APPLICATION_SECURITY_JWT_REFRESHTOKEN_EXPIRATION = '86400000'

  # 일정 번호를 주소로 바꾸는 값. 비밀값이 아니며 화면의 VITE_SALT와 같아야 한다
  $env:HASHIDS_SALT = 'routepick-demo'
  $env:HASHIDS_MINLENGTH = '8'

  # 외부로 요청이 나가지 않게 서버가 없는 주소를 넣는다
  $env:GOOGLE_MAPS_APIKEY = 'offline'
  $env:GOOGLE_PLACES_APIKEY = 'offline'
  $env:APP_EXTERNAL_GOOGLE_PLACESBASEURL = 'http://127.0.0.1:9'
  $env:APP_EXTERNAL_GOOGLE_ROUTESBASEURL = 'http://127.0.0.1:9'
  $env:APP_AIGENERATION_BASEURL = 'http://127.0.0.1:9'
  $env:APP_CORS_ALLOWED_ORIGINS = 'http://127.0.0.1:5183,http://localhost:5183'

  Set-Location "$root\Backend\sts\SmartRoutePlanner"
  .\gradlew.bat --no-daemon -PdockerH2 bootRun
}
```

`-PdockerH2`는 실행에 H2를 포함하라는 옵션이다. 이름과 달리 Docker를 켜지 않는다. 로그에서 DB 주소가 `jdbc:h2:file:`로 시작하고 `Started SmartRoutePlannerApplication`이 나오는지 본다. 다른 DB면 바로 Ctrl+C로 멈춘다. 켜져 있는 동안 Gradle 진행률이 100%가 되지 않는 것은 정상이다.

로그인, 일정 주소, Google 설정은 코드에 기본값이 없다. 하나라도 빠지면 Spring이 켜지지 않는다.

#### 터미널 B: 화면

새 창을 저장소 루트에서 연다. Vite는 이 창의 환경 변수뿐 아니라 `Frontend/trip`의 `.env`, `.env.local`, `.env.docker` 같은 개인 설정 파일도 읽는다. 거기에 지도 키가 있으면 예제 모드가 꺼지고 실제 Google 요청이 나갈 수 있다. 그래서 아래 블록은 **파일 이름만** 확인하고, 저장소에 포함된 `.env.example` 외의 파일이 있으면 켜지 않는다. 파일 내용은 읽지 않는다.

`npm ci`는 기존 `node_modules`를 지우고 다시 설치하므로 폴더가 없을 때만 실행한다. 설치에 실패하면 화면을 켜지 않는다.

```powershell
if (-not (Test-Path .\compose.yaml)) {
  '중지: 저장소 루트로 이동한 뒤 다시 실행한다'
} else {
  $private = @(Get-ChildItem .\Frontend\trip -Force -Name -Filter '.env*' -ErrorAction Stop | Where-Object { $_ -ne '.env.example' })
  if ($private.Count -gt 0) {
    '중지: 개인 설정 파일이 있다. 내용을 열거나 공유하지 않는다'
    $private
  } else {
    Set-Location .\Frontend\trip
    $ready = $true
    if (-not (Test-Path .\node_modules)) {
      npm.cmd ci --no-fund --no-audit
      $ready = $?
    }
    if (-not $ready) {
      '중지: 패키지 설치 실패. 원인을 고치고 이 폴더에서 npm.cmd ci가 성공한 뒤, 저장소 루트에서 이 블록을 다시 실행한다'
    } else {
      $env:ROUTEPICK_API = 'http://127.0.0.1:8190'
      $env:VITE_SALT = 'routepick-demo'
      Remove-Item Env:VITE_GOOGLE_MAPS_API_KEY -ErrorAction SilentlyContinue
      npm.cmd run dev -- --mode docker --host 127.0.0.1 --port 5183 --strictPort
    }
  }
}
```

개인 설정 파일 때문에 멈췄다면 그 파일을 지우거나 고치지 않는다. 새 폴더에 저장소를 따로 복제해 그곳에서 진행한다. 해결하기 전에는 5183의 어떤 화면도 열지 않는다.

`http://127.0.0.1:5183`을 연다. 화면이 `/sts`로 보낸 요청을 Vite가 `ROUTEPICK_API`에 적힌 8190으로 넘긴다. `--mode docker`는 예제 화면을 켜는 Vite 모드 이름이며 Docker와 관계없다. 가입하고 로그인한 뒤 [직접 일정 만들기](#직접-일정-만들기)의 1~5번을 5183에서 진행한다.

끌 때는 B, A 순서로 Ctrl+C를 누른다. 다음에 켤 때 터미널 A의 블록을 다시 실행하면 로그인 서명 키가 바뀌므로 **기존 계정으로 다시 로그인**한다. 계정과 저장한 일정은 파일 H2에 남는다.

#### Python이 필요한 기능

| 기능 | Python | 외부 키 |
|---|---|---|
| 가입, 로그인, 직접 일정 만들기, 저장, 수정, 공유 | 필요 없음 | 필요 없음 |
| 날짜와 순서 최적화 | 필요 | 필요 없음 |
| 설문으로 일정 만들기 | 필요 | `GOOGLE_MAPS_API_KEY`, `GEMINI_API_KEY` |
| 주변 맛집 | 필요 | `GOOGLE_MAPS_API_KEY` |

Python을 켜지 않으면 `예제로 나누기`와 설문만 실패한다. 편집과 저장은 그대로 된다.

Spring과 Python은 같은 내부 키를 가져야 한다. 외부에서 발급받는 키가 아니라 두 서버가 서로 확인하는 임의 값이다.

| 상태 | 결과 |
|---|---|
| Python에 `INTERNAL_API_KEY`가 없음 | Python이 모든 요청을 503으로 거절 |
| Spring의 `APP_AIGENERATION_INTERNALAPIKEY`가 없거나 다름 | Python이 401로 거절 |

두 경우 모두 Spring은 켜져 있다. 화면의 최적화 요청은 502로, 설문 작업은 실패로 끝난다. 브라우저의 로그인 만료 401과는 다른 문제다. `AI_ALLOW_NO_KEY=true`는 키 검사를 끄는 옵션이므로 쓰지 않는다.

최적화까지 확인하려면 Python 3.12 이상을 준비하고 8000번 포트가 비어 있는지 본다. 터미널 A의 Spring을 Ctrl+C로 끄고 **같은 창**에서 실행한다. 내부 키를 새로 만들어 두 서버에 함께 넘기며 파일에는 저장하지 않는다.

```powershell
if (-not $root -or -not $local) {
  '중지: 터미널 A의 블록을 먼저 실행한 창에서 진행한다'
} elseif (Get-NetTCPConnection -State Listen -LocalPort 8000 -ErrorAction SilentlyContinue) {
  '중지: 8000번 포트를 다른 프로그램이 쓰고 있다'
} else {
  $python = "$local\venv\Scripts\python.exe"
  $ready = $true
  if (-not (Test-Path $python)) {
    python -m venv "$local\venv"
    $ready = $? -and (Test-Path $python)
  }
  if ($ready) {
    & $python -m pip install -r "$root\Backend\python\requirements.txt"
    $ready = $?
  }

  if (-not $ready) {
    '중지: Python 가상 환경 준비 또는 패키지 설치 실패. 서버를 켜지 않았다'
  } else {
    $bytes = New-Object byte[] 32
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    $rng.GetBytes($bytes)
    $rng.Dispose()
    $env:INTERNAL_API_KEY = [Convert]::ToBase64String($bytes)
    $env:APP_AIGENERATION_INTERNALAPIKEY = $env:INTERNAL_API_KEY
    $env:APP_AIGENERATION_BASEURL = 'http://127.0.0.1:8000'

    # 외부 키와 개인 설정 파일 없이 켠다
    Remove-Item Env:GEMINI_API_KEY, Env:GOOGLE_MAPS_API_KEY, Env:AI_ALLOW_NO_KEY, Env:AI_SERVER_HOST, Env:AI_SERVER_PORT -ErrorAction SilentlyContinue
    $env:PYTHON_DOTENV_DISABLED = '1'
    $env:PYTHONUTF8 = '1'
    Start-Process -FilePath $python -ArgumentList '-B', 'server.py' -WorkingDirectory "$root\Backend\python"

    Set-Location "$root\Backend\sts\SmartRoutePlanner"
    .\gradlew.bat --no-daemon -PdockerH2 bootRun
  }
}
```

가상 환경이나 패키지 설치에 실패하면 Python과 Spring을 모두 켜지 않고 멈춘다. 오류를 고친 뒤 같은 블록을 다시 실행한다.

Python은 새 창에서 켜진다. 끌 때는 그 창에서 Ctrl+C를 누른다. 이 상태의 `예제로 나누기`는 실제 최적화 코드를 거치지만, 화면에는 예제라는 문구가 그대로 나온다. 키가 없으므로 설문과 주변 맛집은 시험하지 않는다. `dev/fixture.py`는 컨테이너 안의 경로를 쓰므로 Windows에서 직접 켜지 않는다.

### 반복 실행과 확인

```powershell
# 전체 기동과 검증
docker compose --env-file NUL up -d --build --wait
python -B dev/smoke.py
docker compose --env-file NUL exec -T web npm run build
# 서버를 두고 UI 회귀 검사 (호스트 Node 22 이상)
npm --prefix Frontend/trip ci
npm --prefix Frontend/trip test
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

smoke.py는 매 실행마다 가상 사용자 한 명과 이틀짜리 작업 한 건을 만든다. API와 데이터만 검사한다. 이 검사는 예제에만 실행한다.

#### 편집 화면 미리보기 검사

켜져 있는 web 컨테이너에서 편집 화면을 한 번 그려 보고 날짜별 장소와 순서, 날짜 선택, 저장 버튼, 예제 안내를 확인한다. 임시 캐시를 쓰므로 켜져 있는 화면에 영향을 주지 않으며 포트나 외부 연결을 열지 않는다.

```powershell
Get-Content -Raw dev/check-preview.mjs | docker compose --env-file NUL exec -T web node --input-type=module
```

`Offline preview PASS`가 나오면 통과다. 실제 클릭은 확인하지 않으므로 5173에서도 직접 본다.

1. 가상 계정으로 로그인하고 설문에서 이틀 일정을 만든다.
2. `RoutePick · 로컬 미리보기` 안내가 보이고 실제 지도가 나오지 않는지 본다.
3. `나의 일정`에서 1일차에 `Demo 1`, 2일차에 `Demo 2`가 하나씩 있는지 본다.
4. 위쪽에 이틀의 날짜가 있고, 아래쪽에 저장 버튼이나 날짜를 나누는 버튼이 보이는지 본다.
5. 저장과 수정은 [직접 일정 만들기](#직접-일정-만들기)의 순서로 확인한다.

브라우저에서 확인하지 못했다면 통과로 적지 않고 미실행으로 남긴다.

### DB가 남는 조건

API는 파일 H2를 전용 Docker 볼륨 `/data`에 저장한다. 개발용 스키마 정책은 update다. 같은 Docker 엔진, 같은 Compose 프로젝트와 볼륨에서 stop/start, Docker Desktop 재시작, down 후 up, 이미지 재빌드를 해도 커밋한 데이터가 남는다. 로그인 서명 키도 같은 볼륨의 `/data/login.key`에 두므로 API를 다시 시작해도 로그인이 풀리지 않는다. 로그인은 14일 뒤에 끝난다. 저장 버튼이 있는 버전인지는 위의 [직접 일정 만들기](#직접-일정-만들기)에서 확인한다. 저장하지 않은 브라우저 화면과 진행 중인 작업의 복원은 보장하지 않는다.

- 예제 볼륨은 `routepick-dev_database`, 실연동은 `routepick-providers_database`다. 프로젝트 이름을 바꾸면 새 DB가 열린다. 계정이 안 보이면 먼저 Docker context, 프로젝트와 모드를 확인한다.
- 기존 메모리 DB에서 자동 이관되지 않는다. 이전 컨테이너가 있다면 필요한 자료를 먼저 별도로 보존하고 첫 적용 시 `docker compose --env-file NUL up -d --build --wait`로 새 구성을 반영한다. 중지한 이전 컨테이너를 start만 하면 새 볼륨이 적용되지 않는다.
- 장소는 Google 장소 ID만 저장한다. 이 버전을 처음 켜면 DB에 남은 장소 이름·주소·좌표·평점을 자동으로 지우며, 그 뒤에는 이전 버전으로 같은 볼륨을 켤 수 없다. 새 코드를 받기 전에 DB를 백업한다.
- **볼륨 삭제 옵션인 down -v, Docker 초기화, 볼륨 정리 금지.** 볼륨은 백업이 아니다. 새 코드를 받기 전에 아래 [DB 백업](#db-백업)을 실행한다. DB 파일, 백업, 키는 Git에 넣지 않는다.
- 보존 확인은 가상 계정 가입 → 합성 장소를 `POST /api/place`로 먼저 등록 → 테스트 일정 저장 API 사용 → stop/start → 같은 계정으로 로그인 → 저장한 일정 조회 순서로 한다. 자동 검사는 루트에서 `python -B -m unittest discover -s dev -p test_storage.py`, Spring 모듈에서 `.\gradlew.bat test --tests '*DockerStorageTest'`로 실행한다. 각각 두 모드의 볼륨과 임시 H2 재연결을 검사한다.

#### DB 백업

API를 잠시 멈추고 DB 파일을 저장소 옆의 `routepick-backup` 폴더로 복사한다. 저장소 루트에서 실행한다.

```powershell
New-Item -ItemType Directory -Force ..\routepick-backup | Out-Null
$backup = "..\routepick-backup\routepick-$(Get-Date -Format yyyyMMdd-HHmmss).mv.db"
docker compose --env-file NUL stop api
docker compose --env-file NUL cp api:/data/routepick.mv.db $backup
docker compose --env-file NUL up -d --wait
Get-Item $backup
```

마지막에 파일 이름과 크기가 나오면 끝이다. 백업에는 계정 정보가 들어 있으므로 다른 사람에게 보내지 않는다.

되돌릴 때는 지금 DB를 먼저 같은 방법으로 백업한 뒤, `$backup`에 되돌릴 파일의 경로를 넣고 실행한다. 백업한 뒤에 만든 계정과 일정은 사라진다.

```powershell
docker compose --env-file NUL stop api
docker compose --env-file NUL cp $backup api:/data/routepick.mv.db
docker compose --env-file NUL up -d --wait
```

#### 자주 겪는 문제

- 포트 충돌이 나면 5173을 쓰는 프로그램을 원래 켠 곳에서 종료한다. 꼭 다른 포트가 필요하면 `ROUTEPICK_PORT`를 쓴다. Compose가 화면 포트와 Spring의 허용 주소를 함께 바꾼다. Docker 없이 켤 때는 `APP_CORS_ALLOWED_ORIGINS`에 실제 브라우저 주소를 적는다. 이 값은 기본 목록에 더하지 않고 전체를 대체하므로 쓸 주소를 쉼표로 모두 적는다. 5174는 실제 연동 전용으로 비워 둔다. 로그인이 풀리면 재로그인한다.
- 같은 PC에서 두 작업 폴더를 동시에 띄울 때는 포트와 함께 `$env:COMPOSE_PROJECT_NAME = 'routepick-b'`도 바꾼다. 포트는 `ROUTEPICK_PORT`로 지정한다. 이후 ps, logs, down 모두 같은 터미널에서 실행한다.
- 홈은 뜨는데 요청이 실패하면 먼저 ps와 smoke.py를 본다. 403 응답이 `Invalid CORS request`이면 브라우저 주소를 확인한다. smoke.py는 Origin을 함께 보낸다. 가입, 설문, 최적화는 `127.0.0.1`, 주변 맛집은 `localhost` 주소를 쓰므로 둘 중 하나라도 허용 목록에서 빠지면 실패한다. 그 밖의 주소와 실제 브라우저의 동작은 검사하지 않는다. 그 밖의 401은 로그인이 없거나 만료된 것이므로 다시 로그인한다. 403은 권한이 없는 것이다. 400은 요청의 기간·목적지·태그를 확인한다. 429라면 재시도를 멈추고 제한이 풀릴 때까지 기다린다. 502나 503은 api와 ai 상태부터 확인한다. 로그 공유 전 인증 정보, 주소, 요청 본문을 지운다.

## 휴대폰으로 열기

내 PC를 서버로 쓰고, 정한 이메일로 인증한 사람만 휴대폰에서 연다. [Cloudflare 임시 터널](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)을 쓴다. 시험용이라 끊기지 않는다는 보장이 없다.

빌드한 화면을 보여 주므로 소스를 고쳐도 바뀌지 않는다. 새 코드를 넣을 때만 `up`을 다시 실행한다. DB는 5173, 5174와 별개다. 5174에서 만든 일정은 보이지 않는다.

### 준비

1. `winget install --id Cloudflare.cloudflared --exact`. 2026.9.2 이상이어야 이메일 확인이 된다.
2. 저장소 루트에 `.env.trip.mails` 파일을 만들고 들어올 사람의 이메일을 한 줄에 하나씩 적는다. Git에는 올라가지 않는다. 파일이 없거나 비어 있으면 터널을 열지 않는다. `*@gmail.com` 같은 주소는 아무나 들어올 수 있어 거절한다.
3. Google 콘솔에서 예산 알림을 건다. 브라우저 키에 허용 주소를 정해 뒀으면 `https://*.trycloudflare.com/*`을 더한다. 다른 사람의 임시 터널에서도 그 키가 통하므로 여행이 끝나면 지운다.

### 켜기

```powershell
python -B dev/trip.py up
# 새 창에서. 이 창을 닫으면 접속이 끊긴다
python -B dev/trip.py tunnel
```

키는 `providers.py`처럼 환경변수에서 읽고 없으면 입력받는다. `.env.providers.local`에 적어 뒀으면 `--local-env`를 붙인다. 브라우저와 서버가 같은 Google 키를 쓰면 `--allow-shared-google-key`를 붙인다. 이때 화면을 열 수 있는 사람은 서버 키도 볼 수 있다.

`tunnel` 창에 나오는 `https://….trycloudflare.com` 주소를 보낸다. 받은 사람은 이메일을 넣고, 메일로 온 번호를 넣은 뒤 루트픽에 로그인한다.

### 알아 둘 것

- 주소는 터널을 열 때마다 바뀐다. 이메일을 더할 때도 터널을 다시 열어야 하므로 처음에 모두 적는다.
- PC를 끄거나 절전에 들어가면 끊긴다. 전원을 연결해 두고 Windows 업데이트를 멈춘다.
- PC를 다시 켜면 Windows에 로그인해야 Docker Desktop이 켜지고 서버도 켜진다. Docker Desktop의 `Start Docker Desktop when you sign in`을 켜 둔다. 터널은 직접 다시 열고 새 주소를 보낸다.
- 다른 PC에서도 같은 방법으로 켤 수 있다. DB는 PC마다 따로라 일정은 옮겨지지 않는다.
- 연결이 안 될 때를 대비해 날짜별 화면을 캡처해 둔다.

상태는 `python -B dev/trip.py ps`, 끄기는 `python -B dev/trip.py stop`이다. 끈 뒤에도 계정과 일정은 `routepick-trip_database` 볼륨에 남는다.

### 백업과 되돌리기

서버가 켜져 있는 동안 한 시간마다 저절로 백업한다. 서버를 멈추지 않으며, 저장소 옆 `routepick-backup` 폴더에 `auto-날짜-시각.zip`으로 쌓이고 7일이 지나면 지워진다. 서버가 꺼져 있으면 새로 만들지도 지우지도 않으므로, 서버를 더 쓰지 않을 때는 30일 안에 직접 지운다.

여행 전, 일정을 크게 고친 뒤, 새 코드를 넣기 전에는 직접 백업한다. 서버가 켜져 있으면 복사하는 동안 잠깐 껐다가 다시 켠다.

```powershell
python -B dev/trip.py backup
```

저장소 옆 `routepick-backup` 폴더에 `trip-날짜-시각.mv.db`가 생긴다. 계정 정보가 들어 있으니 공유하지 않고, 처리방침에 적은 대로 30일 안에 직접 지운다. 실패하면 파일을 남기지 않고 `Backup failed`를 표시한다.

되돌리면 그 백업 뒤에 바뀐 계정과 일정이 사라진다. 먼저 지금 상태를 백업하고, 파일 이름을 되돌릴 백업으로 바꿔 실행한다.

```powershell
python -B dev/trip.py backup
python -B dev/trip.py stop
docker cp ..\routepick-backup\trip-20261226-210000.mv.db routepick-trip-api-1:/data/routepick.mv.db
docker start routepick-trip-ai-1 routepick-trip-api-1 routepick-trip-web-1
```

저절로 만든 백업으로 되돌릴 때는 먼저 압축을 풀고, `docker cp`에 풀린 파일을 넣는다. 다 쓴 뒤에는 `restore` 폴더를 지운다.

```powershell
Expand-Archive ..\routepick-backup\auto-20261226-210000.zip ..\routepick-backup\restore
docker cp ..\routepick-backup\restore\routepick.mv.db routepick-trip-api-1:/data/routepick.mv.db
```

실행기 검사는 `python -B dev/test_trip.py`다. 컨테이너와 터널은 켜지 않는다.

## Git으로 둘이 작업하기

### 기준 브랜치

**`main`은 검증된 안정판, `develop`은 공용 통합 개발판이다.** 초기 설치는 main에서 하고 새 기능·수정은 `origin/develop`에서 각자의 브랜치로 분기한다. 기능 PR의 base는 develop, 통합 테스트 이후 릴리스 PR의 base는 main / compare는 develop이다. 병합은 저장소 소유자가 결정한다. main과 develop에 직접 push하지 않는다.

`dev/routepick-docker-ai`는 PR #30으로 main에 합쳐졌다. `personal/local-snapshot-20261208`도 #25로 합쳐졌다. 둘 다 새 작업의 출발점이나 PR 대상으로 쓰지 않는다. 이전 안내를 따라 dev 브랜치에서 작업 중이었다면 커밋한 뒤 `git fetch origin`을 실행하고 작업의 실제 PR 대상과 현재 기준을 먼저 확인한다. 새 작업은 develop에서 시작한다.

원격과 공통 조상이 없는 예전 로컬 사본에서는 pull, 강제 push, `--allow-unrelated-histories`를 쓰지 않는다. 사본은 보관하고 새 폴더에 복제한다.

### 저장소 받기

두 개발자는 저장소에 접근할 권한이 필요하다. 개인 브랜치를 push하려면 쓰기 권한도 필요하다. 아직 권한이 없으면 저장소 소유자가 GitHub의 Settings → Collaborators에서 해당 계정을 초대한다.

```powershell
git clone https://github.com/lealle/routepick.git RoutePick-pair
Set-Location RoutePick-pair
git status -sb
git rev-parse HEAD
Test-Path .\compose.yaml
```

**여기서 멈추고 결과를 본다.** 이 블록은 코드를 받기만 하고 아무것도 켜지 않는다. `RoutePick-pair` 폴더가 이미 있어 복제가 실패했다면 그 폴더를 지우거나 덮어쓰지 말고 멈춘다.

1. 브랜치가 `main`이고, 두 사람의 SHA가 같고, 마지막 값이 `True`인지 확인한다.
2. [첫 실행](#첫-실행)으로 가서 디스크 여유와 5173 포트부터 확인한다. 다른 앱이 5173을 쓰거나 `::1`, `::`이 보이면 켜지 않는다.
3. 모두 문제없을 때만 그 절의 기동 명령을 실행한다.

**새 복제본에는 원격에 올라간 커밋만 있다.** 상대 PC에서 커밋하지 않았거나 push하지 않은 수정은 보이지 않는다. 이 문서를 다른 경로로 먼저 받았다면 문서에 적힌 기능이 복제본에 없을 수 있다. 직접 일정 만들기가 들어 있는지는 [해당 절](#직접-일정-만들기)의 첫 명령으로 확인한다. 없으면 오류가 아니라 아직 공유되지 않은 것이다.

기존 수정본을 가진 사람은 다시 복제하지 않는다. Git은 코드와 실행 구성을 동기화한다. 각자 Docker를 실행하고 가상 계정을 만든다. DB 볼륨과 키는 공유하지 않는다. Windows PowerShell 외 Linux·macOS에서는 `--env-file NUL`을 `--env-file /dev/null`로 바꾼다.

### 이슈부터 병합까지

1. **이슈** 하나에 담당자 한 명을 둔다. 재현 단계, 기대값, 실제값, 완료 조건을 적는다. 열린 이슈와 PR에 같은 수정이 있는지 먼저 확인한다.
2. **분기** 이슈 하나에 브랜치 하나를 만들고 이름에 이슈 번호를 넣는다. 상대 브랜치에 직접 push하지 않는다. API 필드, DB 스키마, lock 파일, Compose 파일은 바꾸기 전에 담당을 정한다.
3. **테스트** 동작을 바꿀 때는 실패하는 테스트를 먼저 실행해 예상한 이유로 실패하는지 본다. 고친 뒤 같은 테스트와 해당 모듈 전체 테스트를 돌린다. 통과시키려고 테스트를 지우거나 약하게 만들지 않는다. 명령은 위의 ‘반복 실행과 확인’에 있다.
4. **검토** PR에 실행한 검사와 실행하지 못한 검사를 구분해 적는다. 작성자가 아닌 사람이 같은 SHA에서 재현한다. 완료 조건을 모두 채웠을 때만 `Closes #번호`, 일부면 `Refs #번호`를 쓴다.
5. **병합** 상대 확인과 CI 통과 뒤 저장소 소유자가 한다. 현재 비공개 저장소에는 브랜치 보호가 적용되지 않아 GitHub가 직접 push를 막아 주지 않는다. 두 사람 모두 `main`과 `develop`에 직접 push하지 않는다. 기능 PR은 develop에서 검증한 뒤 병합하며, develop의 통합 검증 이후 develop → main 릴리스 PR을 연다.
6. **복구** 병합된 변경은 새 브랜치에서 되돌리는 커밋을 만들어 PR로 보낸다. 공유 브랜치에 reset, rebase, 강제 push를 하지 않는다. 코드를 되돌려도 DB 데이터와 스키마는 돌아오지 않으므로 DB 변경 PR에는 복구 방법을 따로 적는다.

일반 개발 중의 되돌리기는 `origin/develop`에서 새 브랜치를 만들어 develop으로 PR을 보낸다. 이미 main에 배포된 수정의 긴급 복구라면 기준을 `origin/main`으로 바꾸고 main 대상 PR로 처리한 후 develop에도 반영한다.

**되돌릴 커밋부터 확인한다.** 아래 블록들은 `$sha`가 비어 있으면 안내만 출력하고 Git을 바꾸지 않는다. SHA는 GitHub의 해당 PR에서 40자리 전체를 복사해 따옴표 안에 넣는다. 짧은 SHA는 받지 않는다.

```powershell
$sha = ''      # 되돌릴 커밋의 40자리 SHA
if ($sha -notmatch '^[0-9a-f]{40}$') {
  '중지: SHA를 먼저 채운다'
} else {
  git fetch origin
  git show --no-patch --format=fuller $sha
  git branch --remotes --contains $sha
}
```

제목이 맞고 목록에 기준 브랜치가 있어야 한다. `Merge:` 줄이 있으면 병합 커밋이고, 없으면 일반 커밋이다. 아래에서 **한 가지만** 고른다.

| 상황 | 방법 |
|---|---|
| `Merge:` 줄이 있음. 병합 커밋으로 합친 PR | 아래 A |
| `Merge:` 줄이 없음. 스쿼시로 합친 PR이나 일반 커밋 하나 | 아래 B |
| 리베이스로 합쳐 커밋이 여러 개인 PR | B를 최신 커밋부터 하나씩. 두 번째부터는 브랜치를 새로 만들지 않으므로 두 사람이 순서를 먼저 정한다 |
| 아직 병합하지 않은 PR | 되돌리지 않는다. PR을 닫거나 기능 브랜치에서 고친다 |

**A. 병합 커밋**

```powershell
$sha = ''      # 확인한 병합 커밋의 40자리 SHA
$branch = ''   # 새 브랜치 이름. 예: revert/26-survey-result
if ($sha -notmatch '^[0-9a-f]{40}$' -or -not $branch) {
  '중지: 위의 두 값을 먼저 채운다'
} elseif (git status --porcelain) {
  '중지: 커밋하지 않은 변경이 있다'
} else {
  git switch --no-track -c $branch origin/develop
  if ($LASTEXITCODE -eq 0) { git revert --no-edit -m 1 $sha }
}
```

`-m 1`은 병합하기 전 기준 브랜치 쪽을 남긴다는 뜻이다. 나중에 같은 기능을 다시 넣을 때는 원래 브랜치를 그대로 다시 병합해도 변경이 돌아오지 않는다. 되돌린 커밋을 다시 되돌려야 하므로 두 사람이 먼저 상의한다.

**B. 일반 커밋 하나**

```powershell
$sha = ''      # 확인한 커밋의 40자리 SHA
$branch = ''   # 새 브랜치 이름. 예: revert/26-survey-result
if ($sha -notmatch '^[0-9a-f]{40}$' -or -not $branch) {
  '중지: 위의 두 값을 먼저 채운다'
} elseif (git status --porcelain) {
  '중지: 커밋하지 않은 변경이 있다'
} else {
  git switch --no-track -c $branch origin/develop
  if ($LASTEXITCODE -eq 0) { git revert --no-edit $sha }
}
```

충돌이 나면 `git status`로 파일을 보고 두 사람이 결정한다. 그만두려면 `git revert --abort`를 쓴다. 되돌린 뒤 `git show --stat HEAD`로 내용을 확인하고 관련 테스트를 돌린다. 통과한 다음에만 `git push -u origin HEAD`로 올려 PR을 만든다.

### 커밋하면 안 되는 파일

개인 설정, 키, DB Wallet, DB 내보내기 파일은 `.gitignore`가 막는다. 이름이 다르면 막지 못하므로 `git add .` 대신 경로를 지정하고 커밋 전에 목록을 확인한다. `git add -f`로 무시된 파일을 넣지 않는다.

`src/main/resources`도 비공개 설정 때문에 막혀 있다. 예외는 두 가지다. `routepick-defaults.properties`에는 비밀값이 없는 공용 기본 설정만 적는다. 또 `src/main/resources/db/migration` 바로 아래의 `V번호__설명.sql`과 `R__설명.sql`만 추적할 수 있다. 접속 정보나 실제 사용자 데이터를 넣지 않는다. 현재 마이그레이션 도구가 없고 Docker 이미지에도 이 폴더가 복사되지 않으므로, 파일을 추가해도 자동으로 실행되지 않는다.

```powershell
# 새 파일이 무시되는지 확인. 출력이 있으면 적용된 규칙이고, 없으면 커밋될 수 있다
git check-ignore -v -- Backend/sts/SmartRoutePlanner/config/application.yml
git status --short --untracked-files=all
```

### 공동 브랜치 작업 순서

1. A가 공통 Docker 구성과 API 계약을 정리하고 B가 깨끗한 체크아웃에서 재현한다. 두 PC에서 같은 커밋과 예제 흐름을 확인하면 기능별로 나눈다.
2. 예를 들어 A는 설문과 결과 화면, B는 Python 생성기와 테스트를 담당한다. 공용 응답의 필드명, 날짜 범위, 오류 상태는 먼저 합의한다. 한 작업에서 양쪽 계약을 바꾸면 예제 응답과 테스트도 함께 변경한다.
3. 로컬에서 아래 명령으로 개인 작업을 분리한다. 새 브랜치를 만들기 전에 현재 폴더가 깨끗한지 확인한다. A와 B는 서로 다른 브랜치 이름을 쓴다.

```powershell
git status -sb
git fetch origin
git switch --no-track -c feat/26-survey-result origin/develop
# B는 별도 PC에서 대신 다음 이름으로 시작
# git switch --no-track -c fix/27-meal-search origin/develop
git diff --stat
git diff --check
git status --short
# 자신의 변경만 선택. 새 파일은 정확한 경로로 별도 추가
git add -p
git diff --cached --stat
git diff --cached --check
git commit -m "fix(ai): reuse completed itinerary on map entry"
```

4. 개인 브랜치를 `git push -u origin HEAD`로 게시한다. 기능 PR은 `develop`으로 보낸다. 대화 인용과 개인 설정 없이 현상, 원인, 수정, 전후 수치, 실행한 검사, 미검증 범위를 적는다. 상대 개발자가 로컬에서 확인한 뒤 저장소 소유자가 병합한다.
5. 합쳐진 뒤 다른 사람은 `git fetch origin`으로 새 커밋을 받고 자기 브랜치에서 `git merge origin/develop`로 반영한다. 충돌이 나오면 `git status`로 파일을 확인하고 두 사람이 결정한다. 충돌을 취소하려면 작업 시작 전에 깨끗했던 폴더에서만 `git merge --abort`를 사용한다. 공유 이력을 강제로 덮어쓰지 않는다.
6. 두 사람은 같은 develop SHA를 받아 통합 검증한다. 의존성이나 Docker 설정이 변경됐으면 up --build와 smoke.py를 다시 실행한다. 수정한 쪽의 회귀 테스트도 함께 돌린다. 수치 보고에는 데이터 크기, 동시성, 외부 호출 모의 여부, 반복 횟수 및 실패 횟수를 포함한다.
7. 통합 검증 통과 후 develop → main PR을 만들고 저장소 소유자가 확인·병합한다. main에만 긴급 수정이 들어간 경우 develop에도 PR로 동기화한다. 기존 PR의 base는 자동 변경하지 않는다.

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
