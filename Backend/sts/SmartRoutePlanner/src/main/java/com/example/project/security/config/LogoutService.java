package com.example.project.security.config;

import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.authentication.logout.LogoutHandler;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.example.project.member.repository.TravelUserRepository;
import com.example.project.security.token.Token;
import com.example.project.security.token.TokenRepository;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;

@Service
@RequiredArgsConstructor
public class LogoutService implements LogoutHandler {

  private final TokenRepository tokenRepository;
  private final TravelUserRepository userRepository;
  private final JwtService jwtService;

  @Override
  @Transactional
  public void logout(
      HttpServletRequest request,
      HttpServletResponse response,
      Authentication authentication
  ) {
    final String authHeader = request.getHeader("Authorization");
    final String jwt;
    if (authHeader == null ||!authHeader.startsWith("Bearer ")) {
      return;
    }
    jwt = authHeader.substring(7);
    var login = jwtService.readLogin(jwt);
    if (login == null) {
      return;
    }
    var user = userRepository.findByEmailForUpdate(login.email()).orElse(null);
    if (user == null) {
      return;
    }
    tokenRepository.findByToken(jwt).ifPresent(this::revoke);
    if (login.loginId() != null) {
      tokenRepository.findByToken(Token.loginKey(login.loginId())).ifPresent(this::revoke);
      // 보낸 토큰이 갱신 전의 것이면 그 뒤에 받은 접근 토큰도 함께 끝낸다. 다른 기기의 로그인은 그대로 둔다.
      tokenRepository.findValidAccessTokensByUser(user.getId()).stream()
          .filter(token -> {
            var other = jwtService.readLogin(token.getToken());
            return other != null && login.loginId().equals(other.loginId());
          })
          .forEach(this::revoke);
    }
    SecurityContextHolder.clearContext();
  }

  private void revoke(Token token) {
    token.setExpired(true);
    token.setRevoked(true);
    tokenRepository.save(token);
  }
}
