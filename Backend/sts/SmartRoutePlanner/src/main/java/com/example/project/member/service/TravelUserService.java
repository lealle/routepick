package com.example.project.member.service;

import java.security.Principal;
import java.time.LocalDate;
import java.util.List;

import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.example.project.member.domain.TravelUser;
import com.example.project.member.dto.LikeRouteResponse;
import com.example.project.member.dto.UpdateProfileRequest;
import com.example.project.member.dto.UserInfoResponse;
import com.example.project.member.repository.MemberLikeRouteRepository;
import com.example.project.member.repository.TravelUserRepository;
import com.example.project.route.dto.RouteListItemDto;
import com.example.project.route.service.RouteReadPolicy;
import com.example.project.route.service.RouteService;
import com.example.project.security.token.TokenRepository;
import com.example.project.security.user.ChangePasswordRequest;

import lombok.RequiredArgsConstructor;

@Service
@RequiredArgsConstructor
public class TravelUserService {

    private final PasswordEncoder passwordEncoder;
    private final TravelUserRepository repository;
    private final MemberLikeRouteRepository likeRepository;
    private final TokenRepository tokenRepository;
    private final RouteService routeService;

    // ================================
    // ❗ 1) 내 정보 조회
    // ================================
    public UserInfoResponse getMyInfo(Principal principal) {
        TravelUser user = repository.findByEmail(principal.getName())
                .orElseThrow(() -> new RuntimeException("유저 정보를 찾을 수 없습니다."));

        return new UserInfoResponse(
                user.getId(),
                user.getNickname(),
                user.getEmail(),
                user.getAge(),
                user.getGender(),
                user.getRole()
        );
    }

    // ================================
    // ❗ 2) 프로필 수정 (닉네임, 성별, 나이)
    // ================================
    public UserInfoResponse updateProfile(Principal principal, UpdateProfileRequest req) {

        TravelUser user = repository.findByEmail(principal.getName())
                .orElseThrow(() -> new RuntimeException("유저 정보를 찾을 수 없습니다."));

        user.setNickname(req.getNickname());
        user.setGender(req.getGender());
        user.setAge(req.getAge());

        TravelUser saved = repository.save(user);
        return new UserInfoResponse(
                saved.getId(),
                saved.getNickname(),
                saved.getEmail(),
                saved.getAge(),
                saved.getGender(),
                saved.getRole()
        );
    }

    // ================================
    // ❗ 3) 회원 탈퇴 (soft delete)
    // ================================
    @Transactional
    public void deleteUser(Principal principal) {
        TravelUser user = repository.findByEmailForUpdate(principal.getName())
                .orElseThrow(() -> new RuntimeException("유저 정보를 찾을 수 없습니다."));

        user.setDelflag("Y");
        user.setDeletedate(LocalDate.now());
        repository.save(user);
        tokenRepository.revokeAllByUser(user.getId());
    }

    // ================================
    // ❗ 4) 회원 복구
    // ================================
    public void restoreUser(Principal principal) {
        TravelUser user = repository.findByEmail(principal.getName())
                .orElseThrow(() -> new RuntimeException("유저 정보를 찾을 수 없습니다."));

        user.setDelflag("N");
        user.setDeletedate(null);
        repository.save(user);
    }

    // ================================
    // ❗ 5) 좋아요한 루트 목록 조회 (다른 회원의 비공개 일정은 제외)
    // ================================
    public List<LikeRouteResponse> getMyLikedRoutes(Principal principal) {
        TravelUser user = repository.findByEmail(principal.getName())
                .orElseThrow(() -> new RuntimeException("유저 정보를 찾을 수 없습니다."));

        return likeRepository.findByUser(user).stream()
                .filter(like -> RouteReadPolicy.canRead(like.getRoute(), user.getId()))
                .map(LikeRouteResponse::from)
                .toList();
    }

    // ================================
    // ❗ 6) 내가 만든 루트 목록 조회
    // ================================
    public List<RouteListItemDto> getMyCreatedRoutes(Principal principal) {

        TravelUser user = repository.findByEmail(principal.getName())
                .orElseThrow(() -> new RuntimeException("유저 정보를 찾을 수 없습니다."));

        return routeService.getRoutesByMember(user.getId().longValue());
    }

    // ================================
    // ❗❗❗ 수정 금지 — 원본 그대로 유지 ❗❗❗
    // ================================
    // 비번 변경
    
    @Transactional
    public void changePassword(ChangePasswordRequest request, Principal connectedUser) {

        TravelUser user = repository.findByEmailForUpdate(connectedUser.getName())
                .orElseThrow(() -> new RuntimeException("유저 정보를 찾을 수 없습니다."));

        // check if the current password is correct
        if (!passwordEncoder.matches(request.getCurrentPassword(), user.getPassword())) {
            throw new IllegalStateException("Wrong password");
        }
        // check if the two new passwords are the same
        if (!request.getNewPassword().equals(request.getConfirmationPassword())) {
            throw new IllegalStateException("Password are not the same");
        }

        // update the password
        user.setPassword(passwordEncoder.encode(request.getNewPassword()));

        // save the new password
        repository.save(user);
        tokenRepository.revokeAllByUser(user.getId());
    }
}
