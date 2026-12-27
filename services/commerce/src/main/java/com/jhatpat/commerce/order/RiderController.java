package com.jhatpat.commerce.order;

import com.jhatpat.commerce.common.AppProperties;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import java.time.Instant;
import java.util.List;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/commerce/rider")
class RiderController {
    private final OrderService orders;
    private final boolean demoRide;

    RiderController(OrderService orders, AppProperties app) {
        this.orders = orders;
        this.demoRide = app.demoRide();
    }

    /** Leaves out the customer's name, phone and door number until the rider accepts. */
    record Offer(String id, String number, String storeName, String area, int itemCount, long total,
            Order.PaymentMethod paymentMethod, Instant createdAt) {
        static Offer of(Order o) {
            return new Offer(o.id(), o.number(), o.store().name(), o.address().line2(),
                    o.items().stream().mapToInt(Order.Line::quantity).sum(), o.bill().total(), o.payment().method(), o.createdAt());
        }
    }

    record Board(OrderView active, List<Offer> offers, boolean demoRide) {}

    record DeliverInput(@NotNull @Pattern(regexp = "\\d{4}") String code) {}

    @GetMapping("/board")
    Board board(@AuthenticationPrincipal Jwt rider) {
        Order active = orders.activeFor(rider.getSubject());
        return active != null
                ? new Board(OrderView.forStaff(active), List.of(), demoRide)
                : new Board(null, orders.ready().stream().map(Offer::of).toList(), demoRide);
    }

    @PostMapping("/orders/{id}/claim")
    OrderView claim(@AuthenticationPrincipal Jwt rider, @PathVariable String id) {
        return OrderView.forStaff(orders.claim(id, OrderController.actor(rider)));
    }

    @PostMapping("/orders/{id}/deliver")
    OrderView deliver(@AuthenticationPrincipal Jwt rider, @PathVariable String id, @Valid @RequestBody DeliverInput in) {
        return OrderView.forStaff(orders.deliver(id, rider.getSubject(), in.code()));
    }
}
