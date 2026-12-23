import math
from modules.optimizer import RouteOptimizer
from modules.clustering import DaySegmenter
from modules.places_v1 import PlacesClient, PlacesSearchError, log_search_failure, place_summary

# Places 콘텐츠(이름·평점·주소 등)는 Google 정책상 요청 사이에 캐시하지 않는다.
# https://developers.google.com/maps/documentation/places/web-service/policies

class CourseGenerator:
    def __init__(self, gemini_key, maps_key=None):
        self.gemini_key = gemini_key
        self.places = PlacesClient(maps_key) if maps_key else None
        
        self.optimizer = RouteOptimizer()
        self.segmenter = DaySegmenter()

    def generate_schedule(self, regions, days, tags):
        print(f"🚀 여행 일정 생성 시작: 지역={regions}, 기간={days}일, 태그={tags}")

        # ---------------------------------------------------------
        # [설정] 하루 방문 장소 개수 및 비율 설정
        # ---------------------------------------------------------
        SPOTS_PER_DAY = 5   # 하루 총 방문지 개수
        
        cafe_per_day = 0
        tour_per_day = SPOTS_PER_DAY

        if "☕ 카페 투어" in tags:
            print("☕ '카페 투어' 모드: 하루에 카페 1곳을 포함합니다.")
            cafe_per_day = 1
            tour_per_day = SPOTS_PER_DAY - 1 
        
        # ---------------------------------------------------------
        # [검색] 관광지와 카페를 별도로 검색해서 모으기
        # ---------------------------------------------------------
        selected_places = []
        places_per_region = math.ceil(days / len(regions)) 

        for region in regions:
            # 1. 관광지 검색
            needed_tours = places_per_region * tour_per_day
            # [수정] 검색 limit를 넉넉하게 2배수로 설정 (필터링 대비)
            tours_pool = self._search_places_by_regions([region], limit=int(needed_tours * 2.0), keyword_suffix="관광지")
            
            tours_picked = sorted(
                tours_pool, 
                key=lambda x: (x.get('rating', 0), x.get('reviews', 0)), 
                reverse=True
            )[:needed_tours]

            # 2. 카페 검색
            cafes_picked = []
            if cafe_per_day > 0:
                needed_cafes = places_per_region * cafe_per_day
                cafes_pool = self._search_places_by_regions([region], limit=int(needed_cafes * 3.0), keyword_suffix="카페")
                
                cafes_picked = sorted(
                    cafes_pool, 
                    key=lambda x: (x.get('rating', 0), x.get('reviews', 0)), 
                    reverse=True
                )[:needed_cafes]
                
                for c in cafes_picked:
                    c['type'] = 'cafe'

            # 3. 합치기
            region_places = tours_picked + cafes_picked
            selected_places.extend(region_places)
            
            print(f"   👉 [{region}] 관광지 {len(tours_picked)}곳 + 카페 {len(cafes_picked)}곳 선택 완료")

        if not selected_places:
            print("❌ 장소를 찾지 못했습니다.")
            return {}

        # ---------------------------------------------------------
        # 후처리
        # ---------------------------------------------------------
        daily_itinerary = self.segmenter.segment(selected_places, days)
        optimized_itinerary = self.optimizer.optimize(daily_itinerary)
        
        return optimized_itinerary

    def _search_places_by_regions(self, regions, limit=10, keyword_suffix="관광지"):
        """지역별 텍스트 검색 결과를 평점 정렬 전 후보로 모은다(최대 60개, 다 채우면 멈춤).

        오류가 나면 그때까지 모은 후보만 돌려준다. 하나도 못 모았으면 결과 없음과 구분되게
        PlacesSearchError 를 던진다. 결과는 저장하지 않으므로 다음 요청은 다시 검색한다.
        """
        pool = []
        if not self.places:
            print("   ⚠️ GOOGLE_MAPS_API_KEY 가 없어 장소를 검색하지 않습니다.")
            return pool

        seen = set()
        for region in regions:
            query = f"{region} {keyword_suffix}"
            found = 0
            print(f"   🔍 검색 진행 (목표: {limit}개)")
            # 중복·좌표 없음을 걸러 내므로 상한(60)까지 받되, limit 을 채우면 바로 멈춘다.
            pages = self.places.iter_text_search(query)
            try:
                for page in pages:
                    for item in page:
                        place = place_summary(item)
                        if not place or place["id"] in seen:
                            continue
                        seen.add(place["id"])
                        pool.append({
                            "id": place["id"],
                            "name": place["name"],
                            "region": region,
                            "lat": place["lat"],
                            "lng": place["lng"],
                            "rating": place["rating"],
                            "reviews": place["reviews"],
                            "type": "tourist_spot",
                            "vicinity": place["address"],
                            # API 키가 든 사진 URL 은 만들지 않는다. 화면이 photo_reference 로 그린다.
                            "photoUrl": "",
                            "photo_reference": place["photo_reference"],
                            **place["photo_credit"],
                            "duration_min": 90,
                            "best_time": "Anytime",
                        })
                        found += 1
                        if found >= limit:
                            break
                    if found >= limit:
                        break
            except Exception as e:
                log_search_failure(e)
                if not found:
                    raise PlacesSearchError() from None
            finally:
                pages.close()
            print(f"      - {found}개 수집 (목표 {limit})")

        return pool
