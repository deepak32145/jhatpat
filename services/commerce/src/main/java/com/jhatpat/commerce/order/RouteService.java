package com.jhatpat.commerce.order;

import com.jhatpat.commerce.common.ApiException;
import com.jhatpat.commerce.common.AppProperties;
import com.jhatpat.commerce.order.Route.Point;
import com.jhatpat.commerce.order.Route.Step;
import java.net.http.HttpClient;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.NestedExceptionUtils;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.JsonNode;

/** Finds road routes with OSRM (https://project-osrm.org). Only the two coordinates are sent to it. */
@Service
public class RouteService {
    private static final Logger log = LoggerFactory.getLogger(RouteService.class);

    private final MongoTemplate mongo;
    private final OrderService orders;
    private final String url;
    private final RestClient http;

    RouteService(MongoTemplate mongo, OrderService orders, AppProperties app) {
        this.mongo = mongo;
        this.orders = orders;
        this.url = app.routingUrl();
        var factory = new JdkClientHttpRequestFactory(
                HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build());
        factory.setReadTimeout(Duration.ofSeconds(5));
        // The public OSRM server answers Java's offer of compression with data that Java cannot unpack.
        factory.enableCompression(false);
        this.http = RestClient.builder().requestFactory(factory).build();
    }

    /** For the customer of the order and its rider. */
    public Route forOrder(String orderId, String userId) {
        Order order = orders.get(orderId);
        if (!userId.equals(order.customerId()) && !userId.equals(order.riderId())) {
            throw ApiException.notFound("Order not found.");
        }
        Route saved = mongo.findById(orderId, Route.class);
        if (saved != null) return saved;
        var from = new Point(order.store().lat(), order.store().lng());
        var to = new Point(order.address().lat(), order.address().lng());
        try {
            return mongo.insert(find(orderId, from, to));
        } catch (DuplicateKeyException e) {
            // The other party asked at the same moment. Both must use the same route.
            return mongo.findById(orderId, Route.class);
        }
    }

    Route find(String orderId, Point from, Point to) {
        if (!url.isBlank()) {
            try {
                return byRoad(orderId, from, to);
            } catch (RuntimeException e) {
                log.warn("No road route for order {}, using an approximate one: {}", orderId, NestedExceptionUtils.getMostSpecificCause(e).toString());
            }
        }
        // Along one axis and then the other, as on a street grid.
        var corner = new Point(from.lat(), to.lng());
        return new Route(orderId, List.of(from, corner, to),
                List.of(new Step(0, "Head to the customer"), new Step(from.metersTo(corner), "Turn towards the customer")),
                true, Instant.now());
    }

    private Route byRoad(String orderId, Point from, Point to) {
        JsonNode route = http.get()
                .uri(url + "/route/v1/driving/{a},{b};{c},{d}?overview=full&geometries=geojson&steps=true",
                        from.lng(), from.lat(), to.lng(), to.lat())
                .retrieve().body(JsonNode.class).path("routes").path(0);
        var points = new ArrayList<Point>();
        points.add(from);
        for (JsonNode c : route.path("geometry").path("coordinates")) {
            points.add(new Point(c.path(1).asDouble(), c.path(0).asDouble()));
        }
        if (points.size() < 3) throw new IllegalStateException("The routing service returned no route");
        // The service starts and ends on the road, a little away from the store and the door.
        double toRoad = from.metersTo(points.get(1));
        double onRoad = Route.length(points.subList(1, points.size()));
        double scale = onRoad / Math.max(route.path("distance").asDouble(0), 1);
        points.add(to);

        var steps = new ArrayList<Step>();
        double at = toRoad;
        for (JsonNode s : route.path("legs").path(0).path("steps")) {
            steps.add(new Step(at, describe(s)));
            at += s.path("distance").asDouble(0) * scale;
        }
        return new Route(orderId, points, steps, false, Instant.now());
    }

    private static String describe(JsonNode step) {
        JsonNode m = step.path("maneuver");
        String name = step.path("name").asString("");
        String onto = name.isBlank() ? "" : " onto " + name;
        return switch (m.path("type").asString("")) {
            case "depart" -> "Head out" + (name.isBlank() ? "" : " on " + name);
            case "arrive" -> "Arrive at the customer";
            case "roundabout", "rotary", "roundabout turn" ->
                    "At the roundabout, take exit " + m.path("exit").asInt(1) + onto;
            default -> switch (m.path("modifier").asString("straight")) {
                case "uturn" -> "Make a U-turn" + onto;
                case "slight left" -> "Keep left" + onto;
                case "slight right" -> "Keep right" + onto;
                case "left", "sharp left" -> "Turn left" + onto;
                case "right", "sharp right" -> "Turn right" + onto;
                default -> "Continue straight" + onto;
            };
        };
    }
}
