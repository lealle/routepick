from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, StringConstraints
from typing import Annotated
import uvicorn
import os
from dotenv import load_dotenv
from modules.internal_auth import InternalKeyMiddleware, load_settings, parse_origins
from modules.days import MAX_DAYS, MISSING, parse_days, parse_fixed_days

# --- 모듈 import (기존 기능 유지를 위해 모두 필요) ---
from modules.enricher import PlaceProcessor
from modules.clustering import DaySegmenter
from modules.recommender import PlaceRecommender
from modules.generator_v2 import CourseGeneratorV2
from modules.places_v1 import PlacesSearchError, call_limit
from modules.optimizer_v2 import RouteOptimizer 
from modules.stay import recommend_minutes

# 1. 환경 변수 로드
load_dotenv()

# 2. 키 가져오기 (변수명 수정됨: GOOGLE_MAPS_API_KEY)
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
GOOGLE_MAPS_API_KEY = os.getenv("GOOGLE_MAPS_API_KEY") # [수정됨]

# 3. 키 로드 상태 확인 (로그 출력)
print("\n" + "="*40)
print("🔑 서버 시작: API 키 로드 확인")
if GEMINI_API_KEY: print("✅ GEMINI_API_KEY 로드 완료")
else: print("❌ GEMINI_API_KEY 없음")

if GOOGLE_MAPS_API_KEY: print("✅ GOOGLE_MAPS_API_KEY 로드 완료")
else: print("❌ GOOGLE_MAPS_API_KEY 없음 (.env 변수명 확인 필요)")
print("="*40 + "\n")


app = FastAPI()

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

# --- [중요] 모듈 초기화 (새로운 키 이름 전달) ---
# 개별 API (/optimize, /nearby) 사용을 위한 인스턴스들
enricher = PlaceProcessor(GEMINI_API_KEY)
segmenter = DaySegmenter()
optimizer = RouteOptimizer() 
# [수정] GOOGLE_MAPS_API_KEY 전달
recommender = PlaceRecommender(GOOGLE_MAPS_API_KEY)

# 메인 생성기 V2 초기화
# [수정] GOOGLE_MAPS_API_KEY 전달
generator = CourseGeneratorV2(GEMINI_API_KEY, GOOGLE_MAPS_API_KEY)

# =========================================================
#  1. [NEW] Generate API (AI 일정 생성)
#  Input: 목적지, 기간, 태그
#  Output: 검증된 일차별 장소 리스트 (Day 1, Day 2...)
# =========================================================

# ---------------------------------------------------------
# DTO (Data Transfer Object) 정의
# ---------------------------------------------------------
class TripRequest(BaseModel):
    destination: list[str] | str
    days: int = Field(ge=1, le=MAX_DAYS)
    tags: list[str] = []

# 일정 하나를 만들 때 Places 를 부르는 횟수의 상한. 화면이 보내는 5일 일정은 많아도 35번이다.
# (지역 5곳 x 검색 3쪽 + 5일 x 점심·저녁 x 태그로 찾고 없으면 한 번 더)
MAX_PLACES_CALLS = 40

# =========================================================
#  1. Generate API (AI 일정 생성 - 메인)
# =========================================================
@app.post("/generate")
def generate_course(request: TripRequest):
    print(f"📥 [Generate 요청] {request.days}일")
    
    # 리스트/문자열 처리
    if isinstance(request.destination, str):
        regions = [request.destination]
    else:
        regions = request.destination

    try:
        # V2 생성기 호출
        with call_limit(MAX_PLACES_CALLS):
            result = generator.generate_full_course(regions, request.days, request.tags)

        if not result or not result.get("optimized_places"):
            return {"optimized_places": []}

        print("✅ 최종 일정 생성 완료 (V2)")
        return result

    except PlacesSearchError:
        # 200과 빈 일정으로 답하면 Spring 이 완료된 작업으로 저장합니다.
        raise HTTPException(status_code=502, detail=PlacesSearchError.CODE)
    except Exception as e:
        # 오류 메시지에는 키 이름이나 외부 API 응답이 섞일 수 있어 종류만 남깁니다.
        print(f"❌ Server Error: {type(e).__name__}")
        raise HTTPException(status_code=500, detail="GENERATION_FAILED")


