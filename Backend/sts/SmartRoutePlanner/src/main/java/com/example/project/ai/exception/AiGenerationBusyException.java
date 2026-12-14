package com.example.project.ai.exception;

/** 생성 작업 대기열이 가득 찼을 때. 503 + Retry-After로 응답합니다. */
public class AiGenerationBusyException extends RuntimeException {

    public AiGenerationBusyException() {
        super("지금 일정 생성 요청이 많습니다. 잠시 후 다시 시도해 주세요.");
    }
}
