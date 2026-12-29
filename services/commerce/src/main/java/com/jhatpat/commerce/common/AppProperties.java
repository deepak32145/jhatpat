package com.jhatpat.commerce.common;

import java.time.Duration;
import java.util.stream.Stream;
import org.springframework.boot.context.properties.ConfigurationProperties;

/** All money is in paise. */
@ConfigurationProperties("app")
public record AppProperties(
        String env,
        boolean seedDemoData,
        boolean demoRide,
        boolean deliverAnywhere,
        String routingUrl,
        String placesUrl,
        String placesBackupUrl,
        Pricing pricing,
        Payment payment) {

    public record Pricing(long deliveryFee, long freeDeliveryFrom, long handlingFee, long riderPerDelivery, long riderPerKm) {}

    public record Payment(
            String provider,
            Duration window,
            String razorpayKeyId,
            String razorpayKeySecret,
            String razorpayWebhookSecret) {}

    public AppProperties {
        if (!Stream.of("mock", "razorpay").toList().contains(payment.provider())) {
            throw new IllegalArgumentException("PAYMENT_PROVIDER must be mock or razorpay");
        }
        if ("production".equals(env) && "mock".equals(payment.provider())) {
            throw new IllegalArgumentException("PAYMENT_PROVIDER=mock must not be used in production");
        }
        if ("production".equals(env) && seedDemoData) {
            throw new IllegalArgumentException("SEED_DEMO_DATA must not be true in production");
        }
        if ("production".equals(env) && demoRide) {
            throw new IllegalArgumentException("DEMO_RIDE must not be true in production");
        }
        if ("production".equals(env) && deliverAnywhere) {
            throw new IllegalArgumentException("DELIVER_ANYWHERE must not be true in production");
        }
        if ("razorpay".equals(payment.provider())
                && Stream.of(payment.razorpayKeyId(), payment.razorpayKeySecret(), payment.razorpayWebhookSecret())
                        .anyMatch(String::isBlank)) {
            throw new IllegalArgumentException("PAYMENT_PROVIDER=razorpay needs the key id, key secret and webhook secret");
        }
    }
}
