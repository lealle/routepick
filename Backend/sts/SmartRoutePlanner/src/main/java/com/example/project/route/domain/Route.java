package com.example.project.route.domain;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

import com.example.project.member.domain.TravelUser;
import com.example.project.place.domain.Place;

import org.hibernate.annotations.ColumnDefault;

import jakarta.persistence.CascadeType;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.OneToMany;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.Setter;

@Entity
@Table(name = "route")
@Getter
@Setter
public class Route {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /**
     * TravelUser와의 연관관계
     * Route N : 1 User
     */
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "memberid", nullable = false)
    private TravelUser user;

    private String title;

    private LocalDate startDate;
    private LocalDate endDate;

    private int totalDays;

    /**
     * 공개 여부. 공개 일정은 공유 링크(/mapdetail/{id})로 누구나 상세를 볼 수 있고,
     * 비공개 일정은 작성자만 볼 수 있습니다.
     * <ul>
     *   <li>새 일정: 자바 기본값 false 로 저장되어 <b>비공개</b>로 시작합니다.</li>
     *   <li>기존 일정: 컬럼이 추가될 때 DB 기본값 1(공개)로 채워져, 이미 보낸 공유 링크가 계속 열립니다.
     *       (ddl-auto=update 는 {@code default 1 not null} 로 컬럼을 추가합니다. 수동 SQL: docs/upgrade/W2-route-public-flag.sql)</li>
     * </ul>
     */
    @Column(name = "is_public", nullable = false)
    @ColumnDefault("1")
    private boolean isPublic = false;

    @OneToMany(mappedBy = "route", cascade = CascadeType.ALL)
    private List<RoutePlace> routePlaces = new ArrayList<>();
}
