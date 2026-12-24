package com.example.project.member.dto;

import java.time.LocalDate;

/** 회원 탈퇴 결과. 이 날까지 복구할 수 있습니다. */
public record WithdrawalResponse(LocalDate restorableUntil) {
}
