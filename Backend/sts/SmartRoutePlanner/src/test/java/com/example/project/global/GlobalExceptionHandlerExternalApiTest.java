package com.example.project.global;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.net.SocketTimeoutException;

import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import com.example.project.global.exception.ExternalApiUnavailableException;
import com.example.project.global.exception.PlaceApiException;

class GlobalExceptionHandlerExternalApiTest {

    @RestController
    static class FailingController {
        @GetMapping("/unavailable")
        String unavailable() {
            throw new ExternalApiUnavailableException("googlePlaces 응답 없음", new SocketTimeoutException());
        }

        @GetMapping("/bad-place")
        String badPlace() {
            throw new PlaceApiException("없는 placeId");
        }
    }

    private final MockMvc mvc = MockMvcBuilders.standaloneSetup(new FailingController())
            .setControllerAdvice(new GlobalExceptionHandler())
            .build();

    @Test
    void 외부_API_일시_장애는_503과_Retry_After로_응답한다() throws Exception {
        mvc.perform(get("/unavailable"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(header().string("Retry-After", "30"))
                .andExpect(jsonPath("$.code").value("EXTERNAL_API_UNAVAILABLE"));
    }

    @Test
    void 잘못된_장소_요청은_기존처럼_400이다() throws Exception {
        mvc.perform(get("/bad-place")).andExpect(status().isBadRequest());
    }
}
