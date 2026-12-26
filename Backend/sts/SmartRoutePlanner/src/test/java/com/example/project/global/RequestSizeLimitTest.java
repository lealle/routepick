package com.example.project.global;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpRequest.BodyPublisher;
import java.net.http.HttpRequest.BodyPublishers;
import java.net.http.HttpResponse;
import java.net.http.HttpResponse.BodyHandlers;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.SpringBootTest.WebEnvironment;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

/** 본문을 다 받기 전에 거절하는지는 실제 서버에서만 보이므로 내장 톰캣에 소켓으로 보냅니다. DB는 메모리 H2입니다. */
@SpringBootTest(webEnvironment = WebEnvironment.RANDOM_PORT, properties = {
        "spring.datasource.url=jdbc:h2:mem:requestsize;MODE=Oracle;DB_CLOSE_DELAY=-1",
        "spring.datasource.driver-class-name=org.h2.Driver",
        "spring.datasource.username=sa", "spring.datasource.password=",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "application.security.jwt.expiration=3600000",
        "application.security.jwt.refresh-token.expiration=86400000",
        "hashids.salt=test-only", "hashids.min-length=8",
        "google.maps.apiKey=offline", "google.places.api-key=offline",
        "app.ai-generation.internal-api-key=offline",
        "app.ai-generation.base-url=http://127.0.0.1:1",
        "server.address=127.0.0.1"
})
class RequestSizeLimitTest {

    private static final int LIMIT = 1024 * 1024;

    @LocalServerPort int port;
    @Autowired ObjectMapper json;

