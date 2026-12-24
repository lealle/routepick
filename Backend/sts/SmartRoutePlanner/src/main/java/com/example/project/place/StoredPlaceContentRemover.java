package com.example.project.place;

import java.sql.Connection;
import java.sql.DatabaseMetaData;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

import org.springframework.context.annotation.DependsOn;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import jakarta.annotation.PostConstruct;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;

/**
 * 전에 저장한 Google 장소의 이름, 주소, 좌표, 평점, 종류를 지웁니다. 장소 ID와 일정은 남습니다.
 * 남은 열은 NOT NULL이라 지우지 않으면 새 장소를 저장할 수도 없습니다.
 * <p>
 * 로컬 H2에서는 서버를 켤 때 한 번 지웁니다. 다른 DB는 백업한 뒤 docs/upgrade/P2-place-content-cleanup.sql을 직접 실행합니다.
 */
@Slf4j
@Component
@DependsOn("entityManagerFactory") // 테이블을 만들거나 고친 뒤에 확인한다
@RequiredArgsConstructor
public class StoredPlaceContentRemover {

    private static final List<String> PLACE_COLUMNS = List.of("name", "formatted_address", "lat", "lng", "rating",
            "user_ratings_total", "photo_width", "photo_height");

    private final JdbcTemplate jdbc;

    @PostConstruct
    void remove() {
        List<String> statements = new ArrayList<>();
        if (!columns("place_types").isEmpty()) {
            statements.add("DROP TABLE place_types");
        }
        Set<String> place = columns("place");
        PLACE_COLUMNS.stream().filter(place::contains).forEach(c -> statements.add("ALTER TABLE place DROP COLUMN " + c));
        if (columns("route_place").contains("place_name")) {
            statements.add("ALTER TABLE route_place DROP COLUMN place_name");
        }
        if (statements.isEmpty()) {
            return;
        }
        if (!isH2()) {
            log.warn("저장된 Google 장소 내용이 남아 있어 새 장소를 저장할 수 없습니다. DB를 백업한 뒤 "
                    + "docs/upgrade/P2-place-content-cleanup.sql을 실행하세요.");
            return;
        }
        statements.forEach(jdbc::execute);
        log.info("저장된 Google 장소 내용을 지웠습니다. 장소 ID와 일정은 그대로입니다.");
    }

    private boolean isH2() {
        return "H2".equals(jdbc.execute((ConnectionCallback<String>) c -> c.getMetaData().getDatabaseProductName()));
    }

    /** 지금 스키마에 있는 테이블의 열 이름(소문자). 테이블이 없으면 비어 있습니다. */
    private Set<String> columns(String table) {
        return jdbc.execute((ConnectionCallback<Set<String>>) connection -> read(connection, table));
    }

    private static Set<String> read(Connection connection, String table) throws SQLException {
        DatabaseMetaData meta = connection.getMetaData();
        String name = meta.storesLowerCaseIdentifiers() ? table : table.toUpperCase(Locale.ROOT);
        Set<String> found = new HashSet<>();
        try (ResultSet rows = meta.getColumns(connection.getCatalog(), connection.getSchema(), name, null)) {
            while (rows.next()) {
                found.add(rows.getString("COLUMN_NAME").toLowerCase(Locale.ROOT));
            }
        }
        return found;
    }
}
