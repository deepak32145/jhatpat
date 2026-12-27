package com.jhatpat.commerce.payment;

import com.jhatpat.commerce.common.ApiException;
import com.jhatpat.commerce.common.AppProperties;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.HexFormat;
import java.util.Map;
import java.util.Optional;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Razorpay Standard Checkout: https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/ */
@Component
@ConditionalOnProperty(name = "app.payment.provider", havingValue = "razorpay")
class RazorpayGateway implements PaymentGateway {
    private final AppProperties.Payment config;
    private final JsonMapper json;
    private final RestClient http;

    @Autowired
    RazorpayGateway(AppProperties app, JsonMapper json) {
        this(app.payment(), json, "https://api.razorpay.com/v1");
    }

    RazorpayGateway(AppProperties.Payment config, JsonMapper json, String baseUrl) {
        this.config = config;
        this.json = json;
        var factory = new JdkClientHttpRequestFactory(
                HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build());
        factory.setReadTimeout(Duration.ofSeconds(15));
        factory.enableCompression(false);
        this.http = RestClient.builder()
                .baseUrl(baseUrl)
                .requestFactory(factory)
                .defaultHeaders(h -> h.setBasicAuth(config.razorpayKeyId(), config.razorpayKeySecret()))
                .build();
    }

    @Override
    public String name() {
        return "razorpay";
    }

    @Override
    public String publicKey() {
        return config.razorpayKeyId();
    }

    @Override
    public String createOrder(String receipt, long amountPaise) {
        JsonNode order = http.post().uri("/orders")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("amount", amountPaise, "currency", "INR", "receipt", receipt, "payment_capture", 1))
                .retrieve()
                .body(JsonNode.class);
        return order.path("id").asString();
    }

    @Override
    public boolean isGenuine(String gatewayOrderId, String paymentId, String signature) {
        byte[] message = (gatewayOrderId + "|" + paymentId).getBytes(StandardCharsets.UTF_8);
        return matches(message, config.razorpayKeySecret(), signature);
    }

    @Override
    public Optional<Captured> readWebhook(byte[] body, String signature) {
        if (!matches(body, config.razorpayWebhookSecret(), signature)) {
            throw ApiException.badRequest("BAD_SIGNATURE", "The signature does not match.");
        }
        JsonNode event = json.readTree(body);
        if (!"payment.captured".equals(event.path("event").asString(""))) return Optional.empty();
        JsonNode payment = event.path("payload").path("payment").path("entity");
        return Optional.of(new Captured(payment.path("order_id").asString(""), payment.path("id").asString("")));
    }

    @Override
    public void refund(String paymentId, long amountPaise) {
        try {
            http.post().uri("/payments/{id}/refund", paymentId)
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("amount", amountPaise))
                    .retrieve()
                    .toBodilessEntity();
        } catch (HttpClientErrorException.BadRequest e) {
            // An earlier attempt went through, but we stopped before recording it.
            if (!e.getResponseBodyAsString().contains("fully refunded")) throw e;
        }
    }

    private static boolean matches(byte[] message, String secret, String signature) {
        if (signature == null) return false;
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            String expected = HexFormat.of().formatHex(mac.doFinal(message));
            return MessageDigest.isEqual(
                    expected.getBytes(StandardCharsets.UTF_8), signature.getBytes(StandardCharsets.UTF_8));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }
}
