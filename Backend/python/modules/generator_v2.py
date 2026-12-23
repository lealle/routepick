import math
from geopy.distance import geodesic
from modules.generator import CourseGenerator
from modules.recommender import PlaceRecommender
from modules.enricher import PlaceProcessor
from modules.places_v1 import photo_credit
from geopy.distance import geodesic
import re
# [수정 1] 새로 만든 optimizer_v2에서 클래스 가져오기 (이름이 RouteOptimizer라고 가정)
from modules.optimizer_v2 import RouteOptimizer 
from modules.clustering import DaySegmenter


class CourseGeneratorV2(CourseGenerator):
    def __init__(self, gemini_key, google_maps_key=None):
        super().__init__(gemini_key, google_maps_key)
        self.processor = PlaceProcessor(gemini_key)
        self.recommender = PlaceRecommender(google_maps_key)
        self.optimizer = RouteOptimizer()
        self.segmenter = DaySegmenter()

    def generate_full_course(self, regions, days, tags):
        # 1. 지역별 날짜 배분
        num_regions = len(regions)
        region_day_allocations = []

        if num_regions == 1:
            region_day_allocations = [days]
        else:
            avg_days = days // num_regions
            remainder = days % num_regions
            for i in range(num_regions):
                allocated = avg_days + (1 if i < remainder else 0)
                region_day_allocations.append(allocated)
            
        print(f"📅 지역별 날짜 배분: {dict(zip(regions, region_day_allocations))}")

        # ---------------------------------------------------------
        # [수정] 2. 장소 검색 (지역별 쿼터제 적용)
        # ---------------------------------------------------------
        pool = []
        
        # 전체 필요한 개수 계산
        total_needed = days * 5
        
        # 지역별로 공평하게 N빵해서 검색 (예: 3일/2지역 -> 각 10~15개씩 검색)
        limit_per_region = math.ceil((total_needed * 2.0) / num_regions)
        
        # 같은 지역이 여러 번 오면 이 요청 안에서 한 번만 검색해 재사용한다.
        for region in dict.fromkeys(regions):
            print(f"   🔍 [{region}] 장소 검색 시작 (목표: {limit_per_region}개)")
            # [중요] 한 지역씩 따로 검색해서 pool에 합침
            region_pool = self._search_places_by_regions([region], limit_per_region)
            pool.extend(region_pool)
        
        if not pool:
            return {"optimized_places": []}

        all_places = []
        current_day_offset = 0
        
        for i, region in enumerate(regions):
            allocated_days = region_day_allocations[i]
            if allocated_days == 0: continue 

            region_places = [p for p in pool if p['region'] == region]
            target_count = allocated_days * 5
            
            # 평점순 정렬
            region_places = sorted(
                region_places, 
                key=lambda x: (x.get('rating', 0), x.get('reviews', 0)), 
                reverse=True
            )[:target_count]
            
            if not region_places:
                print(f"⚠️ [{region}] 검색된 장소가 부족하여 일정을 건너뜁니다.")
                current_day_offset += allocated_days
                continue

            # Clustering
            segmented_places = self.segmenter.segment1(region_places, allocated_days)
            
            for p in segmented_places:
                p['day'] += current_day_offset
                all_places.append(p)
            
            current_day_offset += allocated_days

        # 3. 동선 최적화
        print("🔄 [V2] 전체 동선 최적화 수행...")
        optimized_itinerary = self.optimizer.optimize(all_places)

        # ---------------------------------------------------------
        # AI 분석 (Batch)
        # ---------------------------------------------------------
        print("🤖 [AI] 전체 장소 체류시간/메타데이터 분석 중 (Batch Call)...")
        
        all_target_places = []
        for day_key in optimized_itinerary.keys():
            day_data = optimized_itinerary[day_key]
            if isinstance(day_data, dict):
                p_list = day_data.get('places', [])
                all_target_places.extend(p_list)
            else:
                all_target_places.extend(day_data)
        
        if all_target_places:
            self.processor.process(all_target_places)
        
        # ---------------------------------------------------------

        # 4. 날짜별 정렬 및 식당 추가 (Loop)
        sorted_raw_keys = sorted(
            optimized_itinerary.keys(), 
            key=lambda k: int(re.search(r'\d+', str(k)).group()) if re.search(r'\d+', str(k)) else 999
        )
        
        final_day_lists = []
        real_day_sequence = 1  
        
        added_place_ids = set()
        # 생성기는 서버에 하나뿐이라, 요청마다 다른 값은 self 가 아니라 이 함수 안에 둔다.
        used_restaurant_ids = set()

        for day_key in sorted_raw_keys:
            day_data = optimized_itinerary[day_key]
            if isinstance(day_data, dict):
                places = day_data.get('places', [])
            else:
                places = day_data

            if not places: continue
            
            # 맛집 시뮬레이션
            mixed_places = self._insert_dining_simulation(
                places, tags, real_day_sequence, added_place_ids, used_restaurant_ids)
            
            # 메타데이터 재계산
            final_day_lists.append(self._recalculate_metadata(mixed_places))
            
            real_day_sequence += 1 

        return {"optimized_places": final_day_lists}

    def _insert_dining_simulation(self, places, tags, day_seq, added_place_ids, used_restaurant_ids):
        new_schedule = []
        current_time = 540 # 09:00
        
        # One attempt per meal. The optional tag fallback costs at most one extra search.
        meals = [(690, "점심"), (1050, "저녁")]
        for place in places:
            p_id = place.get('id') or place.get('place_id')
            if p_id in added_place_ids:
                continue
            added_place_ids.add(p_id)
            place['day'] = day_seq
            new_schedule.append(place)
            current_time += place.get('duration_min', 90)

            while meals and current_time >= meals[0][0]:
                _, meal_type = meals.pop(0)
                restaurant = self._nearby_meal(place, meal_type, tags, used_restaurant_ids)
                if restaurant and restaurant['id'] not in added_place_ids:
                    added_place_ids.add(restaurant['id'])
                    restaurant['day'] = day_seq
                    new_schedule.append(restaurant)
                    current_time += restaurant['duration_min']
        return new_schedule

    def _nearby_meal(self, place, meal_type, tags, used_restaurant_ids):
        if not self.recommender.gmaps:
            return None
        generic = f"{meal_type} 맛집"
        tagged = self.recommender._get_keyword_from_tags(tags, generic)
        for keyword in dict.fromkeys((tagged, generic)):
            match = self._find_restaurant(place, keyword, 3.0, used_restaurant_ids)
            if match:
                used_restaurant_ids.add(match.get('place_id'))
                return self._format_restaurant(match, place, meal_type)
        return None

    def _find_restaurant(self, location, keyword, dist_limit, exclude_ids=frozenset()):
        """거리 안의 첫 식당을 고른다. exclude_ids 는 읽기만 하며, 고른 식당은 부른 쪽이 기록한다."""
        # 반경은 km 숫자여야 한다. 잘못된 인자(예: tags 목록)는 조용히 삼키지 않고 바로 실패시킨다.
        if isinstance(dist_limit, bool) or not isinstance(dist_limit, (int, float)):
            raise TypeError(f"dist_limit must be a number (km), got {type(dist_limit).__name__}")
        radius_meter = int(dist_limit * 1000) + 2000

        try:
            response = self.recommender.gmaps.search_restaurants(
                query=keyword,
                location=(location['lat'], location['lng']),
                radius=radius_meter,
            )
            results = response.get('results', [])
            
            for candidate in results:
                if candidate.get('place_id') in exclude_ids:
                    continue
                
                cand_lat = candidate['geometry']['location']['lat']
                cand_lng = candidate['geometry']['location']['lng']
                
                dist = geodesic(
                    (location['lat'], location['lng']),
                    (cand_lat, cand_lng)
                ).km
                
                if dist <= dist_limit:
                    return candidate
            return None
        except Exception as e:
            # 예외 메시지에 요청 URL(키 포함)이 섞일 수 있어 타입만 남긴다.
            print(f"   ⚠️ 식당 검색 실패 ({type(e).__name__})")
            return None

    def _format_restaurant(self, pick, location, meal_type):
        # API 키를 응답에 싣지 않는다: 사진은 photo_reference 만 내려주고 URL 은 비운다.
        photo = (pick.get('photos') or [{}])[0]
        photo_url = ""

        return {
            "id": f"dining_{location['id']}_{meal_type}",
            "place_id": pick.get("place_id"),
            "name": pick.get('name'),
            "region": location.get('region', ""),
            "lat": pick['geometry']['location']['lat'],
            "lng": pick['geometry']['location']['lng'],
            "rating": pick.get('rating', 0.0),
            "reviews": pick.get('user_ratings_total', 0),
            "type": "restaurant",
            "vicinity": pick.get('formatted_address') or pick.get('vicinity', ""),
            "photoUrl": photo_url,
            "photo_reference": photo.get('photo_reference'),
            **photo_credit(photo),
            "duration_min": 60 if meal_type == "점심" else 90,
            "best_time": "Lunch" if meal_type == "점심" else "Dinner",
            "day": 0, 
            "visit_order": 0,
            "dist_from_prev_km": 0.0
        }

    def _recalculate_metadata(self, places):
        for i, place in enumerate(places):
            place['visit_order'] = i + 1
            if i == 0:
                place['dist_from_prev_km'] = 0.0
            else:
                prev = places[i-1]
                if prev.get('lat') and place.get('lat'):
                    dist = geodesic(
                        (prev['lat'], prev['lng']),
                        (place['lat'], place['lng'])
                    ).km
                    place['dist_from_prev_km'] = round(dist, 2)
                else:
                    place['dist_from_prev_km'] = 0.0
        return places
