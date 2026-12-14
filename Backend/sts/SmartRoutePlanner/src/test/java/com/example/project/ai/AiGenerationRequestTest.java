package com.example.project.ai;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.example.project.ai.dto.AiGenerationRequest;

class AiGenerationRequestTest {

    @Test
    @DisplayName("공백·태그 순서·중복은 같은 조건으로 정리하고, 지역 순서는 유지한다")
    void normalizes() {
        AiGenerationRequest a = new AiGenerationRequest(List.of(" 서울", "부산 "), 2, List.of("카페", " 맛집", "카페"));

        AiGenerationRequest n = a.normalized();

        assertThat(n.destination()).containsExactly("서울", "부산");
        assertThat(n.tags()).containsExactly("맛집", "카페");
        assertThat(new AiGenerationRequest(List.of("서울", "부산"), 2, List.of("맛집", "카페")).normalized()).isEqualTo(n);
        assertThat(new AiGenerationRequest(List.of("부산", "서울"), 2, List.of("맛집", "카페")).normalized()).isNotEqualTo(n);
    }

    @Test
    @DisplayName("태그가 없으면 빈 목록")
    void nullTags() {
        assertThat(new AiGenerationRequest(List.of("제주"), 1, null).normalized().tags()).isEmpty();
    }
}
