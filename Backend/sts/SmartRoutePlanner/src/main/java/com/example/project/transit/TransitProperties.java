package com.example.project.transit;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 전철 시간 조회(Transitous) 설정. 연락처가 비어 있으면 기능이 꺼지고 밖으로 요청을 보내지 않습니다.
 * Transitous는 연락처를 밝힌, 오픈소스로 공개된 비상업 프로젝트만 허용합니다(https://transitous.org/api/). 조건을 확인한 뒤에만 켭니다.
 *
 * @param contact     요청의 User-Agent에 넣을 연락처(이메일이나 웹 주소). 환경변수로만 넣습니다
 * @param baseUrl     Transitous 주소
 * @param perMinute   회원 한 명이 1분에 조회할 수 있는 횟수
 * @param perDay      회원 한 명의 하루 횟수
 * @param totalPerDay 서버 전체가 24시간 동안 보낼 수 있는 횟수. Transitous는 720건을 넘기려면 먼저 상의하라고 합니다
 */
@ConfigurationProperties(prefix = "app.transit")
public record TransitProperties(String contact, String baseUrl, Integer perMinute, Integer perDay, Integer totalPerDay) {

    public TransitProperties {
        contact = contact == null ? "" : contact.strip();
        baseUrl = baseUrl == null || baseUrl.isBlank() ? "https://api.transitous.org" : baseUrl;
        perMinute = perMinute == null ? 10 : perMinute;
        perDay = perDay == null ? 100 : perDay;
        totalPerDay = totalPerDay == null ? 600 : totalPerDay;
    }

    public boolean enabled() {
        return !contact.isEmpty();
    }

    @Override
    public String toString() {
        // 연락처는 개인 이메일일 수 있어 가립니다.
        return "TransitProperties[baseUrl=" + baseUrl + ", contact=" + (enabled() ? "****" : "(없음)") + "]";
    }
}
