package com.example.project.place;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.file.Path;
import java.sql.Connection;
import java.util.List;

import javax.sql.DataSource;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.autoconfigure.AutoConfigurations;
import org.springframework.boot.autoconfigure.domain.EntityScan;
import org.springframework.boot.autoconfigure.jdbc.DataSourceAutoConfiguration;
import org.springframework.boot.autoconfigure.jdbc.JdbcTemplateAutoConfiguration;
import org.springframework.boot.autoconfigure.orm.jpa.HibernateJpaAutoConfiguration;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.core.io.FileSystemResource;
import org.springframework.data.jpa.repository.config.EnableJpaRepositories;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.init.ScriptUtils;

import com.example.project.place.domain.Place;
import com.example.project.place.repository.PlaceRepository;

/** Google 장소의 이름·주소·좌표·평점을 저장하던 H2 파일을 열면 그 내용만 지우고, 장소 ID와 일정은 남기는지 확인합니다. */
class StoredPlaceContentTest {

    private static final Path CLEANUP = Path.of("../../../docs/upgrade/P2-place-content-cleanup.sql");

    @TempDir Path temp;

    @Test
    void 옛_DB를_열면_장소_ID와_일정만_남기고_새_장소도_저장할_수_있다() {
        saveOldContent();

        for (int start = 0; start < 2; start++) { // 두 번째로 켤 때는 지울 것이 없다
            String fresh = "new-" + start;
            open().run(context -> {
                assertThat(context).hasNotFailed();
                JdbcTemplate jdbc = context.getBean(JdbcTemplate.class);
                assertThat(columns(jdbc, "PLACE")).containsExactlyInAnyOrder("ID", "GOOGLE_PLACE_ID");
                assertThat(columns(jdbc, "ROUTE_PLACE")).doesNotContain("PLACE_NAME");
                assertThat(columns(jdbc, "PLACE_TYPES")).isEmpty();
                assertThat(jdbc.queryForObject("SELECT p.google_place_id FROM route_place rp JOIN place p ON p.id = rp.place_id",
                        String.class)).isEqualTo("old");

                Place place = new Place();
                place.setGooglePlaceId(fresh);
                assertThat(context.getBean(PlaceRepository.class).save(place).getId()).isNotNull();
            });
        }
    }

    @Test
    void 직접_실행하는_정리_SQL도_같은_것을_지운다() {
        saveOldContent();

        openWithoutRemoval().run(context -> {
            assertThat(context).hasNotFailed();
            try (Connection connection = context.getBean(DataSource.class).getConnection()) {
                ScriptUtils.executeSqlScript(connection, new FileSystemResource(CLEANUP));
            }
            JdbcTemplate jdbc = context.getBean(JdbcTemplate.class);
            assertThat(columns(jdbc, "PLACE")).containsExactlyInAnyOrder("ID", "GOOGLE_PLACE_ID");
            assertThat(columns(jdbc, "ROUTE_PLACE")).doesNotContain("PLACE_NAME");
            assertThat(columns(jdbc, "PLACE_TYPES")).isEmpty();
            assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM route_place", Integer.class)).isOne();
        });
    }

    /** 이전 서버가 만든 열과 값을 그대로 만든다. */
    private void saveOldContent() {
        openWithoutRemoval().run(context -> {
            assertThat(context).hasNotFailed();
            JdbcTemplate jdbc = context.getBean(JdbcTemplate.class);
            jdbc.execute("ALTER TABLE place ADD (name VARCHAR(255), formatted_address VARCHAR(255), lat FLOAT DEFAULT 0 NOT NULL,"
                    + " lng FLOAT DEFAULT 0 NOT NULL, rating FLOAT DEFAULT 0 NOT NULL, user_ratings_total INTEGER DEFAULT 0 NOT NULL,"
                    + " photo_width INTEGER DEFAULT 0 NOT NULL, photo_height INTEGER DEFAULT 0 NOT NULL)");
            for (String column : List.of("lat", "lng", "rating", "user_ratings_total", "photo_width", "photo_height")) {
                jdbc.execute("ALTER TABLE place ALTER COLUMN " + column + " DROP DEFAULT"); // 옛 서버가 만든 열에는 기본값이 없다
            }
            jdbc.execute("ALTER TABLE route_place ADD (place_name VARCHAR(255))");
            jdbc.execute("CREATE TABLE place_types (place_id BIGINT NOT NULL REFERENCES place(id), type VARCHAR(255))");
            jdbc.update("INSERT INTO place (google_place_id, name, formatted_address, lat, lng, rating, user_ratings_total,"
                    + " photo_width, photo_height) VALUES ('old', '이름', '주소', 37.5, 127, 4.5, 10, 0, 0)");
            jdbc.update("INSERT INTO place_types SELECT id, 'cafe' FROM place");
            jdbc.update("INSERT INTO travel_user (memberid, email, enrolldate, delflag) VALUES (1, 'a@example.invalid', CURRENT_DATE, 'N')");
            jdbc.update("INSERT INTO route (memberid, title, total_days, is_public) VALUES (1, '합성', 1, 0)");
            jdbc.update("INSERT INTO route_place (route_id, place_id, place_name, day_index, order_index)"
                    + " SELECT r.id, p.id, '이름', 1, 1 FROM route r, place p");
        });
    }

    private static List<String> columns(JdbcTemplate jdbc, String table) {
        return jdbc.queryForList("SELECT column_name FROM information_schema.columns WHERE table_name = ?", String.class, table);
    }

    private ApplicationContextRunner open() {
        return runner().withUserConfiguration(WithRemoval.class);
    }

    private ApplicationContextRunner openWithoutRemoval() {
        return runner().withUserConfiguration(JpaOnly.class);
    }

    private ApplicationContextRunner runner() {
        String file = temp.resolve("places").toAbsolutePath().toString().replace('\\', '/');
        return new ApplicationContextRunner()
                .withConfiguration(AutoConfigurations.of(DataSourceAutoConfiguration.class,
                        HibernateJpaAutoConfiguration.class, JdbcTemplateAutoConfiguration.class))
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

    @Configuration
    @Import({ JpaOnly.class, StoredPlaceContentRemover.class })
    static class WithRemoval {
    }
}
