package com.example.project.security.auth;


import java.util.stream.Collectors;

import org.springframework.context.support.DefaultMessageSourceResolvable;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.validation.BindingResult;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.example.project.global.exception.CustomException;

import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;

@RestController
@RequestMapping("/api/v1/auth")
@RequiredArgsConstructor
public class AuthenticationController {

  private final AuthenticationService service;
  private final LoginAttemptLimiter attempts;

  @PostMapping("/register")
  public ResponseEntity<AuthenticationResponse> register(
      @Valid @RequestBody RegisterRequest request,
      BindingResult errors
  ) {
    if (errors.hasErrors()) {
      // 가입 화면은 message를 그대로 보여 준다. 공통 처리기의 "email: " 같은 항목 이름을 빼고 한 번에 모두 알린다.
      throw new CustomException(errors.getAllErrors().stream()
          .map(DefaultMessageSourceResolvable::getDefaultMessage)
          .distinct().sorted().collect(Collectors.joining(" ")), "INVALID_REQUEST");
    }
    return ResponseEntity.ok(service.register(request));
  }
  @PostMapping("/authenticate")
  public ResponseEntity<AuthenticationResponse> authenticate(
      @Valid @RequestBody AuthenticationRequest request
  ) {
    attempts.beforeCheck(request.getEmail());
    AuthenticationResponse login = service.authenticate(request);
    attempts.succeeded(request.getEmail());
    return ResponseEntity.ok(login);
  }

  /** 탈퇴한 뒤 3일 안에 이메일과 비밀번호로 계정을 되살리고 로그인한다. 틀린 횟수는 로그인과 함께 센다. */
  @PostMapping("/restore")
  public ResponseEntity<AuthenticationResponse> restore(
      @Valid @RequestBody AuthenticationRequest request
  ) {
    attempts.beforeCheck(request.getEmail());
    AuthenticationResponse login = service.restore(request);
    attempts.succeeded(request.getEmail());
    return ResponseEntity.ok(login);
  }

  @PostMapping("/refresh-token")
  public ResponseEntity<AuthenticationResponse> refreshToken(
      @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String authHeader
  ) {
    return ResponseEntity.ok(service.refreshToken(authHeader));
  }

}
