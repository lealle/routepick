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
import org.springframework.boot.autoconfigure.orm.jpa.HibernateJpaAutoConfiguration;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.io.FileSystemResource;
import org.springframework.data.jpa.repository.config.EnableJpaRepositories;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.init.ScriptUtils;

import com.example.project.place.domain.Place;
import com.example.project.place.repository.PlaceRepository;

/**
 * 사진 이름을 저장하던 시절의 H2 파일을 지금 엔티티로 열어도 장소를 읽고 저장할 수 있고,
 * docs/upgrade/P1-place-photo-cleanup.sql 이 사진 이름만 지우는지 확인합니다. 임시 H2 파일만 씁니다.
 */
class PlacePhotoCleanupTest {

    private static final Path CLEANUP = Path.of("../../../docs/upgrade/P1-place-photo-cleanup.sql");

    @TempDir Path temp;

    @Test
    void 새로_만든_DB에는_사진_이름을_담을_테이블이_없다() {
        open().run(context -> {
            assertThat(context).hasNotFailed();
            assertThat(photoTables(context.getBean(JdbcTemplate.class))).isEmpty();
        });
    }

    @Test
    void 사진_이름이_남은_옛_DB에서도_장소를_저장하고_정리_SQL은_사진_이름만_지운다() {
        open().run(context -> {
            assertThat(context).hasNotFailed();
            Place old = context.getBean(PlaceRepository.class).save(place("old"));
            JdbcTemplate jdbc = context.getBean(JdbcTemplate.class);
            for (String table : List.of("place_photo", "place_photo_attr")) {
                jdbc.execute("CREATE TABLE IF NOT EXISTS " + table
                        + " (place_id BIGINT NOT NULL REFERENCES place(id), photo_reference VARCHAR(2000))");
            }
            jdbc.update("INSERT INTO place_photo (place_id, photo_reference) VALUES (?, 'places/old/photos/1')", old.getId());
        });

        open().run(context -> {
            assertThat(context).hasNotFailed();
            PlaceRepository places = context.getBean(PlaceRepository.class);
            places.save(place("new"));
            JdbcTemplate jdbc = context.getBean(JdbcTemplate.class);
            assertThat(photoTables(jdbc)).hasSize(2);

            try (Connection connection = context.getBean(DataSource.class).getConnection()) {
                ScriptUtils.executeSqlScript(connection, new FileSystemResource(CLEANUP));
            }

            assertThat(photoTables(jdbc)).isEmpty();
            assertThat(places.findAll()).extracting(Place::getGooglePlaceId).containsExactlyInAnyOrder("old", "new");
        });

        open().run(context -> {
            assertThat(context).hasNotFailed();
            assertThat(photoTables(context.getBean(JdbcTemplate.class))).isEmpty();
        });
    }

    private static Place place(String googlePlaceId) {
        Place place = new Place();
        place.setGooglePlaceId(googlePlaceId);
        return place;
    }

    private static List<String> photoTables(JdbcTemplate jdbc) {
        return jdbc.queryForList(
                "SELECT table_name FROM information_schema.tables WHERE table_name LIKE 'PLACE_PHOTO%'", String.class);
    }

    private ApplicationContextRunner open() {
        String file = temp.resolve("photos").toAbsolutePath().toString().replace('\\', '/');
        return new ApplicationContextRunner()
                .withConfiguration(AutoConfigurations.of(DataSourceAutoConfiguration.class,
                        HibernateJpaAutoConfiguration.class,
                        org.springframework.boot.autoconfigure.jdbc.JdbcTemplateAutoConfiguration.class))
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
