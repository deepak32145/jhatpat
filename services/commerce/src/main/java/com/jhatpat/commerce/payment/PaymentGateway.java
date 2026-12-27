package com.jhatpat.commerce.payment;

import java.util.Optional;

public interface PaymentGateway {
    record Captured(String gatewayOrderId, String paymentId) {}

    /** The browser uses this to choose which payment screen to open. */
    String name();

    String publicKey();

    String createOrder(String receipt, long amountPaise);

    /** Checks the proof of payment that the gateway handed to the browser. */
    boolean isGenuine(String gatewayOrderId, String paymentId, String signature);

    /** Returns the captured payment, or empty for other kinds of event. Throws if the signature is wrong. */
    Optional<Captured> readWebhook(byte[] body, String signature);

    /** Refunds in full. Must succeed when the payment has already been refunded. */
    void refund(String paymentId, long amountPaise);
}
