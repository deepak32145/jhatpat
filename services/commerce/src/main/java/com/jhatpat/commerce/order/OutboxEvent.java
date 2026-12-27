package com.jhatpat.commerce.order;

import java.time.Instant;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.mapping.Document;

/** Saved in the same transaction as the order change, so an event is published if and only if that commits. */
@Document("outbox")
record OutboxEvent(
        @Id String id, String orderId, String customerId, String riderId, OrderStatus status, long version, Instant lockedUntil) {

    static OutboxEvent of(Order o) {
        return new OutboxEvent(null, o.id(), o.customerId(), o.riderId(), o.status(), o.version(), Instant.EPOCH);
    }
}
