package com.example.project.security.config;

import static com.example.project.security.user.Role.ADMIN;
import static com.example.project.security.user.Role.MANAGER;
import static com.example.project.security.user.Permission.ADMIN_READ;
import static com.example.project.security.user.Permission.ADMIN_UPDATE;
import static com.example.project.security.user.Permission.ADMIN_DELETE;
import static com.example.project.security.user.Permission.ADMIN_CREATE;
import static com.example.project.security.user.Permission.MANAGER_READ;
import static com.example.project.security.user.Permission.MANAGER_UPDATE;
import static com.example.project.security.user.Permission.MANAGER_DELETE;
import static com.example.project.security.user.Permission.MANAGER_CREATE;
import static org.springframework.http.HttpMethod.DELETE;
import static org.springframework.http.HttpMethod.GET;
import static org.springframework.http.HttpMethod.POST;
import static org.springframework.http.HttpMethod.PUT;
import static org.springframework.security.config.http.SessionCreationPolicy.STATELESS;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.http.HttpStatus;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.authentication.AnonymousAuthenticationToken;
import org.springframework.security.authentication.AuthenticationProvider;
import org.springframework.security.authorization.AuthorizationDecision;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.HttpStatusEntryPoint;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.security.web.authentication.logout.LogoutHandler;

import lombok.RequiredArgsConstructor;

@Configuration
@EnableWebSecurity
@RequiredArgsConstructor
@EnableMethodSecurity
public class SecurityConfiguration {

    /** API 문서. app.api-docs-public=true(개발용 dev/api.sh)일 때만 로그인 없이 열린다. */
    private static final String[] API_DOCS_URL = {"/v3/api-docs", "/v3/api-docs/**", "/swagger-ui/**", "/swagger-ui.html"};
    private final JwtAuthenticationFilter jwtAuthFilter;
    private final AuthenticationProvider authenticationProvider;
    private final LogoutHandler logoutHandler;

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http,
            @Value("${app.api-docs-public:false}") boolean apiDocsPublic) throws Exception {
        http
                .csrf(AbstractHttpConfigurer::disable)
                .authorizeHttpRequests(req ->
                        req.requestMatchers("/api/v1/auth/**").permitAll()
                                .requestMatchers(API_DOCS_URL).access((authentication, request) ->
                                        new AuthorizationDecision(apiDocsPublic || isLoggedIn(authentication.get())))
                                .requestMatchers(GET, "/api/route/**").permitAll()
                                .requestMatchers("/", "/index.html", "/login.html", "/register.html").permitAll() // ★ HTML 페이지 접근 허용
                                .requestMatchers("/css/**", "/js/**").permitAll() // 정적 자원 허용
                                .anyRequest()
                                .authenticated()
                )
                .sessionManagement(session -> session.sessionCreationPolicy(STATELESS))
                // 인증이 없거나(토큰 없음) JwtAuthenticationFilter 가 만료·위조 토큰을 거른 요청이
                // 인증 필요 API 에 닿으면 401 을 준다. 지정하지 않으면 Spring Security 기본값
                // Http403ForbiddenEntryPoint 가 403 을 줘서 "권한 없음"과 구분되지 않았다.
                // 로그인했지만 권한이 없는 경우(AccessDeniedHandler 경로)는 바꾸지 않는다.
                .exceptionHandling(e -> e.authenticationEntryPoint(new HttpStatusEntryPoint(HttpStatus.UNAUTHORIZED)))
                .authenticationProvider(authenticationProvider)
                .addFilterBefore(jwtAuthFilter, UsernamePasswordAuthenticationFilter.class)
                .logout(logout ->
                        logout.logoutUrl("/api/v1/auth/logout")
                                .addLogoutHandler(logoutHandler)
                                .logoutSuccessHandler((request, response, authentication) -> SecurityContextHolder.clearContext())
                )
        ;

        return http.build();
    }

    private static boolean isLoggedIn(Authentication authentication) {
        return authentication != null && authentication.isAuthenticated()
                && !(authentication instanceof AnonymousAuthenticationToken);
    }
}
