"""Small Places API (New) client for the itinerary and dining services.

Text Search (New): https://developers.google.com/maps/documentation/places/web-service/text-search
The API key travels only in the X-Goog-Api-Key header, never in a URL.
"""
import contextlib
import contextvars
import json
import logging
import urllib.request

logger = logging.getLogger("places")

# 지금 처리하는 요청에 남은 호출 수 [n]. 상한이 없으면 None. 클라이언트는 여러 요청이 함께 쓰므로 self 에 두지 않는다.
_calls_left = contextvars.ContextVar("places_calls_left", default=None)


class PlacesCallLimitError(Exception):
    """call_limit 으로 정한 횟수를 다 썼다. Google 은 부르지 않았다."""


@contextlib.contextmanager
def call_limit(limit):
    """블록 안에서 Places 를 limit 번까지만 부른다. 그 뒤의 호출은 실패한 검색과 같게 처리된다."""
    token = _calls_left.set([limit])
    try:
        yield
    finally:
        _calls_left.reset(token)


class PlacesSearchError(Exception):
    """Places could not be searched. Not the same as a search that found nothing.

    server.py answers it with 502 and CODE. It carries no provider text, URL, key or query.
    Raise it with `from None` so that a traceback does not print the original error either.
    """
    CODE = "PLACES_SEARCH_FAILED"

    def __init__(self):
        super().__init__(self.CODE)


def log_search_failure(error):
    """Log the error type and HTTP status only. providers_entry.py discards stdout, so print() is not enough."""
    logger.warning("Places search failed: %s status=%s", type(error).__name__, getattr(error, "code", None))


class PlacesClient:
    BASE = "https://places.googleapis.com/v1/places"
    FIELDS = ("id", "displayName", "location", "formattedAddress", "rating",
              "userRatingCount", "photos")
    # Text Search (New) returns at most 60 results over 3 pages of 20.
    PAGE_SIZE = 20
    MAX_RESULTS = 60

    def __init__(self, key):
        self._key = key

    def _request(self, suffix, mask, payload=None):
        left = _calls_left.get()
        if left is not None:
            if left[0] <= 0:
                raise PlacesCallLimitError()
            left[0] -= 1
        request = urllib.request.Request(
            self.BASE + suffix,
            data=json.dumps(payload).encode() if payload is not None else None,
            headers={"Content-Type": "application/json", "X-Goog-Api-Key": self._key,
                     "X-Goog-FieldMask": mask},
        )
        with urllib.request.urlopen(request, timeout=6) as response:
            return json.loads(response.read())

    @staticmethod
    def _bias(location, radius):
        lat, lng = location
        return {"circle": {"center": {"latitude": lat, "longitude": lng}, "radius": radius}}

    def search_restaurants(self, *, query, location, radius):
        data = self._request(":searchText", ",".join("places." + f for f in self.FIELDS), {
            "textQuery": query, "languageCode": "ko", "includedType": "restaurant",
            "pageSize": 20,
            "locationBias": self._bias(location, radius),
        })
        # Preserve the local itinerary format and the generator's exact distance filter.
        results = []
        for item in data.get("places", []):
            point = item.get("location", {})
            if not item.get("id") or "latitude" not in point or "longitude" not in point:
                continue
            results.append({
                "place_id": item["id"], "name": item.get("displayName", {}).get("text", ""),
                "geometry": {"location": {"lat": point["latitude"], "lng": point["longitude"]}},
                "rating": item.get("rating", 0), "user_ratings_total": item.get("userRatingCount", 0),
                "formatted_address": item.get("formattedAddress", ""),
                "photos": [
                    {"photo_reference": p["name"], "authorAttributions": p.get("authorAttributions", []),
                     "googleMapsUri": p.get("googleMapsUri")}
                    for p in item.get("photos", []) if p.get("name")],
            })
        return {"results": results}

    def iter_text_search(self, query, *, limit=MAX_RESULTS, fields=FIELDS, included_type=None,
                         location=None, radius=None):
        """Yield pages of raw Place objects, following nextPageToken.

        Stops at `limit` results (capped at 60), when no token is returned, or as soon
        as the caller stops iterating, so no page is fetched that is not consumed.
        """
        limit = min(limit, self.MAX_RESULTS)
        mask = ",".join(["places." + f for f in fields] + ["nextPageToken"])
        payload = {"textQuery": query, "languageCode": "ko", "pageSize": self.PAGE_SIZE}
        if included_type:
            payload["includedType"] = included_type
        if location is not None:
            payload["locationBias"] = self._bias(location, radius)
        seen = 0
        while seen < limit:
            data = self._request(":searchText", mask, payload)
            page = data.get("places", [])[:limit - seen]
            seen += len(page)
            yield page
            token = data.get("nextPageToken")
            if not token or not page:
                return
            # Only pageToken may change between pages; everything else stays identical.
            payload = {**payload, "pageToken": token}


def photo_credit(photo):
    """사진 출처(작성자, Google 지도의 원본 링크)를 응답에 넣을 항목으로 만든다. 출처가 없으면 빈 dict 다.

    Google 정책상 사진을 보여줄 때마다 작성자와 원본 링크를 함께 표시해야 한다.
    화면이 쓰는 값만 남기며, 모양은 화면(mapsPlaces.js)의 photos 와 같다.
    """
    authors = [
        {key: author[key] for key in ("displayName", "uri") if author.get(key)}
        for author in photo.get("authorAttributions") or []
    ]
    source = {"googleMapsUri": photo["googleMapsUri"]} if photo.get("googleMapsUri") else {}
    return {"photos": [{"authorAttributions": authors, **source}]} if authors or source else {}


def place_summary(item):
    """Flatten a Places (New) object. Returns None when the id or coordinates are missing."""
    point = item.get("location") or {}
    if not item.get("id") or "latitude" not in point or "longitude" not in point:
        return None
    photo = next((p for p in item.get("photos", []) if p.get("name")), {})
    return {
        "id": item["id"],
        "name": (item.get("displayName") or {}).get("text", ""),
        "lat": float(point["latitude"]),
        "lng": float(point["longitude"]),
        "address": item.get("formattedAddress", ""),
        "rating": item.get("rating", 0.0),
        "reviews": int(item.get("userRatingCount", 0)),
        "photo_reference": photo.get("name"),
        "photo_credit": photo_credit(photo),
    }
