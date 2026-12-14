package com.example.project.place.service;

import java.net.URI;
import java.util.Collections;
import java.util.List;

import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.util.UriComponentsBuilder;

import com.example.project.global.cache.CacheNames;
import com.example.project.global.exception.PlaceApiException;
import com.example.project.global.external.GoogleApiProperties;
import com.example.project.global.external.ResilientCaller;
import com.example.project.place.dto.PlaceRequestDto;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;

import lombok.Getter;
import lombok.Setter;

/**
 * GooglePlacesClient (New Places API)
 * -------------------------------------------------------
 * Google New Places API(v1) 기반 Place Details 조회
 *
 * Endpoint:
 *   GET https://places.googleapis.com/v1/places/{placeId}
 *
 * 특징:
 *   - 프론트 Google Maps JS placeId와 100% 호환
 *   - fields는 Header(X-Goog-FieldMask)로 지정
 */
@Service
public class GooglePlacesClient {

    private final RestTemplate restTemplate;
    private final ResilientCaller caller;
    private final String apiKey;
    private final String baseUrl;

    public GooglePlacesClient(@Qualifier("googleRestTemplate") RestTemplate restTemplate,
                              @Qualifier("googlePlacesCaller") ResilientCaller caller,
                              GoogleApiProperties props,
                              @Value("${google.places.api-key}") String apiKey) {
        this.restTemplate = restTemplate;
        this.caller = caller;
        this.baseUrl = props.placesBaseUrl();
        this.apiKey = apiKey;
    }

    /**
     * placeId 기반 Google Place Details 조회 (New API)
     * <p>
     * 타임아웃·5xx는 재시도하고, 실패가 계속되면 서킷이 열려 바로 503으로 응답합니다.
     * 없는 placeId(404 등 4xx)는 재시도 없이 {@link PlaceApiException}(400)입니다.
     * <p>
     * 성공한 응답만 placeId 키로 잠깐(기본 1시간) 캐시합니다. 실패(예외)는 캐시하지 않습니다.
     * {@code sync = true}: 같은 placeId를 여러 요청이 동시에 처음 부르면 Google 호출은 하나만 나가고
     * 나머지는 그 결과를 기다려 받습니다(같은 서버 안에서). 캐시는 재시도·서킷 브레이커 바깥에 있어서
     * 캐시 적중은 Google 호출 수에도, 서킷 실패율 계산에도 들어가지 않습니다.
     */
    @Cacheable(cacheNames = CacheNames.PLACE_DETAILS, key = "#placeId", sync = true)
    public PlaceRequestDto fetchPlaceDetails(String placeId) {

        // placeId는 경로 변수로 인코딩해서 넣습니다 ("../" 같은 값이 경로를 바꾸지 못하게).
        URI url = UriComponentsBuilder.fromHttpUrl(baseUrl)
                .path("/v1/places/{placeId}")
                .queryParam("languageCode", "ko")
                .build(placeId);

        HttpHeaders headers = new HttpHeaders();
        headers.set("X-Goog-Api-Key", apiKey);
        headers.set(
                "X-Goog-FieldMask",
                String.join(",",
                        "id",
                        "displayName",
                        "formattedAddress",
                        "location",
                        "rating",
                        "userRatingCount",
                        "types",
                        "photos"
                )
        );

        HttpEntity<Void> entity = new HttpEntity<>(headers);

        ResponseEntity<PlaceDetailsResponse> responseEntity;
        try {
            responseEntity = caller.call(() -> restTemplate.exchange(
                    url,
                    HttpMethod.GET,
                    entity,
                    PlaceDetailsResponse.class
            ));
        } catch (HttpClientErrorException e) {
            // 4xx: 잘못된 placeId 등 요청 문제. 재시도해도 같은 결과입니다.
            throw new PlaceApiException(
                    "Google Place Details 요청 실패(" + e.getStatusCode().value() + "), placeId=" + placeId, e);
        }

        PlaceDetailsResponse response = responseEntity.getBody();

        if (response == null) {
            throw new PlaceApiException("Google New Places API 응답이 null입니다.");
        }

        // New API는 status 필드 없음 → id 존재 여부로 판단
        if (response.getId() == null) {
            throw new PlaceApiException(
                    "Google Place Details NOT_FOUND, placeId=" + placeId
            );
        }

        // ---------------- DTO 변환 ----------------
        PlaceRequestDto dto = new PlaceRequestDto();

        dto.setGooglePlaceId(response.getId());
        dto.setName(response.getDisplayName() != null
                ? response.getDisplayName().getText()
                : null);
        dto.setFormattedAddress(response.getFormattedAddress());

        if (response.getLocation() != null) {
            dto.setLat(response.getLocation().getLatitude());
            dto.setLng(response.getLocation().getLongitude());
        }

        dto.setRating(response.getRating());
        dto.setUserRatingsTotal(response.getUserRatingCount());
        dto.setTypes(response.getTypes() != null
                ? response.getTypes()
                : Collections.emptyList());

        // 사진 (첫 장만 사용)
        if (response.getPhotos() != null && !response.getPhotos().isEmpty()) {
            Photo photo = response.getPhotos().get(0);
            dto.setPhotoReferences(
                    List.of(photo.getName())
            );
            dto.setHtmlAttributions(Collections.emptyList());
            dto.setPhotoWidth(0);
            dto.setPhotoHeight(0);
        } else {
            dto.setPhotoReferences(Collections.emptyList());
            dto.setHtmlAttributions(Collections.emptyList());
            dto.setPhotoWidth(0);
            dto.setPhotoHeight(0);
        }

        return dto;
    }

    // ---------------- New Places API 응답 매핑 ----------------

    @Getter
    @Setter
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class PlaceDetailsResponse {

        private String id;

        private DisplayName displayName;

        private String formattedAddress;

        private Location location;

        private double rating;

        private int userRatingCount;

        private List<String> types;

        private List<Photo> photos;
    }

    @Getter
    @Setter
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class DisplayName {
        private String text;
        private String languageCode;
    }

    @Getter
    @Setter
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class Location {
        private double latitude;
        private double longitude;
    }

    @Getter
    @Setter
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class Photo {
        // New API 사진은 name으로 식별
        private String name;
    }
}
