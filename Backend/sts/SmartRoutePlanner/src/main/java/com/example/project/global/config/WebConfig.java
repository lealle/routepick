package com.example.project.global.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Configuration;
import org.springframework.format.FormatterRegistry;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

import com.example.project.global.hashid.HashidToLongConverter;

@Configuration
public class WebConfig implements WebMvcConfigurer {

    @Override
    public void addCorsMappings(CorsRegistry registry) {

        registry.addMapping("/**") 
                .allowedOrigins(allowedOrigins)
                .allowedMethods("GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS")
                .allowedHeaders("*")
                .exposedHeaders("*")
                .allowCredentials(true);
    }
    
    private final HashidToLongConverter hashidToLongConverter;
    private final String[] allowedOrigins;

    // 허용 출처는 환경별 설정(app.cors.allowed-origins, 쉼표 구분)으로 주입하고, 없으면 로컬 개발용 기본값을 쓴다.
    public WebConfig(HashidToLongConverter hashidToLongConverter,
                     @Value("${app.cors.allowed-origins:http://localhost:5173,http://localhost:3000}") String[] allowedOrigins) {
        this.hashidToLongConverter = hashidToLongConverter;
        this.allowedOrigins = allowedOrigins;
    }

    @Override
    public void addFormatters(FormatterRegistry registry) {
        registry.addConverter(hashidToLongConverter);
    }
}
