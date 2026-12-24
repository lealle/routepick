package com.example.project.place.service;

import java.net.URI;

import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestTemplate;
import org.springframework.web.util.UriComponentsBuilder;

import com.example.project.global.exception.PlaceApiException;
import com.example.project.global.external.GoogleApiProperties;
import com.example.project.global.external.ResilientCaller;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

import lombok.Getter;
import lombok.Setter;

/**
 * GooglePlacesClient (New Places API)
 * -------------------------------------------------------
 * Google New Places API(v1) 기반 장소 ID 확인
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
     * Google에 있는 장소인지 확인하고 지금 쓰는 장소 ID를 돌려줍니다. ID만 요청하므로 요금이 없습니다.
     * <p>
     * 타임아웃·5xx는 재시도하고, 실패가 계속되면 서킷이 열려 바로 503으로 응답합니다.
     * 없는 placeId(404 등 4xx)는 재시도 없이 {@link PlaceApiException}(400)입니다.
     */
    public String fetchPlaceId(String placeId) {

        // placeId는 경로 변수로 인코딩해서 넣습니다 ("../" 같은 값이 경로를 바꾸지 못하게).
        URI url = UriComponentsBuilder.fromHttpUrl(baseUrl)
                .path("/v1/places/{placeId}")
                .build(placeId);

        HttpHeaders headers = new HttpHeaders();
        headers.set("X-Goog-Api-Key", apiKey);
        headers.set("X-Goog-FieldMask", "id"); // 항목을 늘리면 유료가 되고, 다른 항목은 저장할 수도 없습니다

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

        return response.getId();
    }

    // ---------------- New Places API 응답 매핑 ----------------

    @Getter
    @Setter
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class PlaceDetailsResponse {

        private String id;
    }
}
