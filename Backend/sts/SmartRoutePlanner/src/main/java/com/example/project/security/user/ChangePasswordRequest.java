package com.example.project.security.user;


import java.nio.charset.StandardCharsets;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.Builder;
import lombok.Getter;
import lombok.Setter;

@Getter
@Setter
@Builder
public class ChangePasswordRequest {

    @NotNull(message = "현재 비밀번호를 입력해 주세요.")
    private String currentPassword;
    @NotNull(message = "새 비밀번호를 입력해 주세요.")
    @Size(min = 8, message = "비밀번호는 8자 이상이어야 합니다.")
    private String newPassword;
    private String confirmationPassword;

    // 가입(RegisterRequest)과 같은 규칙. BCrypt는 72바이트까지만 비교한다.
    @AssertTrue(message = "비밀번호가 너무 깁니다. 영문은 72자, 한글은 24자까지 쓸 수 있습니다.")
    boolean isPasswordWithinHashLimit() {
        return newPassword == null || newPassword.getBytes(StandardCharsets.UTF_8).length <= 72;
    }
}
