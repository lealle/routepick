package com.example.project.route;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import javax.sql.DataSource;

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
import com.example.project.route.domain.Route;
import com.example.project.route.repository.RouteRepository;

/**
 * 저장 키 열이 없던 시절의 H2 파일을 지금 엔티티와 ddl-auto=update로 다시 열어도
 * 기존 일정이 남고, 키 없는 저장이 계속되며, 유니크 제약까지 생기는지 확인합니다.
 * 임시 폴더의 H2 파일만 사용하며 실제 개발 DB는 열지 않습니다.
 */
class RouteSaveKeyUpgradeTest {

    private static final Path MANUAL_SQL = Path.of("../../../docs/upgrade/S1-route-save-key.sql");

    @TempDir Path temp;

    @Test
    void 저장_키가_없던_DB를_update로_열면_기존_일정이_남고_유니크_제약이_생긴다() {
        open().run(context -> {
            assertThat(context).hasNotFailed();
            JdbcTemplate db = new JdbcTemplate(context.getBean(DataSource.class));
            db.execute("ALTER TABLE route DROP CONSTRAINT IF EXISTS uk_route_save_key");
            db.execute("ALTER TABLE route DROP COLUMN IF EXISTS save_key");
            db.execute("ALTER TABLE route DROP COLUMN IF EXISTS save_hash");
            assertThat(saveColumns(db)).as("과거 구조").isEmpty();

            Integer user = context.getBean(TravelUserRepository.class).save(TravelUser.builder()
                    .email("upgrade@example.invalid").nickname("upgrade").build()).getId();
            for (String title : List.of("옛 일정 1", "옛 일정 2")) {
                db.update("INSERT INTO route (memberid, title, total_days, is_public) VALUES (?, ?, 1, 1)", user, title);
            }
        });

        for (int restart = 1; restart <= 2; restart++) {
            int saved = 2 * restart;
            open().run(context -> {
                assertThat(context).hasNotFailed();
                JdbcTemplate db = new JdbcTemplate(context.getBean(DataSource.class));
                assertThat(saveColumns(db)).containsExactly("SAVE_HASH:YES", "SAVE_KEY:YES");

                RouteRepository routes = context.getBean(RouteRepository.class);
                assertThat(routes.findAll()).hasSize(saved).extracting(Route::getTitle)
                        .contains("옛 일정 1", "옛 일정 2");
                TravelUser user = context.getBean(TravelUserRepository.class)
                        .findByEmail("upgrade@example.invalid").orElseThrow();
                routes.save(routeWithoutKey(user));
                routes.save(routeWithoutKey(user));
                assertThat(db.queryForObject("SELECT COUNT(*) FROM route WHERE save_key IS NULL", Integer.class))
                        .as("키 없는 일정은 여러 개 저장된다").isEqualTo(saved + 2);

                List<Long> ids = db.queryForList("SELECT id FROM route ORDER BY id FETCH FIRST 2 ROWS ONLY", Long.class);
                db.update("UPDATE route SET save_key = 'same' WHERE id = ?", ids.get(0));
                assertThatThrownBy(() -> db.update("UPDATE route SET save_key = 'same' WHERE id = ?", ids.get(1)))
                        .isInstanceOf(DataIntegrityViolationException.class);
                db.update("UPDATE route SET save_key = NULL");
            });
        }
    }

    /** Oracle용 파일의 문장이 엔티티와 맞는지 봅니다. H2의 Oracle 호환 모드이며, 실제 Oracle에서 확인한 기록은 docs/upgrade/README.md에 있습니다. */
    @Test
    void 수동_SQL로_추가한_열은_엔티티와_맞고_되돌리기_문장으로_지워진다() throws IOException {
        List<String> lines = Files.readAllLines(MANUAL_SQL);
        List<String> apply = lines.stream().filter(line -> line.startsWith("ALTER ")).toList();
        List<String> undo = lines.stream().filter(line -> line.startsWith("-- ALTER ")).map(line -> line.substring(3)).toList();
        assertThat(apply).hasSize(2);
        assertThat(undo).hasSize(2);

        open().run(context -> {
            JdbcTemplate db = new JdbcTemplate(context.getBean(DataSource.class));
            undo.forEach(db::execute);
            assertThat(saveColumns(db)).isEmpty();
            apply.forEach(db::execute);
        });
        open().withPropertyValues("spring.jpa.hibernate.ddl-auto=none").run(context -> {
            assertThat(context).hasNotFailed();
            JdbcTemplate db = new JdbcTemplate(context.getBean(DataSource.class));
            assertThat(saveColumns(db)).containsExactly("SAVE_HASH:YES", "SAVE_KEY:YES");
            TravelUser user = context.getBean(TravelUserRepository.class).save(TravelUser.builder()
                    .email("manual@example.invalid").nickname("manual").build());
            Route route = routeWithoutKey(user);
            route.setSaveKey("a".repeat(64));
            route.setSaveHash("b".repeat(64));
            RouteRepository routes = context.getBean(RouteRepository.class);
            routes.save(route);
            assertThat(routes.findAll()).extracting(Route::getSaveKey).containsExactly("a".repeat(64));
            undo.forEach(db::execute); // 제약 이름이 다르면 여기서 실패한다
        });
    }

    @Test
    void 수정_버전이_없던_일정은_0부터_시작하고_수동_SQL로도_열린다() throws IOException {
        List<String> lines = Files.readAllLines(Path.of("../../../docs/upgrade/N16-route-edit-version.sql"));
        String apply = lines.stream().filter(line -> line.startsWith("ALTER ")).findFirst().orElseThrow();
        String undo = lines.stream().filter(line -> line.startsWith("-- ALTER ")).findFirst().orElseThrow().substring(3);

        for (boolean manual : new boolean[] {false, true}) {
            open().run(context -> {
                JdbcTemplate db = new JdbcTemplate(context.getBean(DataSource.class));
                db.execute(undo);
                Integer user = context.getBean(TravelUserRepository.class).save(TravelUser.builder()
                        .email("version-" + manual + "@example.invalid").nickname("version").build()).getId();
                db.update("INSERT INTO route (memberid, title, total_days, is_public) VALUES (?, '옛 일정', 1, 1)", user);
                if (manual) {
                    db.execute(apply);
                }
            });
            open().withPropertyValues("spring.jpa.hibernate.ddl-auto=" + (manual ? "none" : "update")).run(context -> {
                assertThat(context).hasNotFailed();
                assertThat(context.getBean(RouteRepository.class).findAll()).isNotEmpty()
                        .allSatisfy(route -> assertThat(route.getEditVersion()).isZero());
            });
        }
    }

    private static Route routeWithoutKey(TravelUser user) {
        Route route = new Route();
        route.setUser(user);
        route.setTitle("새 일정");
        route.setTotalDays(1);
        return route;
    }

    private static List<String> saveColumns(JdbcTemplate db) {
        return db.queryForList("""
                SELECT column_name || ':' || is_nullable FROM information_schema.columns
                WHERE table_name = 'ROUTE' AND column_name LIKE 'SAVE%' ORDER BY column_name
                """, String.class);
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

    @Configuration
    @EntityScan("com.example.project")
    @EnableJpaRepositories("com.example.project")
    static class JpaOnly {
    }
}
