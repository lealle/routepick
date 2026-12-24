package com.example.project.security.token;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.file.Path;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.autoconfigure.AutoConfigurations;
import org.springframework.boot.autoconfigure.domain.EntityScan;
import org.springframework.boot.autoconfigure.jdbc.DataSourceAutoConfiguration;
import org.springframework.boot.autoconfigure.orm.jpa.HibernateJpaAutoConfiguration;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.annotation.Configuration;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.jpa.repository.config.EnableJpaRepositories;
import org.springframework.jdbc.core.JdbcTemplate;

import com.example.project.member.domain.TravelUser;
import com.example.project.member.repository.TravelUserRepository;

/**
 * TOKEN.token이 255자이던 시절의 H2 파일을 지금 엔티티와 ddl-auto=update로 다시 열어도
 * 기존 값이 남고 긴 토큰을 저장할 수 있는지 확인합니다.
 * 임시 폴더의 H2 파일만 사용하며 실제 개발 DB는 열지 않습니다.
 */
class TokenColumnUpgradeTest {

    private static final String OLD_TOKEN = "o".repeat(255);
    private static final String LONG_TOKEN = "n".repeat(2000);

    @TempDir Path temp;

    @Test
    void 과거_255자_TOKEN_열을_update로_열면_기존_값이_남고_긴_토큰도_저장된다() {
        open().run(context -> {
            assertThat(context).hasNotFailed();
            JdbcTemplate jdbc = new JdbcTemplate(context.getBean(javax.sql.DataSource.class));
            jdbc.execute("ALTER TABLE token ALTER COLUMN token VARCHAR(255)");
            assertThat(tokenColumnLength(jdbc)).isEqualTo(255);

            TokenRepository tokens = context.getBean(TokenRepository.class);
            TravelUser user = context.getBean(TravelUserRepository.class)
                    .save(TravelUser.builder().email("upgrade@example.invalid").nickname("upgrade").build());
            tokens.save(token(user, OLD_TOKEN));
            // 준비한 DB가 정말 과거 상태인지 확인: 이 시점에는 긴 토큰이 거절돼야 합니다.
            assertThatThrownBy(() -> tokens.save(token(user, LONG_TOKEN)))
                    .isInstanceOf(DataIntegrityViolationException.class);
        });

        open().run(context -> {
            assertThat(context).hasNotFailed();
            TokenRepository tokens = context.getBean(TokenRepository.class);
            TravelUser user = context.getBean(TravelUserRepository.class)
                    .findByEmail("upgrade@example.invalid").orElseThrow();
            assertThat(user.getNickname()).isEqualTo("upgrade");
            assertThat(tokens.findByToken(OLD_TOKEN)).as("기존 토큰").hasValueSatisfying(saved -> {
                assertThat(saved.getUser().getId()).isEqualTo(user.getId());
                assertThat(saved.isRevoked()).isFalse();
                assertThat(saved.isExpired()).isFalse();
            });

            assertThat(tokenColumnLength(new JdbcTemplate(context.getBean(javax.sql.DataSource.class))))
                    .as("update 뒤 TOKEN.token 길이").isEqualTo(2000);
            tokens.save(token(user, LONG_TOKEN));
        });

        // 한 번 더 열어 긴 토큰이 파일에 남았는지 봅니다.
        open().run(context -> {
            assertThat(context).hasNotFailed();
            TokenRepository tokens = context.getBean(TokenRepository.class);
            assertThat(tokens.count()).isEqualTo(2);
            assertThat(tokens.findByToken(OLD_TOKEN)).isPresent();
            assertThat(tokens.findByToken(LONG_TOKEN)).isPresent();
        });
    }

    /** Oracle용 파일의 문장이 엔티티와 맞는지 봅니다. H2의 Oracle 호환 모드이며, 실제 Oracle에서 확인한 기록은 docs/upgrade/README.md에 있습니다. */
    @Test
    void 기한_열은_update나_수동_SQL로_추가되고_기존_행은_남는다() throws java.io.IOException {
        java.util.List<String> lines = java.nio.file.Files.readAllLines(Path.of("../../../docs/upgrade/N28-token-expires-at.sql"));
        String apply = lines.stream().filter(line -> line.startsWith("ALTER ")).findFirst().orElseThrow();
        String undo = lines.stream().filter(line -> line.startsWith("-- ALTER ")).findFirst().orElseThrow().substring(3);

        for (boolean manual : new boolean[] { false, true }) {
            String value = "old-" + manual;
            open().run(context -> {
                JdbcTemplate jdbc = new JdbcTemplate(context.getBean(javax.sql.DataSource.class));
                TravelUser user = context.getBean(TravelUserRepository.class)
                        .save(TravelUser.builder().email(value + "@example.invalid").nickname("upgrade").build());
                context.getBean(TokenRepository.class).save(token(user, value));
                jdbc.execute(undo);
                if (manual) {
                    jdbc.execute(apply);
                }
            });
            open().withPropertyValues("spring.jpa.hibernate.ddl-auto=" + (manual ? "none" : "update")).run(context -> {
                assertThat(context).hasNotFailed();
                assertThat(context.getBean(TokenRepository.class).findByToken(value))
                        .hasValueSatisfying(saved -> assertThat(saved.getExpiresAt()).isNull());
            });
        }
    }

    /** 스프링 부트의 실제 JPA 자동 설정으로 임시 H2 파일을 엽니다. run()이 끝나면 닫힙니다. */
    private ApplicationContextRunner open() {
        String file = temp.resolve("upgrade").toAbsolutePath().toString().replace('\\', '/');
        return new ApplicationContextRunner()
                .withConfiguration(AutoConfigurations.of(
                        DataSourceAutoConfiguration.class, HibernateJpaAutoConfiguration.class))
                .withUserConfiguration(JpaOnly.class)
                .withPropertyValues(
                        "spring.datasource.url=jdbc:h2:file:" + file + ";MODE=Oracle;WRITE_DELAY=0",
                        "spring.datasource.driver-class-name=org.h2.Driver",
                        "spring.datasource.username=sa",
                        "spring.datasource.password=",
                        "spring.jpa.hibernate.ddl-auto=update");
    }

    private static Token token(TravelUser user, String value) {
        return Token.builder().user(user).token(value).tokenType(TokenType.BEARER).build();
    }

    private static Integer tokenColumnLength(JdbcTemplate jdbc) {
        return jdbc.queryForObject("""
                SELECT character_maximum_length FROM information_schema.columns
                WHERE table_name = 'TOKEN' AND column_name = 'TOKEN'
                """, Integer.class);
    }

    @Configuration
    @EntityScan("com.example.project")
    @EnableJpaRepositories("com.example.project")
    static class JpaOnly {
    }
}
