package com.example.project.security.auth;

import java.nio.charset.StandardCharsets;

import com.example.project.security.user.Role;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@AllArgsConstructor
@NoArgsConstructor
public class RegisterRequest {

	// 기존 firstname, lastname 삭제 -> nickname으로 통합
	  @NotBlank(message = "닉네임을 입력해 주세요.")
	  @Size(max = 50, message = "닉네임은 50자까지 쓸 수 있습니다.")
	  private String nickname;
	  @NotBlank(message = "이메일을 입력해 주세요.")
	  @Email(message = "이메일 형식을 확인해 주세요.")
	  @Size(max = 100, message = "이메일은 100자까지 쓸 수 있습니다.")
	  private String email;
	  @NotNull(message = "비밀번호를 입력해 주세요.")
	  @Size(min = 8, message = "비밀번호는 8자 이상이어야 합니다.")
	  private String password;
	  
	  // 새로 추가된 필드들 (DB 스키마 반영)
	  @Pattern(regexp = "[MF]?", message = "성별은 남성 또는 여성만 고를 수 있습니다.")
	  private String gender; // M or F
	  private Integer age;

	  // 두 항목은 저장하지 않는다. 확인하지 않으면 가입할 수 없으므로 가입일이 곧 동의한 날이다. 보내지 않으면 false다.
	  @AssertTrue(message = "만 14세 이상만 가입할 수 있습니다.")
	  private boolean over14;
	  @AssertTrue(message = "이용약관에 동의해 주세요.")
	  private boolean termsAgreed;

	  // BCrypt는 72바이트까지만 비교하므로, 더 길면 뒤쪽이 달라도 같은 비밀번호가 된다.
	  @AssertTrue(message = "비밀번호가 너무 깁니다. 영문은 72자, 한글은 24자까지 쓸 수 있습니다.")
	  boolean isPasswordWithinHashLimit() {
	    return password == null || password.getBytes(StandardCharsets.UTF_8).length <= 72;
	  }

}
