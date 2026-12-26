package com.example.project.security.auth;

import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@AllArgsConstructor
@NoArgsConstructor
public class AuthenticationRequest {

  // 가입(RegisterRequest)과 같은 길이. 로그인 횟수를 세는 메모리에 긴 값이 쌓이지 않게 한다.
  @Size(max = 100, message = "이메일은 100자까지 쓸 수 있습니다.")
  private String email;
  String password;
}
