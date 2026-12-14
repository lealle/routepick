package com.example.project.ai.exception;

/**
 * AI 서버 호출 실패. 사용자에게 보여 줄 짧은 문구만 담고, AI 서버가 돌려준 상세 내용(스택, 내부 오류 문구)은 담지 않습니다.
 */
public class AiServerException extends RuntimeException {

    private final String code;

    public AiServerException(String code, String publicMessage, Throwable cause) {
        super(publicMessage, cause);
        this.code = code;
    }

    public String getCode() {
        return code;
    }
}
