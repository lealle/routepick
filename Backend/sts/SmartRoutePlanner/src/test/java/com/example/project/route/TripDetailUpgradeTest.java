package com.example.project.route;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.autoconfigure.AutoConfigurations;
import org.springframework.boot.autoconfigure.domain.EntityScan;
import org.springframework.boot.autoconfigure.jdbc.DataSourceAutoConfiguration;
import org.springframework.boot.autoconfigure.jdbc.JdbcTemplateAutoConfiguration;
import org.springframework.boot.autoconfigure.orm.jpa.HibernateJpaAutoConfiguration;
import org.springframework.boot.autoconfigure.transaction.TransactionAutoConfiguration;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.data.jpa.repository.config.EnableJpaRepositories;
import org.springframework.jdbc.core.JdbcTemplate;

import com.example.project.route.dto.RouteDetailResponseDto;
import com.example.project.route.service.RouteService;

/** 나만의 장소와 날짜별 값이 없던 H2 파일을 열어도 기존 일정이 그대로 읽히고, 새 값도 저장할 수 있는지 확인합니다. */
class TripDetailUpgradeTest {

    private static final Path MANUAL_SQL = Path.of("../../../docs/upgrade/T3-trip-details.sql");
    private static final List<String> NEW_COLUMNS = List.of("custom_name", "custom_lat", "custom_lng", "stay_min", "is_optional",
            "plan", "travel_mode", "travel_min", "travel_source", "return_mode", "return_min", "return_source");

    @TempDir Path temp;

    @Test
    void 옛_파일을_열면_기존_일정이_A안으로_읽히고_직접_찍은_장소도_저장된다() {
        saveOldRoute();

        for (int start = 0; start < 2; start++) { // 두 번째로 켤 때는 바꿀 것이 없다
            open("update").run(context -> {
                assertThat(context).hasNotFailed();
                assertOldRouteReads(context.getBean(RouteService.class));
                assertCustomPlaceFits(context.getBean(JdbcTemplate.class));
                assertEmptyPlanFits(context.getBean(JdbcTemplate.class), context.getBean(RouteService.class));
            });
        }
    }

    /** Oracle용 파일의 문장이 엔티티와 맞는지 H2의 Oracle 호환 모드로만 봅니다. */
    @Test
    void 수동_SQL로_바꿔도_같고_되돌리기_문장으로_지워진다() throws Exception {
        List<String> statements = List.of(String.join("\n", Files.readAllLines(MANUAL_SQL).stream()
                .filter(line -> !line.startsWith("--")).toList()).split(";\\s*"));
        List<String> undo = Files.readAllLines(MANUAL_SQL).stream()
                .filter(line -> line.matches("-- (ALTER|DROP|DELETE) .*")).map(line -> line.substring(3).replace(";", "")).toList();
        saveOldRoute();

        open("none").run(context -> {
            JdbcTemplate db = context.getBean(JdbcTemplate.class);
            statements.stream().filter(sql -> sql.matches("(?s)(ALTER|CREATE) .*")).forEach(db::execute);
        });
        open("none").run(context -> {
            assertThat(context).hasNotFailed();
            JdbcTemplate db = context.getBean(JdbcTemplate.class);
            assertOldRouteReads(context.getBean(RouteService.class));
            assertCustomPlaceFits(db);
            assertEmptyPlanFits(db, context.getBean(RouteService.class));
            db.update("INSERT INTO route_day (route_id, day_index, plan, lodging_name, lodging_lat, lodging_lng, start_time)"
                    + " SELECT id, 1, 'B', '숙소', 35.5, 139, '09:00' FROM route");
            RouteDetailResponseDto detail = context.getBean(RouteService.class).getRouteDetail(routeId(db), 1);
            assertThat(detail.getDays().get(0).plan()).isEqualTo("B");
            assertThat(detail.getDays().get(0).lodging().custom().name()).isEqualTo("숙소");

            undo.forEach(db::execute);
            assertThat(db.queryForObject("SELECT COUNT(*) FROM route_place", Integer.class)).as("Google 장소는 남는다").isOne();
            assertThat(newColumns(db)).isZero();
        });
    }

