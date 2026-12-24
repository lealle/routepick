package com.example.project.security.token;

import java.time.Instant;
import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface TokenRepository extends JpaRepository<Token, Integer> {

  /** 갱신에 쓰는 로그인 행은 뺀다. */
  @Query("select t from Token t where t.user.id = :id and (t.expired = false or t.revoked = false)"
      + " and locate('" + Token.LOGIN_PREFIX + "', t.token) <> 1")
  List<Token> findValidAccessTokensByUser(@Param("id") Integer id);

  /** 접근 토큰과 로그인 행을 모두 취소해 그 사용자의 모든 로그인을 끝낸다. */
  @Modifying
  @Query("update Token t set t.expired = true, t.revoked = true"
      + " where t.user.id = :id and (t.expired = false or t.revoked = false)")
  void revokeAllByUser(@Param("id") Integer id);

  Optional<Token> findByToken(String token);

  /** 취소됐거나 기한이 지나 다시 쓸 수 없는 행을 지운다. 행이 없어도 취소된 것과 똑같이 거절된다. */
  @Modifying
  @Query("delete from Token t where (t.expired = true and t.revoked = true) or t.expiresAt < :now")
  int deleteFinished(@Param("now") Instant now);

  @Modifying
  @Query("delete from Token t where t.user.id = :userId")
  void deleteAllByMember(@Param("userId") Integer userId);
}
