package com.example.project.member.domain;

import java.time.LocalDate;
import java.util.Collection;
import java.util.List;

import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.userdetails.UserDetails;

import com.example.project.route.domain.Route;
import com.fasterxml.jackson.annotation.JsonIgnore;
import com.example.project.security.token.Token;
import com.example.project.security.user.Role;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.OneToMany;
import jakarta.persistence.SequenceGenerator;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.NoArgsConstructor;
import lombok.ToString;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Entity
@Table(name = "TRAVEL_USER")
public class TravelUser implements UserDetails {

    @Id
    @GeneratedValue(strategy = GenerationType.SEQUENCE, generator = "seq_member_id_gen")
    @SequenceGenerator(
            name = "seq_member_id_gen",
            sequenceName = "SEQ_MEMBER_ID",
            allocationSize = 1
    )
    @Column(name = "memberid")
    private Integer id;

    @Column(length = 50)
    private String nickname;

    @Column(length = 1)
    private String gender;

    private Integer age;

    @Column(length = 100, unique = true)
    private String email;

    @Builder.Default
    @Enumerated(EnumType.STRING)
    @Column(name = "is_owner", length = 20)
    private Role role = Role.USER;

    @Builder.Default
    @Column(nullable = false)
    private LocalDate enrolldate = LocalDate.now();

    @Builder.Default
    @Column(length = 1)
    private String delflag = "N";

    private LocalDate deletedate;

    @Column(length = 1)
    private String regflag;

    @JsonIgnore // 비밀번호 해시는 응답에 절대 포함하지 않습니다.
    @ToString.Exclude
    @Column(length = 300)
    private String password;

    @JsonIgnore
    @ToString.Exclude
    @EqualsAndHashCode.Exclude
    @OneToMany(mappedBy = "user")
    private List<Token> tokens;

    @JsonIgnore
    @ToString.Exclude
    @EqualsAndHashCode.Exclude
    @OneToMany(mappedBy = "user")
    private List<Route> routes;

    @JsonIgnore
    @ToString.Exclude
    @EqualsAndHashCode.Exclude
    @OneToMany(mappedBy = "user")
    private List<MemberLikeRoute> likedRoutes;

    @Override
    public Collection<? extends GrantedAuthority> getAuthorities() {
        return List.of(new SimpleGrantedAuthority(role.name()));
    }

    @Override
    public String getUsername() { 
        return email; 
    }

    @Override
    public String getPassword() { 
        return password; 
    }

    @Override
    public boolean isAccountNonExpired() { 
        return true; 
    }

    @Override
    public boolean isAccountNonLocked() { 
        return true; 
    }

    @Override
    public boolean isCredentialsNonExpired() { 
        return true; 
    }

    @Override
    public boolean isEnabled() { 
        return "N".equals(delflag); 
    }
}
