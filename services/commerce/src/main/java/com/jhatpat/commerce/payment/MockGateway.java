package com.jhatpat.commerce.payment;

import com.jhatpat.commerce.common.ApiException;
import java.util.Optional;
import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/** Accepts every payment. Start-up fails if this is chosen in production. */
@Component
@ConditionalOnProperty(name = "app.payment.provider", havingValue = "mock")
class MockGateway implements PaymentGateway {
    @Override
    public String name() {
        return "mock";
    }

    @Override
    public String publicKey() {
        return "";
    }

    @Override
    public String createOrder(String receipt, long amountPaise) {
        return "mock_order_" + UUID.randomUUID();
    }

    @Override
    public boolean isGenuine(String gatewayOrderId, String paymentId, String signature) {
        return "mock".equals(signature);
    }

    @Override
    public Optional<Captured> readWebhook(byte[] body, String signature) {
        throw ApiException.notFound("Not found.");
    }

    @Override
    public void refund(String paymentId, long amountPaise) {}
}
