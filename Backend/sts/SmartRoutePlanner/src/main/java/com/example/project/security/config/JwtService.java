package com.example.project.security.config;

import io.jsonwebtoken.Claims;
import io.jsonwebtoken.ExpiredJwtException;
import io.jsonwebtoken.JwtException;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.SignatureAlgorithm;
import io.jsonwebtoken.io.Decoders;
import io.jsonwebtoken.security.Keys;
import java.security.Key;
import java.util.Date;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.stereotype.Service;

@Service
public class JwtService {

  /** 같은 로그인에서 나온 접근 토큰과 갱신 토큰이 함께 갖는 번호. */
  private static final String LOGIN_ID = "login_id";
  private static final String TOKEN_USE = "token_use";
  private static final String REFRESH = "refresh";

  @Value("${application.security.jwt.secret-key}")
  private String secretKey;
  @Value("${application.security.jwt.expiration}")
  private long jwtExpiration;
  @Value("${application.security.jwt.refresh-token.expiration}")
  private long refreshExpiration;

  public String extractUsername(String token) {
    return extractClaim(token, Claims::getSubject);
  }

  public <T> T extractClaim(String token, Function<Claims, T> claimsResolver) {
    final Claims claims = extractAllClaims(token);
    return claimsResolver.apply(claims);
  }

  public String generateToken(UserDetails userDetails) {
    return generateToken(new HashMap<>(), userDetails);
  }

  public String generateToken(
      Map<String, Object> extraClaims,
      UserDetails userDetails
  ) {
    return buildToken(extraClaims, userDetails, jwtExpiration);
  }

  public String generateAccessToken(UserDetails userDetails, String loginId) {
    return generateToken(new HashMap<>(Map.of(LOGIN_ID, loginId)), userDetails);
  }

  public String generateRefreshToken(UserDetails userDetails, String loginId) {
    return buildToken(new HashMap<>(Map.of(LOGIN_ID, loginId, TOKEN_USE, REFRESH)), userDetails, refreshExpiration);
  }

  /** 갱신 토큰이면 로그인 번호, 접근 토큰이거나 로그인 번호가 없던 때의 갱신 토큰이면 null. */
  public String refreshLoginId(String token) {
    final Claims claims = extractAllClaims(token);
    return REFRESH.equals(claims.get(TOKEN_USE)) ? claims.get(LOGIN_ID, String.class) : null;
  }

  /** 서명이 맞으면 만료된 토큰에서도 내용을 읽는다. 로그아웃처럼 권한을 끝낼 때만 쓴다. 읽을 수 없으면 null. */
  public LoginRef readLogin(String token) {
    Claims claims;
    try {
      claims = extractAllClaims(token);
    } catch (ExpiredJwtException e) {
      claims = e.getClaims(); // 서명을 확인한 뒤에 나는 예외다
    } catch (JwtException | IllegalArgumentException e) {
      return null;
    }
    return new LoginRef(claims.getSubject(), claims.get(LOGIN_ID, String.class));
  }

  /** loginId는 로그인 번호가 없던 때의 토큰이면 null. */
  public record LoginRef(String email, String loginId) {
  }

  private String buildToken(
          Map<String, Object> extraClaims,
          UserDetails userDetails,
          long expiration
  ) {
    return Jwts
            .builder()
            .setClaims(extraClaims)
            .setId(UUID.randomUUID().toString())
            .setSubject(userDetails.getUsername())
            .setIssuedAt(new Date(System.currentTimeMillis()))
            .setExpiration(new Date(System.currentTimeMillis() + expiration))
            .signWith(getSignInKey(), SignatureAlgorithm.HS256)
            .compact();
  }

  public boolean isTokenValid(String token, UserDetails userDetails) {
    final String username = extractUsername(token);
    return (username.equals(userDetails.getUsername())) && !isTokenExpired(token);
  }

  private boolean isTokenExpired(String token) {
    return extractExpiration(token).before(new Date());
  }

  private Date extractExpiration(String token) {
    return extractClaim(token, Claims::getExpiration);
  }

  private Claims extractAllClaims(String token) {
    return Jwts
        .parserBuilder()
        .setSigningKey(getSignInKey())
        .build()
        .parseClaimsJws(token)
        .getBody();
  }

  private Key getSignInKey() {
    byte[] keyBytes = Decoders.BASE64.decode(secretKey);
    return Keys.hmacShaKeyFor(keyBytes);
  }
}
