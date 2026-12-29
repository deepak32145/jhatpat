package com.jhatpat.commerce.order;

import static org.assertj.core.api.Assertions.assertThat;

import com.jhatpat.commerce.common.AppProperties;
import com.jhatpat.commerce.order.Route.Leg;
import com.jhatpat.commerce.order.Route.Point;
import com.jhatpat.commerce.order.Route.Step;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class RouteServiceTest {
    private static final Point STORE = new Point(28.4430, 77.0667);
    private static final Point DOOR = new Point(28.4450, 77.0700);
    private HttpServer server;
    private RouteService routes;
    private int status = 200;
    private String asked;

    @BeforeEach
    void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", exchange -> {
            assertThat(exchange.getRequestHeaders().containsKey("Accept-Encoding")).isFalse();
            asked = exchange.getRequestURI().toString();
            byte[] body = """
                    {"routes":[{"distance":300,"geometry":{"coordinates":[[77.0667,28.4431],[77.0700,28.4431],[77.0700,28.4449]]},
                      "legs":[{"steps":[
                        {"distance":200,"name":"Main Road","maneuver":{"type":"depart"}},
                        {"distance":100,"name":"","maneuver":{"type":"turn","modifier":"left"}},
                        {"distance":0,"name":"","maneuver":{"type":"arrive"}}]}]}]}""".getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(status, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        server.start();
        var payment = new AppProperties.Payment("mock", Duration.ofMinutes(10), "", "", "");
        routes = new RouteService(null, null, new AppProperties("development", false, true, false,
                "http://127.0.0.1:" + server.getAddress().getPort(), "", "", null, payment));
    }

    @AfterEach
    void stop() {
        server.stop(0);
    }

    @Test
    void followsRoadsFromDoorToDoor() {
        Route route = routes.find("o", STORE, DOOR, Leg.DELIVERY);
        assertThat(asked).startsWith("/route/v1/driving/77.0667,28.443;77.07,28.445?");
        assertThat(route.approximate()).isFalse();
        assertThat(route.points()).hasSize(5).startsWith(STORE).endsWith(DOOR);
        assertThat(route.steps()).extracting(Step::text)
                .containsExactly("Head out on Main Road", "Turn left", "Arrive at the customer");
        assertThat(route.steps().getLast().at()).isLessThanOrEqualTo(Route.length(route.points()));
    }

    @Test
    void stillGivesARouteWhenTheServiceFails() {
        status = 500;
        Route route = routes.find("o", DOOR, STORE, Leg.PICKUP);
        assertThat(route.approximate()).isTrue();
        assertThat(route.steps()).extracting(Step::text).containsExactly("Head to the store", "Turn towards the store");
        assertThat(route.points()).startsWith(DOOR).endsWith(STORE);
    }
}
