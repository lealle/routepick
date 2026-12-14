package com.example.project.ai.exception;

/** 작업이 없거나 다른 사용자의 작업일 때. 존재 여부를 알리지 않도록 둘 다 404입니다. */
public class AiJobNotFoundException extends RuntimeException {

    public AiJobNotFoundException() {
        super("일정 생성 작업을 찾을 수 없습니다.");
    }
}
