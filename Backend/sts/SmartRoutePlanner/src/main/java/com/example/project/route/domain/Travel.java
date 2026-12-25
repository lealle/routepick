package com.example.project.route.domain;

import jakarta.persistence.Embeddable;

/**
 * 한 구간의 이동. 저장과 요청, 응답에 같은 모양을 씁니다.
 *
 * @param mode   WALK, TRANSIT, BUS, CAR
 * @param min    분. Google에서 받은 시간은 저장할 수 없어 비워 둡니다.
 * @param source min의 출처. manual 또는 transitous
 */
@Embeddable
public record Travel(String mode, Integer min, String source) {
}
