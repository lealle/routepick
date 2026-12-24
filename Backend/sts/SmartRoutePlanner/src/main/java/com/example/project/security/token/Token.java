package com.example.project.security.token;

import java.time.Instant;


import com.example.project.member.domain.TravelUser;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Entity
public class Token {

  /** 갱신 토큰은 원문 대신 이 접두어와 로그인 번호로 한 행을 남긴다. 이 행이 취소되면 갱신할 수 없다. */
  static final String LOGIN_PREFIX = "login:";

  @Id
  @GeneratedValue
  public Integer id;

  @Column(unique = true, length = 2000)
  public String token;

  @Enumerated(EnumType.STRING)
  public TokenType tokenType = TokenType.BEARER;

  public boolean revoked;

  public boolean expired;

  /** 이 시각이 지나면 쓸 수 없으므로 지워도 된다. 이 열이 생기기 전의 행은 null이고, 취소된 뒤에 지운다. */
  @Column(name = "expires_at")
  public Instant expiresAt;

  @ManyToOne(fetch = FetchType.LAZY)
  @JoinColumn(name = "memberid")
  public TravelUser user;

  public static String loginKey(String loginId) {
    return LOGIN_PREFIX + loginId;
  }
}
