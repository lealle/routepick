package com.example.project.route.domain;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

import com.example.project.member.domain.TravelUser;
import com.example.project.place.domain.Place;

import org.hibernate.annotations.ColumnDefault;
import org.hibernate.annotations.DynamicUpdate;

import com.fasterxml.jackson.annotation.JsonIgnore;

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
import jakarta.persistence.UniqueConstraint;
import lombok.Getter;
import lombok.Setter;

@Entity
@DynamicUpdate // 바뀐 열만 저장해, 동시에 처리한 공개 설정과 일정 수정이 서로를 되돌리지 않는다
@Table(name = "route",
        uniqueConstraints = @UniqueConstraint(name = "uk_route_save_key", columnNames = "save_key"))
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

    /**
     * 저장 요청을 구분하는 값(사용자 번호와 Idempotency-Key의 해시). 키 없이 만든 일정과 기존 일정은 null입니다.
     * (Oracle·H2 모두 유니크 열 하나에는 NULL 여러 개를 허용합니다. 사용자 번호와 묶은 복합 유니크는 허용하지 않습니다.)
     */
    @JsonIgnore
    @Column(name = "save_key", length = 64, updatable = false)
    private String saveKey;

    /** 만들 때 받은 내용의 해시. 같은 키의 재시도가 같은 내용인지 비교하며, 일정을 고쳐도 바꾸지 않습니다. */
    @JsonIgnore
    @Column(name = "save_hash", length = 64, updatable = false)
    private String saveHash;

    /**
     * 제목·기간·장소를 고칠 때마다 1씩 늘어납니다. 화면이 열 때 받은 값과 다르면 다른 창에서 먼저 고친 것입니다.
     * 공개 여부만 바꾸면 늘지 않습니다. 기존 일정은 0입니다(수동 SQL: docs/upgrade/N16-route-edit-version.sql).
     */
    @JsonIgnore
    @Column(name = "edit_version", nullable = false)
    @ColumnDefault("0")
    private long editVersion;

    @OneToMany(mappedBy = "route", cascade = CascadeType.ALL)
    private List<RoutePlace> routePlaces = new ArrayList<>();

    @JsonIgnore
    @OneToMany(mappedBy = "route", cascade = CascadeType.ALL, orphanRemoval = true)
    private List<RouteDay> routeDays = new ArrayList<>();
}