    private final HttpClient http = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).build();

    @DynamicPropertySource
    static void signingKey(DynamicPropertyRegistry registry) {
        byte[] bytes = new byte[48];
        new SecureRandom().nextBytes(bytes);
        String key = Base64.getEncoder().encodeToString(bytes);
        registry.add("application.security.jwt.secret-key", () -> key);
    }

    @Test
    void 로그인하지_않은_30MB_가입_요청은_본문을_받기_전에_413이다() throws Exception {
        try (Socket socket = open("Content-Length: " + 30 * LIMIT)) {
            assertTooLarge(socket); // 본문은 한 바이트도 보내지 않았다
        }
    }

    @Test
    void 길이를_밝히지_않은_요청도_상한을_넘는_순간_413이다() throws Exception {
        try (Socket socket = open("Transfer-Encoding: chunked")) {
            byte[] chunk = "a".repeat(64 * 1024).getBytes(StandardCharsets.US_ASCII);
            OutputStream out = socket.getOutputStream();
            write(out, "8\r\n{\"pad\":\"\r\n"); // 읽는 동안에는 올바른 JSON이다
            for (int sent = 0; sent <= LIMIT; sent += chunk.length) {
                write(out, "10000\r\n");
                out.write(chunk);
                write(out, "\r\n");
            }
            assertTooLarge(socket); // 끝을 알리는 조각은 보내지 않았다
        }
    }

    @Test
    void 상한까지는_길이를_밝히든_아니든_받는다() throws Exception {
        for (boolean chunked : new boolean[] { false, true }) {
            byte[] body = padded(account(), LIMIT);
            assertThat(send("/api/v1/auth/register", null, publisher(body, chunked)).statusCode()).isEqualTo(200);
            assertThat(send("/api/v1/auth/register", null, publisher(padded(account(), LIMIT + 1), chunked)).statusCode())
                    .isEqualTo(413);
        }
    }

    /** 최적화 요청은 장소마다 사진 10장의 출처까지 보냅니다. 장소 수 상한(100곳)을 채워도 AI 서버까지 가야 합니다. */
    @Test
    void 화면이_보내는_가장_큰_요청은_막지_않는다() throws Exception {
        String token = login();
        Map<String, Object> photo = Map.of("googleMapsUri", "https://www.google.com/maps/place//data=" + "x".repeat(260),
                "authorAttributions", List.of(Map.of("displayName", "가".repeat(12),
                        "uri", "https://www.google.com/maps/contrib/" + "1".repeat(21) + "/reviews")));
        Map<String, Object> place = Map.of("id", "ChIJ" + "x".repeat(23), "name", "가".repeat(25), "lat", 37.5, "lng", 127.0,
                "formatted_address", "가".repeat(60), "vicinity", "가".repeat(60),
                "types", Collections.nCopies(12, "tourist_attraction"),
                "photoUrl", "https://places.googleapis.com/v1/places/" + "x".repeat(700),
                "photos", Collections.nCopies(10, photo));
        byte[] body = json.writeValueAsBytes(Map.of("days", 5, "places", Collections.nCopies(100, place)));
        assertThat(body.length).isGreaterThan(LIMIT / 2);

        HttpResponse<String> response = send("/api/ai/optimize", token, BodyPublishers.ofByteArray(body));

        assertThat(json.readTree(response.body()).path("code").asText()).isEqualTo("AI_SERVER_UNAVAILABLE");
    }

    @Test
    void 본문이_없는_요청은_그대로_처리한다() throws Exception {
        HttpRequest me = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/api/user/me?from=test"))
                .header("Authorization", "Bearer " + login()).build();
        HttpResponse<String> response = http.send(me, BodyHandlers.ofString());

        assertThat(response.statusCode()).isEqualTo(200);
        assertThat(json.readTree(response.body()).path("nickname").asText()).isEqualTo("tester");
        assertThat(send("/api/v1/auth/logout", null, BodyPublishers.noBody()).statusCode()).isEqualTo(200);
    }

    // ---------------------------------------------------------------- 도우미

    private String login() throws Exception {
        return json.readTree(send("/api/v1/auth/register", null,
                BodyPublishers.ofByteArray(json.writeValueAsBytes(account()))).body()).get("access_token").asText();
    }

    /** 가입 요청의 머리말만 보냅니다. */
    private Socket open(String bodyHeader) throws IOException {
        Socket socket = new Socket(InetAddress.getLoopbackAddress(), port);
        socket.setSoTimeout(5_000);
        write(socket.getOutputStream(), "POST /api/v1/auth/register HTTP/1.1\r\nHost: localhost\r\n"
                + "Content-Type: application/json\r\n" + bodyHeader + "\r\n\r\n");
        return socket;
    }

    private void assertTooLarge(Socket socket) throws IOException {
        String response;
        try {
            response = readResponse(socket);
        } catch (SocketTimeoutException e) {
            throw new AssertionError("서버가 답하지 않고 나머지 본문을 기다립니다.", e);
        }
        assertThat(response).startsWith("HTTP/1.1 413");
        JsonNode body = json.readTree(response.substring(response.indexOf("\r\n\r\n") + 4));
        assertThat(body.path("success").asBoolean(true)).isFalse();
        assertThat(body.path("code").asText()).isEqualTo("REQUEST_TOO_LARGE");
        assertThat(body.path("message").asText()).isNotBlank();
    }

    /** 머리말과 Content-Length만큼의 본문. 서버가 연결을 닫을 때까지 기다리지 않습니다. */
    private static String readResponse(Socket socket) throws IOException {
        StringBuilder head = new StringBuilder();
        while (head.indexOf("\r\n\r\n") < 0) {
            int next = socket.getInputStream().read();
            if (next < 0) {
                return head.toString();
            }
            head.append((char) next);
        }
        var length = java.util.regex.Pattern.compile("(?i)content-length: (\\d+)").matcher(head);
        int size = length.find() ? Integer.parseInt(length.group(1)) : 0;
        return head + new String(socket.getInputStream().readNBytes(size), StandardCharsets.UTF_8);
    }

    private static void write(OutputStream out, String text) throws IOException {
        out.write(text.getBytes(StandardCharsets.US_ASCII));
        out.flush();
    }

    private static Map<String, Object> account() {
        return Map.of("email", UUID.randomUUID() + "@example.invalid", "password", "synthetic-pass", "nickname", "tester",
                "over14", true, "termsAgreed", true);
    }

    /** 서버가 쓰지 않는 항목을 붙여 본문을 정확히 size 바이트로 만듭니다. */
    private byte[] padded(Map<String, Object> body, int size) throws IOException {
        String start = json.writeValueAsString(body).replaceFirst("}$", ",\"pad\":\"");
        return (start + "a".repeat(size - start.length() - 2) + "\"}").getBytes(StandardCharsets.US_ASCII);
    }

    private static BodyPublisher publisher(byte[] body, boolean chunked) {
        return chunked ? BodyPublishers.ofInputStream(() -> new ByteArrayInputStream(body)) : BodyPublishers.ofByteArray(body);
    }

    private HttpResponse<String> send(String path, String token, BodyPublisher body) throws Exception {
        HttpRequest.Builder request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path))
                .header("Content-Type", "application/json").POST(body);
        if (token != null) {
            request.header("Authorization", "Bearer " + token);
        }
        return http.send(request.build(), BodyHandlers.ofString());
    }
}
