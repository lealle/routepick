package com.example.project.place.domain;

import java.util.List;
import com.example.project.route.domain.Route;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

@Entity
@Getter
@Setter
// 같은 Google 장소가 두 줄로 저장되면 findOptionalByGooglePlaceId가 결과 2건으로 실패해
// 그 장소가 들어간 일정 저장이 계속 500이 됩니다. DB에서 한 줄만 허용합니다.
@Table(name = "place",
        uniqueConstraints = @UniqueConstraint(name = "uk_place_google_place_id", columnNames = "google_place_id"))
public class Place {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    private String googlePlaceId;
    private String name;
    private String formattedAddress;

    private double lat;
    private double lng;

    private double rating;
    private int userRatingsTotal;

    @ElementCollection 
    @CollectionTable(name = "place_types", joinColumns = @JoinColumn(name = "place_id"))
    @Column(name = "type")
    private List<String> types;

    // Google 정책상 사진 이름과 작성자는 저장할 수 없습니다. 화면이 googlePlaceId로 새로 받습니다.
    // 아래 두 값은 항상 0입니다. 기존 DB의 열이 NOT NULL이라 빼면 새 장소를 저장할 수 없어 남겨 둡니다.
    private int photoWidth;
    private int photoHeight;
    

}