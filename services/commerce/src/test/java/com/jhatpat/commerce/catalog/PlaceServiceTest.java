package com.jhatpat.commerce.catalog;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.jhatpat.commerce.common.ApiException;
import com.jhatpat.commerce.common.AppProperties;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class PlaceServiceTest {
    private static final String NOMINATIM = """
            [{"lat":"28.6519","lon":"77.1629","display_name":"West Patel Nagar, Karol Bagh, Delhi, 110008, India"}]""";
    private final List<String> asked = new ArrayList<>();
    private HttpServer server;
    private PlaceService places;
    private PlaceService withBackup;
    private int status = 200;

    @BeforeEach
    void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", exchange -> {
            asked.add(exchange.getRequestURI().toString());
            boolean backup = exchange.getRequestURI().getPath().equals("/search");
            byte[] body = (backup ? NOMINATIM : """
                    {"features":[
                      {"geometry":{"coordinates":[77.1629,28.6519]},
                       "properties":{"name":"West Patel Nagar","district":"Patel Nagar","state":"Delhi"}},
                      {"geometry":{"coordinates":[77.1,28.6]},"properties":{"state":"Delhi"}}]}""").getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(backup ? 200 : status, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        server.start();
        var payment = new AppProperties.Payment("mock", Duration.ofMinutes(10), "", "", "");
        String url = "http://127.0.0.1:" + server.getAddress().getPort();
        places = new PlaceService(new AppProperties("development", false, true, true, "", url, "", null, payment));
        withBackup = new PlaceService(new AppProperties("development", false, true, true, "", url, url, null, payment));
    }

    @AfterEach
    void stop() {
        server.stop(0);
    }

    @Test
    void findsPlacesAndAsksOnlyOnce() {
        assertThat(places.search("West  Patel & Nagar"))
                .containsExactly(new PlaceService.Place("West Patel Nagar", "Patel Nagar, Delhi", 28.6519, 77.1629));
        places.search("west patel & nagar ");
        assertThat(asked).hasSize(1).first().asString().endsWith("&q=west%20patel%20%26%20nagar");
    }

    @Test
    void usesTheBackupAndLeavesABrokenServiceAlone() {
        status = 503;
        assertThat(withBackup.search("West Patel Nagar New Delhi"))
                .containsExactly(new PlaceService.Place("West Patel Nagar", "Karol Bagh, Delhi, 110008", 28.6519, 77.1629));
        long start = System.nanoTime();
        withBackup.search("saket");
        assertThat(Duration.ofNanos(System.nanoTime() - start)).isGreaterThan(Duration.ofMillis(900));
        assertThat(asked).hasSize(3);
        assertThat(asked.get(1)).endsWith("&q=west%20patel%20nagar%20delhi");
        assertThat(asked.get(2)).startsWith("/search");
    }

    @Test
    void saysSoWhenTheServiceIsDown() {
        status = 500;
        assertThatThrownBy(() -> places.search("saket")).isInstanceOf(ApiException.class).hasMessageContaining("Tap the place");
    }
}
