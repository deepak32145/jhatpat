package com.jhatpat.commerce.catalog;

import com.jhatpat.commerce.common.ApiException;
import com.jhatpat.commerce.common.AppProperties;
import com.jhatpat.commerce.common.OutsideHttp;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.Semaphore;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.NestedExceptionUtils;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.JsonNode;

/**
 * Finds places in India by name with Photon (https://photon.komoot.io) or, when that does not answer, Nominatim
 * (https://nominatim.org). Only the search text is sent to them.
 */
@Service
public class PlaceService {
    private static final Logger log = LoggerFactory.getLogger(PlaceService.class);
    private static final int REMEMBERED = 1000;
    private static final Duration PAUSE_AFTER_FAILURE = Duration.ofMinutes(5);
    /** The public Nominatim server allows one request per second. */
    private static final long BACKUP_INTERVAL_MS = 1100;
    private static final long LONGEST_WAIT_MS = 3000;

    public record Place(String name, String area, double lat, double lng) {}

    private final String url;
    private final String backupUrl;
    private volatile Instant pausedUntil = Instant.MIN;
    private long nextBackupAt;
    private final RestClient http =
            OutsideHttp.client(Duration.ofSeconds(3), Duration.ofSeconds(5)).defaultHeader("User-Agent", "jhatpat/1.0").build();
    /** A slow search service must not use up all request threads. */
    private final Semaphore slots = new Semaphore(8);
    private final Map<String, List<Place>> known = Collections.synchronizedMap(new LinkedHashMap<>(16, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, List<Place>> eldest) {
            return size() > REMEMBERED;
        }
    });

    PlaceService(AppProperties app) {
        this.url = app.placesUrl();
        this.backupUrl = app.placesBackupUrl();
    }

    public List<Place> search(String text) {
        String query = text.strip().replaceAll("\\s+", " ").toLowerCase(Locale.ROOT);
        List<Place> found = known.get(query);
        if (found != null) return found;
        if (!slots.tryAcquire()) throw unavailable();
        try {
            found = ask(query);
        } finally {
            slots.release();
        }
        known.put(query, found);
        return found;
    }

    private List<Place> ask(String query) {
        if (!url.isBlank() && Instant.now().isAfter(pausedUntil)) {
            try {
                return askPhoton(query);
            } catch (RuntimeException e) {
                pausedUntil = Instant.now().plus(PAUSE_AFTER_FAILURE);
                failed("Photon", e);
            }
        }
        if (backupUrl.isBlank()) throw unavailable();
        waitForTurn();
        try {
            return askNominatim(query);
        } catch (RuntimeException e) {
            failed("Nominatim", e);
            throw unavailable();
        }
    }

    private static void failed(String service, RuntimeException e) {
        log.warn("{} did not answer: {}", service, NestedExceptionUtils.getMostSpecificCause(e).getClass().getSimpleName());
    }

    private void waitForTurn() {
        long wait;
        synchronized (this) {
            long now = System.currentTimeMillis();
            long turn = Math.max(now, nextBackupAt);
            wait = turn - now;
            if (wait > LONGEST_WAIT_MS) throw unavailable();
            nextBackupAt = turn + BACKUP_INTERVAL_MS;
        }
        try {
            Thread.sleep(wait);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw unavailable();
        }
    }

    private List<Place> askNominatim(String query) {
        // The map data files most of the city's neighbourhoods under "Delhi", and Nominatim takes words literally.
        JsonNode reply = http.get()
                .uri(backupUrl + "/search?format=jsonv2&limit=6&countrycodes=in&accept-language=en&q={q}",
                        query.replace("new delhi", "delhi"))
                .retrieve().body(JsonNode.class);
        var places = new ArrayList<Place>();
        for (JsonNode p : reply) {
            String[] parts = p.path("display_name").asString("").split(", ");
            // The rest of the address, without the country at its end.
            String area = Stream.of(parts).skip(1).limit(Math.max(parts.length - 2, 0)).limit(4).collect(Collectors.joining(", "));
            places.add(new Place(parts[0], area, p.path("lat").asDouble(), p.path("lon").asDouble()));
        }
        return List.copyOf(places);
    }

    private List<Place> askPhoton(String query) {
        // The box is India; places near Delhi come first when names are alike.
        JsonNode reply = http.get()
                .uri(url + "/api/?limit=6&lang=en&bbox=68,6,98,36&lat=28.55&lon=77.13&zoom=10&q={q}", query)
                .retrieve().body(JsonNode.class);
        var places = new ArrayList<Place>();
        for (JsonNode f : reply.path("features")) {
            JsonNode p = f.path("properties");
            JsonNode at = f.path("geometry").path("coordinates");
            String street = p.path("street").asString("");
            String name = Stream.of(p.path("name").asString(""), street).filter(s -> !s.isBlank()).findFirst().orElse("");
            if (name.isBlank() || at.size() < 2) continue;
            String area = Stream.of(street, p.path("district").asString(""), p.path("city").asString(""), p.path("state").asString(""))
                    .filter(s -> !s.isBlank() && !s.equals(name)).distinct().collect(Collectors.joining(", "));
            places.add(new Place(name, area, at.path(1).asDouble(), at.path(0).asDouble()));
        }
        return List.copyOf(places);
    }

    private static ApiException unavailable() {
        return new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "SEARCH_UNAVAILABLE",
                "Search is not available right now. Tap the place on the map instead.");
    }
}
