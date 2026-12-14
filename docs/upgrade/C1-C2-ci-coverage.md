# C1·C2 · GitHub Actions CI와 JaCoCo 커버리지

## 바꾼 것
- `.github/workflows/backend-ci.yml`: PR과 `main`, `personal/**` push마다
  - Spring: JDK 17(Temurin)로 `./gradlew test` → JaCoCo 보고서 → 실행 요약에 줄·분기 커버리지 표, 보고서는 7일 보관
  - AI 서버(Python): 패키지 설치 없이 `python -m compileall`로 문법 검사
- `build.gradle`: `jacoco` 플러그인(Gradle 내장), 테스트 뒤 보고서 자동 생성
- DB가 필요한 테스트는 `@Tag("db")`로 구분해 기본 실행에서 제외 (`contextLoads`). DB가 있으면 `./gradlew test -PincludeDbTests`
- 빠져 있던 `gradle/wrapper/gradle-wrapper.properties`(Gradle 8.10.2) 추가, `gradlew` 실행 권한 → 이제 `./gradlew`로 바로 실행

## 일부러 안 한 것
- 프론트(Vite) 빌드·린트: CI에서 `npm ci`로 패키지를 설치해야 해서, 설치를 먼저 확인받고 붙이는 게 맞다고 봤습니다.
- Testcontainers(Oracle): Oracle 이미지가 무겁고(수 GB) 무료 러너 시간 안에서 불안정합니다. H2(Oracle 모드)로 리포지토리 테스트를 먼저 붙이는 쪽을 추천합니다.
- 커버리지 기준치로 실패시키기: 지금 커버리지가 낮아서, 수치를 먼저 쌓고 나중에 `jacocoTestCoverageVerification`으로 겁니다.

## 확인 방법
```bash
cd Backend/sts/SmartRoutePlanner
./gradlew test               # DB 없는 테스트 + 커버리지 보고서
open build/reports/jacoco/test/html/index.html
```
PR의 Checks 탭에서 `backend-ci` 실행 결과와 요약(커버리지 표)을 볼 수 있습니다.

## 핵심 정리
- 테스트를 DB 필요 여부로 나눈 이유: CI가 외부 자원 없이 항상 돌아야 신뢰할 수 있습니다.
- 커버리지는 목표가 아니라 "어디가 비어 있는지" 보는 도구. 숫자는 PR별 변화로 봅니다.
