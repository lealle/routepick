package com.example.project.place.domain;

import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import lombok.Getter;
import lombok.Setter;

/**
 * 일정에 담은 Google 장소. Google 정책상 기한 없이 저장할 수 있는 장소 ID만 둡니다.
 * 이름, 주소, 좌표, 평점, 사진은 화면이 장소 ID로 새로 받습니다. 여기에 열을 더하지 않습니다.
 * https://developers.google.com/maps/documentation/places/web-service/policies
 */
@Entity
@Table(name = "place",
        uniqueConstraints = @UniqueConstraint(name = "uk_place_google_place_id", columnNames = "google_place_id"))
@Getter
@Setter
public class Place {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    private String googlePlaceId;
}
