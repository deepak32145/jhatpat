package com.jhatpat.commerce.order;

import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.mapping.Document;

/** Either {@code flat} (paise) or {@code percent} is set. {@code maxDiscount} caps both. */
@Document("coupons")
public record Coupon(
        @Id String code,
        String description,
        long minItemsTotal,
        long flat,
        int percent,
        long maxDiscount,
        boolean oncePerCustomer,
        boolean active) {

    long discountOn(long itemsTotal) {
        return Math.min(Math.min(flat + itemsTotal * percent / 100, maxDiscount), itemsTotal);
    }

    /** The id makes a second use by the same customer a duplicate key. */
    @Document("couponUses")
    record Use(@Id String id) {
        static Use of(String code, String customerId) {
            return new Use(code + ":" + customerId);
        }
    }
}
