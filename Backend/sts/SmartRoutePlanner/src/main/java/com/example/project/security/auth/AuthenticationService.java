package com.example.project.security.auth;

import java.util.Locale;
import java.util.UUID;

import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.example.project.global.exception.CustomException;
import com.example.project.member.domain.TravelUser;
import com.example.project.member.repository.TravelUserRepository;
import com.example.project.security.config.JwtService;
import com.example.project.security.token.Token;
import com.example.project.security.token.TokenRepository;
import com.example.project.security.token.TokenType;

import io.jsonwebtoken.Claims;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import lombok.RequiredArgsConstructor;

@Service
@RequiredArgsConstructor
public class AuthenticationService {
  private final TravelUserRepository repository;
  private final TokenRepository tokenRepository;
  private final PasswordEncoder passwordEncoder;
  private final JwtService jwtService;
  private final AuthenticationManager authenticationManager;
  private final EntityManager entityManager;

  @Transactional
  public AuthenticationResponse register(RegisterRequest request) {
    if (!repository.findAllByEmailIgnoreCase(request.getEmail()).isEmpty()) {
      throw new IllegalStateException("이미 가입된 이메일입니다.");
    }
    var user = TravelUser.builder()
        .nickname(request.getNickname())
        .gender(request.getGender())
        .email(request.getEmail().toLowerCase(Locale.ROOT)) // 동시에 가입해도 유일 제약이 대소문자 차이를 막는다
        .password(passwordEncoder.encode(request.getPassword()))
        .build();
    return startLogin(repository.save(user));
  }

  @Transactional
  public AuthenticationResponse authenticate(AuthenticationRequest request) {
    var email = storedEmail(request.getEmail());
    repository.findByEmail(email).filter(user -> !user.isEnabled())
        .ifPresent(user -> refuseWithdrawn(user, request.getPassword()));
    authenticationManager.authenticate(
        new UsernamePasswordAuthenticationToken(
            email,
            request.getPassword()
        )
    );
    var user = repository.findByEmail(email)
        .orElseThrow();
    // 비밀번호를 확인하는 사이 탈퇴하거나 비밀번호를 바꿨으면, 잠근 뒤 다시 읽은 값에서 드러난다.
    var checkedPassword = user.getPassword();
    entityManager.refresh(user, LockModeType.PESSIMISTIC_WRITE);
    if (!user.isEnabled() || !checkedPassword.equals(user.getPassword())) {
      throw new BadCredentialsException("계정 정보가 바뀌었습니다. 다시 로그인해 주세요.");
    }
    revokeAccessTokens(user);
    return startLogin(user);
  }

  /** 비밀번호를 아는 사람에게만 탈퇴한 계정임을 알린다. 그 밖에는 틀린 로그인과 같게 답한다. */
  private void refuseWithdrawn(TravelUser user, String password) {
    if (!user.canRestore() || !passwordEncoder.matches(password, user.getPassword())) {
      throw badCredentials();
    }
    var lastDay = user.lastRestoreDay();
    throw new CustomException("탈퇴한 계정입니다. " + lastDay.getMonthValue() + "월 " + lastDay.getDayOfMonth()
        + "일까지 복구할 수 있습니다.", "ACCOUNT_WITHDRAWN");
  }

  @Transactional
  public AuthenticationResponse restore(AuthenticationRequest request) {
    var user = repository.findByEmailForUpdate(storedEmail(request.getEmail()))
        .filter(found -> found.isEnabled() || found.canRestore()) // 다른 창에서 먼저 복구했으면 그대로 로그인한다
        .filter(found -> passwordEncoder.matches(request.getPassword(), found.getPassword()))
        .orElseThrow(AuthenticationService::badCredentials);
    user.restore();
    revokeAccessTokens(user);
    return startLogin(user);
  }

  private static BadCredentialsException badCredentials() {
    return new BadCredentialsException("이메일 또는 비밀번호가 틀렸습니다.");
  }

  private AuthenticationResponse startLogin(TravelUser user) {
    var loginId = UUID.randomUUID().toString();
    var accessToken = jwtService.generateAccessToken(user, loginId);
    var refreshToken = jwtService.generateRefreshToken(user, loginId);
    saveUserToken(user, Token.loginKey(loginId), refreshToken); // 갱신 토큰과 기한이 같다
    saveUserToken(user, accessToken, accessToken);
    return AuthenticationResponse.builder()
        .accessToken(accessToken)
        .refreshToken(refreshToken)
        .userId(user.getId()) // ★ 여기 추가: DB에서 조회한 user의 ID를 넣음
        .build();
  }

  /**
   * 입력한 이메일과 똑같이 저장된 계정이 먼저다. 없으면 대소문자만 다른 계정이 하나뿐일 때 그 계정으로 본다.
   * 예전에 대문자로 저장했거나 대소문자만 달리해 둘 다 가입된 계정도 그대로 로그인할 수 있다.
   */
  private String storedEmail(String email) {
    if (email == null || repository.findByEmail(email).isPresent()) {
      return email;
    }
    var sameIgnoringCase = repository.findAllByEmailIgnoreCase(email);
    return sameIgnoringCase.size() == 1 ? sameIgnoringCase.get(0).getEmail() : email;
  }

  private void saveUserToken(TravelUser user, String value, String expiresWith) {
    var token = Token.builder()
        .user(user)
        .token(value)
        .expiresAt(jwtService.extractClaim(expiresWith, Claims::getExpiration).toInstant())
        .tokenType(TokenType.BEARER)
        .expired(false)
        .revoked(false)
        .build();
    tokenRepository.save(token);
  }

  /** 다른 기기의 접근 토큰은 끊지만, 그 기기는 자기 갱신 토큰으로 이어 쓸 수 있다. */
  private void revokeAccessTokens(TravelUser user) {
    var validUserTokens = tokenRepository.findValidAccessTokensByUser(user.getId());
    if (validUserTokens.isEmpty())
      return;
    validUserTokens.forEach(token -> {
      token.setExpired(true);
      token.setRevoked(true);
    });
    tokenRepository.saveAll(validUserTokens);
  }

  @Transactional
  public AuthenticationResponse refreshToken(String authHeader) {
    if (authHeader == null || !authHeader.startsWith("Bearer ")) {
      throw loginRequired();
    }
    var refreshToken = authHeader.substring(7);
    var loginId = jwtService.refreshLoginId(refreshToken);
    if (loginId == null) {
      throw loginRequired();
    }
    var user = repository.findByEmailForUpdate(jwtService.extractUsername(refreshToken))
        .filter(TravelUser::isEnabled)
        .orElseThrow(AuthenticationService::loginRequired);
    tokenRepository.findByToken(Token.loginKey(loginId))
        .filter(login -> !login.isExpired() && !login.isRevoked())
        .orElseThrow(AuthenticationService::loginRequired);
    var accessToken = jwtService.generateAccessToken(user, loginId);
    revokeAccessTokens(user);
    saveUserToken(user, accessToken, accessToken);
    return AuthenticationResponse.builder()
        .accessToken(accessToken)
        .refreshToken(refreshToken)
        .build();
  }

  private static CustomException loginRequired() {
    return new CustomException("로그인이 끝났습니다. 다시 로그인해 주세요.", "LOGIN_REQUIRED");
  }
}
