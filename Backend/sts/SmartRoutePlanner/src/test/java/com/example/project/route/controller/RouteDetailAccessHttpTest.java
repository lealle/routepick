package com.example.project.route.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mockingDetails;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.lang.reflect.Field;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

import org.hashids.Hashids;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.AuthenticationProvider;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.web.authentication.logout.LogoutHandler;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.util.ReflectionUtils;

import com.example.project.member.domain.TravelUser;
import com.example.project.member.repository.MemberLikeRouteRepository;
import com.example.project.member.repository.TravelUserRepository;
import com.example.project.review.repository.ReviewRepository;
import com.example.project.route.domain.Route;
import com.example.project.route.repository.RoutePlaceRepository;
import com.example.project.route.repository.RouteRepository;
import com.example.project.route.service.RouteCommandService;
import com.example.project.route.service.RouteService;
import com.example.project.security.config.JwtAuthenticationFilter;
import com.example.project.security.config.JwtService;
import com.example.project.security.config.SecurityConfiguration;
import com.example.project.security.token.TokenRepository;

/**
 * 일정 상세 조회와 공개 전환을 실제 HTTP 요청(보안 필터 + 컨트롤러 + RouteService)으로 확인합니다.
 * 저장소(Repository)만 mock 입니다.
 *
 * 수정 전 코드에서도 컴파일되도록 공개 플래그는 리플렉션으로 다룹니다.
 * (수정 전에는 Route 에 공개 플래그가 없어 모든 일정이 사실상 공개였습니다.)
 */
@WebMvcTest(controllers = RouteController.class)
@Import({ SecurityConfiguration.class, JwtAuthenticationFilter.class, RouteService.class,
        RouteDetailAccessHttpTest.HashidsTestConfig.class })
class RouteDetailAccessHttpTest {

    static final long ROUTE_ID = 10L;
    static final int OWNER_ID = 1000;
    static final int OTHER_ID = 2000;

    @TestConfiguration
    static class HashidsTestConfig {
        @Bean
        Hashids hashids() {
            return new Hashids("test-salt", 8);
        }
    }

    @Autowired MockMvc mvc;
    @Autowired Hashids hashids;

    @MockBean RouteRepository routeRepository;
    @MockBean RoutePlaceRepository routePlaceRepository;
    @MockBean TravelUserRepository travelUserRepository;
    @MockBean ReviewRepository reviewRepository;
    @MockBean MemberLikeRouteRepository likeRepository;
    @MockBean RouteCommandService routeCommandService;

    // 보안 설정이 요구하는 협력 객체 (토큰 헤더를 보내지 않으므로 호출되지 않음)
    @MockBean JwtService jwtService;
    @MockBean UserDetailsService userDetailsService;
    @MockBean TokenRepository tokenRepository;
    @MockBean AuthenticationProvider authenticationProvider;
    @MockBean LogoutHandler logoutHandler;

    Route route;

    @BeforeEach
    void setUp() {
        route = new Route();
        route.setId(ROUTE_ID);
        route.setUser(TravelUser.builder().id(OWNER_ID).build());
        route.setTitle("제주");
        route.setStartDate(LocalDate.of(2026, 1, 1));
        route.setEndDate(LocalDate.of(2026, 1, 2));
        route.setTotalDays(2);
        when(routeRepository.findById(ROUTE_ID)).thenReturn(Optional.of(route));
        when(routePlaceRepository.findByRouteIdOrderByDayIndexAscOrderIndexAsc(any())).thenReturn(List.of());
    }

    // ---------------------------------------------------------------- 상세 조회

