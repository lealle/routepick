package com.example.project;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;

// Oracle DB 설정이 있어야 뜨는 테스트라 기본 실행(CI 포함)에서 뺍니다. build.gradle 참고
@Tag("db")
@SpringBootTest
class SmartRoutePlannerApplicationTests {

	@Test
	void contextLoads() {
	}

}
