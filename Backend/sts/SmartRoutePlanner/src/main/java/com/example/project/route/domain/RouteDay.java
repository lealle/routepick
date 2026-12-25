package com.example.project.route.domain;

import org.hibernate.annotations.ColumnDefault;

import com.example.project.place.domain.Place;

import jakarta.persistence.AttributeOverride;
import jakarta.persistence.Column;
import jakarta.persistence.Embedded;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

/** 일정의 하루에 딸린 값. 모두 기본값(A안, 나머지 빈 값)인 날은 줄이 없습니다. */
@Entity
@Table(name = "route_day",
        uniqueConstraints = @UniqueConstraint(name = "uk_route_day", columnNames = { "route_id", "day_index" }))
@Getter
@Setter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class RouteDay {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "route_id", nullable = false)
    private Route route;

    /** 몇 일차인지 (1일부터 시작) */
    private int dayIndex;

    /** HH:mm */
    @Column(length = 5)
    private String startTime;

    @Column(length = 5)
    private String endTime;

    /** 고른 안. 이 글자를 가진 RoutePlace가 그날의 일정입니다. */
    @Column(length = 1, nullable = false)
    @ColumnDefault("'A'")
    private String plan = RoutePlace.FIRST_PLAN;

    /** 그날에 있는 안의 글자를 이어 쓴 것(예: AB). 장소가 하나도 없는 안은 여기에만 남습니다. */
    @Column(length = 3, nullable = false)
    @ColumnDefault("'A'")
    private String plans = RoutePlace.FIRST_PLAN;

    /** 그날 밤 숙소. Google 장소면 lodgingPlace, 직접 찍은 곳이면 lodgingCustom */
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "lodging_place_id")
    private Place lodgingPlace;

    @Embedded
    @AttributeOverride(name = "name", column = @Column(name = "lodging_name", length = 100))
    @AttributeOverride(name = "lat", column = @Column(name = "lodging_lat"))
    @AttributeOverride(name = "lng", column = @Column(name = "lodging_lng"))
    private CustomPlace lodgingCustom;

    public RouteDay(Route route, int dayIndex) {
        this.route = route;
        this.dayIndex = dayIndex;
    }
}
