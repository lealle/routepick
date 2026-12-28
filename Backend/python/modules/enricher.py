import json
import logging
import time
import re
import google.generativeai as genai
from google.api_core.exceptions import ResourceExhausted, ServiceUnavailable
from modules.places_v1 import photo_credit

logger = logging.getLogger("gemini")

# Google이 모델을 내리면 404로 거절하고 화면에는 기본값이 나온다. 로그에 status=404가 보이면 이 이름을 바꾼다.
MODEL = "gemini-3.5-flash-lite"
# 한 번 부를 때의 제한(초). 정하지 않으면 라이브러리가 600초까지 기다린다.
CALL_SECONDS = 20
# 다시 부르려고 기다리는 시간까지 합친 제한(초). Spring은 90초가 지나면 답을 받지 않는다.
TOTAL_SECONDS = 60


def log_failure(task, error):
    """작업, 오류 종류, 상태 코드만 남긴다. 오류 글에는 장소명이나 키가 섞일 수 있고, print()는 providers_entry.py가 버린다."""
    logger.warning("Gemini failed: %s %s status=%s", task, type(error).__name__, getattr(error, "code", None))


class PlaceProcessor:
    def __init__(self, api_key):
        self.api_key = api_key
        self.model = None
        if self.api_key:
            try:
                genai.configure(api_key=self.api_key)
                self.model = genai.GenerativeModel(MODEL)
            except Exception as e:
                log_failure("init", e)

    def process(self, raw_data_list):
        # 1. 데이터 구조화
        structured_places = self.structure(raw_data_list)
        # 2. AI 분석 (재시도 로직 포함)
        final_places = self._enrich_with_ai(structured_places)
        return final_places

    def structure(self, raw_list):
        """외부 호출 없이 장소 필드를 통일한다. 체류시간·추천시간대는 받은 값이나 기본값을 쓴다."""
        structured_list = []
        for raw in raw_list:
            lat = raw.get('lat')
            lng = raw.get('lng')
            if lat is None and 'gps_coordinates' in raw:
                lat = raw['gps_coordinates'].get('latitude')
                lng = raw['gps_coordinates'].get('longitude')
            
            if lat is None or lng is None: continue

            item = {
                "id": raw.get('id') or raw.get('place_id'),
                "name": raw.get('name') or raw.get('title'),
                "lat": lat,
                "lng": lng,
                "type": raw.get('type', 'tourist_spot'),
                "region": raw.get('region', ""),
                "rating": raw.get('rating', 0.0),
                "reviews": raw.get('reviews', 0),
                "vicinity": raw.get('vicinity') or raw.get('address', ""),
                "photoUrl": raw.get('photoUrl') or raw.get('thumbnail'),
                "duration_min": raw.get('duration_min', 90),
                "best_time": raw.get('best_time', 'Anytime')
            }
            # 저장에 쓰는 Google ID·주소와 화면에 쓰는 사진 참조·출처는 원래 이름 그대로 넘긴다.
            for key in ("place_id", "placeId", "formatted_address",
                        "photoReferences", "photo_reference", "html_attributions"):
                if raw.get(key):
                    item[key] = raw[key]
            # photoUrl은 첫 사진으로 만들므로 그 사진의 출처(이름·링크)만 남긴다.
            item.update(photo_credit((raw.get("photos") or [{}])[0]))
            structured_list.append(item)
        return structured_list

    def _enrich_with_ai(self, places):
        if not self.model or not places:
            return places

        max_retries = 3
        retry_count = 0
        
        place_names = [p['name'] for p in places]
        prompt = f"""
        Analyze these places for travel planning:
        List: {', '.join(place_names)}

        Task:
        1. Estimate typical visit duration in minutes (integer).
        2. Suggest best visit time (Morning, Afternoon, Night, or Anytime).

        Output Rules:
        - Return ONLY a valid JSON object.
        - Key: Place Name (exact match).
        - Value: {{ "duration": int, "best_time": string }}
        - No markdown formatting.
        """

        deadline = time.monotonic() + TOTAL_SECONDS
        while retry_count < max_retries:
            try:
                # 기본적으로 2초는 무조건 대기 (과부하 방지)
                time.sleep(2)
                
                # retry=None: 라이브러리가 503에 스스로 다시 부르지 않게 해, 호출은 max_retries 번을 넘지 않는다.
                response = self.model.generate_content(
                    prompt, request_options={"timeout": CALL_SECONDS, "retry": None})
                text = response.text.replace("```json", "").replace("```", "").strip()
                ai_data = json.loads(text)

                for p in places:
                    name = p['name']
                    if name in ai_data:
                        data = ai_data[name]
                        p['duration_min'] = int(data.get('duration', 60))
                        p['best_time'] = data.get('best_time', 'Anytime')
                
                # 성공하면 루프 종료
                break 

            except ResourceExhausted as e:
                # 429 에러(한도 초과) 발생 시
                retry_count += 1
                wait_time = 30 # 기본 대기 30초
                
                # 에러 메시지에서 "retry in X s" 숫자 추출
                error_msg = str(e)
                match = re.search(r'retry in (\d+(\.\d+)?)s', error_msg)
                if match:
                    # 구글이 시키는 시간 + 1초 여유
                    wait_time = float(match.group(1)) + 1.0

                # 더 부를 수 없으면 기다리지 않고 기본값을 쓴다
                if retry_count >= max_retries or time.monotonic() + wait_time > deadline:
                    log_failure("places", e)
                    break

                print(f"⏳ [API 한도 초과] {wait_time:.1f}초 대기 후 재시도합니다... ({retry_count}/{max_retries})")
                
                # 여기서 실제로 기다림!
                time.sleep(wait_time)
                
            except Exception as e:
                log_failure("places", e)
                break 

        return places