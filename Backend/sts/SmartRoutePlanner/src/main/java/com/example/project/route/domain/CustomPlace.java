package com.example.project.route.domain;

import jakarta.persistence.Embeddable;

/** 회원이 지도에서 직접 찍은 장소. Google에서 받은 값이 아니므로 이름과 좌표를 저장합니다. */
@Embeddable
public record CustomPlace(String name, Double lat, Double lng) {
}
