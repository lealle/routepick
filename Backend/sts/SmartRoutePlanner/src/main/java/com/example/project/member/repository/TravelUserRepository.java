package com.example.project.member.repository;

import java.time.LocalDate;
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

	@Lock(LockModeType.PESSIMISTIC_WRITE)
	@Query("select u from TravelUser u where u.id = :id")
	public Optional<TravelUser> findByIdForUpdate(@Param("id") Integer id);

	/** 이 날보다 먼저 탈퇴한 회원. */
	@Query("select u.id from TravelUser u where u.delflag = 'Y' and u.deletedate < :day")
	public List<Integer> findIdsWithdrawnBefore(@Param("day") LocalDate day);

	public List<TravelUser> findAllByEmailIgnoreCase(String email);

	public Optional<TravelUser> findById(Long memberId);

}
