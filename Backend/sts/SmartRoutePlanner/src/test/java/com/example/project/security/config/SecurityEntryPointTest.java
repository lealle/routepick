package com.example.project.security.config;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;

import com.example.project.ai.client.AiServerClient;
import com.example.project.ai.controller.AiAssistController;
import com.example.project.ai.ratelimit.AiRateLimiter;
import com.example.project.global.hashid.HashidsConfig;
import com.example.project.member.controller.MemberLikeRouteController;
import com.example.project.member.domain.TravelUser;
import com.example.project.member.repository.TravelUserRepository;
import com.example.project.member.service.MemberLikeRouteService;
import com.example.project.security.demo.AdminController;
import com.example.project.security.token.Token;
import com.example.project.security.token.TokenRepository;

/**
 * 실제 {@link SecurityConfiguration} 필터 체인 + {@link JwtAuthenticationFilter} 로
 * "인증 없음·만료·위조 토큰은 401, 로그인했지만 권한 없음은 기존 응답 유지"를 확인합니다.
 * 토큰은 {@link JwtService} 로 실제 서명해 만듭니다(만료는 유효기간 음수, 위조는 다른 비밀키).
 * DB 는 쓰지 않고 저장소를 mock 으로 바꿔, 저장소 호출 수 = 요청당 쿼리 수로 셉니다.
 */
@WebMvcTest(
        controllers = { MemberLikeRouteController.class, AdminController.class, AiAssistController.class },
        properties = {
                // 테스트 전용 값(256비트 base64). 운영 키 아님.
                "application.security.jwt.secret-key=dGVzdC1vbmx5LXNlY3JldC1rZXktZm9yLWp3dC0zMi1ieXRlcyEhIQ==",
                "application.security.jwt.expiration=600000",
                "application.security.jwt.refresh-token.expiration=600000",
                "hashids.salt=test-salt",
                "hashids.min-length=8"
        })
@Import({ SecurityConfiguration.class, ApplicationConfig.class, JwtService.class,
        JwtAuthenticationFilter.class, LogoutService.class, HashidsConfig.class })
class SecurityEntryPointTest {

    static final String OTHER_SECRET = "b3RoZXItc2VjcmV0LWtleS1mb3ItZm9yZ2VkLWp3dC0zMi1ieXRlcyEhIQ==";

    @Autowired MockMvc mvc;
    @Autowired JwtService jwtService;
    @Value("${application.security.jwt.secret-key}") String secretKey;

    @MockBean TravelUserRepository userRepository;
    @MockBean TokenRepository tokenRepository;
    @MockBean MemberLikeRouteService likeService;
    @MockBean AiServerClient aiClient;
    @MockBean AiRateLimiter aiRateLimiter;

    TravelUser me;

    @BeforeEach
    void setUp() {
        me = TravelUser.builder().id(1).email("me@test.local").password("x").delflag("N").build();
        when(userRepository.findByEmail("me@test.local")).thenReturn(Optional.of(me));
        when(tokenRepository.findByToken(anyString())).thenAnswer(inv ->
                Optional.of(Token.builder().token(inv.getArgument(0)).expired(false).revoked(false).user(me).build()));
        when(likeService.getLikedRoutesDto(any())).thenReturn(Collections.emptyList());
    }

    /** 같은 비밀키, 유효기간만 음수로 바꾼 JwtService 로 이미 만료된 실제 토큰을 만든다. */
    private String expiredToken() {
        JwtService expired = new JwtService();
        ReflectionTestUtils.setField(expired, "secretKey", secretKey);
        ReflectionTestUtils.setField(expired, "jwtExpiration", -60_000L);
        return expired.generateToken(me);
    }

    /** 다른 비밀키로 서명한 토큰(서명 검증 실패). */
    private String forgedToken() {
        JwtService other = new JwtService();
        ReflectionTestUtils.setField(other, "secretKey", OTHER_SECRET);
        ReflectionTestUtils.setField(other, "jwtExpiration", 600_000L);
        return other.generateToken(me);
    }

    private static String bearer(String token) {
        return "Bearer " + token;
    }

    // ---- 인증 실패 → 401 ----

