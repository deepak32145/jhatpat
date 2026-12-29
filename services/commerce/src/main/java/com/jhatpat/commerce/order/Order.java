package com.jhatpat.commerce.order;

import com.jhatpat.commerce.common.AppProperties;
import java.time.Instant;
import java.util.List;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.mapping.Document;

/**
 * An order keeps its own copy of names, prices and the address, so later changes elsewhere do not rewrite
 * history. {@code version} grows with every published change and puts the events in order. {@code tripStart} is where
 * the rider set off for the store, or null if that is not known.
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
        Route.Point tripStart,
        Pickup pickup,
        RiderPay riderPay,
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

    /** The rider's way to the store, which runs alongside the packing. Later steps are null until they happen. */
    public record Pickup(Instant acceptedAt, Instant startedAt, Instant arrivedAt) {}

    /** Fixed on delivery, so that new rates do not change what was already earned. */
    public record RiderPay(long meters, long amount, Instant at) {
        static RiderPay of(double meters, AppProperties.Pricing rates, Instant at) {
            double paise = rates.riderPerDelivery() + rates.riderPerKm() * meters / 1000;
            return new RiderPay(Math.round(meters), Math.round(paise / 100) * 100, at);
        }
    }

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
