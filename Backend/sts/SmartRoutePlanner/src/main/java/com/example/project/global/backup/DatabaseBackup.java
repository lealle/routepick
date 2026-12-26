package com.example.project.global.backup;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import lombok.extern.slf4j.Slf4j;

/**
 * 파일 H2를 켜 둔 채로 한 시간마다 복사합니다. app.backup-folder를 정한 서버에서만 켜집니다.
 * BACKUP TO는 H2에만 있는 명령이라 Oracle을 쓰는 서버에서는 이 값을 정하지 않습니다.
 */
@Slf4j
@Component
@ConditionalOnProperty("app.backup-folder")
public class DatabaseBackup {

    /** 처리방침에서 백업을 30일 안에 지운다고 약속했으므로 그보다 짧아야 합니다. */
    static final Duration KEEP = Duration.ofDays(7);

    /** 컨테이너의 시계는 UTC입니다. 직접 만든 백업(dev/trip.py)의 이름과 같은 시각으로 적습니다. */
    private static final ZoneId KOREA = ZoneId.of("Asia/Seoul");

    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss");

    private final JdbcTemplate jdbc;
    private final Path folder;

    public DatabaseBackup(JdbcTemplate jdbc, @Value("${app.backup-folder}") String folder) {
        this.jdbc = jdbc;
        this.folder = Path.of(folder);
    }

    @Scheduled(initialDelayString = "PT1M", fixedDelayString = "PT1H")
    public void run() throws IOException {
        Files.createDirectories(folder);
        String name = "auto-" + LocalDateTime.now(KOREA).format(TIME) + ".zip";
        // 쓰다가 멈춘 파일을 백업으로 착각하지 않도록, 다 쓴 뒤에 이름을 붙입니다.
        Path writing = folder.resolve(name + ".part");
        try {
            jdbc.update("BACKUP TO ?", writing.toString());
            Files.move(writing, folder.resolve(name));
        } finally {
            Files.deleteIfExists(writing);
        }
        log.info("DB 백업: {}", name);
        removeOld();
    }

    private void removeOld() throws IOException {
        Instant limit = Instant.now().minus(KEEP);
        try (var files = Files.newDirectoryStream(folder, "auto-*.{zip,zip.part}")) {
            for (Path file : files) {
                if (Files.getLastModifiedTime(file).toInstant().isBefore(limit)) {
                    Files.delete(file);
                }
            }
        }
    }
}
