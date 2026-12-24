package com.example.project.member.dto;

import jakarta.validation.constraints.NotBlank;

/** 회원 탈퇴 요청. 본인인지 비밀번호로 다시 확인합니다. */
public record WithdrawalRequest(@NotBlank(message = "비밀번호를 입력해 주세요.") String password) {

    @Override
    public String toString() {
        return "WithdrawalRequest[password=***]";
    }
}
