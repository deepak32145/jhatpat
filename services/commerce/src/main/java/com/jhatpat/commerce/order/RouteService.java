package com.jhatpat.commerce.order;

import com.jhatpat.commerce.common.ApiException;
import com.jhatpat.commerce.common.AppProperties;
import com.jhatpat.commerce.common.OutsideHttp;
import com.jhatpat.commerce.order.Route.Leg;
import com.jhatpat.commerce.order.Route.Point;
import com.jhatpat.commerce.order.Route.Step;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.NestedExceptionUtils;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.data.mongodb.core.MongoTemplate;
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
        this.http = OutsideHttp.client(Duration.ofSeconds(3), Duration.ofSeconds(8)).build();
    }

    /** For the customer of the order and its rider. */
    public Route forOrder(String orderId, String userId, Leg leg) {
        Order order = orders.get(orderId);
        if (!userId.equals(order.customerId()) && !userId.equals(order.riderId())) {
            throw ApiException.notFound("Order not found.");
        }
        if (Route.startOf(order, leg) == null) {
            throw ApiException.conflict("NOT_STARTED", "The rider has not set off yet.");
        }
        String id = Route.idFor(order, leg);
        Route saved = mongo.findById(id, Route.class);
        if (saved != null) return saved;
        try {
            return mongo.insert(find(id, Route.startOf(order, leg), Route.endOf(order, leg), leg));
        } catch (DuplicateKeyException e) {
            // The other party asked at the same moment. Both must use the same route.
            return mongo.findById(id, Route.class);
        }
    }

    Route find(String id, Point from, Point to, Leg leg) {
        if (!url.isBlank()) {
            try {
                return byRoad(id, from, to, leg);
            } catch (RuntimeException e) {
                log.warn("No road route for {}, using an approximate one: {}", id, NestedExceptionUtils.getMostSpecificCause(e).toString());
            }
        }
        // Along one axis and then the other, as on a street grid.
        var corner = new Point(from.lat(), to.lng());
        return new Route(id, List.of(from, corner, to),
                List.of(new Step(0, "Head to " + leg.destination),
                        new Step(from.metersTo(corner), "Turn towards " + leg.destination)),
                true, Instant.now());
    }

    private Route byRoad(String id, Point from, Point to, Leg leg) {
        // Between cities the full shape has more points than a browser can redraw smoothly.
        String detail = from.metersTo(to) > 150_000 ? "simplified" : "full";
        JsonNode route = http.get()
                .uri(url + "/route/v1/driving/{a},{b};{c},{d}?overview={detail}&geometries=geojson&steps=true",
                        from.lng(), from.lat(), to.lng(), to.lat(), detail)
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
            steps.add(new Step(at, describe(s, leg)));
            at += s.path("distance").asDouble(0) * scale;
        }
        return new Route(id, points, steps, false, Instant.now());
    }

    private static String describe(JsonNode step, Leg leg) {
        JsonNode m = step.path("maneuver");
        String name = step.path("name").asString("");
        String onto = name.isBlank() ? "" : " onto " + name;
        return switch (m.path("type").asString("")) {
            case "depart" -> "Head out" + (name.isBlank() ? "" : " on " + name);
            case "arrive" -> "Arrive at " + leg.destination;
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