    @Test
    void 인증이_필요한_API에_토큰이_없으면_401() throws Exception {
        mvc.perform(get("/api/v1/users/1/likes"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void 체류_시간_추천은_토큰이_없으면_401이고_AI를_부르지_않는다() throws Exception {
        mvc.perform(post("/api/ai/stay").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"a\",\"types\":[]}"))
                .andExpect(status().isUnauthorized());
        verifyNoInteractions(aiClient, aiRateLimiter);
    }

    @Test
    void 만료된_토큰이면_401() throws Exception {
        mvc.perform(get("/api/v1/users/1/likes").header(HttpHeaders.AUTHORIZATION, bearer(expiredToken())))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void 위조된_토큰이면_401() throws Exception {
        mvc.perform(get("/api/v1/users/1/likes").header(HttpHeaders.AUTHORIZATION, bearer(forgedToken())))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void 형식이_깨진_토큰이면_401() throws Exception {
        mvc.perform(get("/api/v1/users/1/likes").header(HttpHeaders.AUTHORIZATION, bearer("not.a.jwt")))
                .andExpect(status().isUnauthorized());
    }

    // ---- 정상·권한 없음: 기존 응답 유지 ----

    @Test
    void 유효한_토큰이면_200() throws Exception {
        mvc.perform(get("/api/v1/users/1/likes").header(HttpHeaders.AUTHORIZATION, bearer(jwtService.generateToken(me))))
                .andExpect(status().isOk());
    }

    @Test
    void 로그인했지만_남의_좋아요_목록이면_기존대로_400_RUNTIME_EXCEPTION() throws Exception {
        // 컨트롤러가 던지는 AccessDeniedException 을 GlobalExceptionHandler(RuntimeException) 가 400 으로 바꾼다.
        // 서버 403 전환은 이번 범위 밖이라 그대로 둔다.
        mvc.perform(get("/api/v1/users/2/likes").header(HttpHeaders.AUTHORIZATION, bearer(jwtService.generateToken(me))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("RUNTIME_EXCEPTION"));
    }

    @Test
    void 로그인했지만_ADMIN_권한이_없으면_기존대로_400_RUNTIME_EXCEPTION() throws Exception {
        // @PreAuthorize 거부(AuthorizationDeniedException)도 같은 핸들러를 거쳐 400.
        mvc.perform(get("/api/v1/admin").header(HttpHeaders.AUTHORIZATION, bearer(jwtService.generateToken(me))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("RUNTIME_EXCEPTION"));
    }

    @Test
    void 토큰_없이_ADMIN_API도_401() throws Exception {
        mvc.perform(get("/api/v1/admin"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void 공개_API는_만료_토큰이어도_익명으로_통과한다() throws Exception {
        // permitAll 경로는 인증 실패해도 진입점이 호출되지 않는다(기존 동작 유지).
        // 매핑 없는 경로라 GlobalExceptionHandler 가 500 을 주지만, 보안 단계의 401/403 은 아니어야 한다.
        mvc.perform(get("/api/v1/auth/not-mapped").header(HttpHeaders.AUTHORIZATION, bearer(expiredToken())))
                .andExpect(r -> assertThat(r.getResponse().getStatus()).isNotIn(401, 403));
    }

    // ---- 비용: 만료·위조 토큰은 DB 를 조회하지 않는다 ----

    @Test
    void 만료_위조_토큰은_저장소를_조회하지_않는다() throws Exception {
        clearInvocations(userRepository, tokenRepository);
        mvc.perform(get("/api/v1/users/1/likes").header(HttpHeaders.AUTHORIZATION, bearer(expiredToken())));
        mvc.perform(get("/api/v1/users/1/likes").header(HttpHeaders.AUTHORIZATION, bearer(forgedToken())));
        verify(userRepository, never()).findByEmail(anyString());
        verify(tokenRepository, never()).findByToken(anyString());
    }

    /** 성능 기록용(단정 없음): 만료 토큰 요청 N회 처리 시간 중앙값을 출력한다. */
    @Test
    void 만료_토큰_요청_처리시간_측정() throws Exception {
        String token = bearer(expiredToken());
        int warmup = 50;
        int n = 500;
        for (int i = 0; i < warmup; i++) {
            mvc.perform(get("/api/v1/users/1/likes").header(HttpHeaders.AUTHORIZATION, token));
        }
        List<Long> nanos = new ArrayList<>(n);
        for (int i = 0; i < n; i++) {
            long t0 = System.nanoTime();
            mvc.perform(get("/api/v1/users/1/likes").header(HttpHeaders.AUTHORIZATION, token));
            nanos.add(System.nanoTime() - t0);
        }
        Collections.sort(nanos);
        System.out.printf("[AUTH-401] expired-token MockMvc n=%d median=%.1fus p90=%.1fus status=%d%n",
                n, nanos.get(n / 2) / 1000.0, nanos.get(n * 9 / 10) / 1000.0,
                mvc.perform(get("/api/v1/users/1/likes").header(HttpHeaders.AUTHORIZATION, token))
                        .andReturn().getResponse().getStatus());
    }
}
