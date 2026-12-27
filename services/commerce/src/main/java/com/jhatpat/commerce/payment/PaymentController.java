package com.jhatpat.commerce.payment;

import com.jhatpat.commerce.common.ApiException;
import com.jhatpat.commerce.order.OrderService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/commerce")
class PaymentController {
    private static final Logger log = LoggerFactory.getLogger(PaymentController.class);
    private final PaymentGateway gateway;
    private final OrderService orders;

    PaymentController(PaymentGateway gateway, OrderService orders) {
        this.gateway = gateway;
        this.orders = orders;
    }

    record Proof(@NotBlank String paymentId, @NotBlank String signature) {}

    /** The quick path: the browser passes on the gateway's signed receipt. */
    @PostMapping("/orders/{id}/payment")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void confirm(@AuthenticationPrincipal Jwt user, @PathVariable String id, @Valid @RequestBody Proof proof) {
        // The gateway order id comes from our records, so a receipt for another order cannot be replayed here.
        String gatewayOrderId = orders.getFor(id, user.getSubject()).payment().gatewayOrderId();
        if (gatewayOrderId == null || !gateway.isGenuine(gatewayOrderId, proof.paymentId(), proof.signature())) {
            throw ApiException.badRequest("PAYMENT_NOT_VERIFIED", "We could not verify this payment.");
        }
        orders.paid(gatewayOrderId, proof.paymentId());
    }

    /** The reliable path: works even if the customer closed the browser after paying. */
    @PostMapping("/payments/webhook")
    void webhook(@RequestBody byte[] body, @RequestHeader(name = "X-Razorpay-Signature", required = false) String signature) {
        gateway.readWebhook(body, signature).ifPresent(p -> {
            try {
                orders.paid(p.gatewayOrderId(), p.paymentId());
            } catch (ApiException e) {
                if (e.status() != HttpStatus.NOT_FOUND) throw e;
                // Not one of ours; an error would only make the gateway send it again.
                log.warn("Webhook for unknown gateway order {}", p.gatewayOrderId());
            }
        });
    }
}
