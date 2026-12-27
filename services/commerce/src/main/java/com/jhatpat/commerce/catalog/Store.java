package com.jhatpat.commerce.catalog;

import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.geo.GeoJsonPoint;
import org.springframework.data.mongodb.core.mapping.Document;

/** A dark store, which serves addresses within a radius. */
@Document("stores")
public record Store(
        @Id String id, String name, String area, String city, GeoJsonPoint location, int radiusMeters, boolean active) {

    private static final double EARTH_RADIUS_METERS = 6_371_000;
    private static final int PACKING_MINUTES = 4;
    /** About 18 km/h, a typical two-wheeler average in the city. */
    private static final double RIDER_METERS_PER_MINUTE = 300;
    /** Roads are longer than straight lines. */
    private static final double ROAD_FACTOR = 1.3;

    public double metersTo(double lat, double lng) {
        double fromLat = Math.toRadians(location.getY());
        double toLat = Math.toRadians(lat);
        double dLat = toLat - fromLat;
        double dLng = Math.toRadians(lng - location.getX());
        double a = Math.pow(Math.sin(dLat / 2), 2)
                + Math.cos(fromLat) * Math.cos(toLat) * Math.pow(Math.sin(dLng / 2), 2);
        return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(a));
    }

    public boolean serves(double lat, double lng) {
        return active && metersTo(lat, lng) <= radiusMeters;
    }

    public int etaMinutes(double lat, double lng) {
        return PACKING_MINUTES + (int) Math.ceil(metersTo(lat, lng) * ROAD_FACTOR / RIDER_METERS_PER_MINUTE);
    }
}