    private void assertOldRouteReads(RouteService routes) {
        RouteDetailResponseDto detail = routes.getRouteDetail(1L, 1);
        assertThat(detail.getPlaces()).hasSize(2);
        assertThat(detail.getPlaces().get(0)).singleElement().satisfies(place -> {
            assertThat(place.getGooglePlaceId()).isEqualTo("old");
            assertThat(place.isOptional()).isFalse();
            assertThat(place.getStayMin()).isNull();
            assertThat(place.getTravel()).isNull();
            assertThat(place.getCustom()).isNull();
        });
        assertThat(detail.getDays()).hasSize(2).allSatisfy(day -> {
            assertThat(day.plan()).isEqualTo("A");
            assertThat(day.lodging()).isNull();
            assertThat(day.otherPlans()).isEmpty();
            assertThat(day.spare()).isEmpty();
        });
        assertThat(routes.getRoutesByMember(1L)).singleElement()
                .satisfies(route -> assertThat(route.getMainPlaceGoogleId()).isEqualTo("old"));
    }

    private static void assertCustomPlaceFits(JdbcTemplate db) {
        db.update("INSERT INTO route_place (route_id, day_index, order_index, custom_name, custom_lat, custom_lng, plan)"
                + " SELECT id, 2, 1, '전망대', 35.5, 139, 'S' FROM route");
        db.update("DELETE FROM route_place WHERE place_id IS NULL");
    }

    /** 장소가 없는 B안은 그날의 안 목록에만 남습니다. */
    private static void assertEmptyPlanFits(JdbcTemplate db, RouteService routes) {
        db.update("INSERT INTO route_day (route_id, day_index, plans) SELECT id, 1, 'AB' FROM route");
        assertThat(routes.getRouteDetail(routeId(db), 1).getDays().get(0).otherPlans()).singleElement().satisfies(other -> {
            assertThat(other.plan()).isEqualTo("B");
            assertThat(other.places()).isEmpty();
        });
        db.update("DELETE FROM route_day");
    }

    private static long routeId(JdbcTemplate db) {
        return db.queryForObject("SELECT id FROM route", Long.class);
    }

    private static int newColumns(JdbcTemplate db) {
        return db.queryForObject("SELECT COUNT(*) FROM information_schema.columns WHERE table_name = 'ROUTE_PLACE'"
                + " AND LOWER(column_name) IN ('" + String.join("','", NEW_COLUMNS) + "')", Integer.class);
    }

    /** 새 열과 테이블이 없고 place_id가 필수이던 파일을 만듭니다. */
    private void saveOldRoute() {
        open("update").run(context -> {
            assertThat(context).hasNotFailed();
            JdbcTemplate db = context.getBean(JdbcTemplate.class);
            db.execute("DROP TABLE IF EXISTS route_day");
            NEW_COLUMNS.forEach(column -> db.execute("ALTER TABLE route_place DROP COLUMN IF EXISTS " + column));
            db.execute("ALTER TABLE route_place ALTER COLUMN place_id SET NOT NULL");
            db.update("INSERT INTO travel_user (memberid, email, enrolldate, delflag) VALUES (1, 'a@example.invalid', CURRENT_DATE, 'N')");
            db.update("INSERT INTO place (google_place_id) VALUES ('old')");
            db.update("INSERT INTO route (memberid, title, total_days, is_public) VALUES (1, '옛 일정', 2, 0)");
            db.update("INSERT INTO route_place (route_id, place_id, day_index, order_index) SELECT r.id, p.id, 1, 1 FROM route r, place p");
        });
    }

    private ApplicationContextRunner open(String ddl) {
        String file = temp.resolve("trip").toAbsolutePath().toString().replace('\\', '/');
        return new ApplicationContextRunner()
                .withConfiguration(AutoConfigurations.of(DataSourceAutoConfiguration.class, HibernateJpaAutoConfiguration.class,
                        JdbcTemplateAutoConfiguration.class, TransactionAutoConfiguration.class))
                .withUserConfiguration("none".equals(ddl) ? JpaOnly.class : WithUpgrade.class)
                .withPropertyValues(
                        "spring.datasource.url=jdbc:h2:file:" + file + ";MODE=Oracle;WRITE_DELAY=0",
                        "spring.datasource.driver-class-name=org.h2.Driver",
                        "spring.datasource.username=sa",
                        "spring.datasource.password=",
                        "spring.jpa.hibernate.ddl-auto=" + ddl);
    }

    @Configuration
    @EntityScan("com.example.project")
    @EnableJpaRepositories("com.example.project")
    @Import(RouteService.class)
    static class JpaOnly {
    }

    @Configuration
    @Import({ JpaOnly.class, CustomPlaceColumn.class })
    static class WithUpgrade {
    }
}
