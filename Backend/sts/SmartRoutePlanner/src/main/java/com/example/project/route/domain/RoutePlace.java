package com.example.project.route.domain;

import com.example.project.place.domain.Place;
import org.hibernate.annotations.ColumnDefault;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

/**
 * RoutePlace
 * ---------------------------------------
 * 하나의 일정(Route) 안에서 특정 장소(Place)를
 * 몇 일차(dayIndex), 몇 번째(orderIndex)에 방문하는지 기록하는 엔티티.
 *
 * 역할:
 *  - Route 1개에는 여러 RoutePlace가 연결됨
 *  - 각 RoutePlace는 특정 Place와 연결됨
 *  - dayIndex: 몇 일차인지
 *  - orderIndex: 해당 날짜에서 방문 순서
 *
 * 주의:
 *  - placeId를 Long 필드로 직접 저장하지 않고
 *    Place 엔티티와의 연관관계를 통해 관리한다.
 */
@Entity
@Table(name = "route_place")
@Getter
@Setter
public class RoutePlace {

    public static final String FIRST_PLAN = "A";
    /** 어느 안에도 들어가지 않은 장소 */
    public static final String SPARE = "S";

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /** 이 RoutePlace가 속한 일정 */
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "route_id", nullable = false)
    private Route route;

    /** 방문하는 장소 (Place 엔티티). 직접 찍은 장소면 null이고 custom이 있습니다. */
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "place_id")
    private Place place;

    @Embedded
    @AttributeOverride(name = "name", column = @Column(name = "custom_name", length = 100))
    @AttributeOverride(name = "lat", column = @Column(name = "custom_lat"))
    @AttributeOverride(name = "lng", column = @Column(name = "custom_lng"))
    private CustomPlace custom;

    /** 몇 일차인지 (1일부터 시작) */
    private int dayIndex;

    /** 해당 날짜에서 몇 번째 방문인지 */
    private int orderIndex;

    /** 들어 있는 안(A, B, C) 또는 SPARE. 그날 고른 안은 RouteDay.plan이고, 줄이 없으면 A입니다. */
    @Column(length = 1, nullable = false)
    @ColumnDefault("'A'")
    private String plan = FIRST_PLAN;

    /** 머무는 시간(분) */
    private Integer stayMin;

    /** 선택 장소인지. 기본은 필수 장소입니다. */
    @Column(name = "is_optional", nullable = false)
    @ColumnDefault("0")
    private boolean optional;

    /** 앞 장소(그날 첫 장소면 전날 숙소)에서 오는 이동 */
    @Embedded
    @AttributeOverride(name = "mode", column = @Column(name = "travel_mode", length = 10))
    @AttributeOverride(name = "min", column = @Column(name = "travel_min"))
    @AttributeOverride(name = "source", column = @Column(name = "travel_source", length = 20))
    private Travel travel;

    /** 그날 마지막 장소에서 숙소로 가는 이동 */
    @Embedded
    @AttributeOverride(name = "mode", column = @Column(name = "return_mode", length = 10))
    @AttributeOverride(name = "min", column = @Column(name = "return_min"))
    @AttributeOverride(name = "source", column = @Column(name = "return_source", length = 20))
    private Travel returnTravel;
}
