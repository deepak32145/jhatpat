package com.jhatpat.commerce.order;

import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import org.springframework.data.domain.Sort;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.data.redis.connection.RedisStreamCommands.XAddOptions;
import org.springframework.data.redis.connection.stream.StreamRecords;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

/**
 * Moves events from the outbox to a Redis stream. Delivery is at least once and, with several replicas, not
 * strictly ordered; consumers use {@code version} to ignore repeats and late arrivals.
 */
@Component
class OutboxPublisher {
    static final String STREAM = "order-events";
    private static final Duration LEASE = Duration.ofSeconds(30);
    private static final int MAX_STREAM_LENGTH = 100_000;

    private final MongoTemplate mongo;
    private final StringRedisTemplate redis;
    private final JsonMapper json;

    OutboxPublisher(MongoTemplate mongo, StringRedisTemplate redis, JsonMapper json) {
        this.mongo = mongo;
        this.redis = redis;
        this.json = json;
    }

    record Message(String orderId, String customerId, String riderId, OrderStatus status, long version) {}

    @Scheduled(fixedDelayString = "${app.outbox-interval:250ms}")
    void publish() {
        OutboxEvent e;
        while ((e = claim()) != null) {
            var message = new Message(e.orderId(), e.customerId(), e.riderId(), e.status(), e.version());
            redis.opsForStream().add(
                    StreamRecords.newRecord().in(STREAM).ofMap(Map.of("data", json.writeValueAsString(message))),
                    XAddOptions.maxlen(MAX_STREAM_LENGTH).approximateTrimming(true));
            mongo.remove(Query.query(Criteria.where("_id").is(e.id())), OutboxEvent.class);
        }
    }

    /** The lease returns an event to the queue if this process dies, or Redis is down, before it is sent. */
    private OutboxEvent claim() {
        Instant now = Instant.now();
        return mongo.findAndModify(
                Query.query(Criteria.where("lockedUntil").lt(now)).with(Sort.by("_id")),
                new Update().set("lockedUntil", now.plus(LEASE)),
                OutboxEvent.class);
    }
}
