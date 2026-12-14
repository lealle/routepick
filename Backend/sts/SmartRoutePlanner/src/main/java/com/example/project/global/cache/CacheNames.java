package com.example.project.global.cache;

/** 캐시 이름을 한곳에 모아 둡니다. 오타가 나면 {@link CacheConfig}가 없는 캐시로 보고 바로 실패합니다. */
public final class CacheNames {

    /** Google Place Details 응답. 키는 googlePlaceId 입니다. */
    public static final String PLACE_DETAILS = "placeDetails";

    private CacheNames() {
    }
}
