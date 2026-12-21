package com.example.project;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.orm.jpa.LocalContainerEntityManagerFactoryBean;
import org.springframework.orm.jpa.vendor.HibernateJpaVendorAdapter;

import com.example.project.member.domain.TravelUser;
import com.example.project.route.domain.Route;

/** Exercise the Docker schema policy with real entities and a temporary H2 database. */
class DockerStorageTest {
    @Test
    void accountAndSavedRouteSurviveReopening(@TempDir Path temp) throws Exception {
        var lines = Files.readAllLines(Path.of("../../../dev/api.sh"));
        String url = setting(lines, "SPRING_DATASOURCE_URL");
        String ddl = setting(lines, "SPRING_JPA_HIBERNATE_DDL_AUTO");
        // Never open a real volume, including when the Docker defaults change.
        String target = url.startsWith("jdbc:h2:file:")
                ? "file:" + temp.resolve("test").toAbsolutePath().toString().replace('\\', '/')
                : "mem:" + UUID.randomUUID();
        String jdbc = "jdbc:h2:" + target + url.substring(url.indexOf(';'));
        var first = database(jdbc, ddl);
        Long routeId;
        try (var em = first.getObject().createEntityManager()) {
            em.getTransaction().begin();
            var user = TravelUser.builder().email("storage@example.invalid").nickname("storage")
                    .password("test").enrolldate(LocalDate.now()).delflag("N").build();
            em.persist(user);
            var route = new Route();
            route.setTitle("Storage check");
            route.setUser(user);
            route.setTotalDays(2);
            em.persist(route);
            em.getTransaction().commit();
            routeId = route.getId();
        } finally {
            first.destroy();
        }
        var second = database(jdbc, ddl);
        try (var em = second.getObject().createEntityManager()) {
            var saved = em.find(Route.class, routeId);
            assertThat(saved).as("saved route after restart").isNotNull();
            assertThat(saved.getTitle()).isEqualTo("Storage check");
            assertThat(saved.getTotalDays()).isEqualTo(2);
            assertThat(saved.getUser().getEmail()).isEqualTo("storage@example.invalid");
        } finally {
            second.destroy();
        }
    }

    private static String setting(java.util.List<String> lines, String name) {
        String prefix = "export " + name + "=";
        return lines.stream().filter(line -> line.startsWith(prefix)).findFirst()
                .orElseThrow().substring(prefix.length()).replace("'", "");
    }

    private static LocalContainerEntityManagerFactoryBean database(String jdbc, String ddl) {
        var factory = new LocalContainerEntityManagerFactoryBean();
        factory.setDataSource(new DriverManagerDataSource(jdbc, "sa", ""));
        factory.setJpaVendorAdapter(new HibernateJpaVendorAdapter());
        factory.setPackagesToScan("com.example.project");
        factory.setJpaPropertyMap(Map.of("hibernate.hbm2ddl.auto", ddl));
        factory.afterPropertiesSet();
        return factory;
    }
}
