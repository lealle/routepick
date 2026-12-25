package com.example.project.perf;

import static org.assertj.core.api.Assertions.assertThat;

import java.security.Principal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Supplier;

import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Import;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import com.example.project.global.config.JpaPerformanceConfig;
import com.example.project.member.domain.MemberLikeRoute;
import com.example.project.member.domain.TravelUser;
import com.example.project.member.repository.MemberLikeRouteRepository;
import com.example.project.member.repository.TravelUserRepository;
import com.example.project.member.service.MemberLikeRouteService;
import com.example.project.member.service.TravelUserService;
import com.example.project.place.domain.Place;
import com.example.project.place.repository.PlaceRepository;
import com.example.project.place.service.PlaceService;
import com.example.project.review.domain.Review;
import com.example.project.review.repository.ReviewRepository;
import com.example.project.review.service.ReviewService;
import com.example.project.route.domain.Route;
import com.example.project.route.domain.RouteDay;
import com.example.project.route.domain.RoutePlace;
import com.example.project.route.repository.RoutePlaceRepository;
import com.example.project.route.repository.RouteRepository;
import com.example.project.route.service.RouteService;

import jakarta.persistence.EntityManagerFactory;

/**
 * 목록 API가 데이터 수에 비례해 쿼리를 더 날리는지(N+1) 실제 SQL 실행 횟수로 확인합니다.
 * H2(Oracle 호환 모드) + Hibernate Statistics. 운영 설정과 같은 {@link JpaPerformanceConfig}를 넣습니다.
 */
@DataJpaTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:perf;MODE=Oracle;DB_CLOSE_DELAY=-1",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "spring.jpa.properties.hibernate.generate_statistics=true"
})
@Import({ JpaPerformanceConfig.class, RouteService.class, ReviewService.class, MemberLikeRouteService.class,
        TravelUserService.class })
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class QueryCountTest {

    static final int ROUTES = 10;
    static final int PLACES_PER_ROUTE = 3;

    @Autowired TravelUserRepository userRepository;
    @Autowired RouteRepository routeRepository;
    @Autowired RoutePlaceRepository routePlaceRepository;
    @Autowired PlaceRepository placeRepository;
    @Autowired ReviewRepository reviewRepository;
    @Autowired MemberLikeRouteRepository likeRepository;
    @Autowired RouteService routeService;
    @Autowired ReviewService reviewService;
    @Autowired MemberLikeRouteService likeService;
    @Autowired TravelUserService userService;
    @Autowired TransactionTemplate tx;
    @Autowired EntityManagerFactory emf;

    @MockBean PlaceService placeService;
    @MockBean PasswordEncoder passwordEncoder;

    Integer ownerId;
    Long firstRouteId;

    @BeforeEach
    void seed() {
        reviewRepository.deleteAll();
        likeRepository.deleteAll();
        routePlaceRepository.deleteAll();
        routeRepository.deleteAll();
        placeRepository.deleteAll();
        userRepository.deleteAll();

        tx.executeWithoutResult(s -> {
            TravelUser owner = userRepository.save(user("owner@test.local", "owner"));
            ownerId = owner.getId();
            List<TravelUser> reviewers = new ArrayList<>();
            for (int i = 0; i < ROUTES; i++) {
                reviewers.add(userRepository.save(user("u" + i + "@test.local", "reviewer" + i)));
            }
            for (int r = 0; r < ROUTES; r++) {
                Route route = new Route();
                route.setUser(owner);
                route.setTitle("route" + r);
                route.setStartDate(LocalDate.of(2026, 1, 1));
                route.setEndDate(LocalDate.of(2026, 1, 2));
                route.setTotalDays(2);
                route = routeRepository.save(route);
                if (r == 0) {
                    firstRouteId = route.getId();
                }
                for (int p = 0; p < PLACES_PER_ROUTE; p++) {
                    Place place = new Place();
                    place.setGooglePlaceId("g-" + r + "-" + p);
                    place = placeRepository.save(place);
                    RoutePlace rp = new RoutePlace();
                    rp.setRoute(route);
                    rp.setPlace(place);
                    rp.setDayIndex(1);
                    rp.setOrderIndex(p);
                    routePlaceRepository.save(rp);
                }
                MemberLikeRoute like = MemberLikeRoute.builder().user(owner).route(route).likeDate(LocalDate.now()).build();
                likeRepository.save(like);
            }
            Route first = routeRepository.findById(firstRouteId).orElseThrow();
            for (TravelUser reviewer : reviewers) {
                Review review = new Review();
                review.setRoute(first);
                review.setUser(reviewer);
                review.setDayIndex(1);
                review.setContent("좋아요");
                reviewRepository.save(review);
            }
        });
    }

    private static TravelUser user(String email, String nickname) {
        return TravelUser.builder().email(email).nickname(nickname).password("x")
                .enrolldate(LocalDate.now()).delflag("N").build();
    }

    /** 요청 하나처럼 트랜잭션 하나(OSIV와 같은 조건) 안에서 실행하고 실행된 SQL 수를 셉니다. */
    private <T> long countQueries(Supplier<T> call) {
        Statistics stats = emf.unwrap(SessionFactory.class).getStatistics();
        stats.clear();
        tx.execute(s -> call.get());
        return stats.getPrepareStatementCount();
    }

    @Test
    void 내_일정_목록은_일정_수와_관계없이_쿼리_수가_일정하다() {
        long queries = countQueries(() -> routeService.getRoutesByMember(ownerId.longValue()));
        System.out.println("[R5] getRoutesByMember queries=" + queries + " (routes=" + ROUTES + ")");
        assertThat(routeService.getRoutesByMember(ownerId.longValue()))
                .hasSize(ROUTES)
                .allSatisfy(dto -> assertThat(dto.getMainPlaceGoogleId()).matches("g-\\d+-0"));
        assertThat(queries).isLessThanOrEqualTo(4);
    }

    @Test
    void 대표_장소는_입력_순서와_관계없이_첫째_날_첫_장소이고_장소가_없으면_비어_있다() {
        Long[] ids = new Long[2];
        tx.executeWithoutResult(s -> {
            TravelUser owner = userRepository.findById(ownerId).orElseThrow();
            Route route = new Route();
            route.setUser(owner);
            route.setTitle("reversed");
            route.setTotalDays(2);
            route = routeRepository.save(route);
            ids[0] = route.getId();
            // 둘째 날 장소를 먼저, 첫째 날의 두 번째 장소, 첫째 날 첫 장소 순으로 저장
            int[][] order = { {2, 0}, {1, 1}, {1, 0} };
            for (int[] o : order) {
                Place place = new Place();
                place.setGooglePlaceId("rev-" + o[0] + "-" + o[1]);
                place = placeRepository.save(place);
                RoutePlace rp = new RoutePlace();
                rp.setRoute(route);
                rp.setPlace(place);
                rp.setDayIndex(o[0]);
                rp.setOrderIndex(o[1]);
                routePlaceRepository.save(rp);
            }
            Route empty = new Route();
            empty.setUser(owner);
            empty.setTitle("empty");
            ids[1] = routeRepository.save(empty).getId();
        });

        var list = routeService.getRoutesByMember(ownerId.longValue());
        var reversed = list.stream().filter(d -> d.getRouteId().equals(ids[0])).findFirst().orElseThrow();
        var empty = list.stream().filter(d -> d.getRouteId().equals(ids[1])).findFirst().orElseThrow();
        assertThat(reversed.getMainPlaceGoogleId()).isEqualTo("rev-1-0");
        assertThat(empty.getMainPlaceGoogleId()).isNull();
    }

    @Test
    void 일정이_없는_회원은_빈_목록이고_장소_쿼리를_날리지_않는다() {
        Integer[] loneId = new Integer[1];
        tx.executeWithoutResult(s -> loneId[0] = userRepository.save(user("lone@test.local", "lone")).getId());
        long queries = countQueries(() -> routeService.getRoutesByMember(loneId[0].longValue()));
        assertThat(routeService.getRoutesByMember(loneId[0].longValue())).isEmpty();
        assertThat(queries).isEqualTo(1);
    }

    @Test
    void 리뷰_목록은_작성자_수와_관계없이_쿼리_수가_일정하다() {
        long queries = countQueries(() -> reviewService.getReviews(firstRouteId, 1, ownerId));
        System.out.println("[R5] getReviews queries=" + queries + " (reviews=" + ROUTES + ")");
        assertThat(reviewService.getReviews(firstRouteId, 1, ownerId)).hasSize(ROUTES)
                .allSatisfy(dto -> assertThat(dto.getNickname()).startsWith("reviewer"));
        assertThat(queries).isLessThanOrEqualTo(2);
    }

    @Test
    void 좋아요_목록은_좋아요_수와_관계없이_쿼리_수가_일정하다() {
        long queries = countQueries(() -> likeService.getLikedRoutesDto(ownerId));
        System.out.println("[R5] getLikedRoutesDto queries=" + queries + " (likes=" + ROUTES + ")");
        List<com.example.project.member.dto.LikeRouteResponse> likes = tx.execute(s -> likeService.getLikedRoutesDto(ownerId));
        assertThat(likes).hasSize(ROUTES)
                .allSatisfy(dto -> assertThat(dto.getRouteName()).startsWith("route"));
        assertThat(queries).isLessThanOrEqualTo(3);
    }

    /** 두 주소 모두 이메일로 회원을 먼저 찾습니다. */
    @Test
    void 내_정보_아래의_두_목록도_항목_수와_관계없이_쿼리_수가_일정하다() {
        Principal owner = () -> "owner@test.local";
        long routes = countQueries(() -> userService.getMyCreatedRoutes(owner));
        long likes = countQueries(() -> userService.getMyLikedRoutes(owner));
        System.out.println("[R5] getMyCreatedRoutes queries=" + routes + " getMyLikedRoutes queries=" + likes);
        assertThat(userService.getMyCreatedRoutes(owner)).hasSize(ROUTES);
        assertThat(userService.getMyLikedRoutes(owner)).hasSize(ROUTES);
        assertThat(routes).isLessThanOrEqualTo(3);
        assertThat(likes).isLessThanOrEqualTo(2);
    }

    /**
     * 상세 조회에 공개 여부 확인이 들어가도 쿼리가 늘지 않는지 봅니다.
     * 수정 전(공개 확인 없음) 같은 조건에서 5회였습니다. 작성자 ID 는 지연 로딩 프록시에서 읽어 추가 조회가 없습니다.
     */
    @Test
    void 일정_상세는_공개_확인이_들어가도_쿼리_수가_늘지_않는다() {
        long ownerPrivate = countQueries(() -> routeService.getRouteDetail(firstRouteId, ownerId));
        tx.executeWithoutResult(s -> routeRepository.findById(firstRouteId).orElseThrow().setPublic(true));
        long anonymousPublic = countQueries(() -> routeService.getRouteDetail(firstRouteId, null));
        System.out.println("[W2] getRouteDetail queries owner/private=" + ownerPrivate
                + " anonymous/public=" + anonymousPublic + " (places=" + PLACES_PER_ROUTE + ", before=5)");
        assertThat(ownerPrivate).isLessThanOrEqualTo(5);
        assertThat(anonymousPublic).isLessThanOrEqualTo(5);
    }

    @Test
    void 일정_상세는_날짜별_숙소와_다른_안이_늘어도_쿼리_수가_일정하다() {
        tx.executeWithoutResult(s -> {
            Route route = routeRepository.findById(firstRouteId).orElseThrow();
            route.setTotalDays(6);
            for (int day = 1; day <= 5; day++) {
                Place hotel = new Place();
                hotel.setGooglePlaceId("hotel-" + day);
                RouteDay saved = new RouteDay(route, day);
                saved.setLodgingPlace(placeRepository.save(hotel));
                route.getRouteDays().add(saved);
                RoutePlace other = new RoutePlace();
                other.setRoute(route);
                other.setPlace(saved.getLodgingPlace());
                other.setDayIndex(day);
                other.setOrderIndex(1);
                other.setPlan("B");
                routePlaceRepository.save(other);
            }
        });

        long queries = countQueries(() -> routeService.getRouteDetail(firstRouteId, ownerId));

        assertThat(routeService.getRouteDetail(firstRouteId, ownerId).getDays()).hasSize(6);
        assertThat(queries).isLessThanOrEqualTo(5);
    }
}
