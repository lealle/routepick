"""Small Places API (New) client for the itinerary and dining services."""
import json
import urllib.request
from urllib.parse import quote


class PlacesClient:
    BASE = "https://places.googleapis.com/v1/places"
    FIELDS = ("id", "displayName", "location", "formattedAddress", "rating",
              "userRatingCount", "photos")

    def __init__(self, key):
        self._key = key

    def _request(self, suffix, mask, payload=None):
        request = urllib.request.Request(
            self.BASE + suffix,
            data=json.dumps(payload).encode() if payload is not None else None,
            headers={"Content-Type": "application/json", "X-Goog-Api-Key": self._key,
                     "X-Goog-FieldMask": mask},
        )
        with urllib.request.urlopen(request, timeout=6) as response:
            return json.loads(response.read())

    def search_restaurants(self, *, query, location, radius):
        lat, lng = location
        data = self._request(":searchText", ",".join("places." + f for f in self.FIELDS), {
            "textQuery": query, "languageCode": "ko", "includedType": "restaurant",
            "pageSize": 20,
            "locationBias": {"circle": {"center": {"latitude": lat, "longitude": lng},
                                        "radius": radius}},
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
                "photos": [{"photo_reference": p["name"]} for p in item.get("photos", []) if p.get("name")],
            })
        return {"results": results}

    def photo_name(self, place_id):
        data = self._request("/" + quote(place_id, safe=""), "photos")
        return next((p["name"] for p in data.get("photos", []) if p.get("name")), None)
