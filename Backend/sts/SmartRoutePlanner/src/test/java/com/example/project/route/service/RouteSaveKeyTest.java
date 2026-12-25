package com.example.project.route.service;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.util.List;

import org.junit.jupiter.api.Test;

import com.example.project.route.dto.RouteCreateRequestDto;
import com.example.project.route.dto.RouteCreateRequestDto.SimplePlaceDto;

class RouteSaveKeyTest {

    /** 서버를 바꾸기 전에 보낸 저장을 바꾼 뒤에 다시 보내도 같은 내용으로 알아봐야 합니다. */
    @Test
    void 새_값이_없는_요청의_해시는_전과_같다() {
        RouteCreateRequestDto dto = new RouteCreateRequestDto();
        dto.setTitle("가을 여행");
        dto.setStartDate(LocalDate.of(2026, 12, 1));
        dto.setEndDate(LocalDate.of(2026, 12, 2));
        dto.setPlaces(List.of(List.of(place("a"), place("b")), List.of()));

        assertThat(RouteSaveKey.of("00000000-0000-4000-8000-000000000000", 1, dto).hash())
                .isEqualTo("e261518832f595d74d7e2ffbfd1c78cea8feb4f6cdfbc9ef145db20bd5e90790");
    }

    private static SimplePlaceDto place(String id) {
        SimplePlaceDto place = new SimplePlaceDto();
        place.setPlaceId(id);
        return place;
    }
}
