from modules.places_v1 import PlacesClient, PlacesSearchError, log_search_failure, place_summary

# /nearby 식사 검색 1회로 화면이 쓰는 값을 모두 받는다(상세·사진 이름 조회를 따로 하지 않는다).
# rating·userRatingCount·전화·웹사이트·영업시간은 Text Search Enterprise 필드다.
# https://developers.google.com/maps/documentation/places/web-service/data-fields
DINING_FIELDS = PlacesClient.FIELDS + (
    "primaryTypeDisplayName", "nationalPhoneNumber", "websiteUri",
    "regularOpeningHours.weekdayDescriptions")
# SerpApi 의 15z 지도 범위와 비슷한 검색 편향 반경(미터)
NEARBY_RADIUS_M = 1500


class PlaceRecommender:
    def __init__(self, maps_key=None):
        self.maps_key = maps_key

        # [NEW] 1. 태그 -> 맛집 검색어 매핑 규칙 추가
        self.DINING_KEYWORDS = {
            "👨‍👩‍👧 부모님과 가기 좋아요": "Minimize walking. Prioritize comfort and accessibility.",
            "🧍 혼자 여행하기 좋아요": "Focus on solo-friendly spots and bar-seating restaurants.",
            "👩 친구와 가기 좋아요": "High energy, trendy spots, photo zones.",
            "👩‍👧 아이와 함께 가기 좋아요": "Kids-friendly, safe environments, parks.",
            "💏 데이트하기 좋은": "Romantic atmosphere, night views, couple-friendly.",
            "😊 감성적인 / 잔잔한": "Cozy vibes, aesthetic interiors, relaxing.",
            "🤫 조용한 / 한적한": "Hidden gems, peaceful, less crowded.",
            "📷 인스타 감성 / 사진 맛집": "Visually stunning photo spots, instagrammable decor.",
            "🌃 야경이 예쁜": "Night views, observatories, evening spots.",
            "🍽️ 맛집 탐방": "Famous local restaurants, waiting lines worthy.",
            #"☕ 카페 투어": "Famous cafes, specialty coffee, deserts.",
            "🤸 액티비티": "Active experiences, sports, outdoor activities.",
            "🛍️ 쇼핑하기 좋은": "Shopping districts, malls, souvenirs.",
        }
        if not maps_key:
            print("⚠️ GOOGLE_MAPS_API_KEY 가 없습니다. 맛집 검색 기능이 비활성화됩니다.")

        self.gmaps = PlacesClient(maps_key) if maps_key else None

    # [NEW] 2. 태그 분석 헬퍼 함수 추가
    def _get_keyword_from_tags(self, tags, base_keyword="맛집"):
        if not tags:
            return base_keyword

        adjectives = []
        for tag in tags:
            for key, search_word in self.DINING_KEYWORDS.items():
                if key in tag:
                    adjectives.append(search_word)
                    break 

        if adjectives:
            prefix = " ".join(adjectives[:2])
            return f"{prefix} {base_keyword}"
        return base_keyword

    def get_dining_recommendations(self, itinerary):
        if not self.gmaps or not itinerary:
            return []

        print("🍽️ [점심/저녁] 동선 기반 맛집 검색 중...")

        flat_dining_list = []
        failed = False

        for day_key, data in itinerary.items():
            places = data['places']
            if not places: continue

            # --- 타겟 장소 선정 ---
            target_places_with_label = []
            count = len(places)

            lunch_idx = 1 if count >= 3 else 0
            target_places_with_label.append({"place": places[lunch_idx], "meal_type": "점심 추천"})

            if count >= 2:
                target_places_with_label.append({"place": places[-1], "meal_type": "저녁 추천"})

            for item in target_places_with_label:
                place = item["place"]
                meal_label = item["meal_type"]

                lat = place.get('lat')
                lng = place.get('lng')
                if lat is None or lng is None: continue

                name = place.get('name')
                # 이름이 없어도 위치는 알고 있으므로 좌표만으로 찾는다.
                query = f"{name} 근처 맛집" if name and name.strip() else "맛집"
                pages = self.gmaps.iter_text_search(
                    query, limit=PlacesClient.PAGE_SIZE, fields=DINING_FIELDS,
                    included_type="restaurant", location=(lat, lng), radius=NEARBY_RADIUS_M)
                try:
                    raw = next(pages, [])
                except Exception as e:
                    log_search_failure(e)
                    failed = True
                    continue
                finally:
                    pages.close()

                if not raw:
                    print(f"   ❌ [{day_key} {meal_label}] 맛집 검색 결과 없음")
                    continue

                valid = []
                for r in raw:
                    summary = place_summary(r)
                    if summary and summary["rating"] and summary["reviews"] >= 5:  # 리뷰 5개 이상
                        valid.append((summary, r))
                valid.sort(key=lambda x: (x[0]["rating"], x[0]["reviews"]), reverse=True)

                if not valid:
                    print(f"   💨 [{day_key} {meal_label}] 검색 결과 필터링됨 (리뷰 부족)")
                    continue

                pick, r = valid[0]
                flat_dining_list.append({
                    "place_id": pick["id"],
                    "name": pick["name"],
                    "category": (r.get("primaryTypeDisplayName") or {}).get("text") or "음식점",
                    "meal_type": meal_label,
                    "vicinity": pick["address"],
                    "rating": pick["rating"],
                    "reviews": pick["reviews"],
                    "formatted_phone_number": r.get("nationalPhoneNumber"),
                    "website": r.get("websiteUri"),
                    "opening_hours": (r.get("regularOpeningHours") or {}).get("weekdayDescriptions", []),
                    "lat": pick["lat"],
                    "lng": pick["lng"],
                    # API 키가 든 사진 URL 은 만들지 않는다. 화면이 photo_reference 로 그린다.
                    "photoUrl": None,
                    "photo_reference": pick["photo_reference"],
                    **pick["photo_credit"],
                    "detail_photos": [],
                })
                print(f"   ⭐ [{day_key} {meal_label}] 맛집 선정")

        # 일부라도 찾았으면 돌려준다. 하나도 없는데 실패한 검색이 있으면 '결과 없음'이라고 할 수 없다.
        if failed and not flat_dining_list:
            raise PlacesSearchError()
        return flat_dining_list
