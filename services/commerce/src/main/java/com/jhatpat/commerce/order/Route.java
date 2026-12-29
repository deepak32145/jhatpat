package com.jhatpat.commerce.order;

import com.fasterxml.jackson.annotation.JsonIgnore;
import java.time.Instant;
import java.util.List;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.mapping.Document;

/**
 * One leg of a delivery, saved once per order and starting point so that rider and customer see the same line.
 * {@code approximate} means that no road data was available.
 */
@Document("routes")
public record Route(@JsonIgnore @Id String id, List<Point> points, List<Step> steps, boolean approximate, @JsonIgnore Instant createdAt) {

    public record Point(double lat, double lng) {
        double metersTo(Point other) {
            double dLat = Math.toRadians(other.lat - lat);
            double dLng = Math.toRadians(other.lng - lng);
            double a = Math.pow(Math.sin(dLat / 2), 2)
                    + Math.cos(Math.toRadians(lat)) * Math.cos(Math.toRadians(other.lat)) * Math.pow(Math.sin(dLng / 2), 2);
            return 2 * 6_371_000 * Math.asin(Math.sqrt(a));
        }
    }

    /** First to the store, then to the customer. */
    public enum Leg {
        PICKUP("the store"), DELIVERY("the customer");

        final String destination;

        Leg(String destination) {
            this.destination = destination;
        }
    }

    /** An instruction, and how many metres from the start it applies. */
    public record Step(double at, String text) {}

    /** A new starting point gives a new id, so an answer for the old one can never take its place. */
    static String idFor(Order order, Leg leg) {
        if (leg == Leg.DELIVERY) return order.id();
        Point start = order.tripStart();
        return "%s@%s,%s".formatted(order.id(), start.lat(), start.lng());
    }

    /** For {@code PICKUP}, null until the rider has set off. */
    static Point startOf(Order order, Leg leg) {
        return leg == Leg.PICKUP ? order.tripStart() : storeOf(order);
    }

    static Point endOf(Order order, Leg leg) {
        return leg == Leg.PICKUP ? storeOf(order) : new Point(order.address().lat(), order.address().lng());
    }

    private static Point storeOf(Order order) {
        return new Point(order.store().lat(), order.store().lng());
    }

    static double length(List<Point> points) {
        double sum = 0;
        for (int i = 1; i < points.size(); i++) sum += points.get(i - 1).metersTo(points.get(i));
        return sum;
    }
}
