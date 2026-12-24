package com.example.project.global.exception;

/** 화면이 일정을 연 뒤 다른 곳에서 그 일정을 먼저 고쳤을 때 던집니다. GlobalExceptionHandler가 409로 바꿉니다. */
public class RouteEditConflictException extends RuntimeException {

    public RouteEditConflictException() {
        super("일정을 연 뒤 다른 곳에서 먼저 고쳤습니다. 최신 일정을 확인해 주세요.");
    }
}
