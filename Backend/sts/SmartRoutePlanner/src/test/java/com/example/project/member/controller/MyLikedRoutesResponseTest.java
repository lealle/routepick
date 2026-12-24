package com.example.project.member.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.converter.json.Jackson2ObjectMapperBuilder;
import org.springframework.http.converter.json.MappingJackson2HttpMessageConverter;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import com.example.project.global.GlobalExceptionHandler;
import com.example.project.member.domain.MemberLikeRoute;
import com.example.project.member.domain.TravelUser;
import com.example.project.member.repository.MemberLikeRouteRepository;
import com.example.project.member.repository.TravelUserRepository;
import com.example.project.member.service.TravelUserService;
import com.example.project.place.domain.Place;
import com.example.project.route.domain.Route;
import com.example.project.route.domain.RoutePlace;
import com.example.project.route.service.RouteService;
import com.example.project.security.token.TokenRepository;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;

/**
 * GET /api/user/likes 가 끝까지 해석되는 JSON 을 보내고 회원 정보를 싣지 않는지 확인합니다.
 * 컨트롤러와 서비스는 실제 코드이고 저장소는 가짜입니다. DB, 스프링 컨텍스트, 보안 필터를 쓰지 않습니다.
 */
class MyLikedRoutesResponseTest {

    final ObjectMapper strictJson = new ObjectMapper().enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);
    final TravelUser me = user(1, "viewer");
    final TravelUser author = user(2, "author");
    final List<MemberLikeRoute> likes = new ArrayList<>();
    final TravelUserRepository userRepository = mock(TravelUserRepository.class);
    final MemberLikeRouteRepository likeRepository = mock(MemberLikeRouteRepository.class);

    MockMvc mvc;

    @BeforeEach
    void setUp() {
        when(userRepository.findByEmail(me.getEmail())).thenReturn(Optional.of(me));
        when(likeRepository.findByUser(any())).thenAnswer(call -> List.copyOf(likes));
        mvc = MockMvcBuilders.standaloneSetup(new TravelUserController(
                        new TravelUserService(mock(PasswordEncoder.class), userRepository, likeRepository,
                                mock(TokenRepository.class), mock(RouteService.class))))
                .setControllerAdvice(new GlobalExceptionHandler())
                // 날짜를 문자열로 쓰는 스프링 부트 기본값에 맞춥니다.
                .setMessageConverters(new MappingJackson2HttpMessageConverter(Jackson2ObjectMapperBuilder.json()
                        .featuresToDisable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS).build()))
                .build();
    }

    @Test
    void 장소가_여러_개인_일정들도_저장된_순서대로_요약만_보낸다() throws Exception {
        like(31, route(12, author, true, "second-id-first", 3));
        like(30, route(11, me, true, "mine", 2));

        assertBody("""
                [{"likeId":31,"routeId":12,"routeName":"second-id-first","likeDate":"2026-01-02"},
                 {"likeId":30,"routeId":11,"routeName":"mine","likeDate":"2026-01-02"}]""");
    }

    @Test
    void 회원_정보를_싣지_않는다() throws Exception {
        like(30, route(11, author, true, "shown", 0));

        String body = body();

        assertThat(body).contains("shown");
        for (TravelUser user : List.of(me, author)) {
            assertThat(body).doesNotContain(user.getEmail(), user.getNickname(), user.getPassword());
        }
    }

    @Test
    void 좋아요가_없으면_빈_배열이다() throws Exception {
        assertBody("[]");
    }

    @Test
    void 타인의_비공개_일정만_빼고_다시_공개하면_그대로_보인다() throws Exception {
        Route others = route(11, author, true, "others", 1);
        like(30, others);
        like(31, route(12, me, false, "my-private", 1));
        String both = """
                [{"likeId":30,"routeId":11,"routeName":"others","likeDate":"2026-01-02"},
                 {"likeId":31,"routeId":12,"routeName":"my-private","likeDate":"2026-01-02"}]""";
        assertBody(both);

        others.setPublic(false);
        assertBody("""
                [{"likeId":31,"routeId":12,"routeName":"my-private","likeDate":"2026-01-02"}]""");
        assertThat(likes).hasSize(2);

        others.setPublic(true);
        assertBody(both);
    }

    @Test
    void 회원과_좋아요를_한_번씩만_조회하고_아무것도_바꾸지_않는다() throws Exception {
        like(30, route(11, author, true, "a", 2));
        like(31, route(12, author, true, "b", 2));

        body();

        verify(userRepository).findByEmail(me.getEmail());
        verify(likeRepository).findByUser(me);
        verifyNoMoreInteractions(userRepository, likeRepository);
    }

    // ---------------------------------------------------------------- helpers

    private String body() throws Exception {
        MockHttpServletResponse response = mvc.perform(get("/api/user/likes").principal(me::getEmail))
                .andReturn().getResponse();
        assertThat(response.getStatus()).isEqualTo(200);
        return response.getContentAsString(StandardCharsets.UTF_8);
    }

    /** 필드가 더 있거나 순서가 다르거나 JSON 이 중간에 끊겨도 실패합니다. */
    private void assertBody(String expected) throws Exception {
        String body = body();
        assertThatCode(() -> strictJson.readTree(body)).as("응답 전체가 JSON 이어야 합니다").doesNotThrowAnyException();
        assertThat(strictJson.readTree(body)).isEqualTo(strictJson.readTree(expected));
    }

    private void like(long id, Route route) {
        likes.add(MemberLikeRoute.builder().id(id).user(me).route(route).likeDate(LocalDate.of(2026, 1, 2)).build());
    }

    /** 저장된 일정처럼 일정과 장소 연결이 서로를 가리킵니다. */
    private static Route route(long id, TravelUser owner, boolean isPublic, String title, int places) {
        Route route = new Route();
        route.setId(id);
        route.setUser(owner);
        route.setPublic(isPublic);
        route.setTitle(title);
        for (int i = 1; i <= places; i++) {
            Place place = new Place();
            place.setGooglePlaceId("place" + i);
            RoutePlace link = new RoutePlace();
            link.setRoute(route);
            link.setPlace(place);
            link.setDayIndex(1);
            link.setOrderIndex(i);
            route.getRoutePlaces().add(link);
        }
        return route;
    }

    private static TravelUser user(int id, String name) {
        return TravelUser.builder().id(id).nickname(name + "-nick").email(name + "@example.invalid")
                .password(name + "-hash").build();
    }
}