# =========================================================
#  2. Optimize API (재최적화 기능)
# =========================================================
@app.post("/optimize")
def optimize(data: dict):
    places = data.get("places", [])
    try:
        days = parse_days(data.get("days", MISSING))
    except ValueError:
        raise HTTPException(status_code=422, detail="INVALID_DAYS")

    try:
        fixed_days = parse_fixed_days(places, days)
    except ValueError:
        raise HTTPException(status_code=422, detail="INVALID_FIXED_DAY")

    print(f"📥 [Optimize 요청] 장소 {len(places)}개, {days}일")

    if not places:
        return {"error": "No place data received"}

    # 1) 필드 통일. 일차 분배와 경로 계산은 좌표만 쓰므로 Gemini 보강을 부르지 않는다.
    requested = len(places)
    places = enricher.structure(places)
    # 일부만 돌려주면 화면이 일정을 그 결과로 바꿔 나머지가 사라진다. 오류면 기존 일정을 유지한다.
    if len(places) != requested:
        raise HTTPException(status_code=422, detail="PLACE_COORDINATES_REQUIRED")
    # 2) Segment (일차 분배)
    segmented = segmenter.segment(places, n_days=days, fixed_days=fixed_days)
    # 3) Optimize (경로 최적화)
    optimized = optimizer.optimize(segmented)

    # 배열 형태로 변환 (React 포맷)
    # 고정한 날짜 사이에 빈 날이 있을 수 있으므로 날짜 자리를 그대로 둔다.
    by_day = {int(key.split()[1]): day["places"] for key, day in optimized.items()}
    itinerary_list = [by_day.get(day, []) for day in range(1, max(by_day, default=0) + 1)]
    if sum(map(len, itinerary_list)) != requested:
        raise HTTPException(status_code=500, detail="OPTIMIZATION_FAILED")

    return {"optimized_places": itinerary_list}


# =========================================================
#  3. Nearby API (주변 맛집 수동 검색)
# =========================================================
@app.post("/nearby")
def nearby(data: dict):
    itinerary_list = data.get("places", [])
    
    if not itinerary_list:
        return {"error": "No itinerary data received"}

    print(f"📥 [Nearby 요청] 주변 맛집 검색 시작")

    try:
        itinerary_dict = {}
        for i, day_places in enumerate(itinerary_list):
            itinerary_dict[f"Day {i+1}"] = {"places": day_places}

        raw_recommendations = recommender.get_dining_recommendations(itinerary_dict)
        
        final_recommendations = []
        for rec in raw_recommendations:
            image_source = rec.get("thumbnail")
            if not image_source and rec.get("detail_photos"):
                image_source = rec.get("detail_photos")[0]
                
            rec["photoUrl"] = image_source
            final_recommendations.append(rec)

        return {"recommendations": final_recommendations}
    except PlacesSearchError:
        raise HTTPException(status_code=502, detail=PlacesSearchError.CODE)
    except Exception as e:
        print(f"❌ Nearby Error: {type(e).__name__}")
        raise HTTPException(status_code=500, detail="NEARBY_FAILED")


# =========================================================
#  4. Stay API (장소 한 곳의 체류 시간 추천)
# =========================================================
class StayRequest(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    types: list[Annotated[str, StringConstraints(pattern=r"^[a-z0-9_]{1,50}$")]] = Field(max_length=8)

@app.post("/stay")
def stay(request: StayRequest):
    # 추천하지 못해도 오류가 아니라 null 로 답해 화면이 기존 체류 시간을 유지하게 한다.
    return {"minutes": recommend_minutes(enricher.model, request.name, request.types)}


if __name__ == "__main__":
    # 기본은 이 컴퓨터 안에서만 접속 가능(127.0.0.1). 다른 서버에서 부를 때만 AI_SERVER_HOST=0.0.0.0으로 열고 보안 그룹으로 막습니다.
    uvicorn.run(
        "server:app",
        host=os.getenv("AI_SERVER_HOST", "127.0.0.1"),
        port=int(os.getenv("AI_SERVER_PORT", "8000")),
        reload=os.getenv("AI_SERVER_RELOAD", "false").lower() == "true",
    )