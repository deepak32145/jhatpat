package com.jhatpat.commerce.payment;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.jhatpat.commerce.common.ApiException;
import com.jhatpat.commerce.common.AppProperties;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.HexFormat;
import java.util.concurrent.atomic.AtomicReference;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.web.client.HttpClientErrorException;
import tools.jackson.databind.json.JsonMapper;

/** Checks the requests and signatures against a local stand-in, not against Razorpay itself. */
class RazorpayGatewayTest {
    private final AtomicReference<String> seen = new AtomicReference<>();
    private HttpServer server;
    private RazorpayGateway gateway;
    private int status = 200;
    private String response = "{}";

    @BeforeEach
    void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", exchange -> {
            seen.set(exchange.getRequestURI() + " " + new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            byte[] body = response.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(status, body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        server.start();
        gateway = new RazorpayGateway(
                new AppProperties.Payment("razorpay", Duration.ofMinutes(10), "key", "secret", "hook"),
                JsonMapper.builder().build(), "http://127.0.0.1:" + server.getAddress().getPort());
    }

    @AfterEach
    void stop() {
        server.stop(0);
    }

    private static String sign(String secret, String message) throws Exception {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        return HexFormat.of().formatHex(mac.doFinal(message.getBytes(StandardCharsets.UTF_8)));
    }

    @Test
    void createsAnOrder() {
        response = "{\"id\":\"order_9\"}";
        assertThat(gateway.createOrder("JP1", 5700)).isEqualTo("order_9");
        assertThat(seen.get()).startsWith("/orders ").contains("\"amount\":5700", "\"currency\":\"INR\"");
    }

    @Test
    void acceptsOnlyGenuineReceipts() throws Exception {
        assertThat(gateway.isGenuine("order_9", "pay_1", sign("secret", "order_9|pay_1"))).isTrue();
        assertThat(gateway.isGenuine("order_8", "pay_1", sign("secret", "order_9|pay_1"))).isFalse();
    }

    @Test
    void readsCapturedPaymentsFromSignedWebhooks() throws Exception {
        String body = """
                {"event":"payment.captured","payload":{"payment":{"entity":{"id":"pay_1","order_id":"order_9"}}}}""";
        assertThat(gateway.readWebhook(body.getBytes(StandardCharsets.UTF_8), sign("hook", body)))
                .contains(new PaymentGateway.Captured("order_9", "pay_1"));
        assertThatThrownBy(() -> gateway.readWebhook(body.getBytes(StandardCharsets.UTF_8), "bad"))
                .isInstanceOf(ApiException.class);
        String failed = body.replace("captured", "failed");
        assertThat(gateway.readWebhook(failed.getBytes(StandardCharsets.UTF_8), sign("hook", failed))).isEmpty();
    }

    @Test
    void treatsAnEarlierRefundAsDone() {
        status = 400;
        response = "{\"error\":{\"description\":\"The payment has been fully refunded already\"}}";
        assertThatCode(() -> gateway.refund("pay_1", 5700)).doesNotThrowAnyException();
        response = "{\"error\":{\"description\":\"Insufficient balance\"}}";
        assertThatThrownBy(() -> gateway.refund("pay_1", 5700)).isInstanceOf(HttpClientErrorException.class);
    }
}
