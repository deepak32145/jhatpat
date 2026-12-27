package com.jhatpat.commerce.order;

import com.fasterxml.jackson.annotation.JsonIgnore;
import java.time.Instant;
import java.util.List;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.mapping.Document;

/**
 * The way from the store to the door, saved once per order so that rider and customer see the same line.
 * {@code approximate} means that no road data was available.
 */
@Document("routes")
public record Route(@Id String orderId, List<Point> points, List<Step> steps, boolean approximate, @JsonIgnore Instant createdAt) {

    public record Point(double lat, double lng) {
        double metersTo(Point other) {
            double dLat = Math.toRadians(other.lat - lat);
            double dLng = Math.toRadians(other.lng - lng);
            double a = Math.pow(Math.sin(dLat / 2), 2)
                    + Math.cos(Math.toRadians(lat)) * Math.cos(Math.toRadians(other.lat)) * Math.pow(Math.sin(dLng / 2), 2);
            return 2 * 6_371_000 * Math.asin(Math.sqrt(a));
        }
    }

    /** An instruction, and how many metres from the start it applies. */
    public record Step(double at, String text) {}

    static double length(List<Point> points) {
        double sum = 0;
        for (int i = 1; i < points.size(); i++) sum += points.get(i - 1).metersTo(points.get(i));
        return sum;
    }
}
