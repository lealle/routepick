package com.example.project.global.backup;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.FileTime;
import java.sql.DriverManager;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.zip.ZipFile;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/** 켜 둔 채로 만든 백업에서 저장한 일정이 실제로 되살아나는지 확인합니다. */
class DatabaseBackupTest {

    @TempDir
    Path temp;

    @Test
    void aBackupTakenWhileTheDatabaseIsOpenCanBeRestored() throws Exception {
        try (var open = DriverManager.getConnection(url("live"), "sa", "")) {
            open.createStatement().execute("create table trip(title varchar(50))");
            open.createStatement().execute("insert into trip values('도쿄 산책')");

            backup("live").run();
            open.createStatement().execute("insert into trip values('백업한 뒤에 만든 일정')");
        }

        Path saved = files().get(0);
        assertThat(files()).hasSize(1);
        assertThat(saved.getFileName().toString()).matches("auto-\\d{8}-\\d{6}\\.zip");
        try (var zip = new ZipFile(saved.toFile())) {
            Files.copy(zip.getInputStream(zip.getEntry("live.mv.db")), temp.resolve("restored.mv.db"));
        }
        assertThat(new JdbcTemplate(source("restored")).queryForList("select title from trip", String.class))
                .containsExactly("도쿄 산책");
    }

    @Test
    void backupsOlderThanAWeekAreRemovedAndOtherFilesStay() throws Exception {
        Path old = file("auto-20261201-000000.zip", Duration.ofDays(8));
        Path recent = file("auto-20261225-000000.zip", Duration.ofDays(6));
        // 쓰는 도중 서버가 강제로 꺼지면 남는 파일. 여기에도 계정이 들어 있습니다.
        Path halfWritten = file("auto-20261201-010000.zip.part", Duration.ofDays(8));
        Path manual = file("trip-20261201-000000.mv.db", Duration.ofDays(20));

        backup("live").run();

        assertThat(old).doesNotExist();
        assertThat(halfWritten).doesNotExist();
        assertThat(recent).exists();
        assertThat(manual).exists();
        assertThat(files()).hasSize(3);
    }

    @Test
    void aFailedBackupLeavesNoFileAndKeepsTheOldOnes() throws Exception {
        Path old = file("auto-20261201-000000.zip", Duration.ofDays(8));
        var closed = new JdbcTemplate(new DriverManagerDataSource("jdbc:h2:file:" + temp.resolve("none") + ";IFEXISTS=TRUE", "sa", ""));

        assertThatThrownBy(() -> new DatabaseBackup(closed, folder().toString()).run()).isInstanceOf(Exception.class);

        assertThat(files()).containsExactly(old);
    }

    /** 운영 DB(Oracle)에는 없는 명령이므로 폴더를 정한 서버에서만 켜져야 합니다. */
    @Test
    void itRunsOnlyWhereAFolderIsSet() {
        var app = new ApplicationContextRunner()
                .withBean(JdbcTemplate.class, () -> new JdbcTemplate(source("live")))
                .withUserConfiguration(DatabaseBackup.class);

        app.run(context -> assertThat(context).doesNotHaveBean(DatabaseBackup.class));
        app.withPropertyValues("app.backup-folder=" + folder())
                .run(context -> assertThat(context).hasSingleBean(DatabaseBackup.class));
    }

    private DatabaseBackup backup(String name) {
        return new DatabaseBackup(new JdbcTemplate(source(name)), folder().toString());
    }

    private DriverManagerDataSource source(String name) {
        return new DriverManagerDataSource(url(name), "sa", "");
    }

    private String url(String name) {
        return "jdbc:h2:file:" + temp.resolve(name).toAbsolutePath().toString().replace('\\', '/') + ";MODE=Oracle";
    }

    private Path folder() {
        return temp.resolve("backup");
    }

    private Path file(String name, Duration age) throws Exception {
        Files.createDirectories(folder());
        Path file = Files.writeString(folder().resolve(name), "x");
        return Files.setLastModifiedTime(file, FileTime.from(Instant.now().minus(age)));
    }

    private List<Path> files() throws Exception {
        try (var list = Files.list(folder())) {
            return list.toList();
        }
    }
}
