package com.example.project.route.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.context.annotation.Import;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import com.example.project.member.domain.MemberLikeRoute;
import com.example.project.member.domain.TravelUser;
import com.example.project.member.repository.MemberLikeRouteRepository;
import com.example.project.member.repository.TravelUserRepository;
import com.example.project.place.domain.Place;
import com.example.project.place.repository.PlaceRepository;
import com.example.project.review.domain.Review;
import com.example.project.review.repository.ReviewRepository;
import com.example.project.route.domain.Route;
import com.example.project.route.domain.RoutePlace;
import com.example.project.route.repository.RoutePlaceRepository;
import com.example.project.route.repository.RouteRepository;

/**
 * 일정 삭제가 리뷰와 좋아요까지 한 트랜잭션에서 지우는지 실제 외래 키가 있는 H2로 확인합니다.
 * 테스트를 트랜잭션으로 감싸지 않아 서비스의 커밋과 롤백이 그대로 일어납니다.
 */
@DataJpaTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:routedeletion;MODE=Oracle;DB_CLOSE_DELAY=-1",
        "spring.jpa.hibernate.ddl-auto=create-drop"
})
@Import(RouteService.class)
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class RouteDeletionTest {

    @Autowired RouteService routeService;
    @Autowired TravelUserRepository users;
    @Autowired RouteRepository routes;
    @Autowired RoutePlaceRepository routePlaces;
    @Autowired PlaceRepository places;
    @Autowired ReviewRepository reviews;
    @Autowired MemberLikeRouteRepository likes;
    @Autowired JdbcTemplate jdbc;

    TravelUser owner;
    TravelUser other;
    Place place;
    Route target;
    Route kept;

    @BeforeEach
    void seed() {
        reviews.deleteAll();
        likes.deleteAll();
        routePlaces.deleteAll();
        routes.deleteAll();
        places.deleteAll();
        users.deleteAll();

        owner = users.save(TravelUser.builder().email("owner@example.invalid").password("x").build());
        other = users.save(TravelUser.builder().email("other@example.invalid").password("x").build());
        place = new Place();
        place.setGooglePlaceId("deletion-1");
        place.setName("place");
        place = places.save(place);

        target = route("target");
        kept = route("kept");
        review(kept, other);
        like(kept, other);
    }

    @Test
    void 다른_회원의_리뷰만_있는_일정을_지운다() {
        review(target, other);

        routeService.deleteRoute(target.getId(), owner.getId());

        assertOnlyKeptRouteRemains();
    }

    @Test
    void 다른_회원의_좋아요만_있는_일정을_지운다() {
        like(target, other);

        routeService.deleteRoute(target.getId(), owner.getId());

        assertOnlyKeptRouteRemains();
    }

    @Test
    void 리뷰와_좋아요가_여러_개_있는_일정을_지운다() {
        addTwoReviewsAndTwoLikes();

        routeService.deleteRoute(target.getId(), owner.getId());

        assertOnlyKeptRouteRemains();
    }

    @Test
    void 작성자가_아니면_거절하고_아무것도_지우지_않는다() {
        addTwoReviewsAndTwoLikes();

        assertThatThrownBy(() -> routeService.deleteRoute(target.getId(), other.getId()))
                .isInstanceOf(AccessDeniedException.class);

        assertNothingDeleted();
    }

    @Test
    void 마지막_단계에서_실패하면_먼저_지운_리뷰와_좋아요도_되돌린다() {
        addTwoReviewsAndTwoLikes();
        // 일정을 가리키는 줄이 하나 더 있으면 마지막 순서인 일정 삭제만 외래 키에 걸립니다.
        jdbc.execute("create table route_blocker (route_id bigint, foreign key (route_id) references route(id))");
        try {
            jdbc.update("insert into route_blocker values (?)", target.getId());

            assertThatThrownBy(() -> routeService.deleteRoute(target.getId(), owner.getId()))
                    .isInstanceOf(DataIntegrityViolationException.class)
                    .hasMessageContaining("ROUTE_BLOCKER");

            assertNothingDeleted();
        } finally {
            jdbc.execute("drop table route_blocker");
        }
    }

    // ---------------------------------------------------------------- helpers

    private void addTwoReviewsAndTwoLikes() {
        for (TravelUser user : new TravelUser[] { owner, other }) {
            review(target, user);
            like(target, user);
        }
    }

    /** 대상 일정에 딸린 줄은 모두 없고, 다른 일정의 장소·리뷰·좋아요와 공용 장소는 그대로입니다. */
    private void assertOnlyKeptRouteRemains() {
        assertThat(routes.findAll()).extracting(Route::getId).containsExactly(kept.getId());
        assertThat(jdbc.queryForList("select route_id from route_place", Long.class)).containsExactly(kept.getId());
        assertThat(jdbc.queryForList("select route_id from review", Long.class)).containsExactly(kept.getId());
        assertThat(jdbc.queryForList("select rt_id from member_like_route", Long.class)).containsExactly(kept.getId());
        assertThat(places.count()).isEqualTo(1);
        assertThat(users.count()).isEqualTo(2);
    }

    private void assertNothingDeleted() {
        assertThat(routes.count()).isEqualTo(2);
        assertThat(routePlaces.count()).isEqualTo(2);
        assertThat(reviews.count()).isEqualTo(3);
        assertThat(likes.count()).isEqualTo(3);
    }

    private Route route(String title) {
        Route route = new Route();
        route.setUser(owner);
        route.setTitle(title);
        route.setTotalDays(1);
        route = routes.save(route);
        RoutePlace link = new RoutePlace();
        link.setRoute(route);
        link.setPlace(place);
        link.setDayIndex(1);
        link.setOrderIndex(1);
        routePlaces.save(link);
        return route;
    }

    private void review(Route route, TravelUser user) {
        Review review = new Review();
        review.setRoute(route);
        review.setUser(user);
        review.setDayIndex(1);
        review.setContent("content");
        reviews.save(review);
    }

    private void like(Route route, TravelUser user) {
        likes.save(MemberLikeRoute.builder().route(route).user(user).build());
    }
}
