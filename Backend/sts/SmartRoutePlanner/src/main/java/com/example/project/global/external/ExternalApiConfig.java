package com.example.project.global.external;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.web.client.RestTemplate;

/**
 * 외부 API용 RestTemplate과 장애 대응 설정.
 * <p>
 * 예전에는 클라이언트마다 {@code new RestTemplate()}을 써서 타임아웃이 없었습니다(무한 대기).
 * Google이 느려지면 요청 스레드가 그대로 묶이므로 연결·읽기 타임아웃을 반드시 둡니다.
 */
@Configuration
@EnableConfigurationProperties(GoogleApiProperties.class)
public class ExternalApiConfig {

    @Bean
    public RestTemplate googleRestTemplate(GoogleApiProperties props) {
        return createRestTemplate(props);
    }

    @Bean
    public ResilientCaller googlePlacesCaller(GoogleApiProperties props) {
        return ResilientCaller.of("googlePlaces", props);
    }

    @Bean
    public ResilientCaller googleRoutesCaller(GoogleApiProperties props) {
        return ResilientCaller.of("googleRoutes", props);
    }

    public static RestTemplate createRestTemplate(GoogleApiProperties props) {
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout((int) props.connectTimeout().toMillis());
        factory.setReadTimeout((int) props.readTimeout().toMillis());
        return new RestTemplate(factory);
    }
}
