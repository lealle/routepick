package com.example.project.global.exception;

/**
 * 외부 API(Google 등)가 일시적으로 응답하지 않을 때 쓰는 예외.
 * <p>
 * 타임아웃, 5xx, 429, 서킷 브레이커 차단이 여기에 해당하며
 * {@code GlobalExceptionHandler}가 503 Service Unavailable로 바꿉니다.
 * 잘못된 placeId처럼 요청 자체가 틀린 경우는 {@link PlaceApiException}(400)으로 구분합니다.
 */
public class ExternalApiUnavailableException extends PlaceApiException {

    public ExternalApiUnavailableException(String message, Throwable cause) {
        super(message, cause);
    }
}
