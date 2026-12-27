package com.jhatpat.commerce.order;

import java.time.Instant;
import java.util.List;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.mapping.Document;

/**
 * An order keeps its own copy of names, prices and the address, so later changes elsewhere do not rewrite
 * history. {@code version} grows with every status change and orders the published events.
 */
@Document("orders")
public record Order(
        @Id String id,
        String number,
        Customer customer,
        String customerId,
        StoreRef store,
        List<Line> items,
        Bill bill,
        String couponCode,
        Address address,
        OrderStatus status,
        List<StatusChange> history,
        Payment payment,
        String riderId,
        Rider rider,
        String deliveryCode,
        int deliveryAttempts,
        int etaMinutes,
        Instant createdAt,
        Instant paymentDueAt,
        String cancelReason,
        String idempotencyKey,
        int requestHash,
        long version) {

    public record Customer(String name, String phone) {}

    public record Rider(String name, String phone) {}

    public record StoreRef(String id, String name, double lat, double lng) {}

    public record Line(String productId, String name, String unit, String emoji, String imageUrl, long price, long mrp, int quantity) {}

    public record Bill(long mrpTotal, long itemsTotal, long discount, long deliveryFee, long handlingFee, long total) {}

    public record Address(String label, String line1, String line2, String landmark, double lat, double lng) {}

    public record StatusChange(OrderStatus status, Instant at) {}

    public enum PaymentMethod { COD, ONLINE }

    public enum PaymentStatus { PENDING, PAID, REFUND_PENDING, REFUNDED }

    public record Payment(
            PaymentMethod method, PaymentStatus status, String gatewayOrderId, String paymentId, Instant refundRetryAt) {}
}
