from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
import os
from dotenv import load_dotenv
from modules.internal_auth import InternalKeyMiddleware, load_settings, parse_origins

# --- 모듈 import ---
from modules.enricher import PlaceProcessor   # ✅ 변경
from modules.clustering import DaySegmenter
from modules.optimizer import RouteOptimizer
from modules.balancer import ScheduleBalancer

load_dotenv()

app = FastAPI()

# CORS 설정
# --- [R4] 보호 설정 ---
# 1) Spring 서버만 부를 수 있게 내부 API 키 검사 (키가 없으면 모두 거절, 로컬 개발만 AI_ALLOW_NO_KEY=true)
# 2) 브라우저 직접 호출용 CORS는 CORS_ALLOWED_ORIGINS에 적은 주소만 허용 (기본: 없음)
# Starlette는 나중에 추가한 미들웨어가 바깥쪽이라, CORS를 마지막에 넣어 401 응답에도 CORS 헤더가 붙게 합니다.
_internal_key, _allow_no_key = load_settings()
app.add_middleware(InternalKeyMiddleware, api_key=_internal_key, allow_no_key=_allow_no_key)
app.add_middleware(
    CORSMiddleware,
    allow_origins=parse_origins(os.getenv("CORS_ALLOWED_ORIGINS")),
    allow_credentials=False,
    allow_methods=["POST"],
    allow_headers=["Content-Type"],
)

# 환경변수에서 Gemini Key 가져오기
GEMINI_KEY = os.getenv("GEMINI_API_KEY")

# 공용 모듈 초기화 (API 전체에서 재사용)
processor = PlaceProcessor(GEMINI_KEY)   # ✅ 변경
segmenter = DaySegmenter()
optimizer = RouteOptimizer()
balancer = ScheduleBalancer()


@app.post("/optimize")
def optimize(data: dict):
    """
    React가 보내주는 places, days 데이터를 기반으로
    AI Enrich → 날짜 분할 → 경로 최적화 → 일정 밸런싱 파이프라인 실행
    """

    places = data.get("places")
    days = data.get("days")

    if not places:
        return {"error": "No place data received"}

    # -----------------------------
    # 1) Gemini Processor — 체류시간/추천시간대 생성
    # -----------------------------
    places = processor.process(places)   # ✅ enrich → process

    # -----------------------------
    # 2) Day Segmenter — 날짜별 분할
    # -----------------------------
    segmented = segmenter.segment(places, n_days=days)

    # -----------------------------
    # 3) Route Optimizer — 경로 최적화
    # -----------------------------
    optimized = optimizer.optimize(segmented)

    # -----------------------------
    # 4) Schedule Balancer — 일정 시간 균형 조정
    # -----------------------------
    balanced = balancer.balance(optimized)

    # -----------------------------
    # 5) React에서 쓰기 쉬운 배열 형태로 변환
    # -----------------------------
    result = [v["places"] for v in balanced.values()]

    return {"optimized_places": result}
