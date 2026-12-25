package com.example.project.route;

import java.sql.DatabaseMetaData;
import java.sql.ResultSet;
import java.util.Locale;

import org.springframework.context.annotation.DependsOn;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import jakarta.annotation.PostConstruct;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;

/**
 * 직접 찍은 장소에는 Google 장소가 없으므로 route_place.place_id에 빈 값을 허용합니다. ddl-auto=update는 기존 열의 NOT NULL을 풀지 않습니다.
 * <p>
 * 로컬 H2에서는 서버를 켤 때 한 번 바꿉니다. 다른 DB는 백업한 뒤 docs/upgrade/T3-trip-details.sql을 직접 실행합니다.
 */
@Slf4j
@Component
@DependsOn("entityManagerFactory") // 테이블을 만들거나 고친 뒤에 확인한다
@RequiredArgsConstructor
public class CustomPlaceColumn {

    private final JdbcTemplate jdbc;

    @PostConstruct
    void allowEmptyPlace() {
        if (!isRequired()) {
            return;
        }
        if (!isH2()) {
            log.warn("route_place.place_id가 필수라 직접 찍은 장소를 저장할 수 없습니다. DB를 백업한 뒤 "
                    + "docs/upgrade/T3-trip-details.sql을 실행하세요.");
            return;
        }
        jdbc.execute("ALTER TABLE route_place ALTER COLUMN place_id DROP NOT NULL");
        log.info("직접 찍은 장소를 저장할 수 있게 route_place.place_id에 빈 값을 허용했습니다.");
    }

    private boolean isH2() {
        return "H2".equals(jdbc.execute((ConnectionCallback<String>) c -> c.getMetaData().getDatabaseProductName()));
    }

    private boolean isRequired() {
        return Boolean.TRUE.equals(jdbc.execute((ConnectionCallback<Boolean>) connection -> {
            DatabaseMetaData meta = connection.getMetaData();
            boolean lower = meta.storesLowerCaseIdentifiers();
            String table = lower ? "route_place" : "route_place".toUpperCase(Locale.ROOT);
            String column = lower ? "place_id" : "place_id".toUpperCase(Locale.ROOT);
            try (ResultSet rows = meta.getColumns(connection.getCatalog(), connection.getSchema(), table, column)) {
                return rows.next() && rows.getInt("NULLABLE") == DatabaseMetaData.columnNoNulls;
            }
        }));
    }
}
