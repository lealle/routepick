package com.example.project.global.exception;

/** 이미 저장에 쓴 Idempotency-Key로 다른 내용을 보냈을 때 던집니다. GlobalExceptionHandler가 409로 바꿉니다. */
public class RouteSaveKeyReusedException extends RuntimeException {

    public RouteSaveKeyReusedException() {
        super("같은 저장 요청으로 이미 저장된 일정이 있고 내용이 다릅니다. 내 일정을 확인해 주세요.");
    }
}
