package com.example.project.member.repository;

import java.util.List;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import com.example.project.member.domain.TravelUser;

import jakarta.persistence.LockModeType;

@Repository
public interface TravelUserRepository extends JpaRepository<TravelUser, Integer>{

	public Optional<TravelUser> findByEmail(String username);

	/** 토큰을 발급하거나 취소하는 일은 이 잠금으로 한 사용자씩 차례로 한다. 동시에 하면 취소한 뒤에 새 토큰이 남을 수 있다. */
	@Lock(LockModeType.PESSIMISTIC_WRITE)
	@Query("select u from TravelUser u where u.email = :email")
	public Optional<TravelUser> findByEmailForUpdate(@Param("email") String email);

	public List<TravelUser> findAllByEmailIgnoreCase(String email);

	public Optional<TravelUser> findById(Long memberId);

}