    @Test
    void 공개_일정_상세는_비로그인도_200이다() throws Exception {
        setPublic(route, true);

        mvc.perform(get("/api/route/{id}", encoded()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.title").value("제주"))
                .andExpect(jsonPath("$.isPublic").value(true));
    }

    @Test
    void 비공개_일정_상세를_비로그인이_열면_401이고_장소를_조회하지_않는다() throws Exception {
        setPublic(route, false);

        MvcResult result = mvc.perform(get("/api/route/{id}", encoded())).andReturn();

        report("GET 상세 비공개 / 비로그인", result);
        assertThat(result.getResponse().getStatus()).isEqualTo(401);
        assertThat(placeQueryCount()).isZero();
    }

    @Test
    void 비공개_일정_상세를_다른_회원이_열면_403이고_장소를_조회하지_않는다() throws Exception {
        setPublic(route, false);

        MvcResult result = mvc.perform(get("/api/route/{id}", encoded()).with(loginAs(OTHER_ID))).andReturn();

        report("GET 상세 비공개 / 타인", result);
        assertThat(result.getResponse().getStatus()).isEqualTo(403);
        assertThat(placeQueryCount()).isZero();
    }

    @Test
    void 비공개_일정_상세를_본인이_열면_200이다() throws Exception {
        setPublic(route, false);

        mvc.perform(get("/api/route/{id}", encoded()).with(loginAs(OWNER_ID)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.isPublic").value(false));
    }

    // ---------------------------------------------------------------- 공개 전환

    @Test
    void 공개_전환을_비로그인이_요청하면_거절되고_일정은_그대로다() throws Exception {
        setPublic(route, false);

        MvcResult result = mvc.perform(patch("/api/route/{id}/visibility", encoded())
                        .contentType(MediaType.APPLICATION_JSON).content("{\"isPublic\":true}"))
                .andReturn();

        report("PATCH 공개 전환 / 비로그인", result);
        // 보안 필터(anyRequest().authenticated())가 컨트롤러보다 먼저 막습니다.
        // SecurityConfiguration 의 진입점이 인증 실패를 401 로 응답합니다.
        assertThat(result.getResponse().getStatus()).isEqualTo(401);
        assertThat(isPublic(route)).isFalse();
        assertThat(findByIdCount()).isZero();
    }

    @Test
    void 공개_전환을_다른_회원이_요청하면_403이고_일정은_그대로다() throws Exception {
        setPublic(route, false);

        MvcResult result = mvc.perform(patch("/api/route/{id}/visibility", encoded()).with(loginAs(OTHER_ID))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"isPublic\":true}"))
                .andReturn();

        report("PATCH 공개 전환 / 타인", result);
        assertThat(result.getResponse().getStatus()).isEqualTo(403);
        assertThat(isPublic(route)).isFalse();
    }

    @Test
    void 공개_전환을_본인이_요청하면_200이고_공개로_바뀐다() throws Exception {
        setPublic(route, false);

        MvcResult result = mvc.perform(patch("/api/route/{id}/visibility", encoded()).with(loginAs(OWNER_ID))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"isPublic\":true}"))
                .andReturn();

        report("PATCH 공개 전환 / 본인", result);
        assertThat(result.getResponse().getStatus()).isEqualTo(200);
        assertThat(result.getResponse().getContentAsString()).contains("\"isPublic\":true");
        assertThat(isPublic(route)).isTrue();
    }

    @Test
    void 공개_전환_요청에_값이_없으면_400이고_일정은_그대로다() throws Exception {
        setPublic(route, false);

        MvcResult result = mvc.perform(patch("/api/route/{id}/visibility", encoded()).with(loginAs(OWNER_ID))
                        .contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andReturn();

        report("PATCH 공개 전환 / 본인, 값 없음", result);
        assertThat(result.getResponse().getStatus()).isEqualTo(400);
        assertThat(isPublic(route)).isFalse();
    }

    // ---------------------------------------------------------------- helpers

    private String encoded() {
        return hashids.encode(ROUTE_ID);
    }

    private static RequestPostProcessor loginAs(int userId) {
        TravelUser user = TravelUser.builder().id(userId).email("u" + userId + "@test.local").build();
        return authentication(new UsernamePasswordAuthenticationToken(user, null, user.getAuthorities()));
    }

    private long placeQueryCount() {
        return mockingDetails(routePlaceRepository).getInvocations().stream()
                .filter(i -> i.getMethod().getName().startsWith("findByRouteId"))
                .count();
    }

    private long findByIdCount() {
        return mockingDetails(routeRepository).getInvocations().stream()
                .filter(i -> i.getMethod().getName().equals("findById"))
                .count();
    }

    /** 수정 전/후 결과를 PR 표에 옮기기 위해 실제 상태 코드와 부수효과를 출력합니다. */
    private void report(String label, MvcResult result) {
        System.out.println("[W2-HTTP] " + label + " -> status=" + result.getResponse().getStatus()
                + ", placeQueries=" + placeQueryCount() + ", isPublic=" + isPublic(route));
    }

    private static Field publicField() {
        return ReflectionUtils.findField(Route.class, "isPublic");
    }

    /** 수정 전 코드에는 공개 플래그가 없으므로(모두 공개) 아무것도 하지 않습니다. */
    private static void setPublic(Route route, boolean value) {
        Field field = publicField();
        if (field != null) {
            ReflectionUtils.makeAccessible(field);
            ReflectionUtils.setField(field, route, value);
        }
    }

    /** 수정 전 코드에서는 플래그가 없어 null 을 돌려줍니다. */
    private static Boolean isPublic(Route route) {
        Field field = publicField();
        if (field == null) {
            return null;
        }
        ReflectionUtils.makeAccessible(field);
        return (Boolean) ReflectionUtils.getField(field, route);
    }
}
